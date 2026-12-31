-- ============================================================================
-- Controle de Licenças — alerta de vencimento após renovação e reenvio de falhas
--
-- 1) ultimo_alerta_pendentes: destinatários que não receberam o último alerta.
--    A Edge Function alerta-licencas-vencimento tenta de novo só para eles.
-- 2) Quando a validade muda (renovação), o controle de "já avisado" é zerado;
--    sem isso o aviso antecipado do ciclo seguinte não era enviado.
-- 3) Zera o controle das licenças que já tinham sido renovadas antes desta correção.
-- Rodar ANTES de publicar a função, que lê a coluna nova.
-- Idempotente.
-- ============================================================================

ALTER TABLE public.licencas ADD COLUMN IF NOT EXISTS ultimo_alerta_pendentes TEXT[];
ALTER TABLE public.alvaras  ADD COLUMN IF NOT EXISTS ultimo_alerta_pendentes TEXT[];

CREATE OR REPLACE FUNCTION public.fn_licencas_zerar_alerta()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    NEW.ultimo_alerta_nivel     := NULL;
    NEW.ultimo_alerta_em        := NULL;
    NEW.ultimo_alerta_pendentes := NULL;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_zerar_alerta_licencas ON public.licencas;
CREATE TRIGGER trg_zerar_alerta_licencas BEFORE UPDATE ON public.licencas
    FOR EACH ROW WHEN (OLD.data_validade IS DISTINCT FROM NEW.data_validade)
    EXECUTE FUNCTION public.fn_licencas_zerar_alerta();

DROP TRIGGER IF EXISTS trg_zerar_alerta_alvaras ON public.alvaras;
CREATE TRIGGER trg_zerar_alerta_alvaras BEFORE UPDATE ON public.alvaras
    FOR EACH ROW WHEN (OLD.data_validade IS DISTINCT FROM NEW.data_validade)
    EXECUTE FUNCTION public.fn_licencas_zerar_alerta();

DO $$
DECLARE
    v_dias INT := COALESCE((SELECT NULLIF(valor, '')::INT FROM public.configuracoes_licencas WHERE chave = 'dias_alerta'), 30);
    t      TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['licencas', 'alvaras'] LOOP
        EXECUTE format(
            'UPDATE public.%I SET ultimo_alerta_nivel = NULL, ultimo_alerta_em = NULL, ultimo_alerta_pendentes = NULL
              WHERE (ultimo_alerta_nivel = ''proximo'' AND data_validade > CURRENT_DATE + $1)
                 OR (ultimo_alerta_nivel = ''vencido'' AND data_validade >= CURRENT_DATE)', t) USING v_dias;
    END LOOP;
END $$;
