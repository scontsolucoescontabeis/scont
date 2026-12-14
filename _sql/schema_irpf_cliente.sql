-- IRPF — Fase 3: área do cliente (login próprio). Idempotente.
-- O cliente é um usuário do Supabase Auth ligado a irpf_contribuintes.user_id. Ele NÃO está em
-- usuarios/cliente_usuarios e não tem papel em irpf_membros. O que ele enxerga vem da RLS
-- (irpf_cliente_contribuintes) e destas funções, que expõem só o necessário.

-- Etapas em linguagem de cliente: nomes das 10 etapas (a tabela irpf_etapas é só da equipe).
CREATE OR REPLACE FUNCTION public.irpf_cliente_etapas()
RETURNS TABLE (codigo SMALLINT, nome TEXT)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
    SELECT e.codigo, e.nome FROM public.irpf_etapas e
    WHERE EXISTS (SELECT 1 FROM public.irpf_cliente_contribuintes()) ORDER BY e.codigo;
$$;

-- Processos do cliente com apenas campos que cabem a ele (sem preparador, revisor, alertas, complexidade).
CREATE OR REPLACE FUNCTION public.irpf_cliente_processos()
RETURNS TABLE (id UUID, contribuinte_nome TEXT, exercicio INT, tipo_declaracao TEXT, etapa_atual SMALLINT,
               etapa_nome TEXT, situacao TEXT, situacao_motivo TEXT, aprovacao_cliente_em TIMESTAMPTZ,
               transmitido_em TIMESTAMPTZ, concluido_em TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
    SELECT p.id, c.nome, x.exercicio, p.tipo_declaracao, p.etapa_atual, e.nome, p.situacao,
           p.situacao_motivo, p.aprovacao_cliente_em, p.transmitido_em, p.concluido_em
    FROM public.irpf_processos p
    JOIN public.irpf_contribuintes c ON c.id = p.contribuinte_id
    JOIN public.irpf_exercicios x ON x.id = p.exercicio_id
    JOIN public.irpf_etapas e ON e.codigo = p.etapa_atual
    WHERE p.contribuinte_id IN (SELECT public.irpf_cliente_contribuintes())
    ORDER BY x.exercicio DESC, c.nome;
$$;

-- Termo LGPD: versão vigente (irpf_config) e se o usuário já aceitou essa versão.
CREATE OR REPLACE FUNCTION public.irpf_cliente_termo()
RETURNS TABLE (versao TEXT, aceito BOOLEAN, aceito_em TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
    SELECT v.versao, l.id IS NOT NULL, l.aceito_em
    FROM (SELECT trim(both '"' FROM valor::text) AS versao FROM public.irpf_config WHERE chave = 'termo_lgpd_versao') v
    LEFT JOIN public.irpf_consentimentos_lgpd l ON l.user_id = auth.uid() AND l.versao = v.versao
    WHERE EXISTS (SELECT 1 FROM public.irpf_cliente_contribuintes());
$$;

CREATE OR REPLACE FUNCTION public.irpf_aceitar_lgpd()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE v TEXT;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.irpf_cliente_contribuintes()) THEN
        RAISE EXCEPTION 'Sem permissão' USING ERRCODE = '42501';
    END IF;
    SELECT trim(both '"' FROM valor::text) INTO v FROM public.irpf_config WHERE chave = 'termo_lgpd_versao';
    IF v IS NULL THEN RAISE EXCEPTION 'Termo não configurado' USING ERRCODE = 'IR002'; END IF;
    INSERT INTO public.irpf_consentimentos_lgpd (user_id, versao) VALUES (auth.uid(), v)
        ON CONFLICT (user_id, versao) DO NOTHING;
    PERFORM public.irpf_registrar_evento('aceite_lgpd', NULL, jsonb_build_object('versao', v));
END; $$;

-- Uso exclusivo da Edge Function de convite (service_role): acha o usuário pelo e-mail e
-- diz se ele já pertence à equipe/outro portal (nesse caso o convite é recusado).
CREATE OR REPLACE FUNCTION public.irpf_usuario_por_email(p_email TEXT)
RETURNS TABLE (user_id UUID, eh_equipe_ou_outro_portal BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, auth, pg_temp AS $$
    SELECT u.id,
           EXISTS (SELECT 1 FROM public.usuarios x WHERE x.id = u.id)
        OR EXISTS (SELECT 1 FROM public.irpf_membros m WHERE m.user_id = u.id)
        OR EXISTS (SELECT 1 FROM public.cliente_usuarios cu WHERE cu.id = u.id)
    FROM auth.users u WHERE lower(u.email) = lower(p_email);
$$;

REVOKE EXECUTE ON FUNCTION public.irpf_cliente_etapas(), public.irpf_cliente_processos(), public.irpf_cliente_termo(),
    public.irpf_aceitar_lgpd(), public.irpf_usuario_por_email(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.irpf_cliente_etapas(), public.irpf_cliente_processos(), public.irpf_cliente_termo(),
    public.irpf_aceitar_lgpd() TO authenticated;
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION public.irpf_usuario_por_email(TEXT) TO service_role;
    END IF;
END $$;
