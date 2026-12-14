-- =====================================================================
-- IRPF — Parte 2: auditoria imutável, triggers de guarda, gates do
-- pipeline e RPCs. Idempotente. Requer schema_irpf.sql.
--
-- Códigos de erro (SQLSTATE) para o front distinguir:
--   IR001 = gate do pipeline não satisfeito (mostrar o motivo no Kanban)
--   IR002 = regra de negócio violada
--   42501 = sem permissão
-- Mudança de etapa/situação/aprovação SÓ por RPC (irpf_mudar_etapa,
-- irpf_mudar_situacao, irpf_aprovar_previa): triggers de guarda recusam
-- UPDATE direto. Sessões privilegiadas (SQL Editor) que precisem corrigir
-- dados devem fazer set_config('irpf.via_rpc','1',true) na transação.
-- =====================================================================

-- 1. Auditoria --------------------------------------------------------
-- Registra evento. Execução liberada apenas a service_role (Edge Functions,
-- ex.: download de documento) e a outras funções SECURITY DEFINER do módulo.
CREATE OR REPLACE FUNCTION public.irpf_registrar_evento(
    p_acao TEXT, p_processo UUID DEFAULT NULL, p_detalhes JSONB DEFAULT '{}'::jsonb, p_usuario UUID DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE v_uid UUID := COALESCE(p_usuario, auth.uid());
BEGIN
    INSERT INTO public.irpf_audit_log (usuario_id, usuario_email, acao, tabela, processo_id, detalhes)
    VALUES (v_uid,
            COALESCE(auth.jwt() ->> 'email', (SELECT email FROM public.usuarios WHERE id = v_uid)),
            p_acao, NULL, p_processo, p_detalhes);
END; $$;

-- Trigger genérico. TG_ARGV = colunas a mascarar ("***") por conter dado pessoal/sensível.
CREATE OR REPLACE FUNCTION public.irpf_audit_trg()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
    v_old JSONB; v_new JSONB; v_row JSONB;
    v_antes JSONB := NULL; v_depois JSONB := NULL;
    k TEXT; v_proc UUID; v_reg TEXT;
BEGIN
    IF TG_OP = 'INSERT' THEN
        v_new := to_jsonb(NEW); v_row := v_new; v_depois := v_new;
    ELSIF TG_OP = 'DELETE' THEN
        v_old := to_jsonb(OLD); v_row := v_old; v_antes := v_old;
    ELSE
        v_old := to_jsonb(OLD); v_new := to_jsonb(NEW); v_row := v_new;
        v_antes := '{}'::jsonb; v_depois := '{}'::jsonb;
        FOR k IN SELECT jsonb_object_keys(v_new) LOOP
            IF k <> 'updated_at' AND (v_new -> k) IS DISTINCT FROM (v_old -> k) THEN
                v_antes  := v_antes  || jsonb_build_object(k, v_old -> k);
                v_depois := v_depois || jsonb_build_object(k, v_new -> k);
            END IF;
        END LOOP;
        IF v_depois = '{}'::jsonb THEN RETURN NEW; END IF;
    END IF;

    -- máscara de colunas sensíveis
    FOR i IN 0 .. TG_NARGS - 1 LOOP
        k := TG_ARGV[i];
        IF v_antes  IS NOT NULL AND v_antes  ? k THEN v_antes  := jsonb_set(v_antes,  ARRAY[k], '"***"'); END IF;
        IF v_depois IS NOT NULL AND v_depois ? k THEN v_depois := jsonb_set(v_depois, ARRAY[k], '"***"'); END IF;
    END LOOP;

    IF TG_TABLE_NAME = 'irpf_processos' THEN v_proc := (v_row ->> 'id')::UUID;
    ELSIF v_row ? 'processo_id' THEN v_proc := (v_row ->> 'processo_id')::UUID;
    END IF;
    v_reg := COALESCE(v_row ->> 'id', v_row ->> 'processo_id', v_row ->> 'contribuinte_id', v_row ->> 'user_id', v_row ->> 'chave', v_row ->> 'codigo');

    INSERT INTO public.irpf_audit_log (usuario_id, usuario_email, acao, tabela, registro_id, processo_id, antes, depois)
    VALUES (auth.uid(), auth.jwt() ->> 'email', TG_OP, TG_TABLE_NAME, v_reg, v_proc, v_antes, v_depois);
    RETURN COALESCE(NEW, OLD);
END; $$;

DO $$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT * FROM (VALUES
        ('irpf_exercicios',          ''),
        ('irpf_etapas',              ''),
        ('irpf_config',              ''),
        ('irpf_membros',             ''),
        ('irpf_contribuintes',       ',''cpf'',''email'',''whatsapp'',''data_nascimento'''),
        ('irpf_dependentes',         ',''cpf'',''data_nascimento'''),
        ('irpf_dados_bancarios',     ',''banco'',''agencia'',''conta'',''chave_pix'''),
        ('irpf_processos',           ''),
        ('irpf_triagem',             ''),
        ('irpf_processo_documentos', ''),
        ('irpf_revisao_itens',       ''),
        ('irpf_entregaveis',         ''),
        ('irpf_honorarios_tabela',   ''),
        ('irpf_cobrancas',           ''),
        ('irpf_pos_entrega',         ''),
        ('irpf_cotas',               ''),
        ('irpf_checklist_modelo',    ''),
        ('irpf_revisao_modelo',      ''),
        ('irpf_perfis',              '')
    ) AS x(tab, redact)
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_audit ON public.%I', r.tab);
        EXECUTE format(
            'CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.irpf_audit_trg(%s)',
            r.tab, NULLIF(ltrim(r.redact, ','), ''));
    END LOOP;
END $$;

-- Log imutável: nem o dono consegue alterar/apagar linhas por SQL comum
CREATE OR REPLACE FUNCTION public.irpf_audit_imutavel()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'irpf_audit_log é imutável' USING ERRCODE = 'IR002'; END; $$;
DROP TRIGGER IF EXISTS trg_audit_imutavel ON public.irpf_audit_log;
CREATE TRIGGER trg_audit_imutavel BEFORE UPDATE OR DELETE ON public.irpf_audit_log
    FOR EACH ROW EXECUTE FUNCTION public.irpf_audit_imutavel();
DROP TRIGGER IF EXISTS trg_audit_imutavel_trunc ON public.irpf_audit_log;
CREATE TRIGGER trg_audit_imutavel_trunc BEFORE TRUNCATE ON public.irpf_audit_log
    FOR EACH STATEMENT EXECUTE FUNCTION public.irpf_audit_imutavel();

-- Histórico de etapas também é append-only
DROP TRIGGER IF EXISTS trg_hist_imutavel ON public.irpf_historico_etapas;
CREATE TRIGGER trg_hist_imutavel BEFORE UPDATE OR DELETE ON public.irpf_historico_etapas
    FOR EACH ROW EXECUTE FUNCTION public.irpf_audit_imutavel();

-- 2. Guardas ----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.irpf_via_rpc() RETURNS BOOLEAN LANGUAGE sql STABLE AS
$$ SELECT COALESCE(current_setting('irpf.via_rpc', true), '') = '1'; $$;

CREATE OR REPLACE FUNCTION public.irpf_processos_guarda()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE v_sla INT;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NOT public.irpf_via_rpc() THEN
            IF NEW.etapa_atual <> 1 OR NEW.situacao <> 'ativo' OR NEW.aprovacao_cliente_em IS NOT NULL
               OR NEW.concluido_em IS NOT NULL THEN
                RAISE EXCEPTION 'Processo novo deve começar na etapa 01, ativo e sem aprovação' USING ERRCODE = 'IR002';
            END IF;
            SELECT sla_horas INTO v_sla FROM public.irpf_etapas WHERE codigo = 1;
            NEW.etapa_entrada_em := now();
            NEW.sla_vence_em := CASE WHEN v_sla IS NULL THEN NULL ELSE now() + make_interval(hours => v_sla) END;
        END IF;
        NEW.criado_por := COALESCE(NEW.criado_por, auth.uid());
        RETURN NEW;
    END IF;

    IF NEW.contribuinte_id <> OLD.contribuinte_id OR NEW.exercicio_id <> OLD.exercicio_id THEN
        RAISE EXCEPTION 'Contribuinte e exercício do processo não podem ser alterados' USING ERRCODE = 'IR002';
    END IF;

    IF NOT public.irpf_via_rpc() AND (
           NEW.etapa_atual IS DISTINCT FROM OLD.etapa_atual
        OR NEW.situacao IS DISTINCT FROM OLD.situacao
        OR NEW.situacao_motivo IS DISTINCT FROM OLD.situacao_motivo
        OR NEW.etapa_entrada_em IS DISTINCT FROM OLD.etapa_entrada_em
        OR NEW.sla_vence_em IS DISTINCT FROM OLD.sla_vence_em
        OR NEW.sla_pausado_em IS DISTINCT FROM OLD.sla_pausado_em
        OR NEW.aprovacao_cliente_em IS DISTINCT FROM OLD.aprovacao_cliente_em
        OR NEW.aprovacao_cliente_por IS DISTINCT FROM OLD.aprovacao_cliente_por
        OR NEW.aprovacao_cliente_canal IS DISTINCT FROM OLD.aprovacao_cliente_canal
        OR NEW.concluido_em IS DISTINCT FROM OLD.concluido_em) THEN
        RAISE EXCEPTION 'Etapa, situação e aprovação do cliente só mudam pelas funções irpf_mudar_etapa / irpf_mudar_situacao / irpf_aprovar_previa'
            USING ERRCODE = 'IR002';
    END IF;

    -- Atribuição de preparador/revisor: só coordenador/administrador (ou sessão sem usuário, ex.: SQL Editor)
    IF (NEW.preparador_id IS DISTINCT FROM OLD.preparador_id OR NEW.revisor_id IS DISTINCT FROM OLD.revisor_id)
       AND auth.uid() IS NOT NULL
       AND COALESCE(public.irpf_papel(), '') NOT IN ('administrador','coordenador') THEN
        RAISE EXCEPTION 'Somente coordenador ou administrador atribuem preparador/revisor' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_processos_guarda ON public.irpf_processos;
CREATE TRIGGER trg_processos_guarda BEFORE INSERT OR UPDATE ON public.irpf_processos
    FOR EACH ROW EXECUTE FUNCTION public.irpf_processos_guarda();

CREATE OR REPLACE FUNCTION public.irpf_documentos_guarda()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE v_equipe BOOLEAN := public.irpf_papel() IS NOT NULL;
BEGIN
    -- o arquivo precisa pertencer a ESTE processo: {exercicio}/{contribuinte}/{processo}/documentos/...
    IF NEW.arquivo_path IS NOT NULL
       AND (TG_OP = 'INSERT' OR NEW.arquivo_path IS DISTINCT FROM OLD.arquivo_path)
       AND split_part(NEW.arquivo_path, '/', 3) <> NEW.processo_id::TEXT THEN
        RAISE EXCEPTION 'Arquivo não pertence a este processo' USING ERRCODE = 'IR002';
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF NEW.processo_id <> OLD.processo_id THEN
            RAISE EXCEPTION 'Documento não pode trocar de processo' USING ERRCODE = 'IR002';
        END IF;
        IF NOT v_equipe AND auth.uid() IS NOT NULL THEN
            -- cliente: só envia arquivo; nada mais muda
            IF NEW.descricao <> OLD.descricao OR NEW.obrigatorio <> OLD.obrigatorio
               OR NEW.justificativa_na IS DISTINCT FROM OLD.justificativa_na
               OR NEW.item_modelo_id IS DISTINCT FROM OLD.item_modelo_id
               OR NEW.revisado_por IS DISTINCT FROM OLD.revisado_por THEN
                RAISE EXCEPTION 'Cliente só pode enviar o arquivo do documento' USING ERRCODE = '42501';
            END IF;
            IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'recebido' THEN
                RAISE EXCEPTION 'Cliente não pode alterar a situação do documento (apenas enviar)' USING ERRCODE = '42501';
            END IF;
            NEW.status := 'recebido';
            NEW.enviado_por := auth.uid();
            NEW.enviado_em := now();
            NEW.motivo_rejeicao := NULL;
        ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('aceito','rejeitado','nao_se_aplica') THEN
            NEW.revisado_por := auth.uid();
            NEW.revisado_em := now();
        ELSIF NEW.arquivo_path IS DISTINCT FROM OLD.arquivo_path AND NEW.arquivo_path IS NOT NULL THEN
            NEW.enviado_por := COALESCE(auth.uid(), NEW.enviado_por);
            NEW.enviado_em := now();
        END IF;
    END IF;

    IF NEW.status IN ('recebido','aceito') AND NEW.arquivo_path IS NULL THEN
        RAISE EXCEPTION 'Documento recebido/aceito precisa de arquivo anexado' USING ERRCODE = 'IR002';
    END IF;
    RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_documentos_guarda ON public.irpf_processo_documentos;
CREATE TRIGGER trg_documentos_guarda BEFORE INSERT OR UPDATE ON public.irpf_processo_documentos
    FOR EACH ROW EXECUTE FUNCTION public.irpf_documentos_guarda();

CREATE OR REPLACE FUNCTION public.irpf_revisao_guarda()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
    IF NEW.processo_id <> OLD.processo_id OR NEW.descricao <> OLD.descricao THEN
        RAISE EXCEPTION 'Item de revisão só aceita resultado/observação' USING ERRCODE = 'IR002';
    END IF;
    IF NEW.resultado IS DISTINCT FROM OLD.resultado THEN
        NEW.revisado_por := auth.uid();
        NEW.revisado_em := now();
    END IF;
    RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_revisao_guarda ON public.irpf_revisao_itens;
CREATE TRIGGER trg_revisao_guarda BEFORE UPDATE ON public.irpf_revisao_itens
    FOR EACH ROW EXECUTE FUNCTION public.irpf_revisao_guarda();

-- Cobrança: só a partir da etapa 02; desconto limitado por papel (irpf_config.limites_desconto)
CREATE OR REPLACE FUNCTION public.irpf_cobranca_guarda()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
    v_papel TEXT := public.irpf_papel();
    v_etapa SMALLINT; v_pct NUMERIC; v_lim NUMERIC;
BEGIN
    SELECT etapa_atual INTO v_etapa FROM public.irpf_processos WHERE id = NEW.processo_id;
    IF TG_OP = 'INSERT' AND v_etapa < 2 THEN
        RAISE EXCEPTION 'Cobrança só pode ser criada a partir da etapa 02 (proposta e contratação)' USING ERRCODE = 'IR002';
    END IF;

    IF NEW.desconto > 0 AND (TG_OP = 'INSERT' OR NEW.desconto IS DISTINCT FROM OLD.desconto) AND auth.uid() IS NOT NULL THEN
        IF v_papel <> 'administrador' THEN
            v_pct := CASE WHEN NEW.valor > 0 THEN NEW.desconto / NEW.valor * 100 ELSE 100 END;
            SELECT (c.valor -> v_papel) #>> '{}' INTO v_lim
            FROM public.irpf_config c WHERE c.chave = 'limites_desconto';
            IF v_lim IS NULL OR v_pct > v_lim::NUMERIC THEN
                RAISE EXCEPTION 'Desconto de % por cento acima do limite autorizado para o papel % (limite: %)',
                    round(v_pct, 2), v_papel, COALESCE(v_lim || ' por cento', 'não definido — solicite ao administrador')
                    USING ERRCODE = 'IR002';
            END IF;
        END IF;
        NEW.desconto_autorizado_por := auth.uid();
    END IF;

    IF NEW.status IN ('pago','pago_parcial') AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status) THEN
        NEW.baixa_por := COALESCE(auth.uid(), NEW.baixa_por);
        NEW.pago_em := COALESCE(NEW.pago_em, (now() AT TIME ZONE 'America/Sao_Paulo')::DATE);
        IF NEW.status = 'pago_parcial' AND NEW.valor_pago IS NULL THEN
            RAISE EXCEPTION 'Pagamento parcial exige o valor pago' USING ERRCODE = 'IR002';
        END IF;
    END IF;
    RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_cobranca_guarda ON public.irpf_cobrancas;
