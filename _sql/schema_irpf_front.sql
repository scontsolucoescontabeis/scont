-- IRPF — Fase 2: apoio ao front. Idempotente.
-- Lista a equipe (nome + papel) para os seletores de preparador/revisor.
-- Só expõe nome/papel de quem tem papel ativo; só para quem é da equipe IRPF.
CREATE OR REPLACE FUNCTION public.irpf_listar_equipe()
RETURNS TABLE (user_id UUID, nome TEXT, papel TEXT)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
    SELECT m.user_id,
           COALESCE(NULLIF(trim(s.nome), ''), split_part(u.email, '@', 1)) AS nome,
           m.papel
    FROM public.irpf_membros m
    JOIN auth.users u ON u.id = m.user_id
    LEFT JOIN public.solicitacoes_acesso s ON lower(s.email) = lower(u.email)
    WHERE m.ativo AND public.irpf_eh_equipe();
$$;
REVOKE EXECUTE ON FUNCTION public.irpf_listar_equipe() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.irpf_listar_equipe() TO authenticated;
