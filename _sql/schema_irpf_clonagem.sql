-- =====================================================================
-- IRPF — renovação de clientes: clonar processos de um exercício para outro.
-- Para cada processo "ajuste_original" do exercício de origem escolhido, cria um processo NOVO
-- no exercício de destino, na etapa 01, ativo, preservando:
--   • contribuinte (cadastro, dependentes e dados bancários já pertencem ao contribuinte);
--   • preparador e revisor (se ainda forem membros ativos da equipe);
--   • prioridade e as respostas da triagem (como ponto de partida, NÃO concluída: o perfil
--     do ano-calendário novo precisa ser confirmado com o cliente).
-- NÃO copia: documentos, cobranças/honorário, resultado, aceite, aprovação, recibo, arquivos.
-- Pula (e informa o motivo): processo cancelado/dispensado na origem, contribuinte inativo e
-- contribuinte que já tem processo original ativo no destino. Quem executa: administrador,
-- coordenador ou atendimento. Rode depois de schema_irpf_fluxo.sql. Idempotente.
-- =====================================================================
ALTER TABLE public.irpf_processos
    ADD COLUMN IF NOT EXISTS clonado_de_id UUID REFERENCES public.irpf_processos(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS irpf_processos_clonado_ix ON public.irpf_processos (clonado_de_id) WHERE clonado_de_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.irpf_clonar_exercicio(p_origem UUID, p_destino UUID, p_processos UUID[] DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
    v_papel TEXT := public.irpf_papel();
    v_dest public.irpf_exercicios%ROWTYPE;
    r RECORD; v_novo UUID; v_prep UUID; v_rev UUID; v_motivo TEXT;
    v_criados INT := 0; v_ign JSONB := '[]'::jsonb;
BEGIN
    IF v_papel IS NULL OR v_papel NOT IN ('administrador','coordenador','atendimento') THEN
        RAISE EXCEPTION 'Sem permissão para clonar processos de um exercício' USING ERRCODE = '42501';
    END IF;
    IF p_origem IS NULL OR p_destino IS NULL OR p_origem = p_destino THEN
        RAISE EXCEPTION 'Escolha dois exercícios diferentes (origem e destino)' USING ERRCODE = 'IR002';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.irpf_exercicios WHERE id = p_origem) THEN
        RAISE EXCEPTION 'Exercício de origem não encontrado' USING ERRCODE = 'IR002';
    END IF;
    SELECT * INTO v_dest FROM public.irpf_exercicios WHERE id = p_destino;
    IF NOT FOUND THEN RAISE EXCEPTION 'Exercício de destino não encontrado' USING ERRCODE = 'IR002'; END IF;
    IF v_dest.status = 'encerrado' THEN
        RAISE EXCEPTION 'O exercício de destino está encerrado' USING ERRCODE = 'IR002';
    END IF;

    FOR r IN
        SELECT pr.id, pr.contribuinte_id, pr.situacao, pr.preparador_id, pr.revisor_id, pr.prioridade,
               c.nome, c.ativo AS contribuinte_ativo
          FROM public.irpf_processos pr JOIN public.irpf_contribuintes c ON c.id = pr.contribuinte_id
         WHERE pr.exercicio_id = p_origem AND pr.tipo_declaracao = 'ajuste_original'
           AND (p_processos IS NULL OR pr.id = ANY (p_processos))
         ORDER BY c.nome
    LOOP
        v_motivo := CASE
            WHEN r.situacao = 'cancelado' THEN 'Processo cancelado no exercício de origem'
            WHEN r.situacao = 'dispensado' THEN 'Processo dispensado no exercício de origem'
            WHEN NOT r.contribuinte_ativo THEN 'Contribuinte inativo'
            WHEN EXISTS (SELECT 1 FROM public.irpf_processos x WHERE x.contribuinte_id = r.contribuinte_id
                          AND x.exercicio_id = p_destino AND x.tipo_declaracao = 'ajuste_original' AND x.situacao <> 'cancelado')
                THEN 'Já tem processo original neste exercício'
            ELSE NULL END;
        IF v_motivo IS NOT NULL THEN
            v_ign := v_ign || jsonb_build_array(jsonb_build_object('processo_id', r.id, 'contribuinte_id', r.contribuinte_id, 'nome', r.nome, 'motivo', v_motivo));
            CONTINUE;
        END IF;

        v_prep := CASE WHEN r.preparador_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.irpf_membros m WHERE m.user_id = r.preparador_id AND m.ativo) THEN r.preparador_id END;
        v_rev  := CASE WHEN r.revisor_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.irpf_membros m WHERE m.user_id = r.revisor_id AND m.ativo) THEN r.revisor_id END;

        INSERT INTO public.irpf_processos (contribuinte_id, exercicio_id, tipo_declaracao, preparador_id, revisor_id, prioridade, clonado_de_id)
        VALUES (r.contribuinte_id, p_destino, 'ajuste_original', v_prep, v_rev, r.prioridade, r.id)
        RETURNING id INTO v_novo;
        INSERT INTO public.irpf_triagem (processo_id, respostas, concluida)
        SELECT v_novo, t.respostas, FALSE FROM public.irpf_triagem t WHERE t.processo_id = r.id;
        v_criados := v_criados + 1;
    END LOOP;

    PERFORM public.irpf_registrar_evento('exercicio_clonado', NULL,
        jsonb_build_object('origem', p_origem, 'destino', p_destino, 'criados', v_criados, 'ignorados', jsonb_array_length(v_ign)));
    RETURN jsonb_build_object('ok', TRUE, 'criados', v_criados, 'ignorados', v_ign);
END; $$;

REVOKE EXECUTE ON FUNCTION public.irpf_clonar_exercicio(UUID, UUID, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.irpf_clonar_exercicio(UUID, UUID, UUID[]) TO authenticated;