CREATE TRIGGER trg_cobranca_guarda BEFORE INSERT OR UPDATE ON public.irpf_cobrancas
    FOR EACH ROW EXECUTE FUNCTION public.irpf_cobranca_guarda();

-- 3. Triagem: complexidade e alertas (Lei 15.270/2025: parametrizados, não são cálculo de imposto)
CREATE OR REPLACE FUNCTION public.irpf_triagem_trg()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
    v_score INT; v_lim JSONB; v_compl TEXT; v_lia JSONB; v_alertas JSONB := '{}'::jsonb; v_val NUMERIC;
BEGIN
    SELECT COALESCE(SUM(p.peso), 0) INTO v_score
    FROM public.irpf_perfis p
    WHERE p.ativo AND (NEW.respostas ->> p.codigo) = 'true';

    SELECT valor INTO v_lim FROM public.irpf_config WHERE chave = 'complexidade_limites';
    v_compl := CASE
        WHEN v_lim IS NULL THEN NULL
        WHEN v_score >= COALESCE((v_lim ->> 'alta')::INT, 2147483647)  THEN 'alta'
        WHEN v_score >= COALESCE((v_lim ->> 'media')::INT, 2147483647) THEN 'media'
        ELSE 'baixa' END;

    SELECT e.limiares_alerta INTO v_lia
    FROM public.irpf_processos pr JOIN public.irpf_exercicios e ON e.id = pr.exercicio_id
    WHERE pr.id = NEW.processo_id;

    -- cada alerta só dispara se o limiar foi definido (valor não nulo); senão fica null = "aguardando definição"
    v_val := NULLIF(v_lia -> 'irpfm_total_anual' ->> 'valor', '')::NUMERIC;
    v_alertas := v_alertas || jsonb_build_object('irpfm_total_anual',
        CASE WHEN v_val IS NULL THEN NULL ELSE COALESCE(NEW.rendimentos_total_ano, 0) > v_val END);
    v_val := NULLIF(v_lia -> 'dividendos_pj_mensal' ->> 'valor', '')::NUMERIC;
    v_alertas := v_alertas || jsonb_build_object('dividendos_pj_mensal',
        CASE WHEN v_val IS NULL THEN NULL ELSE COALESCE(NEW.dividendos_mensal_max_pj, 0) > v_val END);
    v_alertas := v_alertas || jsonb_build_object('faixa_reducao', COALESCE(NEW.enquadra_faixa_reducao, FALSE));

    UPDATE public.irpf_processos SET complexidade = v_compl, alertas = v_alertas WHERE id = NEW.processo_id;
    RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_triagem_calc ON public.irpf_triagem;
