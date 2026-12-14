-- IRPF — agendamento diário dos lembretes por e-mail (Fase 6).
-- Roda a Edge Function irpf-lembretes 1x/dia às 11:30 UTC (~08:30 em Brasília).
-- A função só envia se a SCONT definir irpf_config.cadencia_lembretes
-- ({"intervalo_dias": N, "maximo": M}); sem isso o job roda e não envia nada.
-- Mesmo padrão dos alertas de Licenças/Certificado (chave anon, pública). Idempotente.
create extension if not exists pg_cron with schema extensions;
create extension if not exists pg_net  with schema extensions;

select cron.unschedule(jobid) from cron.job where jobname = 'irpf-lembretes-diario';

select cron.schedule(
  'irpf-lembretes-diario',
  '30 11 * * *',
  $$
  select net.http_post(
    url     := 'https://dsdqwigopzrdmxtmhsez.supabase.co/functions/v1/irpf-lembretes',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRzZHF3aWdvcHpyZG14dG1oc2V6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY2ODM2OTUsImV4cCI6MjA5MjI1OTY5NX0.MPxbcKh6N_BNh0zTTb-jtNigQwCp-e6g3xboBbNbRmw'
    ),
    body    := '{"modo":"cron"}'::jsonb
  ) as request_id;
  $$
);
