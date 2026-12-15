// IRPF — Captação por campanha de e-mail (etapa 01). A equipe monta a lista, envia o e-mail e acompanha as respostas.
// Quem confirma interesse preenche a página pública (cliente/captacao.html) e o processo nasce na etapa 02.
// O envio usa a Edge Function já existente da Mala Direta (a chave da Brevo nunca chega ao navegador).
IRPF.Campanhas = {
    atual: null, STATUS: { rascunho: ['Rascunho', 'neutro'], ativa: ['Ativa', 'ok'], encerrada: ['Encerrada', 'atencao'] },
    MSG_PADRAO: 'Olá, {{nome}}!\n\nA SCONT está disponibilizando o serviço de declaração de Imposto de Renda Pessoa Física. Cuidamos de tudo para você: conferência dos documentos, elaboração, revisão, transmissão e entrega.\n\nSe tiver interesse, clique no botão abaixo e preencha um cadastro rápido. Nossa equipe retorna com a proposta.',
    EMAIL_RE: /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/,

    pode() { return ['administrador', 'coordenador', 'atendimento'].includes(IRPF.papel); },
    linkPublico(token) { return new URL('cliente/captacao.html', location.href).href.replace(/\?.*$/, '') + '?t=' + token; },

    async render(alvo) {
        this.alvo = alvo;
        if (!this.pode()) { alvo.innerHTML = '<p class="vazio">Seu papel não acessa a captação.</p>'; return; }
        if (this.atual) return this.detalhe();
        return this.lista();
    },

    // ---------- Lista de campanhas ----------
    async lista() {
        const { data, error } = await IRPF.sb.from('irpf_campanhas').select('*, irpf_campanha_destinatarios(status_envio, resposta)')
            .eq('exercicio_id', IRPF.exercicioId).order('created_at', { ascending: false });
        if (error) throw error;
        const cont = (c, f) => (c.irpf_campanha_destinatarios || []).filter(f).length;
        this.alvo.innerHTML = `<div class="cab"><h2>Captação<span class="sub">Campanhas de e-mail do exercício</span></h2>
            <button class="btn btn-primario" id="btNovaCamp">+ Nova campanha</button></div>
          <div class="tabela-wrap"><table class="tabela"><thead><tr><th>Campanha</th><th>Status</th><th>Lista</th><th>Enviados</th><th>Interessados</th><th>Sem interesse</th><th>Criada em</th></tr></thead><tbody>
          ${(data || []).map(c => { const [rot, cls] = this.STATUS[c.status]; return `<tr class="clicavel" data-id="${c.id}"><td><strong>${IRPF.esc(c.nome)}</strong></td>
            <td><span class="chip chip-${cls}">${rot}</span></td><td>${cont(c, () => true)}</td><td>${cont(c, d => d.status_envio === 'enviado')}</td>
            <td>${cont(c, d => d.resposta === 'interessado')}</td><td>${cont(c, d => d.resposta === 'sem_interesse')}</td><td>${IRPF.fmtData(c.created_at)}</td></tr>`; }).join('')
            || '<tr><td colspan="7" class="vazio">Nenhuma campanha neste exercício.</td></tr>'}</tbody></table></div>`;
        document.getElementById('btNovaCamp').onclick = () => this.formCampanha(null);
        this.alvo.querySelectorAll('tr[data-id]').forEach(tr => tr.onclick = () => { this.atual = tr.dataset.id; this.detalhe(); });
    },

    async formCampanha(c) {
        const ok = await IRPF.dialogo(c ? 'Editar campanha' : 'Nova campanha', `<div class="form-grade">
            ${IRPF.campo('Nome da campanha', 'nome', c?.nome || 'IRPF ' + (IRPF.exercicios.find(x => x.id === IRPF.exercicioId)?.exercicio || ''), { obrigatorio: true, largo: true })}
            ${IRPF.campo('Assunto do e-mail', 'assunto', c?.assunto || 'Sobre a sua declaração de Imposto de Renda', { obrigatorio: true, largo: true })}
            <div class="campo largo"><label for="c_mensagem">Mensagem (use {{nome}} para o nome do destinatário) *</label>
              <textarea id="c_mensagem" name="mensagem" rows="9" required>${IRPF.esc(c?.mensagem || this.MSG_PADRAO)}</textarea></div></div>
            <p style="font-size:12.5px;color:var(--muted)">O link de resposta e a assinatura são adicionados automaticamente ao e-mail (formato simples, sem aviso de descadastro, para chegar na caixa de entrada). Evite palavras de venda (“oferta”, “promoção”, “grátis”) e pontos de exclamação.</p>`, {
            aoEnviar: async form => {
                const f = Object.fromEntries(new FormData(form));
                const reg = { nome: f.nome.trim(), assunto: f.assunto.trim(), mensagem: f.mensagem.trim() };
                const r = c ? await IRPF.sb.from('irpf_campanhas').update(reg).eq('id', c.id)
                    : await IRPF.sb.from('irpf_campanhas').insert({ ...reg, exercicio_id: IRPF.exercicioId, criado_por: IRPF.uid }).select('id').single();
                if (r.error) throw r.error;
                if (!c) this.atual = r.data.id;
                IRPF.avisar('Campanha salva.');
            } });
        if (ok) this.render(this.alvo);
    },

    // ---------- Detalhe ----------
    async detalhe() {
        const [c, d] = await Promise.all([
            IRPF.sb.from('irpf_campanhas').select('*').eq('id', this.atual).single(),
            IRPF.sb.from('irpf_campanha_destinatarios').select('*').eq('campanha_id', this.atual).order('nome'),
        ]);
        if (c.error) throw c.error;
        if (d.error) throw d.error;
        const camp = c.data, dest = d.data || [], [rot, cls] = this.STATUS[camp.status];
        const n = f => dest.filter(f).length;
        const pend = dest.filter(x => x.status_envio !== 'enviado' && x.resposta !== 'sem_interesse');
        this.dados = { camp, dest };
        this.alvo.innerHTML = `<div class="cab"><button class="btn" id="voltarCamp">← Campanhas</button></div>
          <div class="ficha"><h2>${IRPF.esc(camp.nome)} <span class="chip chip-${cls}">${rot}</span></h2>
            <div>Assunto: <strong>${IRPF.esc(camp.assunto)}</strong></div>
            <dl class="meta-grade"><div><dt>Na lista</dt><dd>${dest.length}</dd></div><div><dt>Enviados</dt><dd>${n(x => x.status_envio === 'enviado')}</dd></div>
              <div><dt>Falhas de envio</dt><dd>${n(x => x.status_envio === 'falhou')}</dd></div><div><dt>Interessados</dt><dd>${n(x => x.resposta === 'interessado')}</dd></div>
              <div><dt>Sem interesse</dt><dd>${n(x => x.resposta === 'sem_interesse')}</dd></div><div><dt>Sem resposta</dt><dd>${n(x => x.status_envio === 'enviado' && x.resposta === 'pendente')}</dd></div></dl>
            <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
              <button class="btn" id="btEditCamp">Editar mensagem</button>
              ${camp.status === 'rascunho' ? '<button class="btn btn-primario" id="btAtivar">Ativar campanha</button>' : ''}
              ${camp.status === 'ativa' ? `<button class="btn btn-primario" id="btEnviarCamp" ${pend.length ? '' : 'disabled'}>Enviar e-mails (${pend.length})</button><button class="btn" id="btEncerrar">Encerrar campanha</button>` : ''}
              ${camp.status === 'encerrada' ? '<button class="btn" id="btReabrir">Reabrir</button>' : ''}
              <button class="btn btn-perigo" id="btExcluirCamp">Excluir campanha</button></div>
            ${camp.status === 'rascunho' ? '<p style="font-size:12.5px;color:var(--muted);margin:8px 0 0">Os links só funcionam com a campanha <strong>ativa</strong>. Ative antes de enviar.</p>' : ''}
            ${camp.status === 'encerrada' ? '<p style="font-size:12.5px;color:var(--muted);margin:8px 0 0">Campanha encerrada: os links enviados deixam de funcionar.</p>' : ''}</div>
          <div class="cartao"><h3>Destinatários</h3>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
              <button class="btn" id="btAddCont">+ De contribuintes</button><button class="btn" id="btAddMala">+ Da Mala Direta</button><button class="btn" id="btAddLista">+ Colar lista</button></div>
            <div class="tabela-wrap"><table class="tabela"><thead><tr><th>Nome</th><th>E-mail</th><th>Envio</th><th>Resposta</th><th></th></tr></thead><tbody>
              ${dest.map(x => `<tr data-id="${x.id}"><td>${IRPF.esc(x.nome)}</td><td>${IRPF.esc(x.email)}</td>
                <td><span class="chip chip-${{ pendente: 'neutro', enviado: 'ok', falhou: 'critico' }[x.status_envio]}">${{ pendente: 'Não enviado', enviado: 'Enviado', falhou: 'Falhou' }[x.status_envio]}</span>
                  ${x.enviado_em ? `<br><small>${IRPF.fmtDataHora(x.enviado_em)}</small>` : ''}${x.erro ? `<br><small>${IRPF.esc(x.erro)}</small>` : ''}</td>
                <td>${x.resposta === 'interessado' ? `<span class="chip chip-ok">Interessado</span>${x.processo_id ? `<br><a href="#" data-proc="${x.processo_id}">ver processo</a>` : ''}`
                  : x.resposta === 'sem_interesse' ? '<span class="chip chip-atencao">Sem interesse</span>' : '—'}</td>
                <td>${x.status_envio !== 'enviado' ? '<button class="btn btn-mini" data-a="rem">Remover</button>' : ''}</td></tr>`).join('')
                || '<tr><td colspan="5" class="vazio">Lista vazia. Adicione destinatários.</td></tr>'}</tbody></table></div></div>`;
        document.getElementById('voltarCamp').onclick = () => { this.atual = null; this.render(this.alvo); };
        document.getElementById('btEditCamp').onclick = () => this.formCampanha(camp);
        document.getElementById('btExcluirCamp').onclick = async () => {
            const env = dest.filter(x => x.status_envio === 'enviado').length;
            if (!await IRPF.confirmar(`Excluir a campanha "${camp.nome}" e a lista de ${dest.length} destinatário(s)?` + (env ? ` ${env} e-mail(s) já foram enviados e os links deixarão de funcionar.` : '') + ' Processos já criados pelos interessados são mantidos. Não pode ser desfeito.', 'Excluir')) return;
            const { error } = await IRPF.sb.from('irpf_campanhas').delete().eq('id', camp.id);
            if (error) return IRPF.falha(error);
            IRPF.avisar('Campanha excluída.'); this.atual = null; this.render(this.alvo);
        };
        const mudar = async (status, msg) => { const { error } = await IRPF.sb.from('irpf_campanhas').update({ status }).eq('id', camp.id); if (error) return IRPF.falha(error); IRPF.avisar(msg); this.detalhe(); };
        document.getElementById('btAtivar')?.addEventListener('click', () => mudar('ativa', 'Campanha ativa.'));
        document.getElementById('btReabrir')?.addEventListener('click', () => mudar('ativa', 'Campanha reaberta.'));
        document.getElementById('btEncerrar')?.addEventListener('click', async () => { if (await IRPF.confirmar('Encerrar a campanha? Os links já enviados deixam de funcionar.', 'Encerrar')) mudar('encerrada', 'Campanha encerrada.'); });
        document.getElementById('btEnviarCamp')?.addEventListener('click', () => this.enviar(camp, pend));
        document.getElementById('btAddCont').onclick = () => this.addContribuintes();
        document.getElementById('btAddMala').onclick = () => this.addMala();
        document.getElementById('btAddLista').onclick = () => this.addLista();
        this.alvo.querySelectorAll('[data-a=rem]').forEach(b => b.onclick = async () => {
            const { error } = await IRPF.sb.from('irpf_campanha_destinatarios').delete().eq('id', b.closest('tr').dataset.id);
            if (error) return IRPF.falha(error); this.detalhe();
        });
        this.alvo.querySelectorAll('[data-proc]').forEach(a => a.onclick = e => { e.preventDefault(); this.atual = null; IRPF.mostrar('processo', a.dataset.proc); });
    },

    // ---------- Montagem da lista ----------
    async gravarLista(itens) {
        const ja = new Set(this.dados.dest.map(x => x.email.toLowerCase())), vistos = new Set(), novos = [], recusados = [];
        for (const it of itens) {
            const email = String(it.email || '').trim().toLowerCase(), nome = String(it.nome || '').trim();
            if (!nome || !this.EMAIL_RE.test(email)) { recusados.push(it.nome || it.email || '?'); continue; }
            if (ja.has(email) || vistos.has(email)) continue;
            vistos.add(email); novos.push({ campanha_id: this.atual, nome, email, contribuinte_id: it.contribuinte_id || null });
        }
        if (novos.length) { const { error } = await IRPF.sb.from('irpf_campanha_destinatarios').insert(novos); if (error) throw error; }
        IRPF.avisar(`${novos.length} destinatário(s) adicionado(s).${recusados.length ? ` ${recusados.length} linha(s) ignorada(s) por nome ou e-mail inválido.` : ''}${itens.length - novos.length - recusados.length ? ' Repetidos foram ignorados.' : ''}`);
        this.detalhe();
    },

    async seletor(titulo, itens, aoSalvar) {
        const html = `<input class="busca" id="selBusca" type="search" placeholder="Buscar" aria-label="Buscar" style="width:100%;margin-bottom:8px">
          <label style="display:flex;gap:8px;margin-bottom:6px"><input type="checkbox" id="selTodos"> Marcar todos os visíveis</label>
          <div style="max-height:46vh;overflow:auto;border:1px solid var(--border);padding:6px" id="selLista">
          ${itens.map((x, i) => `<label class="sel-item" data-t="${IRPF.esc((x.nome + ' ' + x.email).toLowerCase())}" style="display:flex;gap:8px;padding:3px 0"><input type="checkbox" name="i" value="${i}"> <span>${IRPF.esc(x.nome)} <small style="color:var(--muted)">${IRPF.esc(x.email)}</small></span></label>`).join('') || '<p class="vazio">Nenhum item disponível.</p>'}</div>`;
        await IRPF.dialogo(titulo, html, { ok: 'Adicionar selecionados',
            aoAbrir: dlg => {
                dlg.querySelector('#selBusca').oninput = e => { const q = e.target.value.trim().toLowerCase(); dlg.querySelectorAll('.sel-item').forEach(l => l.hidden = q && !l.dataset.t.includes(q)); };
                dlg.querySelector('#selTodos').onchange = e => dlg.querySelectorAll('.sel-item:not([hidden]) input').forEach(i => i.checked = e.target.checked);
            },
            aoEnviar: async form => {
                const marcados = [...form.querySelectorAll('[name=i]:checked')].map(i => itens[Number(i.value)]);
                if (!marcados.length) { IRPF.avisar('Marque ao menos um.', 'erro'); return false; }
                await this.gravarLista(marcados);
            } });
    },

    async addContribuintes() {
        const { data, error } = await IRPF.sb.from('irpf_contribuintes').select('id, nome, email').eq('ativo', true).not('email', 'is', null).order('nome');
        if (error) return IRPF.falha(error);
        this.seletor('Adicionar contribuintes', (data || []).map(c => ({ nome: c.nome, email: c.email, contribuinte_id: c.id })));
    },
    async addMala() {
        const { data, error } = await IRPF.sb.from('mala_direta_contatos').select('nome, email').eq('ativo', true).not('email', 'is', null).order('nome');
        if (error) return IRPF.falha(error);
        const itens = (data || []).map(c => ({ nome: c.nome, email: String(c.email).split(/[,;]/)[0].trim() })).filter(x => this.EMAIL_RE.test(x.email));
        this.seletor('Adicionar contatos da Mala Direta', itens);
    },
    async addLista() {
        await IRPF.dialogo('Colar lista de destinatários', `<p style="font-size:13px">Uma pessoa por linha, no formato <code>Nome;email@exemplo.com</code> (aceita também tabulação ou vírgula).</p>
          <div class="campo largo"><textarea name="lista" rows="10" required placeholder="Maria Silva;maria@exemplo.com"></textarea></div>`, { ok: 'Adicionar',
            aoEnviar: async form => {
                const itens = String(new FormData(form).get('lista')).split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
                    const p = l.split(/[;\t,]/).map(x => x.trim()).filter(Boolean); const email = p.find(x => x.includes('@')) || ''; return { nome: p.find(x => x !== email) || '', email };
                });
                if (!itens.length) { IRPF.avisar('Cole ao menos uma linha.', 'erro'); return false; }
                await this.gravarLista(itens);
            } });
    },

    // ---------- Envio ----------
    // E-mail enxuto, em tom de mensagem pessoal: sem logo, sem botão colorido, sem imagens e com o link em texto simples.
    // Isso reduz a chance de o Gmail classificar como "Promoções" (a entrega em si depende também da autenticação do domínio).
    corpoEmail(camp, d) {
        // Mensagem pessoal: sem "descadastro/receber mensagens" (o Gmail associa a inscrição/newsletter),
        // sem URL longa à mostra (o link vai no texto) e sem imagens, botões ou formatação de marketing.
        const link = this.linkPublico(d.token), primeiro = d.nome.split(' ')[0], re = /\{\{\s*nome\s*\}\}/gi;
        const texto = IRPF.esc(camp.mensagem).replace(re, IRPF.esc(primeiro)).replace(/\n/g, '<br>');
        const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222;line-height:1.55">${texto}<br><br>
          Para nos responder, <a href="${link}">acesse este link</a>. Se não for do seu interesse, é só informar na mesma página.<br><br>
          Atenciosamente,<br>Equipe SCONT Soluções Contábeis</div>`;
        const text = camp.mensagem.replace(re, primeiro) + '\n\nPara nos responder, acesse: ' + link
            + '\nSe não for do seu interesse, é só informar na mesma página.\n\nAtenciosamente,\nEquipe SCONT Soluções Contábeis';
        return { html, text };
    },

    async enviar(camp, lista) {
        if (!await IRPF.confirmar(`Enviar o e-mail “${camp.assunto}” para ${lista.length} destinatário(s)? Não dá para desfazer o envio.`, 'Enviar agora')) return;
        const bt = document.getElementById('btEnviarCamp'); if (bt) bt.disabled = true;
        let ok = 0, falhas = 0;
        for (const [i, d] of lista.entries()) {
            IRPF.aviso(`Enviando ${i + 1} de ${lista.length}…`);
            const { html, text } = this.corpoEmail(camp, d);
            let erro = null;
            try {
                const { data, error } = await IRPF.sb.functions.invoke('enviar-mala-direta-brevo', { body: { destinatarios: [{ email: d.email, nome: d.nome }], assunto: camp.assunto, htmlContent: html, textContent: text } });
                if (error || !data?.ok) erro = (data && data.error) || 'Falha no envio';
            } catch (e) { erro = 'Falha de rede no envio'; }
            const { error: eu } = await IRPF.sb.from('irpf_campanha_destinatarios').update(erro
                ? { status_envio: 'falhou', erro: String(erro).slice(0, 200) } : { status_envio: 'enviado', enviado_em: new Date().toISOString(), erro: null }).eq('id', d.id);
            if (eu) console.error(eu);
            erro ? falhas++ : ok++;
        }
        IRPF.aviso('');
        IRPF.avisar(`${ok} e-mail(s) enviado(s)${falhas ? `, ${falhas} falha(s) (veja a lista e reenvie)` : ''}.`, falhas ? 'erro' : 'ok');
        this.detalhe();
    },
};
