// IRPF — tela de Auditoria (somente administrador; o banco recusa os demais papéis).
// Filtros que se aplicam sozinhos: período rápido, cliente, usuário, tipo de ação, objeto e busca livre.
// Clicar no nome do cliente ou do usuário numa linha filtra por ele na hora. Detalhe mostra "antes → depois".
IRPF.Auditoria = {
    POR_PAGINA: 50,
    f: null, linhas: [], total: 0, clientes: [], usuarios: [], timer: null, seq: 0,

    ACOES: {
        INSERT: 'Criou', UPDATE: 'Alterou', DELETE: 'Excluiu',
        override_gate: 'Autorizou exceção de etapa', aprovacao_cliente: 'Cliente aprovou a prévia', aceite_lgpd: 'Cliente aceitou o termo LGPD',
        comprovante_enviado: 'Cliente enviou comprovante', download_documento: 'Baixou documento', comunicacao_enviada: 'Enviou comunicação',
        captacao_confirmada: 'Interesse confirmado (captação)', documento_captacao: 'Documento enviado na captação', convite_cliente: 'Convidou o cliente',
        processo_excluido: 'Excluiu o processo', contribuinte_excluido: 'Excluiu o contribuinte', exercicio_clonado: 'Renovou clientes de outro exercício',
    },
    // Grupos do filtro "O que aconteceu": cada um vira uma lista de ações para o banco.
    GRUPOS: [
        ['', 'Tudo'], ['criou', 'Criou'], ['alterou', 'Alterou'], ['excluiu', 'Excluiu'],
        ['etapas', 'Etapas e exceções'], ['arquivos', 'Documentos e downloads'], ['comunicacao', 'Comunicações'], ['cliente', 'Ações do cliente e captação'],
    ],
    GRUPO_ACOES: {
        criou: ['INSERT'], alterou: ['UPDATE'], excluiu: ['DELETE', 'processo_excluido', 'contribuinte_excluido'],
        etapas: ['override_gate', 'aprovacao_cliente', 'exercicio_clonado'],
        arquivos: ['download_documento', 'documento_captacao', 'comprovante_enviado'],
        comunicacao: ['comunicacao_enviada', 'convite_cliente'],
        cliente: ['aprovacao_cliente', 'aceite_lgpd', 'comprovante_enviado', 'captacao_confirmada', 'documento_captacao'],
    },
    OBJETOS: {
        irpf_processos: 'Processo', irpf_contribuintes: 'Contribuinte', irpf_dependentes: 'Dependente', irpf_dados_bancarios: 'Dados bancários',
        irpf_triagem: 'Triagem', irpf_processo_documentos: 'Documento', irpf_revisao_itens: 'Revisão', irpf_comentarios: 'Comentário',
        irpf_comunicacoes: 'Comunicação', irpf_entregaveis: 'Entrega', irpf_cobrancas: 'Cobrança', irpf_pos_entrega: 'Pós-entrega', irpf_cotas: 'Cota',
        irpf_exercicios: 'Exercício', irpf_config: 'Parâmetro', irpf_membros: 'Equipe', irpf_campanhas: 'Campanha',
        irpf_campanha_destinatarios: 'Destinatário de campanha', irpf_honorarios_tabela: 'Tabela de honorários',
    },

    vazio() { return { periodo: '7', de: '', ate: '', cliente: null, clienteTxt: '', usuario: '', grupo: '', objeto: '', busca: '' }; },

    async render(alvo) {
        this.alvo = alvo; this.f = this.vazio(); this.linhas = []; this.total = 0;
        if (IRPF.papel !== 'administrador') { alvo.innerHTML = '<p class="vazio">Somente o administrador acessa a auditoria.</p>'; return; }
        const [u, c] = await Promise.all([
            IRPF.sb.rpc('irpf_auditoria_usuarios'),
            IRPF.sb.from('irpf_contribuintes_lista').select('id, nome').order('nome'),
        ]);
        if (u.error) throw u.error;
        this.usuarios = u.data || []; this.clientes = c.data || [];
        alvo.innerHTML = `
          <div class="cab"><h2>Auditoria<span class="sub">Quem fez o quê, em qual cliente e quando. Registro imutável.</span></h2>
            <button class="btn" id="audCsv">Exportar CSV</button></div>
          <div class="cartao aud-filtros">
            <div class="aud-linha" role="group" aria-label="Período">
              ${[['1', 'Hoje'], ['7', '7 dias'], ['30', '30 dias'], ['0', 'Tudo'], ['c', 'Período…']].map(([v, t]) => `<button type="button" class="btn btn-mini aud-per" data-p="${v}">${t}</button>`).join('')}
              <span id="audDatas" hidden><input type="date" id="audDe" aria-label="De"> até <input type="date" id="audAte" aria-label="Até"></span>
              <input class="busca" id="audBusca" type="search" placeholder="Buscar por cliente, usuário, ação ou texto…" aria-label="Busca livre" style="flex:1;min-width:220px">
            </div>
            <div class="aud-linha">
              <label>Cliente <input id="audCliente" list="audClientes" placeholder="Digite o nome" autocomplete="off"></label>
              <datalist id="audClientes">${this.clientes.map(x => `<option value="${IRPF.esc(x.nome)}"></option>`).join('')}</datalist>
              <label>Usuário <select id="audUsuario"><option value="">Todos</option>${this.usuarios.map(x => `<option value="${x.usuario_id}">${IRPF.esc(x.nome || x.usuario_email || x.usuario_id)} (${x.eventos})</option>`).join('')}</select></label>
              <label>O que aconteceu <select id="audGrupo">${this.GRUPOS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
              <label>Objeto <select id="audObjeto"><option value="">Todos</option>${Object.entries(this.OBJETOS).map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
              <button type="button" class="btn btn-mini" id="audLimpar">Limpar filtros</button>
            </div>
            <div id="audChips" class="aud-linha" aria-live="polite"></div>
          </div>
          <div id="audResultado" aria-live="polite"></div>`;
        this.ligar(); this.marcarPeriodo(); await this.buscar(true);
    },

    ligar() {
        const $ = id => document.getElementById(id), tarde = () => { clearTimeout(this.timer); this.timer = setTimeout(() => this.buscar(true), 300); };
        this.alvo.querySelectorAll('.aud-per').forEach(b => b.onclick = () => { this.f.periodo = b.dataset.p; this.marcarPeriodo(); if (b.dataset.p !== 'c') this.buscar(true); });
        $('audDe').onchange = () => { this.f.de = $('audDe').value; tarde(); };
        $('audAte').onchange = () => { this.f.ate = $('audAte').value; tarde(); };
        $('audBusca').oninput = e => { this.f.busca = e.target.value; tarde(); };
        $('audCliente').oninput = e => {
            const nome = e.target.value.trim(), achou = this.clientes.filter(x => x.nome.toLowerCase() === nome.toLowerCase());
            this.f.cliente = achou.length === 1 ? achou[0].id : null; this.f.clienteTxt = nome;
            if (!nome || achou.length === 1) tarde();       // texto parcial não filtra; escolher da lista (ou limpar) filtra
        };
        $('audUsuario').onchange = e => { this.f.usuario = e.target.value; this.buscar(true); };
        $('audGrupo').onchange = e => { this.f.grupo = e.target.value; this.buscar(true); };
        $('audObjeto').onchange = e => { this.f.objeto = e.target.value; this.buscar(true); };
        $('audLimpar').onclick = () => { this.f = this.vazio(); this.sincronizar(); this.buscar(true); };
        $('audCsv').onclick = () => this.exportar();
        this.alvo.onclick = e => {
            const t = e.target.closest('[data-fcli],[data-fusu],[data-exp],[data-chip],#audMais'); if (!t) return;
            if (t.dataset.fcli) { this.f.cliente = t.dataset.fcli; this.f.clienteTxt = t.dataset.nome; this.sincronizar(); this.buscar(true); }
            else if (t.dataset.fusu) { this.f.usuario = t.dataset.fusu; this.sincronizar(); this.buscar(true); }
            else if (t.dataset.exp) { const d = this.alvo.querySelector(`[data-det="${t.dataset.exp}"]`); if (d) { d.hidden = !d.hidden; t.setAttribute('aria-expanded', String(!d.hidden)); } }
            else if (t.dataset.chip) { this.limparChip(t.dataset.chip); }
            else if (t.id === 'audMais') this.buscar(false);
        };
    },
    marcarPeriodo() {
        this.alvo.querySelectorAll('.aud-per').forEach(b => b.classList.toggle('btn-primario', b.dataset.p === this.f.periodo));
        document.getElementById('audDatas').hidden = this.f.periodo !== 'c';
    },
    sincronizar() {
        const $ = id => document.getElementById(id);
        $('audBusca').value = this.f.busca; $('audCliente').value = this.f.clienteTxt; $('audUsuario').value = this.f.usuario;
        $('audGrupo').value = this.f.grupo; $('audObjeto').value = this.f.objeto; $('audDe').value = this.f.de; $('audAte').value = this.f.ate; this.marcarPeriodo();
    },
    limparChip(k) {
        if (k === 'cliente') { this.f.cliente = null; this.f.clienteTxt = ''; } else this.f[k] = (k === 'periodo' ? '0' : '');
        this.sincronizar(); this.buscar(true);
    },

    // Datas locais (dia inteiro) → intervalo [de, ate) em ISO.
    intervalo() {
        const f = this.f, ini = d => new Date(d + 'T00:00:00'), dia = 86400000;
        if (f.periodo === '0') return [null, null];
        if (f.periodo === 'c') return [f.de ? ini(f.de).toISOString() : null, f.ate ? new Date(ini(f.ate).getTime() + dia).toISOString() : null];
        const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
        return [new Date(hoje.getTime() - (Number(f.periodo) - 1) * dia).toISOString(), null];
    },
    parametros(offset, limite) {
        const f = this.f, [de, ate] = this.intervalo();
        return { p_contribuinte: f.cliente || null, p_usuario: f.usuario || null,
            p_acoes: f.grupo ? this.GRUPO_ACOES[f.grupo] : null, p_tabelas: f.objeto ? [f.objeto] : null,
            p_de: de, p_ate: ate, p_busca: f.busca.trim() || null, p_limite: limite, p_offset: offset };
    },
    async buscar(zerar) {
        const meu = ++this.seq, area = document.getElementById('audResultado'); if (!area) return;
        if (zerar) { this.linhas = []; area.innerHTML = '<p class="vazio">Buscando…</p>'; }
        const { data, error } = await IRPF.sb.rpc('irpf_auditoria_buscar', this.parametros(this.linhas.length, this.POR_PAGINA));
        if (meu !== this.seq) return;     // chegou resposta de uma busca mais antiga: descarta
        if (error) { area.innerHTML = `<p class="vazio">${IRPF.esc(IRPF.erroTexto(error))}</p>`; return; }
        this.linhas = this.linhas.concat(data || []); this.total = data && data.length ? Number(data[0].total) : (zerar ? 0 : this.total);
        this.chips(); this.desenhar();
    },

    chips() {
        const f = this.f, nomeU = this.usuarios.find(x => x.usuario_id === f.usuario), c = [];
        const per = { 1: 'Hoje', 7: 'Últimos 7 dias', 30: 'Últimos 30 dias' }[f.periodo];
        if (per) c.push(['periodo', per]); else if (f.periodo === 'c') c.push(['periodo', `Período ${f.de ? IRPF.fmtData(f.de) : '…'} a ${f.ate ? IRPF.fmtData(f.ate) : '…'}`]);
        if (f.cliente) c.push(['cliente', 'Cliente: ' + f.clienteTxt]);
        if (f.usuario) c.push(['usuario', 'Usuário: ' + (nomeU ? (nomeU.nome || nomeU.usuario_email) : '—')]);
        if (f.grupo) c.push(['grupo', (this.GRUPOS.find(g => g[0] === f.grupo) || [])[1]]);
        if (f.objeto) c.push(['objeto', this.OBJETOS[f.objeto]]);
        if (f.busca.trim()) c.push(['busca', `“${f.busca.trim()}”`]);
        document.getElementById('audChips').innerHTML = c.map(([k, t]) => `<button type="button" class="chip chip-info" data-chip="${k}" title="Remover este filtro">${IRPF.esc(t)} ✕</button>`).join('');
    },

    rotulo(campo) { return String(campo).replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()); },
    valor(v) {
        if (v === null || v === undefined || v === '') return '—';
        if (typeof v === 'boolean') return v ? 'Sim' : 'Não';
        if (typeof v === 'object') return JSON.stringify(v);
        const s = String(v);
        if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return IRPF.fmtDataHora(s);
        return s.length > 160 ? s.slice(0, 160) + '…' : s;
    },
    detalhe(x) {
        const a = x.antes || {}, d = x.depois || {}, campos = [...new Set([...Object.keys(d), ...Object.keys(a)])].filter(k => k !== 'updated_at' && k !== 'created_at');
        let html = '';
        if (campos.length) {
            html += `<table class="tabela aud-diff"><thead><tr><th>Campo</th><th>Antes</th><th>Depois</th></tr></thead><tbody>${campos.map(k =>
                `<tr><td>${IRPF.esc(this.rotulo(k))}</td><td>${IRPF.esc(this.valor(a[k]))}</td><td>${IRPF.esc(this.valor(d[k]))}</td></tr>`).join('')}</tbody></table>`;
        }
        const det = x.detalhes && Object.keys(x.detalhes).length ? x.detalhes : null;
        if (det) html += `<p class="aud-det"><strong>Detalhes:</strong> ${Object.entries(det).map(([k, v]) => `${IRPF.esc(this.rotulo(k))}: ${IRPF.esc(this.valor(v))}`).join(' · ')}</p>`;
        return html || '<p class="aud-det">Sem detalhes adicionais.</p>';
    },
    descricao(x) {
        const acao = this.ACOES[x.acao] || x.acao, obj = this.OBJETOS[x.tabela];
        return obj && ['INSERT', 'UPDATE', 'DELETE'].includes(x.acao) ? `${acao} · ${obj}` : acao;
    },
    desenhar() {
        const area = document.getElementById('audResultado'); if (!area) return;
        if (!this.linhas.length) { area.innerHTML = '<p class="vazio">Nenhum registro para estes filtros.</p>'; return; }
        area.innerHTML = `<p class="aud-total">${this.total.toLocaleString('pt-BR')} registro(s)${this.total > this.linhas.length ? ` · mostrando ${this.linhas.length}` : ''}</p>
          <div class="tabela-wrap"><table class="tabela aud-tab"><thead><tr><th>Quando</th><th>Quem</th><th>O que aconteceu</th><th>Cliente</th><th></th></tr></thead><tbody>
          ${this.linhas.map(x => `<tr>
            <td>${IRPF.esc(IRPF.fmtDataHora(x.em))}</td>
            <td>${x.usuario_id ? `<a href="#" class="aud-link" data-fusu="${x.usuario_id}" title="Filtrar por este usuário" onclick="return false">${IRPF.esc(x.usuario_nome || x.usuario_email || '—')}</a>` : '<span class="chip chip-neutro">Sistema / cliente</span>'}</td>
            <td><strong>${IRPF.esc(this.descricao(x))}</strong></td>
            <td>${x.contribuinte_id ? `<a href="#" class="aud-link" data-fcli="${x.contribuinte_id}" data-nome="${IRPF.esc(x.contribuinte_nome || '')}" title="Filtrar por este cliente" onclick="return false">${IRPF.esc(x.contribuinte_nome || 'Contribuinte removido')}</a>` : '—'}</td>
            <td><button type="button" class="btn btn-mini" data-exp="${x.id}" aria-expanded="false">Detalhes</button></td></tr>
            <tr data-det="${x.id}" hidden><td colspan="5">${this.detalhe(x)}</td></tr>`).join('')}</tbody></table></div>
          ${this.total > this.linhas.length ? '<p style="text-align:center"><button class="btn" id="audMais">Carregar mais</button></p>' : ''}`;
    },

    async exportar() {
        const { data, error } = await IRPF.sb.rpc('irpf_auditoria_buscar', this.parametros(0, 5000));
        if (error) return IRPF.falha(error);
        const cel = v => { let s = v === null || v === undefined ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v)); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
        const cab = ['Quando', 'Usuário', 'E-mail', 'Ação', 'Objeto', 'Cliente', 'Antes', 'Depois', 'Detalhes'];
        const linhas = (data || []).map(x => [IRPF.fmtDataHora(x.em), x.usuario_nome, x.usuario_email, this.descricao(x), this.OBJETOS[x.tabela] || x.tabela, x.contribuinte_nome, x.antes, x.depois, x.detalhes].map(cel).join(';'));
        const blob = new Blob(['﻿' + [cab.map(cel).join(';'), ...linhas].join('\r\n')], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `auditoria-irpf-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(a.href);
        IRPF.avisar(`${(data || []).length} registro(s) exportado(s)` + ((data || []).length === 5000 ? ' (limite de 5.000: refine o filtro)' : '') + '.');
    },
};
