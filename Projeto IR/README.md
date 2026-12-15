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

## Fase 3 — área do cliente (login próprio)

- Páginas em `Projeto IR/cliente/`: `index.html` (login e-mail/senha ou “primeiro acesso / esqueci a senha”), `definir-senha.html` e `portal.html`. É um login separado do Portal SCONT e do Portal do Cliente de empresas: o cliente é um usuário do Supabase Auth ligado a `irpf_contribuintes.user_id`, sem papel em `irpf_membros`.
- Convite: botão em Contribuintes → “Área do cliente” chama a Edge Function `irpf-convidar-cliente` (admin/coordenador/atendimento). Ela cria/reaproveita o usuário, liga ao contribuinte e dispara o e-mail para o cliente definir a própria senha. Recusa e-mails que já pertencem à equipe ou a outro portal.
- O cliente vê: etapa e andamento, checklist (envia/reenvia arquivo; vê o motivo de rejeição), arquivos entregues publicados (download assinado e auditado), aprovação da prévia na etapa 07, mensagens e honorários (somente leitura). Aceite do termo LGPD é exigido no primeiro acesso.
- SQL: `_sql/schema_irpf_cliente.sql` (funções `irpf_cliente_*`, `irpf_aceitar_lgpd`, `irpf_usuario_por_email`).
- Redirect URLs do Supabase Auth: a lista já tem `https://scontsolucoescontabeis.github.io/scont/**`, que cobre a página de definir senha. O convite só funciona depois que a pasta `Projeto IR/cliente/` estiver publicada (merge na main).

## Fase 4 — elaboração, revisão, aprovação, transmissão e entrega (equipe)

- Aba **Declaração e entrega**: resumo da elaboração (modelo, resultado, valor, cotas, débito automático — digitados do programa da Receita, sem cálculo), transmissão (nº do recibo e data/hora), arquivos (declaração, recibo, DARF, comprovante: anexar, baixar, publicar ao cliente, retirar) e registro de notificação ao cliente.
- Aba **Revisão**: checklist de revisão gerado ao sair da etapa 05; revisor/coordenador/administrador marcam conforme/não conforme (com observação) e podem devolver à etapa 05.
- **Resumo**: aceite de contratação, honorário (só financeiro/coordenação/administrador veem e criam) e registro de aprovação do cliente por outro canal.
- Sem SQL novo: todos os gates já existiam no banco (Fase 1). Notificação ao cliente é registrada manualmente; o envio automático fica para a fase de comunicações.

## Fase 5 — financeiro

- Tela **Financeiro** (administrador, coordenador, financeiro): totais (faturado, recebido, em atraso), lista de cobranças do exercício com filtros, gestão de cada cobrança (faturar, pagamento total/parcial, inadimplente, cortesia, vencimento, forma, desconto) e “marcar vencidas como inadimplentes”. Comprovante enviado pelo cliente abre por URL assinada e auditada.
- Aba **Parâmetros**: limites de desconto por papel (**só o administrador**), política de cobrança, cadência de lembretes, retenção, bloqueio de download até o pagamento (por exercício) e tabela de honorários. Tudo em branco até a SCONT decidir; o valor-base por complexidade é sugerido ao definir o honorário do processo.
- Cliente: envia comprovante de pagamento (pasta `comprovantes/`, via `irpf_cliente_enviar_comprovante`); a baixa é sempre do financeiro.
- SQL: `_sql/schema_irpf_financeiro.sql` (trigger que impede o coordenador de definir o próprio limite de desconto + RPC do comprovante) e `schema_irpf_storage.sql` atualizado (pasta `comprovantes`).
- Mudança de comportamento: antes o coordenador podia editar `limites_desconto`; agora só o administrador.

## Fase 6 — comunicações por e-mail (WhatsApp fica para depois)

- Edge Function `irpf-lembretes` (supabase/functions) com dois modos: `cron` (diário) e `manual` (botão na aba **Comunicações** do processo; administrador/coordenador/atendimento). Todo envio ou falha entra em `irpf_comunicacoes` e os envios entram na auditoria.
- O cron manda lembrete de pendência (processo “pendente do cliente”) e de honorários vencidos, **somente se a SCONT definir** `irpf_config.cadencia_lembretes` no formato `{"dias_entre": N, "maximo": M}` (campos “Dias entre lembretes” e “Máximo” em Financeiro → Parâmetros). Sem isso, nada é enviado.
- O e-mail usa o novo tipo `irpf_comunicado` da função `enviar-email` (texto padronizado, sem CPF, valores ou senha).
- Agendamento: `_sql/schema_irpf_cron.sql` (pg_cron, 11:30 UTC). WhatsApp não foi implementado: depende da escolha do canal (Meta oficial ou Evolution).
- **Para entrar em produção:** deploy de `irpf-lembretes` e de `enviar-email` (novo tipo) e execução de `schema_irpf_cron.sql`.

