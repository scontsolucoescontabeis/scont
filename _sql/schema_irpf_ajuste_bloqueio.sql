-- =====================================================================
-- IRPF — Parte 5: ajuste do bloqueio do Portal do Cliente.
-- schema_portal_cliente_bloqueio.sql criou, em toda tabela de public e em
-- storage.objects, a policy RESTRICTIVE "portal_cliente: somente equipe"
-- (só public.eh_equipe() passa). Isso impediria o cliente do IRPF de ler
-- as próprias linhas em irpf_* e de enviar documentos ao bucket.
--
-- Este script abre EXCEÇÃO ESTREITA e idempotente:
--   * tabelas irpf_*: remove a restritiva (elas têm RLS própria por papel/dono);
--   * storage.objects: restritiva passa a aceitar também bucket 'irpf-documentos'
--     (o acesso real é decidido por irpf_pode_gravar_objeto — sem SELECT).
-- O arquivo schema_portal_cliente_bloqueio.sql foi ajustado para não recriar
-- a restritiva nesses alvos numa reexecução.
-- Rode DEPOIS de schema_irpf.sql e schema_irpf_storage.sql.
-- =====================================================================
DO $$
DECLARE t RECORD;
BEGIN
    FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'irpf\_%' LOOP
        EXECUTE format('DROP POLICY IF EXISTS "portal_cliente: somente equipe" ON public.%I', t.tablename);
    END LOOP;

    IF to_regclass('storage.objects') IS NOT NULL AND to_regprocedure('public.eh_equipe()') IS NOT NULL THEN
        EXECUTE 'DROP POLICY IF EXISTS "portal_cliente: somente equipe" ON storage.objects';
        EXECUTE $p$CREATE POLICY "portal_cliente: somente equipe" ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
                    USING ((SELECT public.eh_equipe()) OR bucket_id = 'irpf-documentos')
                    WITH CHECK ((SELECT public.eh_equipe()) OR bucket_id = 'irpf-documentos')$p$;
    END IF;
END $$;