CREATE TRIGGER trg_triagem_calc AFTER INSERT OR UPDATE ON public.irpf_triagem
    FOR EACH ROW EXECUTE FUNCTION public.irpf_triagem_trg();

CREATE OR REPLACE FUNCTION public.irpf_triagem_before()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.concluida AND (TG_OP = 'INSERT' OR NOT OLD.concluida) THEN NEW.concluida_em := now(); END IF;
    NEW.atualizado_por := COALESCE(auth.uid(), NEW.atualizado_por);
    RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_triagem_before ON public.irpf_triagem;
CREATE TRIGGER trg_triagem_before BEFORE INSERT OR UPDATE ON public.irpf_triagem
    FOR EACH ROW EXECUTE FUNCTION public.irpf_triagem_before();

-- 4. Geração de checklist e de itens de revisão ------------------------
CREATE OR REPLACE FUNCTION public.irpf_gerar_checklist_int(p_processo UUID)
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE v_resp JSONB; n INT;
BEGIN
    SELECT respostas INTO v_resp FROM public.irpf_triagem WHERE processo_id = p_processo;
    v_resp := COALESCE(v_resp, '{}'::jsonb);
    INSERT INTO public.irpf_processo_documentos (processo_id, item_modelo_id, descricao, obrigatorio, orientacao_cliente)
    SELECT p_processo, m.id, m.descricao, m.obrigatorio, m.orientacao_cliente
    FROM public.irpf_checklist_modelo m
    WHERE m.ativo AND (m.perfil_codigo IS NULL OR (v_resp ->> m.perfil_codigo) = 'true')
    ORDER BY m.ordem
    ON CONFLICT (processo_id, item_modelo_id) WHERE item_modelo_id IS NOT NULL DO NOTHING;
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n;
END; $$;

