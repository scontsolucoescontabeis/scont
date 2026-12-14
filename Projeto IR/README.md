# IRPF — Gestão da Declaração de Imposto de Renda (Portal SCONT)

Fase 1 (banco): concluída. Front (`index.html`, `js/`, `css/`) começa na Fase 2.

## Ordem de execução (Supabase SQL Editor, projeto principal)
1. `_sql/add_ferramenta_irpf.sql`
2. `_sql/schema_irpf.sql`
3. `_sql/schema_irpf_fluxo.sql`
4. `_sql/schema_irpf_seed.sql`
5. `_sql/schema_irpf_storage.sql`
6. `_sql/schema_irpf_ajuste_bloqueio.sql` (necessário porque o bloqueio do Portal do Cliente já está em produção)

Todos idempotentes. Depois: liberar a ferramenta em Gerenciar Acessos e cadastrar os papéis em `irpf_membros`.

## Testes
`docker run -d --name irpf-pg -e POSTGRES_PASSWORD=test -p 54330:5432 postgres:16-alpine`
`bash _sql/tests/local/run_irpf.sh`

## Decisões
- Identidade da ferramenta = `url_base './Projeto IR/index.html'` (não há coluna slug).
- Mudança de etapa/situação/aprovação só por RPC (`irpf_mudar_etapa`, `irpf_mudar_situacao`, `irpf_aprovar_previa`); erro `IR001` = gate, `IR002` = regra.
- Storage sem SELECT para `authenticated`: download só pela Edge Function (audita + URL assinada ≤ 10 min).
- Valores legais/comerciais ficam NULL ("aguardando definição") em `irpf_exercicios`, `irpf_config`, `irpf_honorarios_tabela`.

## Fase 2 — front da equipe

- Tela `Projeto IR/index.html` (padrão visual e guard do portal): **Processos** (kanban por etapa / lista, filtros), **Contribuintes** (CPF mascarado, dependentes, procuração e-CAC) e **detalhe do processo** (resumo, mover etapa, situação, responsáveis, triagem, checklist/documentos, histórico e comentários).
- Nova migration: `_sql/schema_irpf_front.sql` (`irpf_listar_equipe`, nomes para os seletores). Rodar depois dos 6 anteriores.
- Gates não satisfeitos aparecem com a mensagem do banco; admin/coordenador podem autorizar exceção (motivo obrigatório, auditada).
- Download/visualização de arquivos NÃO existe ainda (depende da Edge Function de URL assinada).
- Área do cliente (login próprio) fica para a Fase 3.

### Fechamento das lacunas da Fase 2
- Dados bancários no cadastro do contribuinte (aparecem só para quem a RLS permite), editar/remover dependente (desativa, não apaga) e tela **Equipe** (só administrador) para definir papéis em `irpf_membros`.
- Edge Function `irpf-url-assinada` (supabase/functions): valida a sessão, deixa a RLS do usuário decidir se ele vê o documento, respeita `bloquear_download_sem_pagamento` para o cliente, assina URL de 5 min e grava o evento `download_documento` na auditoria (sem auditoria, sem link).
- Novas RPCs em `schema_irpf_front.sql`: `irpf_listar_equipe`, `irpf_listar_candidatos` (só administrador).