## Fase 7 — painel e relatório

- Tela **Painel**: totais, processos por etapa, carga por preparador e fila por revisor, SLA/prazo vencidos, falhas de e-mail e, para quem tem acesso, resumo financeiro. Exporta CSV (sem CPF; células protegidas contra injeção de fórmula). Tudo lido pela RLS do usuário.

## Fase 8 — pós-entrega

- Aba **Pós-entrega** (a partir da etapa 09): situação da malha, restituição (lote e valor), cotas do imposto a pagar e abertura de **retificadora** (novo processo vinculado, original intacto). O cliente lê só o próprio processo; quem grava é a equipe com acesso de edição.
- Sem SQL novo: as tabelas `irpf_pos_entrega` e `irpf_cotas` já tinham RLS (testes na seção 14).
- **Renovar clientes** (Processos): `irpf_clonar_exercicio` cria processos novos (etapa 01) no exercício de destino a partir de outro exercício, mantendo equipe, prioridade e respostas da triagem (não concluída); não copia documentos, cobranças nem aprovações. SQL: `_sql/schema_irpf_clonagem.sql`.

## Parâmetros do exercício

- Financeiro → Parâmetros → aba **Exercício** (só o administrador grava): datas de entrega, lotes de restituição, vencimentos das cotas, limiares de alerta, limites de obrigatoriedade (JSON), referência da IN, situação e a marcação “parâmetros definidos”, que remove o aviso “aguardando a IN”. Sem SQL novo; a política de RLS de `irpf_exercicios` já limita a escrita ao administrador.

## Manual do usuário

- Tela **Manual** no menu lateral (js/manual.js): 27 seções com índice, busca e impressão/PDF — papéis, fluxo das 10 etapas e regras de passagem, financeiro, exercício, comunicações, painel, pós-entrega, área do cliente, mensagens de erro, FAQ e glossário. Ao mudar uma regra do módulo, atualize o manual.

## Captação por campanha de e-mail

- Tela **Captação** (administrador, coordenador, atendimento): campanhas com lista de destinatários (contribuintes, contatos da Mala Direta ou lista colada) e envio pela Edge Function `enviar-mala-direta-brevo` (a chave da Brevo fica no servidor).
- Página pública `cliente/captacao.html?t=<token>`: o cliente confirma interesse e preenche o cadastro mínimo; ao salvar, o banco cria contribuinte, processo e triagem e leva à **etapa 02**. Sem login: o acesso é só pelas funções `irpf_captacao_obter/recusar/confirmar`, que exigem o token; as tabelas não têm acesso público.
- SQL: `_sql/schema_irpf_captacao.sql` (tabelas `irpf_campanhas` e `irpf_campanha_destinatarios` com RLS, testes na seção 15). Consentimento LGPD (data e versão) fica no destinatário.

## Captação: procuração do e-CAC e documentos
- `cliente/procuracao-ecac.html`: passo a passo público (conta gov.br prata/ouro, e-CAC, procuração, aviso de que a SCONT nunca pede senha). Dados do outorgado vêm de `irpf_config.procuracao_outorgado` (Financeiro → Parâmetros).
- Documentos pela página pública: Edge Function `irpf-captacao-upload` (sem JWT; token de 32 hex do link). Confere assinatura real do arquivo (PDF/JPG/PNG), 10 MB, até 30 por processo, só até a etapa 04; grava em `irpf-documentos` e cria item "Captação — …" no checklist (recebido, não obrigatório). Auditoria `documento_captacao`.

## Quadro com arrastar e Auditoria
- **Arrastar no Kanban:** o cartão pode ser solto em outra coluna; usa `irpf_mudar_etapa` (mesmas regras: uma etapa por vez, retorno com motivo, exceção auditada para admin/coordenador).
- **Auditoria** (`js/auditoria.js`, `_sql/schema_irpf_auditoria.sql`): somente administrador (RLS de `irpf_audit_log` e RPCs `irpf_auditoria_buscar`/`irpf_auditoria_usuarios`). Filtros por cliente, usuário, tipo de ação, objeto, período e busca livre; detalhe antes/depois; exportação CSV. A leitura da tabela deixou de ser permitida ao coordenador.