CREATE OR REPLACE FUNCTION public.irpf_gerar_revisao_int(p_processo UUID)
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE n INT;
BEGIN
    INSERT INTO public.irpf_revisao_itens (processo_id, item_modelo_id, descricao)
    SELECT p_processo, m.id, m.descricao FROM public.irpf_revisao_modelo m WHERE m.ativo ORDER BY m.ordem
    ON CONFLICT (processo_id, item_modelo_id) WHERE item_modelo_id IS NOT NULL DO NOTHING;
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n;
END; $$;

-- Versões públicas (checam acesso de edição)
CREATE OR REPLACE FUNCTION public.irpf_gerar_checklist(p_processo UUID)
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT public.irpf_acesso_processo(p_processo, 'editar') THEN
        RAISE EXCEPTION 'Sem permissão para gerar o checklist' USING ERRCODE = '42501';
    END IF;
    RETURN public.irpf_gerar_checklist_int(p_processo);
END; $$;

-- 5. Mudança de etapa (gates) -----------------------------------------
CREATE OR REPLACE FUNCTION public.irpf_mudar_etapa(
    p_processo UUID, p_para SMALLINT, p_motivo TEXT DEFAULT NULL, p_override BOOLEAN DEFAULT FALSE)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
    p public.irpf_processos%ROWTYPE;
    e public.irpf_etapas%ROWTYPE;
    v_papel TEXT := public.irpf_papel();
    v_pode BOOLEAN;
    v_n INT;
    v_gate TEXT := NULL;       -- gate liberado por exceção
    v_sla INT;
