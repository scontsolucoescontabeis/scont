#!/usr/bin/env bash
# Testes de RLS/gates do modulo IRPF num Postgres local descartavel.
# Requer: docker run -d --name irpf-pg -e POSTGRES_PASSWORD=test -p 54330:5432 postgres:16-alpine
set -euo pipefail
cd "$(dirname "$0")/../../.."
C=${PG_CONTAINER:-irpf-pg}
psql_() { MSYS_NO_PATHCONV=1 docker exec -i "$C" psql -U postgres -v ON_ERROR_STOP=1 "$@"; }
until docker exec "$C" pg_isready -U postgres >/dev/null 2>&1; do sleep 1; done
psql_ -d postgres -c "DROP DATABASE IF EXISTS irpf_test WITH (FORCE)" -c "CREATE DATABASE irpf_test"
psql_ -d postgres -c "DROP ROLE IF EXISTS anon" -c "DROP ROLE IF EXISTS authenticated" -c "DROP ROLE IF EXISTS service_role" >/dev/null 2>&1 || true
for f in 00_supabase_stub 01_fixtures_tabelas_atuais 03_fixtures_irpf; do psql_ -d irpf_test -q < _sql/tests/local/$f.sql; done
psql_ -d irpf_test -q < _sql/add_ferramenta_irpf.sql
# 2x: tudo deve ser idempotente
for i in 1 2; do
  for f in schema_irpf schema_irpf_fluxo schema_irpf_seed schema_irpf_storage schema_irpf_ajuste_bloqueio schema_irpf_front schema_irpf_cliente schema_irpf_financeiro schema_irpf_captacao schema_irpf_exclusoes schema_irpf_clonagem schema_irpf_auditoria; do
    psql_ -d irpf_test -q < _sql/$f.sql >/dev/null
  done
done
psql_ -d irpf_test -q < _sql/tests/irpf.test.sql
echo "OK: testes do IRPF passaram"
