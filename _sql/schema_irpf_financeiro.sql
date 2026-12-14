-- IRPF — Fase 5: financeiro. Idempotente. Requer schema_irpf*.sql e schema_irpf_cliente.sql.

-- 1. O limite de desconto por papel só é alterado pelo administrador (senão o coordenador definiria o próprio limite).
CREATE OR REPLACE FUNCTION public.irpf_config_guarda()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
    IF NEW.chave = 'limites_desconto' AND auth.uid() IS NOT NULL
       AND COALESCE(public.irpf_papel(), '') <> 'administrador' THEN
        RAISE EXCEPTION 'Somente o administrador define os limites de desconto' USING ERRCODE = '42501';
    END IF;
    NEW.atualizado_por := COALESCE(auth.uid(), NEW.atualizado_por);
    NEW.updated_at := now();
    RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_config_guarda ON public.irpf_config;
CREATE TRIGGER trg_config_guarda BEFORE INSERT OR UPDATE ON public.irpf_config
    FOR EACH ROW EXECUTE FUNCTION public.irpf_config_guarda();
REVOKE EXECUTE ON FUNCTION public.irpf_config_guarda() FROM PUBLIC, anon, authenticated;

-- 2. Cliente informa o comprovante de pagamento (ele não tem escrita direta em cobranças).
--    O arquivo precisa estar em {exercicio}/{contribuinte}/{processo}/comprovantes/ do PRÓPRIO processo.
CREATE OR REPLACE FUNCTION public.irpf_cliente_enviar_comprovante(p_cobranca UUID, p_path TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE c public.irpf_cobrancas%ROWTYPE;
BEGIN
    SELECT * INTO c FROM public.irpf_cobrancas WHERE id = p_cobranca FOR UPDATE;
    IF NOT FOUND OR NOT public.irpf_cliente_do_processo(c.processo_id) THEN
        RAISE EXCEPTION 'Sem permissão' USING ERRCODE = '42501';
    END IF;
    IF c.status NOT IN ('faturado','inadimplente','pago_parcial') THEN
        RAISE EXCEPTION 'Esta cobrança não aceita comprovante no momento' USING ERRCODE = 'IR002';
    END IF;
    IF split_part(p_path, '/', 3) <> c.processo_id::TEXT OR split_part(p_path, '/', 4) <> 'comprovantes' THEN
        RAISE EXCEPTION 'Arquivo não pertence a este processo' USING ERRCODE = 'IR002';
    END IF;
    UPDATE public.irpf_cobrancas SET comprovante_path = p_path WHERE id = c.id;
    PERFORM public.irpf_registrar_evento('comprovante_enviado', c.processo_id, jsonb_build_object('cobranca_id', c.id));
END; $$;
REVOKE EXECUTE ON FUNCTION public.irpf_cliente_enviar_comprovante(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.irpf_cliente_enviar_comprovante(UUID, TEXT) TO authenticated;
