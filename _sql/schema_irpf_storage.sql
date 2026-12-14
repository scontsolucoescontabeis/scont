-- =====================================================================
-- IRPF — Parte 4: bucket privado `irpf-documentos` e policies.
-- Caminho: {exercicio}/{contribuinte_id}/{processo_id}/{documentos|entregaveis|comprovantes}/{arquivo}
-- Idempotente. Requer schema_irpf.sql.
--
-- Política deliberada: NÃO existe policy de SELECT/UPDATE/DELETE para
-- `authenticated` neste bucket. O download só ocorre pela Edge Function
-- (service_role) que checa o acesso, REGISTRA a auditoria e devolve URL
-- assinada de ≤ 10 min. Assim todo download é auditado e nenhum cliente
-- consegue baixar arquivo de outro direto pela API de Storage.
-- Upload: equipe com acesso de edição (documentos e entregáveis) e o próprio
-- cliente (somente a pasta `documentos` do seu processo).
-- =====================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('irpf-documentos', 'irpf-documentos', FALSE, 15728640,   -- 15 MB (ajustável)
        ARRAY['application/pdf','image/jpeg','image/png',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'application/xml','text/xml','application/octet-stream'])  -- .DEC chega como octet-stream
ON CONFLICT (id) DO UPDATE
    SET public = FALSE, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Valida o caminho e o direito de gravar nele
CREATE OR REPLACE FUNCTION public.irpf_pode_gravar_objeto(p_name TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
    v_parts TEXT[] := string_to_array(p_name, '/');
    v_proc UUID; v_contrib UUID; v_pasta TEXT;
BEGIN
    IF array_length(v_parts, 1) < 5 THEN RETURN FALSE; END IF;
    IF v_parts[1] !~ '^[0-9]{4}$' OR v_parts[2] !~ '^[0-9a-f-]{36}$' OR v_parts[3] !~ '^[0-9a-f-]{36}$' THEN RETURN FALSE; END IF;
    IF p_name !~* '\.(pdf|jpe?g|png|xlsx|xml|dec)$' THEN RETURN FALSE; END IF;
    v_contrib := v_parts[2]::UUID; v_proc := v_parts[3]::UUID; v_pasta := v_parts[4];

    -- o processo precisa ser do contribuinte e do exercício do caminho
    IF NOT EXISTS (
        SELECT 1 FROM public.irpf_processos p JOIN public.irpf_exercicios x ON x.id = p.exercicio_id
        WHERE p.id = v_proc AND p.contribuinte_id = v_contrib AND x.exercicio::TEXT = v_parts[1]
    ) THEN RETURN FALSE; END IF;

    IF v_pasta = 'documentos' THEN
        RETURN public.irpf_acesso_processo(v_proc, 'editar') OR public.irpf_cliente_do_processo(v_proc);
    ELSIF v_pasta = 'entregaveis' THEN
        RETURN public.irpf_acesso_processo(v_proc, 'editar');
    ELSIF v_pasta = 'comprovantes' THEN   -- comprovante de pagamento: cliente do processo ou financeiro/coordenação
        RETURN public.irpf_cliente_do_processo(v_proc) OR public.irpf_papel() IN ('administrador','coordenador','financeiro');
    END IF;
    RETURN FALSE;
END; $$;
REVOKE EXECUTE ON FUNCTION public.irpf_pode_gravar_objeto(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.irpf_pode_gravar_objeto(TEXT) TO authenticated;

DROP POLICY IF EXISTS irpf_docs_obj_ins ON storage.objects;
CREATE POLICY irpf_docs_obj_ins ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'irpf-documentos' AND public.irpf_pode_gravar_objeto(name));

-- Auditoria de download/URL assinada é feita pela Edge Function via
-- public.irpf_registrar_evento('download_documento', processo, detalhes, usuario).
