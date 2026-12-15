-- =====================================================================
-- IRPF — exclusão de contribuinte cadastrado por engano ou a pedido.
-- A tabela irpf_processos referencia o contribuinte com RESTRICT, então não há
-- DELETE direto. Esta função (só administrador e coordenador) exclui o contribuinte
-- e, junto, os processos que ainda NÃO tiveram trabalho real:
--   etapa 01 ou 02, sem transmissão/recibo, sem pagamento, sem arquivo enviado
--   ou entregável. Qualquer processo com movimento bloqueia a exclusão (use
--   "Cancelado"/"Dispensado" nesses casos, para preservar o histórico).
-- Dependentes e dados bancários saem em cascata; destinatários de campanha ficam
-- (o vínculo vira nulo). A auditoria é imutável e registra a exclusão.
-- A conta de login do cliente (auth) não é apagada aqui.
-- Rode depois de schema_irpf_fluxo.sql e schema_irpf_captacao.sql. Idempotente.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.irpf_excluir_contribuinte(p_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
    v_papel TEXT := public.irpf_papel();
    v_procs UUID[]; v_bloq INT; n_procs INT;
BEGIN
    IF v_papel IS NULL OR v_papel NOT IN ('administrador','coordenador') THEN
        RAISE EXCEPTION 'Somente administrador ou coordenador excluem contribuintes' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.irpf_contribuintes WHERE id = p_id) THEN
        RAISE EXCEPTION 'Contribuinte não encontrado' USING ERRCODE = 'IR002';
    END IF;

    SELECT COALESCE(array_agg(id), ARRAY[]::UUID[]) INTO v_procs FROM public.irpf_processos WHERE contribuinte_id = p_id;
    n_procs := COALESCE(array_length(v_procs, 1), 0);

    SELECT count(*) INTO v_bloq FROM public.irpf_processos p WHERE p.contribuinte_id = p_id AND (
           p.etapa_atual > 2 OR p.transmitido_em IS NOT NULL OR p.numero_recibo IS NOT NULL OR p.concluido_em IS NOT NULL
        OR p.tipo_declaracao = 'ajuste_retificadora' OR p.processo_origem_id IS NOT NULL
        OR EXISTS (SELECT 1 FROM public.irpf_cobrancas c WHERE c.processo_id = p.id AND (c.status NOT IN ('a_faturar','faturado','cortesia') OR c.valor_pago IS NOT NULL))
        OR EXISTS (SELECT 1 FROM public.irpf_processo_documentos d WHERE d.processo_id = p.id AND d.arquivo_path IS NOT NULL)
        OR EXISTS (SELECT 1 FROM public.irpf_entregaveis x WHERE x.processo_id = p.id));
    IF v_bloq > 0 THEN
        RAISE EXCEPTION 'Este contribuinte tem processo com movimento (etapa avançada, arquivos, pagamento ou transmissão). Exclua o processo (administrador) ou cancele-o antes de excluir o contribuinte.'
            USING ERRCODE = 'IR002';
    END IF;

    PERFORM public.irpf_registrar_evento('contribuinte_excluido', NULL,
        jsonb_build_object('contribuinte_id', p_id, 'processos_excluidos', n_procs));
    DELETE FROM public.irpf_cobrancas WHERE processo_id = ANY (v_procs);
    DELETE FROM public.irpf_processos WHERE id = ANY (v_procs);
    DELETE FROM public.irpf_contribuintes WHERE id = p_id;
    RETURN jsonb_build_object('ok', TRUE, 'processos_excluidos', n_procs);
END; $$;

