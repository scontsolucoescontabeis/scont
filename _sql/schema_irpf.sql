-- =====================================================================
-- IRPF — Parte 1: tabelas, funções de acesso e RLS.
-- Idempotente. Depende de: public.usuarios, public.is_admin(),
-- public.solicitacoes_acesso, public.ferramentas, public.usuario_ferramentas,
-- public.rh_empresas (codigo_empresa único).
-- Ordem de execução:
--   1) add_ferramenta_irpf.sql
--   2) schema_irpf.sql            (este)
--   3) schema_irpf_fluxo.sql      (gates, triggers, auditoria, RPCs)
--   4) schema_irpf_seed.sql
--   5) schema_irpf_storage.sql
--   6) schema_irpf_ajuste_bloqueio.sql (só se schema_portal_cliente_bloqueio.sql já foi aplicado)
--
-- Nenhum valor legal (prazo, limite, alíquota) está fixo aqui: tudo vive em
-- irpf_exercicios / irpf_config / irpf_honorarios_tabela e é editável.
-- =====================================================================

-- 0. Utilidades -------------------------------------------------------
CREATE OR REPLACE FUNCTION public.irpf_set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END; $$;

-- Validação de CPF (dígitos verificadores). Aceita só 11 dígitos.
CREATE OR REPLACE FUNCTION public.irpf_cpf_valido(p_cpf TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE s INT; d1 INT; d2 INT; i INT;
BEGIN
    IF p_cpf IS NULL OR p_cpf !~ '^[0-9]{11}$' THEN RETURN FALSE; END IF;
    IF p_cpf ~ '^(.)\1{10}$' THEN RETURN FALSE; END IF;
    s := 0; FOR i IN 1..9 LOOP s := s + substr(p_cpf, i, 1)::INT * (11 - i); END LOOP;
    d1 := 11 - (s % 11); IF d1 >= 10 THEN d1 := 0; END IF;
    s := 0; FOR i IN 1..10 LOOP s := s + substr(p_cpf, i, 1)::INT * (12 - i); END LOOP;
    d2 := 11 - (s % 11); IF d2 >= 10 THEN d2 := 0; END IF;
    RETURN d1 = substr(p_cpf, 10, 1)::INT AND d2 = substr(p_cpf, 11, 1)::INT;
END; $$;

CREATE OR REPLACE FUNCTION public.irpf_mascarar_cpf(p_cpf TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN p_cpf ~ '^[0-9]{11}$'
                THEN '***.' || substr(p_cpf,4,3) || '.' || substr(p_cpf,7,3) || '-**'
                ELSE NULL END;
$$;

-- 1. Exercícios, etapas e configuração --------------------------------
CREATE TABLE IF NOT EXISTS public.irpf_exercicios (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    exercicio                   INT  NOT NULL UNIQUE,
    ano_calendario              INT  NOT NULL,
    entrega_inicio              DATE,
    entrega_fim                 DATE,
    lotes_restituicao           JSONB NOT NULL DEFAULT '[]'::jsonb,   -- [{lote, data}]
    cotas_vencimentos           JSONB NOT NULL DEFAULT '[]'::jsonb,   -- [{cota, data}]
    limites_obrigatoriedade     JSONB NOT NULL DEFAULT '{}'::jsonb,
    limiares_alerta             JSONB NOT NULL DEFAULT '{}'::jsonb,
    referencia_normativa        TEXT,                                  -- ex.: nº da IN RFB
    aguardando_in_rfb           BOOLEAN NOT NULL DEFAULT TRUE,
    status                      TEXT NOT NULL DEFAULT 'planejado'
                                    CHECK (status IN ('planejado','aberto','encerrado')),
    bloquear_download_sem_pagamento BOOLEAN NOT NULL DEFAULT FALSE,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT irpf_exercicios_ano_ck CHECK (ano_calendario = exercicio - 1)
);

CREATE TABLE IF NOT EXISTS public.irpf_etapas (
    codigo              SMALLINT PRIMARY KEY CHECK (codigo BETWEEN 1 AND 10),
    nome                TEXT NOT NULL,
    responsavel_padrao  TEXT NOT NULL,
    papeis_avanco       TEXT[] NOT NULL DEFAULT '{}',   -- papéis que podem avançar FROM esta etapa (admin/coordenador sempre podem)
    sla_horas           INT CHECK (sla_horas IS NULL OR sla_horas > 0)
);

CREATE TABLE IF NOT EXISTS public.irpf_config (
    chave           TEXT PRIMARY KEY,
    valor           JSONB,
    descricao       TEXT,
    aguardando_definicao BOOLEAN NOT NULL DEFAULT FALSE,
    atualizado_por  UUID,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Papéis dentro do módulo -----------------------------------------
CREATE TABLE IF NOT EXISTS public.irpf_membros (
    user_id     UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    papel       TEXT NOT NULL CHECK (papel IN
                    ('administrador','coordenador','preparador','revisor','atendimento','financeiro')),
    ativo       BOOLEAN NOT NULL DEFAULT TRUE,
    criado_por  UUID,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Contribuintes ----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.irpf_contribuintes (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nome                TEXT NOT NULL CHECK (length(trim(nome)) > 0),
    cpf                 TEXT NOT NULL UNIQUE CHECK (public.irpf_cpf_valido(cpf)),  -- só dígitos
    data_nascimento     DATE,
    email               TEXT,
    whatsapp            TEXT,
    codigo_empresa      TEXT REFERENCES public.rh_empresas(codigo_empresa) ON DELETE RESTRICT,
    user_id             UUID REFERENCES auth.users(id) ON DELETE SET NULL,   -- login do cliente (Portal Cliente)
    -- Procuração eletrônica e-CAC: só status e validade. NUNCA senha gov.br.
    procuracao_status   TEXT NOT NULL DEFAULT 'nao_possui'
                            CHECK (procuracao_status IN ('nao_possui','solicitada','ativa','vencida','revogada')),
    procuracao_validade DATE,
    observacoes         TEXT,
    ativo               BOOLEAN NOT NULL DEFAULT TRUE,
    criado_por          UUID,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS irpf_contribuintes_user_uk ON public.irpf_contribuintes (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS irpf_contribuintes_empresa_ix ON public.irpf_contribuintes (codigo_empresa);

CREATE TABLE IF NOT EXISTS public.irpf_dependentes (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    contribuinte_id   UUID NOT NULL REFERENCES public.irpf_contribuintes(id) ON DELETE CASCADE,
    nome              TEXT NOT NULL,
    cpf               TEXT CHECK (cpf IS NULL OR public.irpf_cpf_valido(cpf)),
    parentesco        TEXT,
    data_nascimento   DATE,
    ativo             BOOLEAN NOT NULL DEFAULT TRUE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Dados bancários (restituição/débito): acesso restrito.
CREATE TABLE IF NOT EXISTS public.irpf_dados_bancarios (
    contribuinte_id UUID PRIMARY KEY REFERENCES public.irpf_contribuintes(id) ON DELETE CASCADE,
    banco           TEXT,
    agencia         TEXT,
    conta           TEXT,
    tipo_conta      TEXT CHECK (tipo_conta IS NULL OR tipo_conta IN ('corrente','poupanca','pagamento')),
    chave_pix       TEXT,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Processos --------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.irpf_processos (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    contribuinte_id          UUID NOT NULL REFERENCES public.irpf_contribuintes(id) ON DELETE RESTRICT,
    exercicio_id             UUID NOT NULL REFERENCES public.irpf_exercicios(id) ON DELETE RESTRICT,
    tipo_declaracao          TEXT NOT NULL DEFAULT 'ajuste_original'
                                 CHECK (tipo_declaracao IN ('ajuste_original','ajuste_retificadora',
                                        'espolio_inicial','espolio_intermediaria','espolio_final','saida_definitiva')),
    processo_origem_id       UUID REFERENCES public.irpf_processos(id) ON DELETE RESTRICT,
    etapa_atual              SMALLINT NOT NULL DEFAULT 1 REFERENCES public.irpf_etapas(codigo),
    situacao                 TEXT NOT NULL DEFAULT 'ativo'
                                 CHECK (situacao IN ('ativo','pendente_cliente','dispensado','cancelado')),
    situacao_motivo          TEXT,
    preparador_id            UUID REFERENCES auth.users(id),
    revisor_id               UUID REFERENCES auth.users(id),
    prioridade               TEXT NOT NULL DEFAULT 'normal' CHECK (prioridade IN ('baixa','normal','alta','urgente')),
    complexidade             TEXT CHECK (complexidade IS NULL OR complexidade IN ('baixa','media','alta')),
    prazo_interno            DATE,
    modelo                   TEXT CHECK (modelo IS NULL OR modelo IN ('completa','simplificada')),
    resultado                TEXT CHECK (resultado IS NULL OR resultado IN ('restituir','pagar','sem_saldo')),
    valor_resultado          NUMERIC(14,2) CHECK (valor_resultado IS NULL OR valor_resultado >= 0),
    numero_cotas             SMALLINT CHECK (numero_cotas IS NULL OR numero_cotas BETWEEN 1 AND 12),
    debito_automatico        BOOLEAN,
    numero_recibo            TEXT,
    transmitido_em           TIMESTAMPTZ,
    aceite_contratacao_em    TIMESTAMPTZ,
    aceite_contratacao_canal TEXT,
    aprovacao_cliente_em     TIMESTAMPTZ,
    aprovacao_cliente_por    UUID,
    aprovacao_cliente_canal  TEXT,
    cliente_notificado_em    TIMESTAMPTZ,
    alertas                  JSONB NOT NULL DEFAULT '{}'::jsonb,
    etapa_entrada_em         TIMESTAMPTZ NOT NULL DEFAULT now(),
    sla_vence_em             TIMESTAMPTZ,
    sla_pausado_em           TIMESTAMPTZ,
    concluido_em             TIMESTAMPTZ,
    criado_por               UUID,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Segregação preparador ≠ revisor imposta no banco
    CONSTRAINT irpf_processos_prep_rev_ck CHECK (preparador_id IS NULL OR revisor_id IS NULL OR preparador_id <> revisor_id),
    -- Retificadora é novo processo vinculado ao original
    CONSTRAINT irpf_processos_retif_ck CHECK ((tipo_declaracao = 'ajuste_retificadora') = (processo_origem_id IS NOT NULL)),
    CONSTRAINT irpf_processos_situacao_motivo_ck CHECK (situacao = 'ativo' OR length(trim(COALESCE(situacao_motivo,''))) > 0)
);
-- Um processo "principal" por contribuinte/exercício/tipo (retificadoras e intermediárias podem repetir)
CREATE UNIQUE INDEX IF NOT EXISTS irpf_processos_unico_ix
    ON public.irpf_processos (contribuinte_id, exercicio_id, tipo_declaracao)
    WHERE tipo_declaracao IN ('ajuste_original','saida_definitiva','espolio_inicial','espolio_final')
      AND situacao <> 'cancelado';
CREATE INDEX IF NOT EXISTS irpf_processos_exercicio_etapa_ix ON public.irpf_processos (exercicio_id, etapa_atual);
CREATE INDEX IF NOT EXISTS irpf_processos_preparador_ix ON public.irpf_processos (preparador_id);
CREATE INDEX IF NOT EXISTS irpf_processos_revisor_ix ON public.irpf_processos (revisor_id);
CREATE INDEX IF NOT EXISTS irpf_processos_contribuinte_ix ON public.irpf_processos (contribuinte_id);

-- 5. Triagem e checklist ---------------------------------------------
CREATE TABLE IF NOT EXISTS public.irpf_perfis (
    codigo  TEXT PRIMARY KEY,
    nome    TEXT NOT NULL,
    peso    INT NOT NULL DEFAULT 1 CHECK (peso >= 0),   -- peso na complexidade (editável)
    ativo   BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS public.irpf_triagem (
    processo_id                UUID PRIMARY KEY REFERENCES public.irpf_processos(id) ON DELETE CASCADE,
    respostas                  JSONB NOT NULL DEFAULT '{}'::jsonb,   -- {codigo_perfil: true/false}
    rendimentos_total_ano      NUMERIC(14,2),
    dividendos_mensal_max_pj   NUMERIC(14,2),
    enquadra_faixa_reducao     BOOLEAN,
    concluida                  BOOLEAN NOT NULL DEFAULT FALSE,
    concluida_em               TIMESTAMPTZ,
    atualizado_por             UUID,
    updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.irpf_checklist_modelo (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo              TEXT NOT NULL UNIQUE,
    descricao           TEXT NOT NULL,
    obrigatorio         BOOLEAN NOT NULL DEFAULT TRUE,
    perfil_codigo       TEXT REFERENCES public.irpf_perfis(codigo) ON DELETE SET NULL,  -- NULL = sempre presente
    orientacao_cliente  TEXT,
    ordem               INT NOT NULL DEFAULT 0,
    ativo               BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS public.irpf_processo_documentos (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    processo_id       UUID NOT NULL REFERENCES public.irpf_processos(id) ON DELETE CASCADE,
    item_modelo_id    UUID REFERENCES public.irpf_checklist_modelo(id) ON DELETE SET NULL,
    descricao         TEXT NOT NULL,
    obrigatorio       BOOLEAN NOT NULL DEFAULT TRUE,
    orientacao_cliente TEXT,
    status            TEXT NOT NULL DEFAULT 'pendente'
                          CHECK (status IN ('pendente','recebido','aceito','rejeitado','nao_se_aplica')),
    arquivo_path      TEXT,
    enviado_por       UUID,
    enviado_em        TIMESTAMPTZ,
    motivo_rejeicao   TEXT,
    justificativa_na  TEXT,
    revisado_por      UUID,
    revisado_em       TIMESTAMPTZ,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT irpf_doc_rejeicao_ck CHECK (status <> 'rejeitado' OR length(trim(COALESCE(motivo_rejeicao,''))) > 0),
    CONSTRAINT irpf_doc_na_ck CHECK (status <> 'nao_se_aplica' OR length(trim(COALESCE(justificativa_na,''))) > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS irpf_doc_item_uk ON public.irpf_processo_documentos (processo_id, item_modelo_id) WHERE item_modelo_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS irpf_doc_processo_ix ON public.irpf_processo_documentos (processo_id, status);

-- 6. Revisão técnica --------------------------------------------------
CREATE TABLE IF NOT EXISTS public.irpf_revisao_modelo (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo     TEXT NOT NULL UNIQUE,
    descricao  TEXT NOT NULL,
    ordem      INT NOT NULL DEFAULT 0,
    ativo      BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS public.irpf_revisao_itens (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    processo_id     UUID NOT NULL REFERENCES public.irpf_processos(id) ON DELETE CASCADE,
    item_modelo_id  UUID REFERENCES public.irpf_revisao_modelo(id) ON DELETE SET NULL,
    descricao       TEXT NOT NULL,
    resultado       TEXT NOT NULL DEFAULT 'pendente' CHECK (resultado IN ('pendente','conforme','nao_conforme','na')),
    observacao      TEXT,
    revisado_por    UUID,
    revisado_em     TIMESTAMPTZ,
    CONSTRAINT irpf_rev_nc_ck CHECK (resultado <> 'nao_conforme' OR length(trim(COALESCE(observacao,''))) > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS irpf_rev_item_uk ON public.irpf_revisao_itens (processo_id, item_modelo_id) WHERE item_modelo_id IS NOT NULL;

-- 7. Histórico, comentários, comunicações, entregáveis -----------------
CREATE TABLE IF NOT EXISTS public.irpf_historico_etapas (
    id            BIGSERIAL PRIMARY KEY,
    processo_id   UUID NOT NULL REFERENCES public.irpf_processos(id) ON DELETE CASCADE,
    etapa_de      SMALLINT,
    etapa_para    SMALLINT NOT NULL,
    motivo        TEXT,
    override      BOOLEAN NOT NULL DEFAULT FALSE,
    override_gate TEXT,
    sla_horas     INT,
    usuario_id    UUID,
    em            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS irpf_historico_processo_ix ON public.irpf_historico_etapas (processo_id, em);

CREATE TABLE IF NOT EXISTS public.irpf_comentarios (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    processo_id      UUID NOT NULL REFERENCES public.irpf_processos(id) ON DELETE CASCADE,
    autor_id         UUID NOT NULL,
    autor_tipo       TEXT NOT NULL CHECK (autor_tipo IN ('equipe','cliente')),
    texto            TEXT NOT NULL CHECK (length(trim(texto)) > 0),
    visivel_cliente  BOOLEAN NOT NULL DEFAULT FALSE,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.irpf_comunicacoes (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    processo_id    UUID REFERENCES public.irpf_processos(id) ON DELETE CASCADE,
    contribuinte_id UUID REFERENCES public.irpf_contribuintes(id) ON DELETE CASCADE,
    canal          TEXT NOT NULL CHECK (canal IN ('whatsapp','email','interno')),
    tipo           TEXT NOT NULL,             -- ex.: boas_vindas, lembrete_pendencia, previa, entrega...
    template       TEXT,
    status         TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','enviado','falhou','cancelado')),
    erro           TEXT,                      -- sem dados pessoais
    enviado_por    UUID,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    enviado_em     TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.irpf_entregaveis (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    processo_id   UUID NOT NULL REFERENCES public.irpf_processos(id) ON DELETE CASCADE,
    tipo          TEXT NOT NULL CHECK (tipo IN ('declaracao','recibo','darf','comprovante_debito','outro')),
    arquivo_path  TEXT NOT NULL,
    publicado_em  TIMESTAMPTZ,                 -- visível ao cliente a partir daqui
    publicado_por UUID,
    removido_em   TIMESTAMPTZ,
    enviado_por   UUID,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS irpf_entregaveis_processo_ix ON public.irpf_entregaveis (processo_id) WHERE removido_em IS NULL;

-- 8. Financeiro -------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.irpf_honorarios_tabela (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    exercicio_id  UUID REFERENCES public.irpf_exercicios(id) ON DELETE CASCADE,  -- NULL = vale para todos
    codigo        TEXT NOT NULL,
    descricao     TEXT NOT NULL,
    tipo          TEXT NOT NULL CHECK (tipo IN ('base','adicional')),
    complexidade  TEXT CHECK (complexidade IS NULL OR complexidade IN ('baixa','media','alta')),
    valor         NUMERIC(12,2) CHECK (valor IS NULL OR valor >= 0),  -- NULL = aguardando definição da SCONT
    ativo         BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (exercicio_id, codigo)
);
CREATE UNIQUE INDEX IF NOT EXISTS irpf_honorarios_codigo_global_uk ON public.irpf_honorarios_tabela (codigo) WHERE exercicio_id IS NULL;

CREATE TABLE IF NOT EXISTS public.irpf_cobrancas (
    id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    processo_id               UUID NOT NULL REFERENCES public.irpf_processos(id) ON DELETE RESTRICT,
    descricao                 TEXT,
    valor                     NUMERIC(12,2) NOT NULL CHECK (valor >= 0),
    desconto                  NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (desconto >= 0),
    desconto_autorizado_por   UUID,
    vencimento                DATE,
    forma                     TEXT,
    status                    TEXT NOT NULL DEFAULT 'a_faturar'
                                  CHECK (status IN ('a_faturar','faturado','pago_parcial','pago','inadimplente','cortesia')),
    valor_pago                NUMERIC(12,2) CHECK (valor_pago IS NULL OR valor_pago >= 0),
    pago_em                   DATE,
    comprovante_path          TEXT,
    baixa_por                 UUID,
    created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT irpf_cobranca_desconto_ck CHECK (desconto <= valor)
);
CREATE INDEX IF NOT EXISTS irpf_cobrancas_processo_ix ON public.irpf_cobrancas (processo_id);

-- 9. Pós-entrega ------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.irpf_pos_entrega (
    processo_id         UUID PRIMARY KEY REFERENCES public.irpf_processos(id) ON DELETE CASCADE,
    malha_situacao      TEXT CHECK (malha_situacao IS NULL OR malha_situacao IN
                            ('sem_pendencia','retida','em_analise','regularizada')),
    malha_consulta_em   DATE,
    retificadora_id     UUID REFERENCES public.irpf_processos(id) ON DELETE SET NULL,
    restituicao_lote    SMALLINT,
    restituicao_valor   NUMERIC(14,2),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.irpf_cotas (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    processo_id  UUID NOT NULL REFERENCES public.irpf_processos(id) ON DELETE CASCADE,
    numero       SMALLINT NOT NULL CHECK (numero BETWEEN 1 AND 12),
    vencimento   DATE,
    valor        NUMERIC(14,2),
    paga         BOOLEAN NOT NULL DEFAULT FALSE,
    paga_em      DATE,
    UNIQUE (processo_id, numero)
);

-- 10. LGPD e auditoria ------------------------------------------------
CREATE TABLE IF NOT EXISTS public.irpf_consentimentos_lgpd (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    versao      TEXT NOT NULL,
    aceito_em   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, versao)
);

-- Log imutável: só INSERT por trigger/RPC SECURITY DEFINER (ver schema_irpf_fluxo.sql)
CREATE TABLE IF NOT EXISTS public.irpf_audit_log (
    id            BIGSERIAL PRIMARY KEY,
    em            TIMESTAMPTZ NOT NULL DEFAULT now(),
    usuario_id    UUID,
    usuario_email TEXT,
    acao          TEXT NOT NULL,          -- INSERT/UPDATE/DELETE ou evento (download, override_gate, ...)
    tabela        TEXT,
    registro_id   TEXT,
    processo_id   UUID,
    antes         JSONB,
    depois        JSONB,
    detalhes      JSONB
);
CREATE INDEX IF NOT EXISTS irpf_audit_processo_ix ON public.irpf_audit_log (processo_id, em DESC);
CREATE INDEX IF NOT EXISTS irpf_audit_em_ix ON public.irpf_audit_log (em DESC);

-- updated_at
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['irpf_exercicios','irpf_contribuintes','irpf_processos','irpf_processo_documentos',
                             'irpf_cobrancas','irpf_pos_entrega','irpf_triagem','irpf_dados_bancarios','irpf_config']
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_updated_at ON public.%I', t);
        EXECUTE format('CREATE TRIGGER trg_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.irpf_set_updated_at()', t);
    END LOOP;
END $$;

-- 11. Funções de acesso (usadas pelas policies) -----------------------
-- Tem a ferramenta IRPF liberada (admin, ou concessão via usuario_ferramentas pelo e-mail aprovado).
CREATE OR REPLACE FUNCTION public.irpf_tem_ferramenta()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
    SELECT public.is_admin() OR EXISTS (
        SELECT 1
        FROM public.solicitacoes_acesso s
        JOIN public.usuario_ferramentas uf ON uf.usuario_id = s.id
        JOIN public.ferramentas f           ON f.id = uf.ferramenta_id
        WHERE lower(s.email) = lower(auth.jwt() ->> 'email')
          AND s.status = 'aprovado'
          AND f.ativa
          AND f.url_base = './Projeto IR/index.html'
    );
$$;

-- Papel do usuário logado no módulo (NULL = não é equipe do IRPF).
CREATE OR REPLACE FUNCTION public.irpf_papel()
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
    SELECT CASE
        WHEN auth.uid() IS NULL THEN NULL
        WHEN public.is_admin() THEN 'administrador'
        ELSE (SELECT m.papel FROM public.irpf_membros m
              WHERE m.user_id = auth.uid() AND m.ativo AND public.irpf_tem_ferramenta())
    END;
$$;

CREATE OR REPLACE FUNCTION public.irpf_eh_equipe()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$ SELECT public.irpf_papel() IS NOT NULL; $$;

CREATE OR REPLACE FUNCTION public.irpf_cliente_contribuintes()
RETURNS SETOF UUID LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
    SELECT c.id FROM public.irpf_contribuintes c
    WHERE c.user_id = auth.uid() AND c.ativo AND auth.uid() IS NOT NULL;
$$;

-- Acesso a um processo. modo: 'ler' | 'editar' | 'revisar'
--   ler     : admin/coordenador/atendimento/financeiro (todos); preparador/revisor (atribuídos); cliente (próprio)
--   editar  : admin/coordenador/atendimento (todos); preparador (atribuído)
--   revisar : admin/coordenador (todos); revisor (atribuído)
CREATE OR REPLACE FUNCTION public.irpf_acesso_processo(p_id UUID, p_modo TEXT DEFAULT 'ler')
RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
    v_papel TEXT := public.irpf_papel();
    r RECORD;
BEGIN
    IF auth.uid() IS NULL THEN RETURN FALSE; END IF;
    -- Papéis com acesso amplo respondem SEM consultar a linha (necessário para INSERT ... RETURNING:
    -- a linha recém-inserida ainda não é visível à consulta interna da função).
    IF v_papel IN ('administrador','coordenador') THEN RETURN TRUE; END IF;
    IF v_papel = 'atendimento' AND p_modo IN ('ler','editar') THEN RETURN TRUE; END IF;
    IF v_papel = 'financeiro'  AND p_modo = 'ler' THEN RETURN TRUE; END IF;
    SELECT p.preparador_id, p.revisor_id, p.contribuinte_id INTO r
    FROM public.irpf_processos p WHERE p.id = p_id;
    IF NOT FOUND THEN RETURN FALSE; END IF;

    IF v_papel IS NOT NULL THEN
        IF v_papel IN ('administrador','coordenador') THEN RETURN TRUE; END IF;
        IF p_modo = 'ler' THEN
            IF v_papel IN ('atendimento','financeiro') THEN RETURN TRUE; END IF;
            IF v_papel = 'preparador' AND r.preparador_id = auth.uid() THEN RETURN TRUE; END IF;
            IF v_papel = 'revisor'    AND r.revisor_id    = auth.uid() THEN RETURN TRUE; END IF;
        ELSIF p_modo = 'editar' THEN
            IF v_papel = 'atendimento' THEN RETURN TRUE; END IF;
            IF v_papel = 'preparador' AND r.preparador_id = auth.uid() THEN RETURN TRUE; END IF;
        ELSIF p_modo = 'revisar' THEN
            IF v_papel = 'revisor' AND r.revisor_id = auth.uid() THEN RETURN TRUE; END IF;
        END IF;
    END IF;

    -- Cliente: somente leitura dos próprios processos
    IF p_modo = 'ler' AND r.contribuinte_id IN (SELECT public.irpf_cliente_contribuintes()) THEN
        RETURN TRUE;
    END IF;
    RETURN FALSE;
END; $$;

-- O usuário é o cliente (dono) do processo e NÃO é equipe do IRPF
CREATE OR REPLACE FUNCTION public.irpf_cliente_do_processo(p_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
    SELECT public.irpf_papel() IS NULL AND EXISTS (
        SELECT 1 FROM public.irpf_processos p
        WHERE p.id = p_id AND p.contribuinte_id IN (SELECT public.irpf_cliente_contribuintes()));
$$;

-- Contribuinte visível para o usuário (equipe com algum processo acessível, ou o próprio cliente)
CREATE OR REPLACE FUNCTION public.irpf_acesso_contribuinte(p_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
    SELECT CASE
        WHEN auth.uid() IS NULL THEN FALSE
        WHEN public.irpf_papel() IN ('administrador','coordenador','atendimento','financeiro') THEN TRUE
        WHEN public.irpf_papel() IN ('preparador','revisor') THEN EXISTS (
            SELECT 1 FROM public.irpf_processos p
            WHERE p.contribuinte_id = p_id AND public.irpf_acesso_processo(p.id,'ler'))
        ELSE p_id IN (SELECT public.irpf_cliente_contribuintes())
    END;
$$;

-- 12. RLS -------------------------------------------------------------
DO $$
DECLARE t RECORD;
BEGIN
    FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'irpf\_%' LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
    END LOOP;
    -- recria todas as policies (idempotente)
    FOR t IN SELECT policyname, tablename FROM pg_policies WHERE schemaname='public' AND tablename LIKE 'irpf\_%' LOOP
        EXECUTE format('DROP POLICY %I ON public.%I', t.policyname, t.tablename);
    END LOOP;
END $$;

-- Catálogos: leitura para equipe; escrita admin (exercícios) / admin+coordenador (demais)
CREATE POLICY irpf_exercicios_sel ON public.irpf_exercicios FOR SELECT TO authenticated
    USING (public.irpf_eh_equipe() OR EXISTS (SELECT 1 FROM public.irpf_processos p WHERE p.exercicio_id = irpf_exercicios.id AND p.contribuinte_id IN (SELECT public.irpf_cliente_contribuintes())));
CREATE POLICY irpf_exercicios_adm ON public.irpf_exercicios FOR ALL TO authenticated
    USING (public.irpf_papel() = 'administrador') WITH CHECK (public.irpf_papel() = 'administrador');

CREATE POLICY irpf_etapas_sel ON public.irpf_etapas FOR SELECT TO authenticated USING (public.irpf_eh_equipe());
CREATE POLICY irpf_etapas_adm ON public.irpf_etapas FOR ALL TO authenticated
    USING (public.irpf_papel() IN ('administrador','coordenador')) WITH CHECK (public.irpf_papel() IN ('administrador','coordenador'));

CREATE POLICY irpf_config_sel ON public.irpf_config FOR SELECT TO authenticated USING (public.irpf_eh_equipe());
CREATE POLICY irpf_config_adm ON public.irpf_config FOR ALL TO authenticated
    USING (public.irpf_papel() IN ('administrador','coordenador')) WITH CHECK (public.irpf_papel() IN ('administrador','coordenador'));

CREATE POLICY irpf_perfis_sel ON public.irpf_perfis FOR SELECT TO authenticated USING (public.irpf_eh_equipe());
CREATE POLICY irpf_perfis_adm ON public.irpf_perfis FOR ALL TO authenticated
    USING (public.irpf_papel() IN ('administrador','coordenador')) WITH CHECK (public.irpf_papel() IN ('administrador','coordenador'));

CREATE POLICY irpf_checklist_modelo_sel ON public.irpf_checklist_modelo FOR SELECT TO authenticated USING (public.irpf_eh_equipe());
CREATE POLICY irpf_checklist_modelo_adm ON public.irpf_checklist_modelo FOR ALL TO authenticated
    USING (public.irpf_papel() IN ('administrador','coordenador')) WITH CHECK (public.irpf_papel() IN ('administrador','coordenador'));

CREATE POLICY irpf_revisao_modelo_sel ON public.irpf_revisao_modelo FOR SELECT TO authenticated USING (public.irpf_eh_equipe());
CREATE POLICY irpf_revisao_modelo_adm ON public.irpf_revisao_modelo FOR ALL TO authenticated
    USING (public.irpf_papel() IN ('administrador','coordenador')) WITH CHECK (public.irpf_papel() IN ('administrador','coordenador'));

-- Tabela de honorários: valores só para quem cuida do financeiro
CREATE POLICY irpf_honorarios_sel ON public.irpf_honorarios_tabela FOR SELECT TO authenticated
    USING (public.irpf_papel() IN ('administrador','coordenador','financeiro','atendimento'));
CREATE POLICY irpf_honorarios_adm ON public.irpf_honorarios_tabela FOR ALL TO authenticated
    USING (public.irpf_papel() IN ('administrador','coordenador')) WITH CHECK (public.irpf_papel() IN ('administrador','coordenador'));

-- Membros: o próprio papel é visível; só administrador gerencia
CREATE POLICY irpf_membros_sel ON public.irpf_membros FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR public.irpf_papel() IN ('administrador','coordenador'));
CREATE POLICY irpf_membros_adm ON public.irpf_membros FOR ALL TO authenticated
    USING (public.irpf_papel() = 'administrador') WITH CHECK (public.irpf_papel() = 'administrador');

-- Contribuintes
CREATE POLICY irpf_contribuintes_sel ON public.irpf_contribuintes FOR SELECT TO authenticated
    USING (public.irpf_acesso_contribuinte(id));
CREATE POLICY irpf_contribuintes_ins ON public.irpf_contribuintes FOR INSERT TO authenticated
    WITH CHECK (public.irpf_papel() IN ('administrador','coordenador','atendimento'));
CREATE POLICY irpf_contribuintes_upd ON public.irpf_contribuintes FOR UPDATE TO authenticated
    USING (public.irpf_papel() IN ('administrador','coordenador','atendimento'))
    WITH CHECK (public.irpf_papel() IN ('administrador','coordenador','atendimento'));

CREATE POLICY irpf_dependentes_sel ON public.irpf_dependentes FOR SELECT TO authenticated
    USING (public.irpf_acesso_contribuinte(contribuinte_id));
CREATE POLICY irpf_dependentes_wr ON public.irpf_dependentes FOR ALL TO authenticated
    USING (public.irpf_papel() IN ('administrador','coordenador','atendimento'))
    WITH CHECK (public.irpf_papel() IN ('administrador','coordenador','atendimento'));

-- Dados bancários: restritos (admin, coordenador, preparador com processo atribuído; cliente vê o próprio)
CREATE POLICY irpf_bancarios_sel ON public.irpf_dados_bancarios FOR SELECT TO authenticated
    USING (
        public.irpf_papel() IN ('administrador','coordenador')
        OR (public.irpf_papel() = 'preparador' AND EXISTS (
                SELECT 1 FROM public.irpf_processos p
                WHERE p.contribuinte_id = irpf_dados_bancarios.contribuinte_id AND p.preparador_id = auth.uid()))
        OR (public.irpf_papel() IS NULL AND contribuinte_id IN (SELECT public.irpf_cliente_contribuintes()))
    );
CREATE POLICY irpf_bancarios_wr ON public.irpf_dados_bancarios FOR ALL TO authenticated
    USING (public.irpf_papel() IN ('administrador','coordenador')
           OR (public.irpf_papel() = 'preparador' AND EXISTS (
                SELECT 1 FROM public.irpf_processos p
                WHERE p.contribuinte_id = irpf_dados_bancarios.contribuinte_id AND p.preparador_id = auth.uid())))
    WITH CHECK (public.irpf_papel() IN ('administrador','coordenador')
           OR (public.irpf_papel() = 'preparador' AND EXISTS (
                SELECT 1 FROM public.irpf_processos p
                WHERE p.contribuinte_id = irpf_dados_bancarios.contribuinte_id AND p.preparador_id = auth.uid())));

-- Processos (mudança de etapa/situação/aprovação só via RPC: ver triggers de guarda)
CREATE POLICY irpf_processos_sel ON public.irpf_processos FOR SELECT TO authenticated
    USING (public.irpf_acesso_processo(id,'ler'));
CREATE POLICY irpf_processos_ins ON public.irpf_processos FOR INSERT TO authenticated
    WITH CHECK (public.irpf_papel() IN ('administrador','coordenador','atendimento'));
CREATE POLICY irpf_processos_upd ON public.irpf_processos FOR UPDATE TO authenticated
    USING (public.irpf_acesso_processo(id,'editar')) WITH CHECK (public.irpf_acesso_processo(id,'editar'));

-- Triagem
CREATE POLICY irpf_triagem_sel ON public.irpf_triagem FOR SELECT TO authenticated
    USING (public.irpf_acesso_processo(processo_id,'ler'));
CREATE POLICY irpf_triagem_wr ON public.irpf_triagem FOR ALL TO authenticated
    USING (public.irpf_acesso_processo(processo_id,'editar')) WITH CHECK (public.irpf_acesso_processo(processo_id,'editar'));

-- Documentos do processo: equipe edita; cliente atualiza o próprio envio (trigger limita o que pode mudar)
CREATE POLICY irpf_docs_sel ON public.irpf_processo_documentos FOR SELECT TO authenticated
    USING (public.irpf_acesso_processo(processo_id,'ler'));
CREATE POLICY irpf_docs_ins ON public.irpf_processo_documentos FOR INSERT TO authenticated
    WITH CHECK (public.irpf_acesso_processo(processo_id,'editar'));
CREATE POLICY irpf_docs_upd_equipe ON public.irpf_processo_documentos FOR UPDATE TO authenticated
    USING (public.irpf_acesso_processo(processo_id,'editar')) WITH CHECK (public.irpf_acesso_processo(processo_id,'editar'));
CREATE POLICY irpf_docs_upd_cliente ON public.irpf_processo_documentos FOR UPDATE TO authenticated
    USING (public.irpf_cliente_do_processo(processo_id) AND status IN ('pendente','rejeitado','recebido'))
    WITH CHECK (public.irpf_cliente_do_processo(processo_id) AND status = 'recebido');

-- Revisão técnica: revisor atribuído (e admin/coordenador) edita; preparador/atendimento leem
CREATE POLICY irpf_revisao_sel ON public.irpf_revisao_itens FOR SELECT TO authenticated
    USING (public.irpf_eh_equipe() AND public.irpf_acesso_processo(processo_id,'ler'));
CREATE POLICY irpf_revisao_wr ON public.irpf_revisao_itens FOR UPDATE TO authenticated
    USING (public.irpf_acesso_processo(processo_id,'revisar')) WITH CHECK (public.irpf_acesso_processo(processo_id,'revisar'));

-- Histórico (leitura equipe; escrita só via RPC SECURITY DEFINER)
CREATE POLICY irpf_historico_sel ON public.irpf_historico_etapas FOR SELECT TO authenticated
    USING (public.irpf_eh_equipe() AND public.irpf_acesso_processo(processo_id,'ler'));

-- Comentários internos × visíveis ao cliente
CREATE POLICY irpf_coment_sel ON public.irpf_comentarios FOR SELECT TO authenticated
    USING (public.irpf_acesso_processo(processo_id,'ler') AND (public.irpf_eh_equipe() OR visivel_cliente));
CREATE POLICY irpf_coment_ins_equipe ON public.irpf_comentarios FOR INSERT TO authenticated
    WITH CHECK (autor_id = auth.uid() AND autor_tipo = 'equipe'
                AND (public.irpf_acesso_processo(processo_id,'editar') OR public.irpf_acesso_processo(processo_id,'revisar')));
CREATE POLICY irpf_coment_ins_cliente ON public.irpf_comentarios FOR INSERT TO authenticated
    WITH CHECK (autor_id = auth.uid() AND autor_tipo = 'cliente' AND visivel_cliente
                AND public.irpf_cliente_do_processo(processo_id));

-- Comunicações: equipe lê; cliente não vê o log. Escrita pelas Edge Functions (service_role) e pela equipe
CREATE POLICY irpf_comunic_sel ON public.irpf_comunicacoes FOR SELECT TO authenticated
    USING (public.irpf_eh_equipe() AND (processo_id IS NULL AND public.irpf_papel() IN ('administrador','coordenador')
           OR processo_id IS NOT NULL AND public.irpf_acesso_processo(processo_id,'ler')));
CREATE POLICY irpf_comunic_ins ON public.irpf_comunicacoes FOR INSERT TO authenticated
    WITH CHECK (enviado_por = auth.uid() AND processo_id IS NOT NULL AND public.irpf_acesso_processo(processo_id,'editar'));

-- Entregáveis: cliente só vê os publicados
CREATE POLICY irpf_entreg_sel ON public.irpf_entregaveis FOR SELECT TO authenticated
    USING (public.irpf_acesso_processo(processo_id,'ler')
           AND (public.irpf_eh_equipe() OR (publicado_em IS NOT NULL AND removido_em IS NULL)));
CREATE POLICY irpf_entreg_ins ON public.irpf_entregaveis FOR INSERT TO authenticated
    WITH CHECK (public.irpf_acesso_processo(processo_id,'editar'));
CREATE POLICY irpf_entreg_upd ON public.irpf_entregaveis FOR UPDATE TO authenticated
    USING (public.irpf_acesso_processo(processo_id,'editar')) WITH CHECK (public.irpf_acesso_processo(processo_id,'editar'));

-- Cobranças: financeiro/coordenador/admin; cliente lê as próprias
CREATE POLICY irpf_cobr_sel ON public.irpf_cobrancas FOR SELECT TO authenticated
    USING (public.irpf_papel() IN ('administrador','coordenador','financeiro')
           OR (public.irpf_papel() IS NULL AND public.irpf_acesso_processo(processo_id,'ler')));
CREATE POLICY irpf_cobr_wr ON public.irpf_cobrancas FOR ALL TO authenticated
    USING (public.irpf_papel() IN ('administrador','coordenador','financeiro'))
    WITH CHECK (public.irpf_papel() IN ('administrador','coordenador','financeiro'));

-- Pós-entrega
CREATE POLICY irpf_pos_sel ON public.irpf_pos_entrega FOR SELECT TO authenticated
    USING (public.irpf_acesso_processo(processo_id,'ler'));
CREATE POLICY irpf_pos_wr ON public.irpf_pos_entrega FOR ALL TO authenticated
    USING (public.irpf_acesso_processo(processo_id,'editar')) WITH CHECK (public.irpf_acesso_processo(processo_id,'editar'));
CREATE POLICY irpf_cotas_sel ON public.irpf_cotas FOR SELECT TO authenticated
    USING (public.irpf_acesso_processo(processo_id,'ler'));
CREATE POLICY irpf_cotas_wr ON public.irpf_cotas FOR ALL TO authenticated
    USING (public.irpf_acesso_processo(processo_id,'editar')) WITH CHECK (public.irpf_acesso_processo(processo_id,'editar'));

-- LGPD: cada um registra/vê o próprio aceite; admin lê todos
CREATE POLICY irpf_lgpd_sel ON public.irpf_consentimentos_lgpd FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR public.irpf_papel() = 'administrador');
CREATE POLICY irpf_lgpd_ins ON public.irpf_consentimentos_lgpd FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid());

-- Auditoria: leitura admin/coordenador; NENHUMA escrita direta
CREATE POLICY irpf_audit_sel ON public.irpf_audit_log FOR SELECT TO authenticated
    USING (public.irpf_papel() IN ('administrador','coordenador'));

-- 13. Grants -----------------------------------------------------------
DO $$
DECLARE t RECORD;
BEGIN
    FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'irpf\_%' LOOP
        EXECUTE format('REVOKE ALL ON public.%I FROM anon', t.tablename);
        -- exclusão é sempre lógica (ativo/removido_em/status); DELETE físico só por service_role/dono
        EXECUTE format('REVOKE DELETE, TRUNCATE ON public.%I FROM authenticated', t.tablename);
    END LOOP;
END $$;
REVOKE INSERT, UPDATE ON public.irpf_audit_log FROM authenticated;
REVOKE INSERT, UPDATE ON public.irpf_historico_etapas FROM authenticated;
REVOKE USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public FROM anon;

REVOKE EXECUTE ON FUNCTION public.irpf_tem_ferramenta(), public.irpf_papel(), public.irpf_eh_equipe(),
    public.irpf_cliente_contribuintes(), public.irpf_acesso_processo(UUID, TEXT),
    public.irpf_cliente_do_processo(UUID), public.irpf_acesso_contribuinte(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.irpf_tem_ferramenta(), public.irpf_papel(), public.irpf_eh_equipe(),
    public.irpf_cliente_contribuintes(), public.irpf_acesso_processo(UUID, TEXT),
    public.irpf_cliente_do_processo(UUID), public.irpf_acesso_contribuinte(UUID) TO authenticated;

-- 14. Visão com CPF mascarado para listas (security_invoker: respeita a RLS de quem consulta)
CREATE OR REPLACE VIEW public.irpf_contribuintes_lista WITH (security_invoker = true) AS
    SELECT id, nome, public.irpf_mascarar_cpf(cpf) AS cpf_mascarado, codigo_empresa,
           procuracao_status, procuracao_validade, ativo, user_id IS NOT NULL AS tem_acesso_cliente
    FROM public.irpf_contribuintes;
REVOKE ALL ON public.irpf_contribuintes_lista FROM anon;
GRANT SELECT ON public.irpf_contribuintes_lista TO authenticated;
