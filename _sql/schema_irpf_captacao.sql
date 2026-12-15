-- =====================================================================
-- IRPF — Captação por campanha de e-mail (etapa 01 → 02).
-- A equipe cria uma campanha, monta a lista de destinatários e envia o e-mail.
-- Cada destinatário recebe um link com token próprio para a página pública
-- (Projeto IR/captacao.html): "tenho interesse" abre o formulário mínimo;
-- ao salvar, o contribuinte e o processo são criados já na etapa 02 (proposta).
--
-- Segurança: as tabelas só são acessíveis à equipe (administrador, coordenador,
-- atendimento). O público (anon) NÃO lê nem grava tabela: só chama as 3 funções
-- abaixo, que exigem o token e devolvem apenas o necessário. Idempotente.
-- Rode DEPOIS de schema_irpf.sql, schema_irpf_fluxo.sql e schema_irpf_ajuste_bloqueio.sql.
-- =====================================================================

-- 1. Tabelas -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.irpf_campanhas (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    exercicio_id  UUID NOT NULL REFERENCES public.irpf_exercicios(id) ON DELETE RESTRICT,
    nome          TEXT NOT NULL CHECK (length(trim(nome)) > 0),
    assunto       TEXT NOT NULL CHECK (length(trim(assunto)) > 0),
    mensagem      TEXT NOT NULL CHECK (length(trim(mensagem)) > 0),   -- placeholders: {{nome}}
    status        TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho','ativa','encerrada')),
    criado_por    UUID,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.irpf_campanha_destinatarios (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    campanha_id         UUID NOT NULL REFERENCES public.irpf_campanhas(id) ON DELETE CASCADE,
    contribuinte_id     UUID REFERENCES public.irpf_contribuintes(id) ON DELETE SET NULL,
    nome                TEXT NOT NULL CHECK (length(trim(nome)) > 0),
    email               TEXT NOT NULL CHECK (position('@' in email) > 1),
    token               TEXT NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text, '-', ''),
    status_envio        TEXT NOT NULL DEFAULT 'pendente' CHECK (status_envio IN ('pendente','enviado','falhou')),
    enviado_em          TIMESTAMPTZ,
    erro                TEXT,
    resposta            TEXT NOT NULL DEFAULT 'pendente' CHECK (resposta IN ('pendente','interessado','sem_interesse')),
    respondido_em       TIMESTAMPTZ,
    consentimento_em    TIMESTAMPTZ,
    consentimento_versao TEXT,
    processo_id         UUID REFERENCES public.irpf_processos(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS irpf_camp_dest_email_uk ON public.irpf_campanha_destinatarios (campanha_id, lower(email));
CREATE INDEX IF NOT EXISTS irpf_camp_dest_campanha_ix ON public.irpf_campanha_destinatarios (campanha_id);

DO $$
BEGIN
    DROP TRIGGER IF EXISTS trg_updated_at ON public.irpf_campanhas;
    CREATE TRIGGER trg_updated_at BEFORE UPDATE ON public.irpf_campanhas FOR EACH ROW EXECUTE FUNCTION public.irpf_set_updated_at();
    DROP TRIGGER IF EXISTS trg_audit ON public.irpf_campanhas;
    CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.irpf_campanhas FOR EACH ROW EXECUTE FUNCTION public.irpf_audit_trg();
    DROP TRIGGER IF EXISTS trg_audit ON public.irpf_campanha_destinatarios;
    CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.irpf_campanha_destinatarios
        FOR EACH ROW EXECUTE FUNCTION public.irpf_audit_trg('email', 'token');
END $$;

-- 2. RLS: somente a equipe de captação ----------------------------------
ALTER TABLE public.irpf_campanhas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.irpf_campanha_destinatarios ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "portal_cliente: somente equipe" ON public.irpf_campanhas;
DROP POLICY IF EXISTS "portal_cliente: somente equipe" ON public.irpf_campanha_destinatarios;

DROP POLICY IF EXISTS irpf_camp_all ON public.irpf_campanhas;
CREATE POLICY irpf_camp_all ON public.irpf_campanhas FOR ALL TO authenticated
    USING (public.irpf_papel() IN ('administrador','coordenador','atendimento'))
    WITH CHECK (public.irpf_papel() IN ('administrador','coordenador','atendimento'));
DROP POLICY IF EXISTS irpf_camp_dest_all ON public.irpf_campanha_destinatarios;
CREATE POLICY irpf_camp_dest_all ON public.irpf_campanha_destinatarios FOR ALL TO authenticated
    USING (public.irpf_papel() IN ('administrador','coordenador','atendimento'))
    WITH CHECK (public.irpf_papel() IN ('administrador','coordenador','atendimento'));

-- O público (anon) não tem nenhum acesso direto às tabelas (o Supabase concede por padrão).
REVOKE ALL ON public.irpf_campanhas, public.irpf_campanha_destinatarios FROM anon;

-- A equipe de captação pode excluir campanhas e destinatários (a RLS limita aos 3 papéis).
-- (schema_irpf.sql revoga DELETE das irpf_* para 'authenticated'; aqui reabrimos só estas duas.)
GRANT DELETE ON public.irpf_campanhas, public.irpf_campanha_destinatarios TO authenticated;

-- 3. Funções públicas (token) --------------------------------------------
-- Dados mínimos para montar a página pública. Só para campanha ativa e e-mail já enviado.
CREATE OR REPLACE FUNCTION public.irpf_captacao_obter(p_token TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE d RECORD; v_perfis JSONB; v_ex INT;
BEGIN
    SELECT x.nome, x.email, x.resposta, x.processo_id, c.nome AS campanha, c.exercicio_id
      INTO d
      FROM public.irpf_campanha_destinatarios x JOIN public.irpf_campanhas c ON c.id = x.campanha_id
     WHERE x.token = p_token AND c.status = 'ativa' AND x.status_envio = 'enviado';
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT exercicio INTO v_ex FROM public.irpf_exercicios WHERE id = d.exercicio_id;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('codigo', codigo, 'nome', nome) ORDER BY nome), '[]'::jsonb)
      INTO v_perfis FROM public.irpf_perfis WHERE ativo;
    RETURN jsonb_build_object('nome', d.nome, 'email', d.email, 'resposta', d.resposta,
                              'cadastrado', d.processo_id IS NOT NULL, 'campanha', d.campanha,
                              'exercicio', v_ex, 'perfis', v_perfis,
                              'outorgado', (SELECT valor FROM public.irpf_config WHERE chave = 'procuracao_outorgado'),
                              'termo_versao', COALESCE((SELECT valor #>> '{}' FROM public.irpf_config WHERE chave = 'termo_lgpd_versao'), ''));
END; $$;

-- "Não tenho interesse" (também serve de descadastro: o destinatário não recebe novo envio da campanha).
CREATE OR REPLACE FUNCTION public.irpf_captacao_recusar(p_token TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE n INT;
BEGIN
    UPDATE public.irpf_campanha_destinatarios x SET resposta = 'sem_interesse', respondido_em = now()
     FROM public.irpf_campanhas c
     WHERE x.token = p_token AND c.id = x.campanha_id AND c.status = 'ativa'
       AND x.status_envio = 'enviado' AND x.resposta = 'pendente';
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n = 1;
END; $$;

-- Confirma o interesse: cria/reaproveita o contribuinte, abre o processo, grava a triagem e leva à etapa 02.
CREATE OR REPLACE FUNCTION public.irpf_captacao_confirmar(p_token TEXT, p_dados JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
    d RECORD; v_cpf TEXT; v_nome TEXT; v_email TEXT; v_whats TEXT; v_nasc DATE;
    v_contrib UUID; v_proc UUID; v_resp JSONB := '{}'::jsonb; v_cod TEXT; v_sla INT; v_novo BOOLEAN := FALSE;
BEGIN
    SELECT x.id, x.resposta, x.processo_id, c.id AS campanha_id, c.nome AS campanha, c.exercicio_id
      INTO d
      FROM public.irpf_campanha_destinatarios x JOIN public.irpf_campanhas c ON c.id = x.campanha_id
     WHERE x.token = p_token AND c.status = 'ativa' AND x.status_envio = 'enviado'
       FOR UPDATE OF x;
    IF NOT FOUND THEN RAISE EXCEPTION 'Link inválido ou campanha encerrada' USING ERRCODE = 'IR002'; END IF;
    IF d.processo_id IS NOT NULL THEN RETURN jsonb_build_object('ok', TRUE, 'ja_cadastrado', TRUE); END IF;
    IF d.resposta = 'sem_interesse' THEN RAISE EXCEPTION 'Este convite foi recusado anteriormente' USING ERRCODE = 'IR002'; END IF;

    IF COALESCE((p_dados ->> 'consentimento')::BOOLEAN, FALSE) IS NOT TRUE THEN
        RAISE EXCEPTION 'É preciso autorizar o uso dos dados para continuar' USING ERRCODE = 'IR002';
    END IF;
    v_nome  := trim(COALESCE(p_dados ->> 'nome', ''));
    v_cpf   := regexp_replace(COALESCE(p_dados ->> 'cpf', ''), '\D', '', 'g');
    v_email := lower(trim(COALESCE(p_dados ->> 'email', '')));
    v_whats := NULLIF(regexp_replace(COALESCE(p_dados ->> 'whatsapp', ''), '\D', '', 'g'), '');
    IF length(v_nome) < 3 OR length(v_nome) > 200 THEN RAISE EXCEPTION 'Informe o nome completo' USING ERRCODE = 'IR002'; END IF;
    IF NOT public.irpf_cpf_valido(v_cpf) THEN RAISE EXCEPTION 'CPF inválido' USING ERRCODE = 'IR002'; END IF;
    IF position('@' in v_email) < 2 OR length(v_email) > 200 THEN RAISE EXCEPTION 'E-mail inválido' USING ERRCODE = 'IR002'; END IF;
    IF v_whats IS NOT NULL AND length(v_whats) NOT BETWEEN 10 AND 13 THEN RAISE EXCEPTION 'WhatsApp inválido' USING ERRCODE = 'IR002'; END IF;
    BEGIN v_nasc := NULLIF(p_dados ->> 'data_nascimento', '')::DATE;
    EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Data de nascimento inválida' USING ERRCODE = 'IR002'; END;
    IF v_nasc IS NULL OR v_nasc > current_date OR v_nasc < DATE '1900-01-01' THEN
        RAISE EXCEPTION 'Data de nascimento inválida' USING ERRCODE = 'IR002';
    END IF;

    -- só perfis cadastrados e ativos entram na triagem
    IF jsonb_typeof(p_dados -> 'perfis') = 'array' THEN
        FOR v_cod IN SELECT jsonb_array_elements_text(p_dados -> 'perfis') LOOP
            IF EXISTS (SELECT 1 FROM public.irpf_perfis WHERE codigo = v_cod AND ativo) THEN
                v_resp := v_resp || jsonb_build_object(v_cod, TRUE);
            END IF;
        END LOOP;
    END IF;

    -- contribuinte: reaproveita pelo CPF sem sobrescrever dados já existentes
    SELECT id INTO v_contrib FROM public.irpf_contribuintes WHERE cpf = v_cpf;
    IF v_contrib IS NULL THEN
        INSERT INTO public.irpf_contribuintes (nome, cpf, data_nascimento, email, whatsapp)
        VALUES (v_nome, v_cpf, v_nasc, v_email, v_whats) RETURNING id INTO v_contrib;
    END IF;

    -- processo original do exercício: reaproveita se já existir
    SELECT id INTO v_proc FROM public.irpf_processos
     WHERE contribuinte_id = v_contrib AND exercicio_id = d.exercicio_id
       AND tipo_declaracao = 'ajuste_original' AND situacao <> 'cancelado' LIMIT 1;
    IF v_proc IS NULL THEN
        v_novo := TRUE;
        INSERT INTO public.irpf_processos (contribuinte_id, exercicio_id, tipo_declaracao)
        VALUES (v_contrib, d.exercicio_id, 'ajuste_original') RETURNING id INTO v_proc;
        INSERT INTO public.irpf_triagem (processo_id, respostas, concluida, concluida_em)
        VALUES (v_proc, v_resp, TRUE, now());
        PERFORM public.irpf_gerar_checklist_int(v_proc);
        -- 01 → 02 (proposta e contratação): único caminho autorizado para mudar etapa
        SELECT sla_horas INTO v_sla FROM public.irpf_etapas WHERE codigo = 2;
        PERFORM set_config('irpf.via_rpc', '1', TRUE);
        UPDATE public.irpf_processos SET etapa_atual = 2, etapa_entrada_em = now(),
               sla_vence_em = CASE WHEN v_sla IS NULL THEN NULL ELSE now() + make_interval(hours => v_sla) END
         WHERE id = v_proc;
        PERFORM set_config('irpf.via_rpc', '', TRUE);
        INSERT INTO public.irpf_historico_etapas (processo_id, etapa_de, etapa_para, motivo, sla_horas, usuario_id)
        VALUES (v_proc, 1, 2, 'Captação online: interesse confirmado pelo cliente (campanha ' || d.campanha || ')', v_sla, NULL);
    END IF;

    UPDATE public.irpf_campanha_destinatarios
       SET resposta = 'interessado', respondido_em = now(), consentimento_em = now(),
           consentimento_versao = (SELECT valor #>> '{}' FROM public.irpf_config WHERE chave = 'termo_lgpd_versao'),
           contribuinte_id = v_contrib, processo_id = v_proc
     WHERE id = d.id;
    PERFORM public.irpf_registrar_evento('captacao_confirmada', v_proc,
        jsonb_build_object('campanha_id', d.campanha_id, 'processo_novo', v_novo));
    RETURN jsonb_build_object('ok', TRUE, 'ja_cadastrado', FALSE);
END; $$;

REVOKE EXECUTE ON FUNCTION public.irpf_captacao_obter(TEXT), public.irpf_captacao_recusar(TEXT),
    public.irpf_captacao_confirmar(TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.irpf_captacao_obter(TEXT), public.irpf_captacao_recusar(TEXT),
    public.irpf_captacao_confirmar(TEXT, JSONB) TO anon, authenticated;

-- Dados da SCONT que o cliente informa ao outorgar a procuração no e-CAC (exibidos na página do passo a passo).
-- Preenchido em Financeiro → Parâmetros. Vazio = a página manda o cliente aguardar a orientação da equipe.
INSERT INTO public.irpf_config (chave, valor, descricao, aguardando_definicao)
VALUES ('procuracao_outorgado', NULL, 'Nome e CPF/CNPJ da SCONT para a procuração eletrônica no e-CAC: {"nome": "...", "documento": "..."}', TRUE)
ON CONFLICT (chave) DO NOTHING;