BEGIN
    IF v_papel IS NULL THEN RAISE EXCEPTION 'Sem acesso ao módulo IRPF' USING ERRCODE = '42501'; END IF;

    SELECT * INTO p FROM public.irpf_processos WHERE id = p_processo FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Processo não encontrado' USING ERRCODE = 'IR002'; END IF;
    IF p.situacao <> 'ativo' THEN
        RAISE EXCEPTION 'Processo está "%": retome-o antes de mudar de etapa', p.situacao USING ERRCODE = 'IR001';
    END IF;
    IF p.etapa_atual = 10 THEN RAISE EXCEPTION 'Processo já concluído' USING ERRCODE = 'IR002'; END IF;
    IF p_para IS NULL OR p_para = p.etapa_atual OR p_para NOT BETWEEN 1 AND 10 THEN
        RAISE EXCEPTION 'Etapa de destino inválida' USING ERRCODE = 'IR002';
    END IF;

    SELECT * INTO e FROM public.irpf_etapas WHERE codigo = p.etapa_atual;
    IF v_papel IN ('administrador','coordenador') THEN
        v_pode := TRUE;
    ELSIF v_papel = ANY (e.papeis_avanco) THEN
        v_pode := public.irpf_acesso_processo(p.id, CASE WHEN v_papel = 'revisor' THEN 'revisar' ELSE 'editar' END);
    ELSE
        v_pode := FALSE;
    END IF;
    IF NOT v_pode THEN
        RAISE EXCEPTION 'O papel "%" não pode movimentar este processo a partir da etapa %', v_papel, p.etapa_atual
            USING ERRCODE = '42501';
    END IF;

    IF p_override THEN
        IF v_papel NOT IN ('administrador','coordenador') THEN
            RAISE EXCEPTION 'Somente coordenador ou administrador autorizam exceção' USING ERRCODE = '42501';
        END IF;
        IF length(trim(COALESCE(p_motivo, ''))) = 0 THEN
            RAISE EXCEPTION 'Exceção exige justificativa' USING ERRCODE = 'IR002';
        END IF;
    END IF;

    IF p_para < p.etapa_atual THEN
        -- retorno (retrabalho): sem gates, mas com motivo
        IF length(trim(COALESCE(p_motivo, ''))) = 0 THEN
            RAISE EXCEPTION 'Retorno de etapa exige motivo' USING ERRCODE = 'IR002';
        END IF;
    ELSIF p_para <> p.etapa_atual + 1 THEN
        RAISE EXCEPTION 'Só é possível avançar uma etapa por vez' USING ERRCODE = 'IR001';
    ELSE
        -- GATES (condição para SAIR da etapa atual)
        IF p.etapa_atual = 1 THEN
            IF NOT EXISTS (SELECT 1 FROM public.irpf_triagem t WHERE t.processo_id = p.id AND t.concluida) THEN
                RAISE EXCEPTION 'Triagem (perfil) não preenchida' USING ERRCODE = 'IR001';
            END IF;
            PERFORM public.irpf_gerar_checklist_int(p.id);

        ELSIF p.etapa_atual = 2 THEN
            IF NOT EXISTS (SELECT 1 FROM public.irpf_cobrancas c WHERE c.processo_id = p.id AND (c.valor > 0 OR c.status = 'cortesia')) THEN
                RAISE EXCEPTION 'Honorário não definido' USING ERRCODE = 'IR001';
            END IF;
            IF p.aceite_contratacao_em IS NULL THEN
                RAISE EXCEPTION 'Aceite do cliente (contratação) não registrado' USING ERRCODE = 'IR001';
            END IF;

        ELSIF p.etapa_atual = 3 THEN
            SELECT count(*) INTO v_n FROM public.irpf_processo_documentos d
            WHERE d.processo_id = p.id AND d.obrigatorio AND d.status IN ('pendente','rejeitado');
            IF v_n > 0 THEN
                IF p_override THEN v_gate := 'documentos_obrigatorios_nao_recebidos';
                ELSE RAISE EXCEPTION '% documento(s) obrigatório(s) ainda não recebido(s)', v_n USING ERRCODE = 'IR001'; END IF;
            END IF;

        ELSIF p.etapa_atual = 4 THEN
            SELECT count(*) INTO v_n FROM public.irpf_processo_documentos d
            WHERE d.processo_id = p.id AND d.obrigatorio AND d.status NOT IN ('aceito','nao_se_aplica');
            IF v_n > 0 THEN
                IF p_override THEN v_gate := 'documentos_obrigatorios_pendentes';
                ELSE RAISE EXCEPTION '% documento(s) obrigatório(s) pendente(s) de conferência', v_n USING ERRCODE = 'IR001'; END IF;
            END IF;

        ELSIF p.etapa_atual = 5 THEN
            IF p.modelo IS NULL OR p.resultado IS NULL OR p.valor_resultado IS NULL THEN
                RAISE EXCEPTION 'Resumo da elaboração incompleto (modelo, resultado e valor)' USING ERRCODE = 'IR001';
            END IF;
            IF p.revisor_id IS NULL THEN
                RAISE EXCEPTION 'Revisor não definido' USING ERRCODE = 'IR001';
            END IF;
            PERFORM public.irpf_gerar_revisao_int(p.id);

        ELSIF p.etapa_atual = 6 THEN
            SELECT count(*) INTO v_n FROM public.irpf_revisao_itens r WHERE r.processo_id = p.id;
            IF v_n = 0 THEN RAISE EXCEPTION 'Checklist de revisão não gerado' USING ERRCODE = 'IR001'; END IF;
            IF EXISTS (SELECT 1 FROM public.irpf_revisao_itens r WHERE r.processo_id = p.id AND r.resultado = 'nao_conforme') THEN
                RAISE EXCEPTION 'Há itens não conformes: devolva o processo à etapa 05' USING ERRCODE = 'IR001';
            END IF;
            IF EXISTS (SELECT 1 FROM public.irpf_revisao_itens r WHERE r.processo_id = p.id AND r.resultado = 'pendente') THEN
                RAISE EXCEPTION 'Há itens de revisão ainda não avaliados' USING ERRCODE = 'IR001';
            END IF;

        ELSIF p.etapa_atual = 7 THEN
            IF p.aprovacao_cliente_em IS NULL THEN
                RAISE EXCEPTION 'Aprovação do cliente não registrada' USING ERRCODE = 'IR001';
            END IF;

        ELSIF p.etapa_atual = 8 THEN
            -- Transmissão NUNCA depende de situação financeira (evita expor o cliente a multa por atraso)
            IF p.aprovacao_cliente_em IS NULL THEN
                RAISE EXCEPTION 'Aprovação do cliente não registrada' USING ERRCODE = 'IR001';
            END IF;
            IF p.numero_recibo IS NULL OR length(trim(p.numero_recibo)) = 0 OR p.transmitido_em IS NULL THEN
                RAISE EXCEPTION 'Informe o nº do recibo e a data/hora da transmissão' USING ERRCODE = 'IR001';
            END IF;
            IF NOT EXISTS (SELECT 1 FROM public.irpf_entregaveis x WHERE x.processo_id = p.id AND x.tipo = 'declaracao' AND x.removido_em IS NULL)
               OR NOT EXISTS (SELECT 1 FROM public.irpf_entregaveis x WHERE x.processo_id = p.id AND x.tipo = 'recibo' AND x.removido_em IS NULL) THEN
                RAISE EXCEPTION 'Anexe os PDFs da declaração e do recibo' USING ERRCODE = 'IR001';
            END IF;

        ELSIF p.etapa_atual = 9 THEN
            -- Recibo anexado é inegociável (sem exceção)
            IF NOT EXISTS (SELECT 1 FROM public.irpf_entregaveis x WHERE x.processo_id = p.id AND x.tipo = 'recibo' AND x.removido_em IS NULL)
               OR p.numero_recibo IS NULL THEN
                RAISE EXCEPTION 'Não é possível concluir sem o recibo anexado' USING ERRCODE = 'IR001';
            END IF;
            IF NOT EXISTS (SELECT 1 FROM public.irpf_entregaveis x WHERE x.processo_id = p.id AND x.tipo = 'declaracao' AND x.removido_em IS NULL AND x.publicado_em IS NOT NULL)
               OR NOT EXISTS (SELECT 1 FROM public.irpf_entregaveis x WHERE x.processo_id = p.id AND x.tipo = 'recibo' AND x.removido_em IS NULL AND x.publicado_em IS NOT NULL) THEN
                RAISE EXCEPTION 'Publique a declaração e o recibo ao cliente' USING ERRCODE = 'IR001';
            END IF;
            IF p.resultado = 'pagar' AND COALESCE(p.debito_automatico, FALSE) = FALSE
               AND NOT EXISTS (SELECT 1 FROM public.irpf_entregaveis x WHERE x.processo_id = p.id AND x.tipo = 'darf' AND x.removido_em IS NULL AND x.publicado_em IS NOT NULL) THEN
                RAISE EXCEPTION 'Resultado a pagar: publique o DARF/cotas ou marque débito automático' USING ERRCODE = 'IR001';
            END IF;
            IF p.cliente_notificado_em IS NULL THEN
                RAISE EXCEPTION 'Cliente ainda não notificado da entrega' USING ERRCODE = 'IR001';
            END IF;
            -- Conclusão: financeiro quitado OU exceção do coordenador
            IF NOT EXISTS (SELECT 1 FROM public.irpf_cobrancas c WHERE c.processo_id = p.id)
               OR EXISTS (SELECT 1 FROM public.irpf_cobrancas c WHERE c.processo_id = p.id AND c.status NOT IN ('pago','cortesia')) THEN
                IF p_override THEN v_gate := 'financeiro_nao_quitado';
                ELSE RAISE EXCEPTION 'Financeiro não quitado (exceção do coordenador necessária)' USING ERRCODE = 'IR001'; END IF;
            END IF;
        END IF;
    END IF;

    -- Aplica (único caminho autorizado a alterar etapa)
    SELECT sla_horas INTO v_sla FROM public.irpf_etapas WHERE codigo = p_para;
    PERFORM set_config('irpf.via_rpc', '1', TRUE);
    UPDATE public.irpf_processos SET
        etapa_atual = p_para,
        etapa_entrada_em = now(),
        sla_vence_em = CASE WHEN v_sla IS NULL THEN NULL ELSE now() + make_interval(hours => v_sla) END,
        sla_pausado_em = NULL,
        concluido_em = CASE WHEN p_para = 10 THEN now() ELSE NULL END
    WHERE id = p.id;
    PERFORM set_config('irpf.via_rpc', '', TRUE);

    INSERT INTO public.irpf_historico_etapas (processo_id, etapa_de, etapa_para, motivo, override, override_gate, sla_horas, usuario_id)
    VALUES (p.id, p.etapa_atual, p_para, p_motivo, v_gate IS NOT NULL, v_gate, v_sla, auth.uid());

    IF v_gate IS NOT NULL THEN
        PERFORM public.irpf_registrar_evento('override_gate', p.id,
            jsonb_build_object('gate', v_gate, 'de', p.etapa_atual, 'para', p_para, 'motivo', p_motivo));
    END IF;
