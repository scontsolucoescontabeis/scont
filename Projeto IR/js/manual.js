// IRPF — Manual do usuário (tela interna). Conteúdo estático; descreve só o que a ferramenta faz hoje.
IRPF.Manual = {
    tab(cab, linhas) {
        return `<div class="tabela-wrap"><table class="tabela"><thead><tr>${cab.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${
            linhas.map(l => `<tr>${l.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    },
    passos(lista) { return `<ol class="man-passos">${lista.map(x => `<li>${x}</li>`).join('')}</ol>`; },
    dica(t) { return `<div class="man-dica"><strong>Dica:</strong> ${t}</div>`; },
    atencao(t) { return `<div class="man-atencao"><strong>Atenção:</strong> ${t}</div>`; },

    secoes() {
        const T = this.tab, P = this.passos, D = this.dica, A = this.atencao;
        return [
        ['visao', '1. Visão geral', `
          <p>O módulo <strong>IRPF</strong> controla, do começo ao fim, o processo de declaração de Imposto de Renda de Pessoa Física dos clientes da SCONT: captação (inclusive por campanha de e-mail), contratação, coleta de documentos, elaboração, revisão, aprovação do cliente, transmissão, entrega, financeiro e pós-entrega.</p>
          <p><strong>O que a ferramenta faz:</strong> organiza o trabalho em 10 etapas, guarda os documentos com segurança, registra quem fez o quê (auditoria), controla honorários, avisa o cliente por e-mail e mostra a situação de tudo em um painel.</p>
          <p><strong>O que a ferramenta NÃO faz:</strong> não calcula imposto e não transmite a declaração à Receita. A declaração é elaborada e transmitida no programa oficial da Receita Federal; aqui você registra o resultado (modelo, resultado, valor, recibo) e anexa os arquivos.</p>
          ${A('A senha do gov.br do cliente <strong>nunca</strong> deve ser pedida, digitada ou guardada aqui. Para acessar o e-CAC em nome do cliente use a procuração eletrônica (campo “Procuração e-CAC” do contribuinte).')}
          <h4>Princípios que valem em toda a ferramenta</h4>
          <ul><li>Cada pessoa só vê e faz o que o seu papel permite. Essa regra é aplicada no próprio banco de dados, não só na tela.</li>
          <li>As regras de passagem entre etapas são verificadas pelo banco: se algo faltar, aparece a mensagem dizendo o quê.</li>
          <li>Tudo que importa fica no histórico e na auditoria, e a auditoria não pode ser alterada nem apagada.</li>
          <li>A transmissão da declaração <strong>nunca</strong> é bloqueada por pendência financeira.</li>
          <li>Datas aparecem como dd/mm/aaaa e valores em reais (R$ 1.234,56).</li></ul>`],

        ['acesso', '2. Como acessar', `
          ${P(['Entre no Portal SCONT com seu e-mail e senha.', 'Na tela inicial do portal, clique na ferramenta <strong>IRPF</strong>.', 'Se aparecer a mensagem “seu usuário tem acesso à ferramenta, mas ainda não tem um papel no IRPF”, peça ao administrador para cadastrá-lo na tela <strong>Equipe</strong>.', 'Se a ferramenta não aparecer no portal, o administrador precisa liberá-la em <strong>Gerenciar Acessos</strong>.'])}
          <p>No rodapé do menu lateral aparece o seu papel (“Papel: Preparador”, por exemplo). Se o papel estiver errado, avise o administrador.</p>
          ${D('O cliente <strong>não</strong> usa este login. Ele tem uma área própria, com login separado (veja a seção “Área do cliente”).')}`],

        ['papeis', '3. Papéis e o que cada um pode fazer', `
          ${T(['Papel', 'O que vê', 'O que faz'], [
            ['<strong>Administrador</strong>', 'Tudo', 'Tudo. Único que cadastra a equipe e papéis, define limites de desconto e parâmetros do exercício (inclusive importando a IN), e exclui processos em qualquer etapa. Pode autorizar exceções.'],
            ['<strong>Coordenador IR</strong>', 'Todos os processos, financeiro e painel', 'Atribui preparador e revisor, autoriza exceções nas regras de passagem, gere cobranças e parâmetros (exceto limites de desconto e exercício) e pode excluir contribuintes sem processo avançado. Não define o próprio limite de desconto.'],
            ['<strong>Preparador</strong>', 'Só os processos em que é o preparador', 'Faz triagem, confere documentos, elabora, registra aprovação, transmissão e entrega. Avança as etapas 03, 04, 05, 07, 08 e 09.'],
            ['<strong>Revisor</strong>', 'Só os processos em que é o revisor', 'Avalia o checklist de revisão e avança a etapa 06. Nunca revisa processo que ele mesmo preparou.'],
            ['<strong>Atendimento</strong>', 'Todos os processos e contribuintes', 'Cadastra contribuintes, monta e envia as campanhas de captação (e as exclui), abre processos, convida o cliente, registra contratação, envia comunicações. Avança as etapas 01, 02, 03 e 09.'],
            ['<strong>Financeiro</strong>', 'Todos os processos (leitura) e cobranças', 'Fatura, registra baixa, marca inadimplência e confere comprovantes. Não altera processos.'],
            ['<strong>Cliente externo</strong>', 'Só o próprio processo, na área do cliente', 'Envia documentos, aprova a prévia, baixa entregas publicadas, envia comprovante de pagamento.'],
          ])}
          ${A('Uma mesma pessoa não pode ser preparadora e revisora do mesmo processo. O banco recusa essa combinação.')}
          <p>Em alguns casos o botão aparece mesmo para quem não tem permissão; o banco recusa e a tela mostra a mensagem de recusa. Isso é esperado.</p>`],

        ['navegacao', '4. Navegação e tela principal', `
          <p>O menu lateral tem as telas abaixo (algumas só aparecem para quem tem permissão):</p>
          ${T(['Tela', 'Para que serve', 'Quem vê'], [
            ['Processos', 'Quadro (kanban) e lista de todos os processos do exercício', 'Todos da equipe'],
            ['Captação', 'Campanhas de e-mail para oferecer o serviço e captar interessados', 'Administrador, coordenador e atendimento'],
            ['Painel', 'Indicadores, carga da equipe, atrasos e exportação em CSV', 'Todos da equipe (cada um vê o que a sua permissão permite)'],
            ['Contribuintes', 'Cadastro dos clientes pessoa física', 'Todos da equipe (edição: administrador, coordenador, atendimento)'],
            ['Financeiro', 'Cobranças, parâmetros e exercício', 'Administrador, coordenador e financeiro'],
            ['Equipe', 'Papéis de cada usuário no IRPF', 'Administrador'],
            ['Manual', 'Este manual', 'Todos da equipe'],
          ])}
          <p>O módulo trabalha sempre com o <strong>exercício aberto</strong> (por exemplo, exercício 2027, ano-calendário 2026). Quando houver aviso no topo da tela dizendo “aguardando a Instrução Normativa da RFB”, as datas, lotes e limites daquele exercício ainda não foram parametrizados (veja “Parâmetros do exercício”).</p>
          <p>Mensagens de sucesso e de erro aparecem no topo da tela. Nos formulários, campos com asterisco (*) são obrigatórios.</p>`],

        ['contribuintes', '5. Contribuintes (cadastro dos clientes)', `
          <h4>Cadastrar um contribuinte</h4>
          ${P(['Abra <strong>Contribuintes</strong> e clique em <strong>+ Novo contribuinte</strong>.', 'Preencha nome completo, CPF (a máscara 000.000.000-00 é aplicada enquanto você digita), data de nascimento, e-mail e WhatsApp.', 'O CPF é validado (dígitos verificadores). CPF inválido ou já cadastrado é recusado.', 'Se o cliente tem empresa na SCONT, escolha a <strong>empresa vinculada</strong> (opcional).', 'Informe o status da <strong>procuração e-CAC</strong> (não possui, solicitada, ativa, vencida ou revogada) e a validade.', 'Clique em <strong>Salvar</strong>.'])}
          ${A('O e-mail do contribuinte é usado para convite e lembretes. Sem e-mail, o sistema não consegue avisar o cliente.')}
          <h4>Dados bancários</h4>
          <p>Dentro do contribuinte, preencha banco, agência, conta, tipo de conta (corrente, poupança ou pagamento) e chave PIX. Servem para a restituição ou o débito automático. Nunca registre senhas.</p>
          <h4>Dependentes</h4>
          <p>Use <strong>+ Dependente</strong> para cadastrar nome, CPF (opcional), parentesco e nascimento. Ao <strong>Remover</strong>, o dependente deixa de aparecer, mas o registro é preservado para a auditoria.</p>
          <h4>Convidar o cliente para a área própria</h4>
          ${P(['Abra o contribuinte e vá em <strong>Área do cliente</strong>.', 'Confira o e-mail e clique em <strong>Convidar</strong>.', 'O cliente recebe um e-mail para definir a própria senha. A SCONT nunca vê nem define a senha dele.'])}
          ${D('Se aparecer a mensagem de que o e-mail já pertence à equipe ou a outro portal, use outro e-mail para o cliente: a área do IRPF é separada.')}
          <p>Pode reenviar o convite quantas vezes for preciso (por exemplo, se o link expirou).</p>
          <p>O e-mail do convite e o de “esqueci a senha” são o mesmo modelo, em português e com a identidade da SCONT: assunto <strong>“Redefinição de senha — Scont”</strong>, botão <strong>Definir nova senha</strong>, aviso de que o link vale por tempo limitado e pode ser usado uma vez, e orientação para ignorar o e-mail se a pessoa não pediu. É o mesmo modelo usado pelos usuários do Portal SCONT. Peça ao cliente para olhar também a caixa de spam.</p>`],

        ['captacao', '6. Captação por campanha de e-mail (etapa 01)', `
          <p>A tela <strong>Captação</strong> oferece o serviço de IRPF aos clientes por e-mail. Quem confirma interesse preenche um cadastro online e <strong>o processo já nasce na etapa 02 (Proposta e contratação)</strong>, com a triagem e o checklist de documentos prontos.</p>
          <h4>Montar e enviar uma campanha</h4>
          ${P(['Abra <strong>Captação</strong> e clique em <strong>+ Nova campanha</strong>.', 'Preencha o nome, o assunto e a mensagem. Use <code>{{nome}}</code> para o primeiro nome do destinatário. A saudação, o botão de resposta e o rodapé vêm do modelo padrão dos e-mails do IRPF, sem aviso de descadastro.', 'Dentro da campanha, monte a lista: <strong>+ De contribuintes</strong> (cadastro do IRPF com e-mail), <strong>+ Da Mala Direta</strong> (contatos já cadastrados lá) ou <strong>+ Colar lista</strong> (uma pessoa por linha, <code>Nome;email</code>). Repetidos e e-mails inválidos são ignorados.', 'Clique em <strong>Ativar campanha</strong>. Os links só funcionam com a campanha ativa.', 'Clique em <strong>Enviar e-mails</strong> e confirme. O envio é feito um a um e o resultado aparece na lista (Enviado ou Falhou). Quem falhou pode ser reenviado pelo mesmo botão.'])}
          ${A('O envio não pode ser desfeito. Confira assunto, mensagem e lista antes de confirmar. Quem já recebeu ou disse que não tem interesse não recebe de novo.')}
          <h4>O que o cliente vê</h4>
          <p>O e-mail traz dois botões, cada um com um link próprio (individual e secreto): <strong>Tenho interesse</strong>, que abre direto o formulário, e <strong>Não tenho interesse</strong>, que abre a página para confirmar a recusa. Se tiver interesse, o cliente preenche nome, CPF, data de nascimento, e-mail, WhatsApp, o que teve no ano (perfis da triagem) e marca a autorização LGPD. Ao enviar, o sistema:</p>
          <ul><li>cria o contribuinte (ou reaproveita o que já existe com o mesmo CPF, sem alterar os dados dele);</li><li>abre o processo do exercício e grava a triagem;</li><li>gera o checklist de documentos e leva o processo à <strong>etapa 02</strong>;</li><li>registra o consentimento (data e versão do termo) e a captação na auditoria.</li></ul>
          <p>Se o contribuinte já tinha processo original no exercício, nada é duplicado: o destinatário é só vinculado ao processo existente.</p>
          <h4>Procuração do e-CAC e envio de documentos pelo cliente</h4>
          <ul><li><strong>Passo a passo da procuração:</strong> o formulário traz um aviso com o link <em>Veja o passo a passo</em>. A página explica como atualizar o nível da conta gov.br (prata ou ouro), entrar no e-CAC e cadastrar a procuração eletrônica, e reforça que a SCONT <strong>nunca</strong> pede a senha do gov.br. Os dados do outorgado (nome e CPF/CNPJ da SCONT) aparecem ali depois de preenchidos em <strong>Financeiro → Parâmetros → Procuração no e-CAC</strong> (administrador ou coordenador). Enquanto estiverem vazios, a página diz que a equipe enviará esses dados.</li>
          <li><strong>Documentos:</strong> ao salvar o cadastro, o cliente pode enviar os documentos, escolhendo o tipo (comprovante de rendimentos anual, informe bancário ou de investimentos, documento financeiro, despesas médicas, educação, declaração do ano anterior, bens e direitos, outros). Aceita PDF, JPG e PNG, de até 10 MB cada, até 30 arquivos. Ele pode voltar ao mesmo link para enviar mais.</li>
          <li><strong>Onde aparecem:</strong> na aba <strong>Documentos</strong> do processo, como itens “Captação — tipo: nome do arquivo”, já com a situação <em>Recebido</em> e <strong>não obrigatórios</strong>. Confira e aceite ou rejeite como os demais. O sistema confere o conteúdo real do arquivo, não só a extensão.</li>
          <li>Depois que o processo passa da etapa 04, o envio pelo link é encerrado e o cliente usa a área do cliente.</li></ul>
          <h4>Acompanhar</h4>
          <p>A lista da campanha mostra, por pessoa, o envio e a resposta (Interessado, com link para o processo, ou Sem interesse). Os cartões do topo somam lista, enviados, falhas, interessados, sem interesse e sem resposta. Depois da captação, siga com o honorário e o aceite na etapa 02.</p>
          <h4>Regras da lista e da campanha</h4>
          <ul><li>O mesmo e-mail não entra duas vezes na mesma campanha (maiúsculas e minúsculas não importam).</li>
          <li>Só dá para <strong>remover</strong> da lista quem ainda não recebeu o e-mail.</li>
          <li>Campanha em <strong>rascunho</strong> não envia nada e os links não funcionam. <strong>Ativa</strong> permite enviar e responder. <strong>Encerrada</strong> derruba todos os links; use <strong>Reabrir</strong> se precisar voltar atrás.</li>
          <li>Editar a mensagem depois do envio não altera o que já foi enviado; vale só para os próximos envios.</li>
          <li>Quem respondeu “Não tenho interesse” não recebe novo envio da campanha. O envio individual falho pode ser repetido pelo botão <strong>Enviar e-mails</strong>.</li></ul>
          <h4>O e-mail enviado</h4>
          <p>O e-mail usa o mesmo modelo dos lembretes do IRPF: cabeçalho e rodapé da SCONT, o título (o assunto da campanha), “Olá, nome”, a sua mensagem e dois botões, como na Mala Direta: <strong>Tenho interesse</strong> (abre direto o formulário de captação) e <strong>Não tenho interesse</strong> (abre a página, onde o cliente confirma a recusa com um clique; só abrir o e-mail não registra nada). A saudação já vem pronta, então não a escreva na mensagem. Não há aviso de descadastro; quem não quiser, recusa na própria página. Escreva a mensagem de forma direta e evite excesso de maiúsculas, pontos de exclamação e palavras de venda.</p>
          <h4>Se o e-mail cair em Promoções ou Spam</h4>
          <p>O Gmail decide a aba para cada pessoa e não há garantia de caixa de entrada. A entrega melhora quando o domínio da SCONT está autenticado na ferramenta de envio e o remetente é um endereço do próprio domínio; isso é ajuste de DNS e de configuração, feito pelo administrador. Enquanto isso, oriente o destinatário a procurar em Promoções e Spam e a marcar a mensagem como “não é promoção” ou “não é spam”.</p>
          <h4>Mensagens que o cliente pode ver na página pública</h4>
          ${T(['Mensagem', 'Significa'], [
            ['Este link não é válido ou a campanha foi encerrada', 'Link errado, e-mail ainda não enviado ou campanha encerrada.'],
            ['Já recebemos o seu cadastro', 'O cliente já tinha confirmado o interesse; nada é duplicado.'],
            ['Você informou que não tem interesse', 'Recusa anterior registrada.'],
            ['CPF inválido / E-mail inválido / Data de nascimento inválida', 'O formulário confere os dados antes de salvar.'],
            ['Marque a autorização para continuar', 'A autorização LGPD é obrigatória.']])}
          ${D('Encerre a campanha quando terminar: os links já enviados deixam de funcionar.')}
          ${A('O Gmail pode mandar o e-mail para a aba “Promoções” ou “Spam”, principalmente se o remetente não for um endereço do domínio da SCONT autenticado. Avise os destinatários para procurar também nessas abas e marcar o e-mail como “não é promoção”.')}`],

        ['processos', '7. Processos: quadro e lista', `
          <h4>Mover o processo arrastando</h4>
          <p>No <strong>Quadro</strong>, segure o cartão com o mouse e solte na coluna da etapa de destino. Clicar no cartão continua abrindo o processo. As regras são as mesmas do botão <strong>Mover etapa</strong>:</p>
          <ul><li><strong>Avançar:</strong> só uma etapa por vez (solte na coluna seguinte). Se faltar algo exigido pela etapa (por exemplo, documentos obrigatórios), a mensagem aparece; administrador e coordenador podem autorizar uma <strong>exceção</strong>, com motivo, que fica na auditoria.</li>
          <li><strong>Voltar:</strong> pode soltar em qualquer etapa anterior; o sistema pede o <strong>motivo</strong> do retorno.</li>
          <li>Processo <em>Pendente do cliente</em>, dispensado ou cancelado não muda de etapa: retome-o antes.</li>
          <li>Quem não pode movimentar (por exemplo, financeiro) não vê o cartão como arrastável. O banco confere o direito de cada papel em cada etapa.</li></ul>
          <h4>Renovar clientes de um exercício anterior</h4>
          <p>Na virada do ano, em vez de cadastrar tudo de novo, use <strong>Renovar clientes</strong> (administrador, coordenador e atendimento). Selecione antes, no filtro, o <strong>exercício novo</strong>; o botão cria processos <em>nele</em> a partir de outro exercício.</p>
          ${P(['Abra <strong>Processos</strong> e escolha o exercício de destino (o novo) no filtro do topo.','Clique em <strong>Renovar clientes</strong> e escolha o exercício de origem (por padrão, o anterior).','Confira a lista. Já vêm marcados os elegíveis; ficam bloqueados, com o motivo, os processos cancelados ou dispensados na origem, os contribuintes inativos e quem já tem processo no exercício novo.','Desmarque quem não será renovado e clique em <strong>Criar processos</strong>.'])}
          ${T(['O que é mantido', 'O que NÃO é copiado'], [['Contribuinte (cadastro, dependentes, dados bancários), preparador e revisor (se ainda estiverem ativos na equipe), prioridade e as respostas da triagem.', 'Documentos e arquivos, honorários e cobranças, resultado, aceite, aprovação do cliente, recibo e entregas.']])}
          ${A('Os processos novos nascem na <strong>etapa 01</strong>. A triagem vem pré-preenchida, mas <strong>não concluída</strong>: confirme o perfil do novo ano-calendário com o cliente antes de avançar. Honorário e aceite precisam ser definidos de novo. Repetir a renovação não duplica ninguém. O processo novo guarda a ligação com o do ano anterior, e a operação fica na auditoria.')}
          <p>A tela <strong>Processos</strong> mostra todos os processos do exercício. Há duas visões, que se alternam pelo botão no topo:</p>
          <ul><li><strong>Quadro:</strong> uma coluna por etapa (01 a 10). Cada cartão traz o contribuinte, o preparador, o prazo interno e marcações como <em>Pendente do cliente</em> e <em>SLA vencido</em>. Clique no cartão para abrir.</li>
          <li><strong>Lista:</strong> tabela com contribuinte, etapa, situação, preparador, prazo interno e SLA.</li></ul>
          <p>Use a <strong>busca</strong> por nome e os filtros de <strong>preparador</strong> e <strong>situação</strong> para encontrar o que precisa.</p>
          <h4>Abrir um novo processo</h4>
          ${P(['Clique em <strong>+ Novo processo</strong> (administrador, coordenador e atendimento).', 'Escolha o contribuinte, o tipo de declaração, o preparador (pode deixar “A definir”), a prioridade e o prazo interno.', 'Clique em <strong>Salvar</strong>. O processo nasce na etapa 01.'])}
          ${T(['Tipo de declaração', 'Quando usar'], [
            ['Original', 'Declaração normal do exercício.'], ['Retificadora', 'Corrige uma declaração já entregue. É aberta pela aba Pós-entrega do processo original e fica vinculada a ele.'],
            ['Espólio — inicial / intermediária / final', 'Contribuinte falecido.'], ['Saída definitiva', 'Contribuinte que deixou o país em definitivo.']])}
          ${A('Só pode existir um processo “principal” por contribuinte, exercício e tipo (retificadoras e intermediárias podem repetir). Se o sistema recusar, já existe um processo ativo igual.')}
          <h4>Marcas</h4>
          <ul><li><strong>SLA vencido:</strong> o prazo da etapa passou. O SLA fica pausado enquanto o processo está “Pendente do cliente”.</li>
          <li><strong>Complexidade</strong> (baixa, média, alta): calculada pela triagem a partir dos perfis marcados.</li></ul>`],

        ['detalhe', '8. Dentro do processo (abas)', `
          <p>Ao abrir um processo você vê, no alto, o contribuinte (CPF mascarado), o exercício, o tipo, a etapa, a situação, o preparador, o revisor, a prioridade, o prazo interno e o SLA. Abaixo ficam as abas:</p>
          ${T(['Aba', 'Conteúdo'], [
            ['Resumo', 'Andamento (mover etapa, situação, responsáveis), contratação e honorário, aprovação por outro canal, alertas da triagem.'],
            ['Triagem', 'Perfil do contribuinte (o que ele teve no ano) e rendimentos para os alertas.'],
            ['Documentos', 'Checklist de documentos: anexar, aceitar, rejeitar, não se aplica.'],
            ['Declaração e entrega', 'Resumo da elaboração, transmissão, arquivos, notificação ao cliente.'],
            ['Revisão', 'Checklist de revisão técnica.'],
            ['Comunicações', 'Envio de e-mails ao cliente e histórico.'],
            ['Pós-entrega', 'Malha, restituição, cotas e retificadora (a partir da etapa 09).'],
            ['Histórico e comentários', 'Comentários internos ou visíveis ao cliente e histórico de etapas.'],
          ])}`],

        ['fluxo', '9. As 10 etapas e as regras de passagem', `
          <p>O processo avança <strong>uma etapa por vez</strong>. Para avançar, a regra da etapa precisa estar satisfeita; se não estiver, aparece a mensagem com o motivo. Voltar é permitido, mas <strong>exige motivo</strong>.</p>
          ${T(['Etapa', 'Quem avança', 'Para sair desta etapa é preciso'], [
            ['01 Captação / Renovação', 'Atendimento (e coordenação)', 'Triagem (perfil) preenchida. Ao sair, o checklist de documentos é gerado automaticamente.'],
            ['02 Proposta e contratação', 'Atendimento', 'Honorário definido (ou cortesia) e aceite da contratação registrado.'],
            ['03 Coleta de documentos', 'Atendimento / Preparador', 'Todos os documentos obrigatórios recebidos (ou marcados “não se aplica” com justificativa).'],
            ['04 Conferência de documentos', 'Preparador', 'Nenhum documento obrigatório pendente de conferência (aceito ou rejeitado).'],
            ['05 Elaboração', 'Preparador', 'Resumo da elaboração completo (modelo, resultado e valor) e revisor definido.'],
            ['06 Revisão técnica', 'Revisor', 'Checklist de revisão todo avaliado e sem itens “não conforme”.'],
            ['07 Aprovação do cliente', 'Preparador', 'Aprovação do cliente registrada (pelo cliente na área dele ou por outro canal).'],
            ['08 Transmissão', 'Preparador', 'Nº do recibo e data/hora da transmissão informados e PDFs da declaração e do recibo anexados.'],
            ['09 Entrega ao cliente', 'Preparador / Atendimento', 'Declaração e recibo publicados ao cliente; DARF/cotas publicados (ou débito automático) se houver imposto a pagar; cliente notificado; financeiro quitado.'],
            ['10 Concluído', 'Sistema', 'Etapa final. Não avança mais.'],
          ])}
          ${D('Processos criados pela captação por campanha já chegam na <strong>etapa 02</strong>, com triagem preenchida e checklist gerado. Siga direto para o honorário e o aceite.')}
          <h4>Mover etapa</h4>
          ${P(['Na aba <strong>Resumo</strong>, clique em <strong>Mover etapa…</strong>.', 'A etapa seguinte já vem selecionada. Para voltar, escolha uma etapa anterior e escreva o <strong>motivo</strong>.', 'Clique em <strong>Mover</strong>. Se a regra não estiver satisfeita, a mensagem diz o que falta.'])}
          <h4>Exceção (coordenador e administrador)</h4>
          <p>Quando uma regra de passagem não está satisfeita, o coordenador e o administrador veem a opção de <strong>autorizar uma exceção</strong>. É obrigatório escrever o motivo. A exceção aparece no histórico do processo (“Exceção autorizada”) e na auditoria com o nome de quem autorizou.</p>
          ${A('A exceção serve para casos pontuais. Não é possível concluir o processo sem o recibo da transmissão anexado.')}`],

        ['situacoes', '10. Situação do processo (ativo, pendente, dispensado, cancelado)', `
          ${T(['Situação', 'Significado'], [
            ['Ativo', 'Em andamento normal.'],
            ['Pendente do cliente', 'Aguardando algo do cliente. <strong>Pausa o SLA</strong> e habilita os lembretes automáticos por e-mail. Não é possível mudar de etapa enquanto estiver pendente: retome antes.'],
            ['Dispensado', 'O cliente não precisa mais da declaração.'],
            ['Cancelado', 'Processo encerrado sem entrega.']])}
          ${P(['Na aba <strong>Resumo</strong>, clique em <strong>Alterar situação…</strong>.', 'Escolha a nova situação e escreva o motivo (obrigatório para qualquer situação diferente de “Ativo”).', 'Salve.'])}
          <h4>Responsáveis, prioridade e prazo</h4>
          <p>Em <strong>Responsáveis e prazo…</strong> (coordenador e administrador) escolha o preparador e o revisor (precisam ser pessoas diferentes), a prioridade e o prazo interno. Só coordenador e administrador atribuem responsáveis.</p>`],

        ['triagem', '11. Triagem (perfil do contribuinte)', `
          <p>A triagem diz o que o contribuinte teve no ano (assalariado, autônomo, aluguéis, renda variável, criptoativos, ganho de capital, previdência privada, despesas médicas, educação, dependentes, pensão alimentícia, atividade rural, exterior, doações e heranças, empréstimos, sócio de empresa).</p>
          ${P(['Abra a aba <strong>Triagem</strong>.', 'Marque os perfis que se aplicam. Cada perfil tem um peso.', 'Informe, se souber, os <strong>rendimentos totais no ano</strong> e o <strong>maior dividendo mensal de uma mesma PJ</strong> (campos de valor com máscara de moeda).', 'Marque se o contribuinte possivelmente se enquadra na faixa de redução do imposto.', 'Clique em <strong>Salvar triagem</strong>.'])}
          <p>O sistema soma os pesos e define a <strong>complexidade</strong> (baixa, média ou alta). Esse resultado orienta a equipe e sugere o valor-base do honorário.</p>
          <p>Os perfis marcados determinam <strong>quais documentos o checklist vai pedir</strong> ao cliente. Se a triagem mudar depois que o checklist foi gerado, avise a coordenação para conferir os documentos pedidos.</p>
          ${A('Os alertas da triagem (rendimentos e dividendos acima dos limiares, possível faixa de redução) apenas orientam a conferência. <strong>Não são cálculo de imposto.</strong> Limiares não definidos pela SCONT aparecem como “aguardando definição” e não disparam alerta.')}`],

        ['documentos', '12. Documentos e checklist', `
          <p>Ao sair da etapa 01 o sistema gera o checklist com os documentos básicos (declaração e recibo do ano anterior, informes de rendimentos, dados bancários, documento de identificação) e os específicos dos perfis marcados.</p>
          ${T(['Situação do documento', 'Significado'], [
            ['Pendente', 'Ainda não enviado.'], ['Recebido — em análise', 'Arquivo anexado, aguardando conferência.'],
            ['Aceito', 'Conferido e correto.'], ['Precisa reenviar (rejeitado)', 'Há motivo de rejeição que o cliente vê.'], ['Não se aplica', 'Dispensado, com justificativa.']])}
          <h4>Operações (aba Documentos)</h4>
          ${P(['<strong>Anexar arquivo</strong> / <strong>Substituir arquivo</strong>: escolha o arquivo no computador (PDF, JPG, PNG, XLSX, XML ou DEC, até 15 MB). O documento passa para “Recebido”.', '<strong>Aceitar</strong>: confirma a conferência. Documento recebido ou aceito precisa ter arquivo.', '<strong>Rejeitar</strong>: informe o motivo; ele aparece para o cliente, que reenvia.', '<strong>Não se aplica</strong>: escreva a justificativa. Conta como resolvido.', '<strong>Baixar</strong>: abre o arquivo por um link temporário de 5 minutos. Todo download fica registrado na auditoria.', '<strong>+ Anexar arquivo</strong> (no rodapé): documento extra que não está no checklist.'])}
          <p>O título mostra “Checklist · X de Y obrigatórios resolvidos”. Para avançar da etapa 03, todos os obrigatórios precisam estar recebidos ou “não se aplica”; para avançar da 04, nenhum pode ficar aguardando conferência.</p>
          ${D('Use os comentários (aba Histórico) com a opção “Visível para o cliente” para explicar ao cliente o que está faltando.')}`],

        ['contratacao', '13. Contratação, honorário e aceite (etapa 02)', `
          ${P(['Na aba <strong>Resumo</strong>, bloco <strong>Contratação e honorário</strong>, clique em <strong>Definir honorário</strong> (administrador, coordenador, financeiro; atendimento registra o aceite).', 'O valor-base da tabela de honorários para a complexidade do processo é sugerido, se a SCONT já o tiver preenchido. Ajuste se precisar.', 'Informe o desconto (se houver), o vencimento e a descrição. Valores com máscara de moeda.', 'Salve. Depois clique em <strong>Registrar aceite</strong> informando o canal (por exemplo, e-mail ou WhatsApp) em que o cliente aceitou a contratação.'])}
          <p>Desconto acima do limite autorizado para o seu papel é <strong>recusado</strong>. Os limites são definidos só pelo administrador. Quem não tem limite definido não concede desconto. Honorário como <strong>cortesia</strong> também satisfaz a regra da etapa 02.</p>
          ${A('Cobrança só pode ser criada a partir da etapa 02.')}`],

        ['elaboracao', '14. Elaboração, revisão e aprovação (etapas 05 a 07)', `
          <h4>Elaboração (etapa 05)</h4>
          <p>A declaração é feita no programa da Receita. Na aba <strong>Declaração e entrega</strong>, bloco <strong>Resumo da elaboração</strong>, registre:</p>
          <ul><li><strong>Modelo:</strong> completa ou simplificada.</li><li><strong>Resultado:</strong> a restituir, a pagar ou sem saldo, e o <strong>valor do resultado</strong> (digitado como aparece no programa).</li><li><strong>Nº de cotas</strong> (se a pagar) e se haverá <strong>débito automático</strong>.</li></ul>
          <p>Clique em <strong>Salvar resumo</strong>. Para avançar, o revisor precisa estar definido.</p>
          <h4>Revisão técnica (etapa 06)</h4>
          ${P(['O checklist de revisão é gerado ao sair da etapa 05.', 'O revisor abre a aba <strong>Revisão</strong> e marca cada item como <strong>Conforme</strong>, <strong>Não conforme</strong> (com observação) ou <strong>Não se aplica</strong>.', 'Se houver item não conforme, use <strong>Devolver à elaboração (etapa 05)</strong>. O preparador corrige e o ciclo recomeça.', 'Com todos os itens avaliados e conformes, o revisor avança a etapa 06.'])}
          <h4>Aprovação do cliente (etapa 07)</h4>
          <p>O cliente vê a prévia na área dele e clica para aprovar. Se ele aprovar por outro canal (e-mail, WhatsApp, presencial), use <strong>Registrar aprovação por outro canal</strong> no Resumo, informando o canal. A aprovação fica registrada com data, canal e responsável.</p>`],

        ['transmissao', '15. Transmissão e entrega (etapas 08 e 09)', `
          <h4>Transmissão</h4>
          ${P(['Transmita a declaração no programa da Receita (fora do portal).', 'Na aba <strong>Declaração e entrega</strong>, bloco <strong>Transmissão</strong>, informe o <strong>nº do recibo</strong> e a <strong>data/hora</strong> e clique em <strong>Salvar transmissão</strong>.', 'Em <strong>Arquivos da declaração</strong>, use <strong>+ Anexar arquivo</strong> para subir o PDF da declaração e o PDF do recibo (tipos: Declaração, Recibo de entrega, DARF / cotas, Comprovante de débito automático, Outro).'])}
          <h4>Entrega ao cliente</h4>
          ${P(['Em cada arquivo que o cliente deve receber, clique em <strong>Publicar ao cliente</strong>. Só o que foi publicado aparece na área do cliente.', '<strong>Retirar</strong> tira a publicação (o arquivo continua guardado).', 'Se houver imposto a pagar, publique também o DARF/cotas ou marque débito automático.', 'Envie a notificação (aba Comunicações, tipo “Declaração entregue”) e clique em <strong>Registrar notificação ao cliente</strong>.', 'Para concluir (etapa 10) o financeiro precisa estar quitado (pago ou cortesia). Sem isso, só coordenador ou administrador concluem, por exceção justificada.'])}
          ${A('Não é possível concluir o processo sem o recibo anexado.')}
          <p>Se a SCONT ativou o bloqueio de download até o pagamento, o cliente só consegue baixar a declaração e o recibo depois da confirmação do pagamento (isso vale apenas para o <em>download</em>).</p>`],

        ['financeiro', '16. Financeiro', `
          <p>Tela para administrador, coordenador e financeiro. Aba <strong>Cobranças</strong>:</p>
          <ul><li>Cartões com <strong>total faturado</strong>, <strong>recebido</strong> e <strong>em atraso</strong>.</li><li>Filtros por contribuinte, status e “só em atraso”.</li><li>Clique no nome para abrir o processo ou em <strong>Gerir</strong> para atuar na cobrança.</li></ul>
          <h4>Gerir uma cobrança</h4>
          ${T(['Ação', 'Quando usar'], [
            ['Faturar', 'Cobrança emitida ao cliente.'], ['Registrar pagamento total', 'Cliente pagou tudo. O valor pago assume o líquido se você deixar em branco.'],
            ['Registrar pagamento parcial', 'Informe o valor pago (obrigatório).'], ['Marcar inadimplente', 'Venceu e não pagou.'], ['Cortesia', 'Sem cobrança.']])}
          <p>Ajuste vencimento, forma de pagamento, desconto, valor pago e data do pagamento no mesmo formulário.</p>
          <h4>Inadimplência</h4>
          <p>O sistema <strong>não</strong> detecta inadimplência sozinho. Use o botão <strong>Marcar vencidas como inadimplentes</strong> para marcar, de uma vez, todas as cobranças vencidas e em aberto.</p>
          <h4>Comprovante enviado pelo cliente</h4>
          <p>Quando o cliente envia um comprovante, a cobrança mostra a marca <em>Comprovante</em>. Abra pelo botão correspondente em Gerir (link temporário e auditado), confira e registre a baixa. <strong>Só o financeiro baixa</strong>; o envio do cliente nunca muda o status.</p>
          <h4>Aba Parâmetros</h4>
          ${T(['Parâmetro', 'Quem altera', 'Efeito'], [
            ['Limite de desconto por papel (%)', 'Somente administrador', 'Máximo de desconto que coordenador, financeiro e atendimento concedem. Vazio = não concede.'],
            ['Política de cobrança', 'Administrador, coordenador', 'Registro da política (antecipado, parcial, na entrega). Hoje é só informativo.'],
            ['Dias entre lembretes / máximo de lembretes', 'Administrador, coordenador', 'Cadência dos lembretes automáticos por e-mail. Sem os dois valores, nada é enviado.'],
            ['Retenção de documentos (meses)', 'Administrador, coordenador', 'Prazo de guarda. Validar com o jurídico.'],
            ['Bloquear download até o pagamento', 'Somente administrador', 'Por exercício. Só afeta o download do cliente.'],
            ['Tabela de honorários', 'Administrador, coordenador', 'Valor-base por complexidade e adicionais. Sem valores pré-definidos.']])}`],

        ['exercicio', '17. Parâmetros do exercício', `
          <p>Em <strong>Financeiro → Parâmetros → aba Exercício</strong> (somente o administrador grava). Configura o exercício selecionado:</p>
          <h4>Importar a Instrução Normativa (preenchimento automático)</h4>
          <p>Quando a IN da RFB for publicada, use o cartão <strong>Importar a Instrução Normativa</strong> no topo da aba: envie o PDF (ou TXT), ou cole o texto, e clique em <strong>Analisar</strong>.</p>
          ${P(['O sistema propõe: referência normativa, prazo de entrega, lotes de restituição, vencimentos das cotas e limites de obrigatoriedade (rendimentos tributáveis, isentos, receita rural, bens e direitos, ganho de capital).',
            'Abre uma tela de conferência com o <strong>trecho da norma</strong> de onde cada valor saiu. Desmarque o que estiver errado.',
            'Clique em <strong>Aplicar nos campos</strong>. Isso só preenche o formulário; <strong>nada é gravado</strong> até você clicar em <strong>Salvar exercício</strong>.',
            'Confira as datas e os valores com a norma, marque “Parâmetros definidos conforme a IN publicada” e salve.'])}
          ${A('A leitura é automática e depende do texto da norma. Sempre confira os valores. Lotes e cotas aplicados substituem os atuais. Os limiares de alerta da triagem (tributação mínima e dividendos) não vêm da IN e continuam manuais. PDF escaneado (imagem) não é lido: cole o texto.')}
          ${T(['Campo', 'Para que serve'], [
            ['Início e fim da entrega', 'Prazo oficial de entrega das declarações.'], ['Referência normativa', 'Número da Instrução Normativa da RFB que fixou as regras.'],
            ['Situação do exercício', 'Planejado, aberto ou encerrado.'], ['Lotes de restituição', 'Número e data de cada lote (botão “+ Lote”).'],
            ['Vencimentos das cotas', 'Número e data de cada cota (botão “+ Cota”).'], ['Limiares de alerta', 'Valores em reais que disparam os alertas da triagem. Só alertam se estiverem preenchidos.'],
            ['Valores conferidos na norma', 'Retira a marca “a confirmar na norma” dos limiares.'], ['Limites de obrigatoriedade', 'Estrutura em JSON conforme a norma (campo avançado).'],
            ['Parâmetros definidos conforme a IN publicada', 'Ao marcar e salvar, o aviso “aguardando a IN” desaparece.']])}
          ${A('Nenhum valor legal vem preenchido pelo sistema: o que for digitado é o que vale. Confira sempre na norma publicada.')}`],

        ['comunicacoes', '18. Comunicações e lembretes por e-mail', `
          <h4>Envio manual</h4>
          ${P(['Abra o processo e a aba <strong>Comunicações</strong>.', 'Confira o e-mail de destino.', 'Escolha o tipo: lembrete de pendência, lembrete de honorários em aberto, prévia pronta, declaração entregue ou aviso geral.', 'Clique em <strong>Enviar e-mail</strong>.'])}
          <p>Quem envia: administrador, coordenador e atendimento. O texto é padronizado e <strong>não leva CPF, valores nem senha</strong>. Cada envio (ou falha) aparece no histórico da aba, com quem enviou e quando.</p>
          <h4>Lembretes automáticos</h4>
          <p>Todo dia, de manhã, o sistema envia lembretes de <strong>pendência</strong> (processos “Pendente do cliente”) e de <strong>honorários vencidos</strong>, respeitando o intervalo e o máximo definidos em Financeiro → Parâmetros. Nada é enviado se a cadência não estiver definida, se o contribuinte estiver inativo ou sem e-mail.</p>
          ${A('WhatsApp ainda não está habilitado: o canal será definido pela SCONT. Por enquanto, a notificação é só por e-mail.')}`],

        ['painel', '19. Painel e relatório', `
          <p>O <strong>Painel</strong> mostra, para o exercício: total de processos, em andamento, transmitidos, concluídos, pendentes do cliente, SLA vencido, prazo interno vencido e falhas de e-mail. Traz também processos por etapa, carga por preparador, fila por revisor, resumo financeiro (apenas para quem tem acesso) e a lista “Atenção agora”, com clique direto no processo.</p>
          <p>O botão <strong>Exportar CSV</strong> baixa uma planilha com contribuinte, tipo, etapa, situação, prioridade, complexidade, responsáveis, prazos e resultado. O arquivo <strong>não contém CPF</strong> e abre direto no Excel. Cada pessoa exporta apenas o que tem permissão de ver.</p>`],

        ['pos', '20. Pós-entrega', `
          <p>A aba <strong>Pós-entrega</strong> aparece a partir da etapa 09.</p>
          <ul><li><strong>Malha fina:</strong> situação (sem pendência, retida, em análise, regularizada) e data da última consulta.</li>
          <li><strong>Restituição:</strong> lote e valor restituído.</li>
          <li><strong>Cotas do imposto a pagar:</strong> número, vencimento, valor, paga/em aberto. Use <strong>Adicionar cota</strong> e <strong>Editar</strong> (o número da cota vai de 1 a 12).</li>
          <li><strong>Retificadora:</strong> <strong>Abrir retificadora</strong> cria um novo processo, na etapa 01, vinculado ao original, que continua intacto.</li></ul>
          <p>Só a equipe com permissão de edição grava. O cliente apenas lê o próprio processo.</p>`],

        ['cliente', '21. Área do cliente (para orientar o cliente)', `
          <p>O cliente acessa uma área própria, <strong>separada</strong> do Portal SCONT e do Portal do Cliente das empresas. Passo a passo para orientá-lo:</p>
          ${P(['Receber o e-mail “Redefinição de senha — Scont” (convite) e clicar em <strong>Definir nova senha</strong>. Se não achar, olhar o spam.', 'Entrar com e-mail e senha. Se esquecer, usar “primeiro acesso / esqueci a senha”.', 'No primeiro acesso, ler e aceitar o <strong>termo de ciência LGPD</strong>.', 'Acompanhar a etapa do processo.', 'Enviar os documentos do checklist (cada item tem uma orientação em linguagem simples) e reenviar os rejeitados.', 'Aprovar a prévia quando estiver na etapa 07.', 'Baixar a declaração e o recibo publicados, e o DARF/cotas.', 'Em “Honorários”, ver o valor e enviar o <strong>comprovante</strong> do pagamento.', 'Trocar mensagens: comentários marcados como visíveis ao cliente aparecem lá.'])}
          ${D('Se o cliente diz que não vê nada, confira se o e-mail do contribuinte está correto, se o convite foi enviado e se os arquivos foram <strong>publicados</strong> (Declaração e entrega → Publicar ao cliente).')}`],

        ['equipe', '22. Equipe e papéis (administrador)', `
          ${P(['Abra <strong>Equipe</strong>. A lista traz usuários do Portal com acesso à ferramenta IRPF.', 'Escolha o papel de cada um: Administrador, Coordenador IR, Preparador, Revisor, Atendimento ou Financeiro.', 'Salve.'])}
          <p>A pessoa precisa ter o acesso à ferramenta liberado antes, em <strong>Gerenciar Acessos</strong> do portal. Para tirar alguém do IRPF, remova o papel ou o acesso.</p>`],
        ['auditoria', '23. Auditoria (administrador)', `
          <p>A tela <strong>Auditoria</strong> (menu lateral) é <strong>exclusiva do administrador</strong>: o banco recusa qualquer outro papel. Ela mostra todo o histórico de alterações do IRPF — quem fez, o quê, em qual cliente e quando. O registro não pode ser editado nem apagado.</p>
          <h4>Como filtrar (os filtros se aplicam sozinhos, sem botão “buscar”)</h4>
          ${T(['Filtro', 'Como usar'], [
            ['Período', 'Botões <strong>Hoje</strong>, <strong>7 dias</strong>, <strong>30 dias</strong>, <strong>Tudo</strong> ou <strong>Período…</strong> (escolha as datas).'],
            ['Cliente', 'Digite o nome e escolha na lista. Traz tudo o que aconteceu com aquele cliente: cadastro, processo, documentos, cobranças, e-mails e downloads.'],
            ['Usuário', 'Escolha a pessoa da equipe. O número ao lado é a quantidade de registros dela.'],
            ['O que aconteceu', 'Criou, Alterou, Excluiu, Etapas e exceções, Documentos e downloads, Comunicações ou Ações do cliente e captação.'],
            ['Objeto', 'Processo, Contribuinte, Documento, Cobrança, Campanha, Parâmetro etc.'],
            ['Busca livre', 'Procura por cliente, usuário, ação ou texto dos detalhes.']])}
          ${P(['<strong>Atalho:</strong> clique no nome do cliente ou do usuário em qualquer linha para filtrar só por ele.','Os filtros ativos aparecem como etiquetas; clique em uma para removê-la, ou em <strong>Limpar filtros</strong>.','Clique em <strong>Detalhes</strong> numa linha para ver, campo a campo, o valor <em>antes</em> e <em>depois</em> da alteração.','Mostra 50 por vez; use <strong>Carregar mais</strong>. <strong>Exportar CSV</strong> baixa o que está filtrado (até 5.000 linhas).'])}
          ${A('Dados sensíveis (como CPF e dados bancários) aparecem mascarados (***) na auditoria. Ações feitas pelo próprio cliente ou pelo sistema aparecem como “Sistema / cliente”. Se um contribuinte foi excluído, o registro continua e o cliente aparece como “Contribuinte removido”.')}`],

        ['seguranca', '24. Segurança, LGPD e auditoria', `
          <ul><li><strong>Controle de acesso:</strong> cada papel só enxerga e altera o que lhe cabe; o banco recusa o resto, mesmo que alguém tente burlar a tela.</li>
          <li><strong>Documentos:</strong> ficam em armazenamento privado. O download sempre passa por um link temporário de 5 minutos, e cada download é registrado (quem, quando, qual arquivo). Sem registro de auditoria, o link não é liberado.</li>
          <li><strong>Auditoria imutável:</strong> criação, alteração e exclusão de dados importantes, exceções e downloads ficam registrados e não podem ser editados nem apagados. Dados pessoais sensíveis aparecem mascarados nos registros.</li>
          <li><strong>LGPD:</strong> o cliente aceita o termo no primeiro acesso (a versão aceita fica registrada). O texto do termo precisa de revisão jurídica da SCONT.</li>
          <li><strong>CPF:</strong> mostrado mascarado nas listas para quem não precisa ver completo.</li>
          <li><strong>Página pública da captação:</strong> o acesso é só pelo link individual e secreto de cada destinatário. A página não lê nem grava tabelas diretamente; só confirma ou recusa o interesse daquele link. A autorização LGPD (data e versão do termo) fica registrada.</li>
          <li><strong>Auditoria:</strong> só o administrador consulta (tela Auditoria). Ninguém altera nem apaga registros, nem o administrador.</li>
          <li><strong>Exclusões:</strong> a exclusão de contribuinte e de processo (com o motivo) fica registrada na auditoria, que não pode ser alterada nem apagada. Os arquivos do processo excluído são removidos do armazenamento.</li>
          <li><strong>Senhas:</strong> nunca guarde senha do gov.br nem de outros sistemas do cliente.</li></ul>`],

        ['formatos', '25. Campos e formatos', `
          ${T(['Campo', 'Formato', 'Observação'], [
            ['CPF', '000.000.000-00', 'Máscara automática; dígitos verificadores validados.'],
            ['WhatsApp', '(00) 00000-0000', 'Gravado apenas com números.'],
            ['Valores em R$', '1.234,56', 'Digite só os números: o valor “cresce” da direita para a esquerda (digitar 5 mostra 0,05; depois 0 mostra 0,50). Apague com Backspace.'],
            ['Datas', 'dd/mm/aaaa', 'Nos campos de data use o seletor do navegador.'],
            ['Arquivos', 'PDF, JPG, PNG, XLSX, XML, DEC', 'Até 15 MB por arquivo.']])}`],

        ['erros', '26. Mensagens comuns e o que fazer', `
          ${T(['Mensagem', 'Causa', 'Solução'], [
            ['Triagem (perfil) não preenchida', 'Etapa 01 sem triagem salva.', 'Preencha e salve a triagem.'],
            ['Honorário não definido', 'Etapa 02 sem cobrança.', 'Defina o honorário (ou cortesia).'],
            ['Aceite do cliente (contratação) não registrado', 'Falta o aceite.', 'Use Registrar aceite.'],
            ['N documento(s) obrigatório(s) ainda não recebido(s)', 'Checklist incompleto.', 'Anexe ou marque “não se aplica” com justificativa.'],
            ['N documento(s) obrigatório(s) pendente(s) de conferência', 'Há documentos “recebidos”.', 'Aceite ou rejeite cada um.'],
            ['Resumo da elaboração incompleto', 'Falta modelo, resultado ou valor.', 'Complete e salve o resumo.'],
            ['Revisor não definido', 'Sem revisor no processo.', 'A coordenação define em Responsáveis e prazo.'],
            ['Há itens não conformes: devolva à etapa 05', 'Revisão reprovou.', 'Use Devolver à elaboração.'],
            ['Aprovação do cliente não registrada', 'Cliente não aprovou.', 'Aguarde ou registre por outro canal.'],
            ['Informe o nº do recibo e a data/hora', 'Transmissão sem dados.', 'Preencha e salve a transmissão.'],
            ['Anexe os PDFs da declaração e do recibo', 'Faltam arquivos.', 'Anexe os dois.'],
            ['Resultado a pagar: publique o DARF/cotas ou marque débito automático', 'Falta guia.', 'Publique o DARF ou marque débito automático.'],
            ['Cliente ainda não notificado da entrega', 'Sem notificação.', 'Envie e registre a notificação.'],
            ['Financeiro não quitado', 'Cobrança em aberto.', 'Baixe a cobrança ou peça exceção ao coordenador.'],
            ['Desconto acima do limite autorizado', 'Seu limite é menor.', 'Peça a quem tem limite maior.'],
            ['Processo está “pendente”: retome antes de mudar de etapa', 'Situação pendente.', 'Altere a situação para Ativo.'],
            ['Retorno de etapa exige motivo', 'Voltou etapa sem motivo.', 'Escreva o motivo.'],
            ['Sem permissão', 'Seu papel não permite.', 'Peça a quem tem o papel adequado.'],
            ['CPF inválido / já cadastrado', 'Dígitos errados ou duplicidade.', 'Confira o CPF e a lista de contribuintes.'],
            ['Linhas ignoradas por nome ou e-mail inválido (captação)', 'Lista colada com linha sem nome ou com e-mail errado.', 'Corrija o formato Nome;email e cole de novo.'],
            ['Falhou (no envio da campanha)', 'A ferramenta de envio recusou ou houve falha de rede.', 'Confira o e-mail do destinatário e use Enviar e-mails de novo.'],
            ['Os links só funcionam com a campanha ativa', 'Campanha em rascunho ou encerrada.', 'Ative ou reabra a campanha.']])}`],

        ['rotinas', '27. Rotina sugerida por papel', `
          ${T(['Papel', 'Rotina'], [
            ['Atendimento', 'Montar e enviar a campanha de captação → acompanhar interessados → (ou) cadastrar contribuinte → abrir processo → fazer triagem → convidar o cliente → registrar contratação e aceite → acompanhar documentos pendentes → enviar lembretes → fazer a entrega e notificar.'],
            ['Preparador', 'Abrir o quadro filtrando por si → conferir documentos aceitando/rejeitando → elaborar → salvar resumo → tratar devoluções da revisão → registrar aprovação, transmissão e arquivos → publicar a entrega.'],
            ['Revisor', 'Filtrar a etapa 06 → avaliar o checklist → devolver ou avançar.'],
            ['Coordenador', 'Painel todo dia (SLA e prazos vencidos) → atribuir preparador/revisor → tratar exceções → acompanhar financeiro.'],
            ['Financeiro', 'Faturar → conferir comprovantes → baixar → marcar vencidas como inadimplentes → acompanhar o painel financeiro.'],
            ['Administrador', 'Equipe e papéis → limites de desconto → parâmetros do exercício quando sair a IN → conferir a auditoria quando necessário.']])}`],

        ['faq', '28. Perguntas frequentes', `
          <h4>O sistema calcula meu imposto?</h4><p>Não. O cálculo é feito no programa da Receita; aqui se registra o resultado.</p>
          <h4>Posso concluir sem o cliente ter pago?</h4><p>A transmissão nunca depende do pagamento. Já a conclusão (etapa 10) exige financeiro quitado, a menos que o coordenador ou o administrador autorize uma exceção justificada.</p>
          <h4>O cliente enviou um documento errado. E agora?</h4><p>Rejeite o documento informando o motivo. O cliente vê o motivo e reenvia.</p>
          <h4>Errei o valor de uma cobrança.</h4><p>Em Financeiro → Gerir, ajuste desconto, vencimento e forma. Alterações ficam na auditoria.</p>
          <h4>Digitei um valor errado em R$.</h4><p>Apague com Backspace e digite de novo: o campo reconstrói o valor a cada dígito.</p>
          <h4>O cliente não recebeu o e-mail.</h4><p>Confira o e-mail do contribuinte, a caixa de spam e o histórico da aba Comunicações (mostra se houve falha). Reenvie o convite se necessário.</p>
          <h4>O cliente da captação diz que não consegue enviar documento.</h4><p>Confira o formato (somente PDF, JPG ou PNG), o tamanho (até 10 MB) e se o processo ainda está até a etapa 04. Depois disso o cliente deve usar a área do cliente.</p>
          <h4>Onde coloco o CNPJ da SCONT para a procuração do e-CAC?</h4><p>Em Financeiro → Parâmetros → <strong>Procuração no e-CAC</strong>. Esses dados aparecem na página de passo a passo que o cliente abre pelo formulário.</p>
          <h4>Quero apagar um processo.</h4><p>Somente o administrador exclui (botão <strong>Excluir processo</strong>, com motivo). Para os demais papéis, use a situação “Cancelado” ou “Dispensado” com motivo. Veja “Como excluir um processo” abaixo.</p>
          <h4>Posso revisar uma declaração que eu preparei?</h4><p>Não. O sistema impede a mesma pessoa de ser preparador e revisor do processo.</p>
          <h4>O aviso “aguardando a IN” não some.</h4><p>O administrador precisa marcar “parâmetros definidos conforme a IN” na aba Exercício e salvar.</p>
          <h4>Como trazer os clientes do ano passado para o exercício novo?</h4><p>Em <strong>Processos</strong>, com o exercício novo selecionado, use <strong>Renovar clientes</strong>. Veja a seção sobre processos para o passo a passo e o que é copiado.</p>
          <h4>Como excluir um contribuinte cadastrado por engano?</h4><p>Administrador e coordenador abrem o contribuinte e usam <strong>Excluir contribuinte</strong>. Se ele tiver só processos parados nas etapas 01 ou 02 (sem arquivos, pagamento ou transmissão), tudo é removido junto. Se houver processo avançado, o administrador exclui o processo primeiro.</p>
          <h4>Como excluir um processo, mesmo em andamento?</h4><p>Somente o <strong>administrador</strong>: abra o processo e clique em <strong>Excluir processo</strong>, informando o motivo. Em qualquer etapa, o processo, os documentos (inclusive os arquivos), as cobranças, o histórico de etapas e as retificadoras ligadas são apagados. A exclusão e o motivo ficam na auditoria. Se só quer tirar o processo da fila, prefira <strong>Cancelado</strong> ou <strong>Dispensado</strong>, que preservam o histórico.</p>
          <h4>Como excluir uma campanha de captação?</h4><p>Abra a campanha e use <strong>Excluir campanha</strong>, mesmo com e-mails já enviados. A lista é apagada e os links enviados deixam de funcionar; processos já criados pelos interessados continuam.</p>
          <h4>O e-mail da campanha foi parar em Promoções ou Spam.</h4><p>É comum no Gmail. O e-mail já usa um texto curto, sem imagens e sem aviso de descadastro; para melhorar de vez, o administrador precisa autenticar o domínio da SCONT na ferramenta de envio e usar um remetente do domínio. Oriente o destinatário a marcar como “não é promoção”.</p>
          <h4>O cliente diz que o link da campanha não abre.</h4><p>Confira se a campanha está <strong>ativa</strong> e se o e-mail dele foi marcado como <strong>Enviado</strong>. Links de campanha encerrada ou ainda em rascunho não funcionam.</p>
          <h4>Como funciona o e-mail de redefinição de senha?</h4><p>É um único modelo para todos os usuários do portal e para os clientes, em português, com a identidade da SCONT. O link vale por tempo limitado e só pode ser usado uma vez; se vencer, a pessoa pede outro em “esqueci a senha”.</p>
          <h4>Dá para enviar mensagem por WhatsApp?</h4><p>Ainda não. Está previsto, aguardando a definição do canal pela SCONT.</p>`],

        ['glossario', '29. Glossário', `
          ${T(['Termo', 'Significado'], [
            ['Exercício / ano-calendário', 'Exercício é o ano em que se declara (2027); ano-calendário é o ano dos fatos (2026).'],
            ['e-CAC', 'Centro de Atendimento da Receita; acesso por procuração eletrônica ou pelo gov.br do contribuinte.'],
            ['Procuração e-CAC', 'Autorização eletrônica para a SCONT atuar em nome do cliente.'],
            ['Prévia', 'Versão final da declaração que o cliente confere antes da transmissão.'],
            ['Recibo', 'Comprovante de entrega emitido pela Receita, com número.'],
            ['Malha fina', 'Retenção da declaração para conferência pela Receita.'],
            ['Retificadora', 'Declaração que corrige outra já entregue.'],
            ['DARF / cotas', 'Guia de pagamento do imposto, parcelável em cotas.'],
            ['SLA', 'Prazo interno de cada etapa; pausa quando o processo está pendente do cliente.'],
            ['Regra de passagem', 'Condição para avançar de etapa, verificada pelo banco.'],
            ['Exceção', 'Autorização do coordenador ou administrador para passar de etapa sem cumprir a regra, com motivo e registro.'],
            ['Auditoria', 'Registro imutável de quem fez o quê e quando.'],
            ['Campanha de captação', 'Envio de e-mail a uma lista para oferecer o serviço e captar interessados.'],
            ['Link individual (token)', 'Endereço secreto de cada destinatário da campanha; só ele permite responder.'],
            ['LGPD', 'Lei Geral de Proteção de Dados.']])}`],
        ];
    },

    async render(alvo) {
        const s = this.secoes();
        alvo.innerHTML = `<div class="cab"><h2>Manual do IRPF<span class="sub">Guia completo de uso</span></h2>
            <button class="btn" id="btImprimir">Imprimir / salvar em PDF</button></div>
          <div class="man-layout">
            <nav class="man-toc cartao" aria-label="Índice do manual"><input class="busca" id="manBusca" type="search" placeholder="Buscar no manual" aria-label="Buscar no manual">
              <ul id="manIndice">${s.map(([id, t]) => `<li><a href="#man-${id}" data-id="${id}">${IRPF.esc(t)}</a></li>`).join('')}</ul></nav>
            <div class="man-corpo" id="manCorpo">${s.map(([id, t, h]) => `<section class="cartao man-sec" id="man-${id}" data-id="${id}"><h3>${IRPF.esc(t)}</h3>${h}</section>`).join('')}</div></div>`;
        const corpo = document.getElementById('manCorpo');
        document.getElementById('manIndice').addEventListener('click', e => {
            const a = e.target.closest('a'); if (!a) return; e.preventDefault();
            document.getElementById('man-' + a.dataset.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        document.getElementById('manBusca').addEventListener('input', e => {
            const q = e.target.value.trim().toLowerCase();
            corpo.querySelectorAll('.man-sec').forEach(sec => {
                const ok = !q || sec.textContent.toLowerCase().includes(q);
                sec.hidden = !ok;
                document.querySelector(`#manIndice a[data-id="${sec.dataset.id}"]`).parentElement.hidden = !ok;
            });
        });
        document.getElementById('btImprimir').onclick = () => window.print();
    },
};