REVOKE EXECUTE ON FUNCTION public.irpf_excluir_contribuinte(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.irpf_excluir_contribuinte(UUID) TO authenticated;

-- =====================================================================
-- Exclusão de PROCESSO (somente administrador, em qualquer etapa).
-- Remove o processo e tudo que depende dele (documentos, triagem, revisão, entregáveis,
-- cobranças, cotas, pós-entrega, comunicações, comentários e histórico de etapas) e as
-- retificadoras ligadas a ele. Devolve os caminhos dos arquivos para a Edge Function
-- irpf-excluir-processo apagá-los do armazenamento. A auditoria imutável registra a
-- exclusão com o motivo e preserva todo o histórico anterior do processo.
-- =====================================================================
-- O histórico de etapas é append-only, exceto dentro desta função (sessão com irpf.excluindo = 1).
CREATE OR REPLACE FUNCTION public.irpf_historico_guarda()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' AND COALESCE(current_setting('irpf.excluindo', true), '') = '1' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'irpf_audit_log é imutável' USING ERRCODE = 'IR002';
END; $$;
DROP TRIGGER IF EXISTS trg_hist_imutavel ON public.irpf_historico_etapas;
CREATE TRIGGER trg_hist_imutavel BEFORE UPDATE OR DELETE ON public.irpf_historico_etapas
    FOR EACH ROW EXECUTE FUNCTION public.irpf_historico_guarda();

CREATE OR REPLACE FUNCTION public.irpf_excluir_processo(p_id UUID, p_motivo TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
    pr RECORD; v_ids UUID[]; v_retif UUID[]; v_paths TEXT[];
BEGIN
    IF COALESCE(public.irpf_papel(), '') <> 'administrador' THEN
        RAISE EXCEPTION 'Somente o administrador exclui processos' USING ERRCODE = '42501';
    END IF;
    IF length(trim(COALESCE(p_motivo, ''))) < 5 THEN
        RAISE EXCEPTION 'Informe o motivo da exclusão (mínimo de 5 caracteres)' USING ERRCODE = 'IR002';
    END IF;
    SELECT * INTO pr FROM public.irpf_processos WHERE id = p_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Processo não encontrado' USING ERRCODE = 'IR002'; END IF;

    WITH RECURSIVE arv AS (
        SELECT id FROM public.irpf_processos WHERE processo_origem_id = p_id
        UNION SELECT x.id FROM public.irpf_processos x JOIN arv a ON x.processo_origem_id = a.id)
    SELECT COALESCE(array_agg(id), ARRAY[]::UUID[]) INTO v_retif FROM arv;
    v_ids := v_retif || p_id;

    SELECT COALESCE(array_agg(DISTINCT t.pth), ARRAY[]::TEXT[]) INTO v_paths FROM (
        SELECT arquivo_path AS pth FROM public.irpf_processo_documentos WHERE processo_id = ANY (v_ids)
        UNION ALL SELECT arquivo_path FROM public.irpf_entregaveis WHERE processo_id = ANY (v_ids)
        UNION ALL SELECT comprovante_path FROM public.irpf_cobrancas WHERE processo_id = ANY (v_ids)) t
    WHERE t.pth IS NOT NULL;

    PERFORM public.irpf_registrar_evento('processo_excluido', p_id,
        jsonb_build_object('motivo', trim(p_motivo), 'etapa', pr.etapa_atual, 'situacao', pr.situacao,
                           'contribuinte_id', pr.contribuinte_id, 'retificadoras_excluidas', COALESCE(array_length(v_retif, 1), 0),
                           'arquivos', COALESCE(array_length(v_paths, 1), 0)));
    PERFORM set_config('irpf.excluindo', '1', TRUE);
    DELETE FROM public.irpf_cobrancas WHERE processo_id = ANY (v_ids);
    IF array_length(v_retif, 1) > 0 THEN DELETE FROM public.irpf_processos WHERE id = ANY (v_retif); END IF;
    DELETE FROM public.irpf_processos WHERE id = p_id;
    PERFORM set_config('irpf.excluindo', '', TRUE);
    RETURN jsonb_build_object('ok', TRUE, 'retificadoras_excluidas', COALESCE(array_length(v_retif, 1), 0), 'arquivos', to_jsonb(v_paths));
END; $$;

REVOKE EXECUTE ON FUNCTION public.irpf_excluir_processo(UUID, TEXT), public.irpf_historico_guarda() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.irpf_excluir_processo(UUID, TEXT) TO authenticated;