END; $$;

-- Situações laterais (pausa SLA, dispensa, cancelamento) — motivo obrigatório
CREATE OR REPLACE FUNCTION public.irpf_mudar_situacao(p_processo UUID, p_situacao TEXT, p_motivo TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
    p public.irpf_processos%ROWTYPE;
    v_papel TEXT := public.irpf_papel();
BEGIN
    IF v_papel IS NULL THEN RAISE EXCEPTION 'Sem acesso ao módulo IRPF' USING ERRCODE = '42501'; END IF;
    IF p_situacao NOT IN ('ativo','pendente_cliente','dispensado','cancelado') THEN
        RAISE EXCEPTION 'Situação inválida' USING ERRCODE = 'IR002';
    END IF;
    SELECT * INTO p FROM public.irpf_processos WHERE id = p_processo FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Processo não encontrado' USING ERRCODE = 'IR002'; END IF;
    IF NOT (public.irpf_acesso_processo(p.id, 'editar') OR v_papel IN ('administrador','coordenador')) THEN
        RAISE EXCEPTION 'Sem permissão' USING ERRCODE = '42501';
    END IF;
    IF p.etapa_atual = 10 THEN RAISE EXCEPTION 'Processo concluído' USING ERRCODE = 'IR002'; END IF;
    IF p_situacao <> 'ativo' AND length(trim(COALESCE(p_motivo, ''))) = 0 THEN
        RAISE EXCEPTION 'Informe o motivo' USING ERRCODE = 'IR002';
    END IF;
    -- dispensado/cancelado só reabrem por coordenador/administrador
    IF p.situacao IN ('dispensado','cancelado') AND p_situacao <> p.situacao
       AND v_papel NOT IN ('administrador','coordenador') THEN
        RAISE EXCEPTION 'Somente coordenador/administrador reabrem processo dispensado ou cancelado' USING ERRCODE = '42501';
    END IF;

    PERFORM set_config('irpf.via_rpc', '1', TRUE);
    UPDATE public.irpf_processos SET
        situacao = p_situacao,
        situacao_motivo = CASE WHEN p_situacao = 'ativo' THEN NULL ELSE p_motivo END,
        -- pendente com o cliente PAUSA o SLA; ao retomar, empurra o vencimento pelo tempo parado
        sla_pausado_em = CASE WHEN p_situacao = 'pendente_cliente' THEN COALESCE(sla_pausado_em, now()) ELSE NULL END,
        sla_vence_em = CASE
            WHEN p.situacao = 'pendente_cliente' AND p_situacao <> 'pendente_cliente' AND sla_vence_em IS NOT NULL AND sla_pausado_em IS NOT NULL
                THEN sla_vence_em + (now() - sla_pausado_em)
            ELSE sla_vence_em END
    WHERE id = p.id;
    PERFORM set_config('irpf.via_rpc', '', TRUE);

    INSERT INTO public.irpf_historico_etapas (processo_id, etapa_de, etapa_para, motivo, usuario_id)
    VALUES (p.id, p.etapa_atual, p.etapa_atual, 'Situação: ' || p.situacao || ' → ' || p_situacao || COALESCE(' — ' || p_motivo, ''), auth.uid());
END; $$;

-- Aceite da prévia (etapa 07): pelo cliente (canal 'portal') ou registrado pela equipe em nome dele
CREATE OR REPLACE FUNCTION public.irpf_aprovar_previa(p_processo UUID, p_canal TEXT DEFAULT 'portal')
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
    p public.irpf_processos%ROWTYPE;
    v_cliente BOOLEAN := public.irpf_cliente_do_processo(p_processo);
BEGIN
    SELECT * INTO p FROM public.irpf_processos WHERE id = p_processo FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Processo não encontrado' USING ERRCODE = 'IR002'; END IF;
    IF NOT (v_cliente OR public.irpf_acesso_processo(p.id, 'editar')) THEN
        RAISE EXCEPTION 'Sem permissão' USING ERRCODE = '42501';
    END IF;
    IF v_cliente THEN p_canal := 'portal'; END IF;
    IF p_canal IS NULL OR length(trim(p_canal)) = 0 THEN
        RAISE EXCEPTION 'Informe o canal do aceite' USING ERRCODE = 'IR002';
    END IF;
    IF p.etapa_atual <> 7 OR p.situacao <> 'ativo' THEN
        RAISE EXCEPTION 'A prévia só pode ser aprovada na etapa 07 (aprovação do cliente)' USING ERRCODE = 'IR001';
    END IF;

    PERFORM set_config('irpf.via_rpc', '1', TRUE);
    UPDATE public.irpf_processos SET
        aprovacao_cliente_em = now(), aprovacao_cliente_por = auth.uid(), aprovacao_cliente_canal = p_canal
    WHERE id = p.id;
    PERFORM set_config('irpf.via_rpc', '', TRUE);

    PERFORM public.irpf_registrar_evento('aprovacao_cliente', p.id,
        jsonb_build_object('canal', p_canal, 'pelo_cliente', v_cliente));
END; $$;

-- 6. Grants das RPCs ---------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.irpf_registrar_evento(TEXT, UUID, JSONB, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.irpf_gerar_checklist_int(UUID), public.irpf_gerar_revisao_int(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.irpf_audit_trg(), public.irpf_processos_guarda(), public.irpf_documentos_guarda(),
    public.irpf_revisao_guarda(), public.irpf_cobranca_guarda(), public.irpf_triagem_trg() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.irpf_gerar_checklist(UUID), public.irpf_mudar_etapa(UUID, SMALLINT, TEXT, BOOLEAN),
    public.irpf_mudar_situacao(UUID, TEXT, TEXT), public.irpf_aprovar_previa(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.irpf_gerar_checklist(UUID), public.irpf_mudar_etapa(UUID, SMALLINT, TEXT, BOOLEAN),
    public.irpf_mudar_situacao(UUID, TEXT, TEXT), public.irpf_aprovar_previa(UUID, TEXT) TO authenticated;
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION public.irpf_registrar_evento(TEXT, UUID, JSONB, UUID) TO service_role;
    END IF;
END $$;
