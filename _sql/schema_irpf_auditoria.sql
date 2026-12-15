-- =====================================================================
-- IRPF — tela de Auditoria (somente administrador).
-- • A leitura de irpf_audit_log passa a ser restrita ao administrador (antes: administrador e coordenador).
-- • irpf_auditoria_buscar: busca com filtros (cliente, usuário, ação, objeto, período, texto) e paginação.
--   Liga cada evento ao CLIENTE (contribuinte) por: o próprio cadastro, contribuinte_id nos dados, nos detalhes ou
--   via processo. Devolve também o nome do usuário. total = linhas que casam com o filtro (para paginar).
-- • irpf_auditoria_usuarios: usuários que aparecem na auditoria (para o filtro).
-- A auditoria continua imutável (trigger). Idempotente. Rode depois de schema_irpf_fluxo.sql.
-- =====================================================================
DROP POLICY IF EXISTS irpf_audit_sel ON public.irpf_audit_log;
CREATE POLICY irpf_audit_sel ON public.irpf_audit_log FOR SELECT TO authenticated
    USING (public.irpf_papel() = 'administrador');

CREATE INDEX IF NOT EXISTS irpf_audit_usuario_ix ON public.irpf_audit_log (usuario_id, em DESC);

CREATE OR REPLACE FUNCTION public.irpf_auditoria_buscar(
    p_contribuinte UUID DEFAULT NULL, p_usuario UUID DEFAULT NULL, p_acoes TEXT[] DEFAULT NULL, p_tabelas TEXT[] DEFAULT NULL,
    p_de TIMESTAMPTZ DEFAULT NULL, p_ate TIMESTAMPTZ DEFAULT NULL, p_busca TEXT DEFAULT NULL,
    p_limite INT DEFAULT 50, p_offset INT DEFAULT 0)
RETURNS TABLE (total BIGINT, id BIGINT, em TIMESTAMPTZ, usuario_id UUID, usuario_email TEXT, usuario_nome TEXT, acao TEXT, tabela TEXT,
               registro_id TEXT, processo_id UUID, contribuinte_id UUID, contribuinte_nome TEXT, antes JSONB, depois JSONB, detalhes JSONB)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE v_busca TEXT := NULLIF(trim(COALESCE(p_busca, '')), ''); v_re CONSTANT TEXT := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
BEGIN
    IF COALESCE(public.irpf_papel(), '') <> 'administrador' THEN
        RAISE EXCEPTION 'Somente o administrador acessa a auditoria' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
    WITH base AS (
        SELECT a.*,
               COALESCE(
                   CASE WHEN a.tabela = 'irpf_contribuintes' AND a.registro_id ~* v_re THEN a.registro_id::UUID END,
                   CASE WHEN COALESCE(a.depois, a.antes) ->> 'contribuinte_id' ~* v_re THEN (COALESCE(a.depois, a.antes) ->> 'contribuinte_id')::UUID END,
                   CASE WHEN a.detalhes ->> 'contribuinte_id' ~* v_re THEN (a.detalhes ->> 'contribuinte_id')::UUID END,
                   pr.contribuinte_id) AS cid
          FROM public.irpf_audit_log a
          LEFT JOIN public.irpf_processos pr ON pr.id = a.processo_id
         WHERE (p_usuario IS NULL OR a.usuario_id = p_usuario)
           AND (p_acoes IS NULL OR a.acao = ANY (p_acoes))
           AND (p_tabelas IS NULL OR a.tabela = ANY (p_tabelas))
           AND (p_de IS NULL OR a.em >= p_de) AND (p_ate IS NULL OR a.em < p_ate)
    ), enr AS (
        SELECT b.*, c.nome AS cnome, u.nome AS unome
          FROM base b
          LEFT JOIN public.irpf_contribuintes c ON c.id = b.cid
          LEFT JOIN public.usuarios u ON u.id = b.usuario_id
         WHERE (p_contribuinte IS NULL OR b.cid = p_contribuinte)
           AND (v_busca IS NULL OR b.usuario_email ILIKE '%' || v_busca || '%' OR u.nome ILIKE '%' || v_busca || '%'
                OR c.nome ILIKE '%' || v_busca || '%' OR b.acao ILIKE '%' || v_busca || '%' OR b.tabela ILIKE '%' || v_busca || '%'
                OR b.detalhes::TEXT ILIKE '%' || v_busca || '%' OR b.depois::TEXT ILIKE '%' || v_busca || '%')
    )
    SELECT count(*) OVER (), e.id, e.em, e.usuario_id, e.usuario_email, e.unome, e.acao, e.tabela, e.registro_id, e.processo_id,
           e.cid, e.cnome, e.antes, e.depois, e.detalhes
      FROM enr e
     ORDER BY e.em DESC, e.id DESC
     LIMIT LEAST(GREATEST(COALESCE(p_limite, 50), 1), 5000) OFFSET GREATEST(COALESCE(p_offset, 0), 0);
END; $$;

CREATE OR REPLACE FUNCTION public.irpf_auditoria_usuarios()
RETURNS TABLE (usuario_id UUID, usuario_email TEXT, nome TEXT, eventos BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
    IF COALESCE(public.irpf_papel(), '') <> 'administrador' THEN
        RAISE EXCEPTION 'Somente o administrador acessa a auditoria' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
    SELECT a.usuario_id, max(a.usuario_email), max(u.nome), count(*)
      FROM public.irpf_audit_log a LEFT JOIN public.usuarios u ON u.id = a.usuario_id
     WHERE a.usuario_id IS NOT NULL
     GROUP BY a.usuario_id ORDER BY count(*) DESC;
END; $$;

REVOKE EXECUTE ON FUNCTION public.irpf_auditoria_buscar(UUID, UUID, TEXT[], TEXT[], TIMESTAMPTZ, TIMESTAMPTZ, TEXT, INT, INT),
    public.irpf_auditoria_usuarios() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.irpf_auditoria_buscar(UUID, UUID, TEXT[], TEXT[], TIMESTAMPTZ, TIMESTAMPTZ, TEXT, INT, INT),
    public.irpf_auditoria_usuarios() TO authenticated;
