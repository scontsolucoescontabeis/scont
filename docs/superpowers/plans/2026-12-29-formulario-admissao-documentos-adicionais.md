# Documentos adicionais na admissão: plano de implementação

**Goal:** anexos extras com descrição no formulário de admissão, com aviso de falha de envio.

**Spec:** `docs/superpowers/specs/2026-12-29-formulario-admissao-documentos-adicionais-design.md`

**Arquivos:** `Projeto Gerenciador Formularios/formulario_empregado.html` e `app.js`.
O projeto não tem suíte de testes; o teste é um script jsdom temporário, com Supabase simulado.

## Review Focus
- Descrição só com símbolos (`!!!`): deve bloquear, pois o nome do arquivo ficaria sem descrição.
- Aspas ou `<` na descrição: não podem quebrar a lista ao remover outro arquivo.
- Remover um arquivo do meio: as descrições dos demais continuam com os arquivos certos.
- Segundo envio na mesma página: o aviso de falha anterior não pode reaparecer.
- "Limpar formulário": a lista de adicionais some.

## Task 1: campo, validação e envio
- [ ] Teste jsdom cobrindo o Review Focus, o caminho `Documentos-Adicionais/`, `tipo_documento = 'docAdicional'` e a lista de falhas; rodar e ver falhar.
- [ ] Bloco HTML após "Documentos Médicos", com o aviso da spec.
- [ ] `_renderizarPreview`: campo de descrição (`maxlength=40`) para `docAdicional`, guardado em `file.descricao`.
- [ ] `validateForm`: bloquear se `sanitizarNomeArquivo(descricao)` for vazio.
- [ ] Envio: categoria `Documentos-Adicionais`, nome `{empregado}_docAdicional_{descricao}_{n}_{datahora}`.
- [ ] Falhas de upload exibidas em `#falhasEnvio`, no modal de sucesso.
- [ ] `app.js`: listar `Documentos-Adicionais/`.
- [ ] Rodar o teste, ver passar, commit e push.
