# Documentos adicionais no formulário de admissão

## Intenção
Quem preenche o formulário de admissão pode anexar documentos que não têm campo próprio.
Origem: uma pessoa enviou exames médicos do novo empregado.

## Objetivos
- Campo opcional "Documentos adicionais", com descrição obrigatória para cada arquivo.
- Aviso no campo: "Não envie resultados de exames médicos. O exame admissional (ASO) tem campo próprio."
- A equipe vê os anexos na tela de documentos do Gerenciador.
- Falha no envio de qualquer anexo (dos campos novos ou antigos) é avisada a quem preencheu.

## Fora do escopo
- Campo para exames complementares.
- Bloqueio automático de conteúdo (o aviso orienta, não impede).
- Novos formatos ou limites: segue PDF, JPG e PNG, até 5 MB por arquivo.
- Alteração no banco, listagem dos anexos no PDF do formulário, envio posterior ao formulário.

## Abordagens consideradas
- A. Só orientar no campo do ASO: menor, mas não abre espaço para outros documentos.
- **B. Campo "Documentos adicionais" com aviso (escolhida):** atende o pedido inicial; o aviso não impede envio indevido.
- C. Campo "Exames complementares": guardaria dados de saúde sem motivo concreto.

## Desenho
**`formulario_empregado.html`**
- Novo bloco após "Documentos Médicos". Ao escolher arquivos, cada um entra na lista com um
  campo "Descrição" (até 40 caracteres) e botão de remover.
- A validação impede o envio se algum arquivo estiver sem descrição.
- Pasta: `Novos-Empregados/{empresa}/{empregado}/Documentos-Adicionais/`.
- Nome do arquivo: `{empregado}_docAdicional_{descricao}_{n}_{datahora}.{ext}`, com a descrição
  sanitizada. Assim a equipe identifica o arquivo sem precisar de coluna nova.
- Registro em `arquivos` com `tipo_documento = 'docAdicional'`.
- "Limpar formulário" também limpa este campo.

**`app.js`**
- Incluir `Documentos-Adicionais/` nas pastas listadas para o tipo `empregado`.

**Falha de envio**
- Juntar os arquivos cujo upload falhou e mostrá-los no modal de sucesso, com a orientação de
  enviá-los à Scont por outro meio. O cadastro já foi salvo, e reenviar o formulário esbarra no
  CPF duplicado.

## Verificação
- Envio com 0, 1 e vários anexos; descrição vazia bloqueia; anexos aparecem no Gerenciador.
- Upload forçado a falhar: o modal lista o arquivo.
- O teste grava dados reais no Supabase, então combinar antes o registro de teste e apagá-lo depois.
