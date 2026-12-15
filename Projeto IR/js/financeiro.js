// IRPF — financeiro: cobranças, baixa, inadimplência e parâmetros (limites de desconto, honorários, bloqueio de download).
// Valores e políticas são digitados pela SCONT; nada vem fixo no código. A RLS limita a tela a financeiro/coordenação/administrador.
IRPF.Financeiro = {
    itens: [], aba: 'cobrancas',
    STATUS: { a_faturar: ['A faturar', 'neutro'], faturado: ['Faturado', 'info'], pago_parcial: ['Pago parcialmente', 'atencao'], pago: ['Pago', 'ok'], inadimplente: ['Inadimplente', 'critico'], cortesia: ['Cortesia', 'neutro'] },
    POLITICAS: { antecipado: 'Antecipado (antes de elaborar)', parcial: 'Parcial (entrada + saldo)', entrega: 'Na entrega' },

    hoje() { const d = new Date(), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; },
    liquido(c) { return Number(c.valor) - Number(c.desconto); },
    emAtraso(c) { return ['faturado', 'pago_parcial', 'inadimplente'].includes(c.status) && c.vencimento && c.vencimento < this.hoje(); },

    async render(alvo) {
        alvo.innerHTML = `<div class="cab"><h2>Financeiro<span class="sub">Honorários do exercício selecionado</span></h2></div>
          <div class="abas" role="tablist"><button class="aba${this.aba === 'cobrancas' ? ' ativa' : ''}" data-aba="cobrancas">Cobranças</button>
            <button class="aba${this.aba === 'parametros' ? ' ativa' : ''}" data-aba="parametros">Parâmetros</button>
            <button class="aba${this.aba === 'exercicio' ? ' ativa' : ''}" data-aba="exercicio">Exercício</button></div><div id="finArea"></div>`;
        alvo.querySelectorAll('[data-aba]').forEach(b => b.onclick = () => { this.aba = b.dataset.aba; this.render(alvo); });
        await this[this.aba](document.getElementById('finArea'));
    },

    // ---------- Cobranças ----------
    async cobrancas(area) {
        const { data, error } = await IRPF.sb.from('irpf_cobrancas')
            .select('*, irpf_processos!inner(id, exercicio_id, irpf_contribuintes(nome))').eq('irpf_processos.exercicio_id', IRPF.exercicioId).order('vencimento', { nullsFirst: false });
        if (error) throw error;
        this.itens = data || [];
        const soma = f => this.itens.filter(f).reduce((t, c) => t + this.liquido(c), 0);
        const recebido = this.itens.reduce((t, c) => t + (['pago', 'pago_parcial'].includes(c.status) ? Number(c.valor_pago ?? this.liquido(c)) : 0), 0);
        const atraso = this.itens.filter(c => this.emAtraso(c));
        area.innerHTML = `
          <div class="meta-grade" style="margin-bottom:14px">
            <div class="cartao" style="margin:0"><dt>Total faturado</dt><dd>${IRPF.fmtBRL(soma(c => ['faturado', 'pago_parcial', 'pago', 'inadimplente'].includes(c.status)))}</dd></div>
            <div class="cartao" style="margin:0"><dt>Recebido</dt><dd>${IRPF.fmtBRL(recebido)}</dd></div>
            <div class="cartao" style="margin:0"><dt>Em atraso</dt><dd>${atraso.length} · ${IRPF.fmtBRL(atraso.reduce((t, c) => t + this.liquido(c) - Number(c.valor_pago || 0), 0))}</dd></div>
          </div>
          <div class="filtros"><input class="busca" id="fFinBusca" type="search" placeholder="Buscar por contribuinte" aria-label="Buscar">
            <select id="fFinSt" aria-label="Status"><option value="">Todos os status</option>${Object.entries(this.STATUS).map(([k, [t]]) => `<option value="${k}">${t}</option>`).join('')}</select>
            <label><input type="checkbox" id="fFinAtraso"> Só em atraso</label>
            <button class="btn" id="btVencidas">Marcar vencidas como inadimplentes</button></div>
          <div class="tabela-wrap"><table class="tabela"><thead><tr><th>Contribuinte</th><th>Líquido</th><th>Pago</th><th>Vencimento</th><th>Status</th><th></th></tr></thead><tbody id="finCorpo"></tbody></table></div>`;
        ['fFinBusca', 'fFinSt', 'fFinAtraso'].forEach(i => document.getElementById(i).addEventListener('input', () => this.linhas()));
        document.getElementById('btVencidas').onclick = () => this.marcarVencidas();
        this.linhas();
    },

    linhas() {
        const q = document.getElementById('fFinBusca').value.trim().toLowerCase(), st = document.getElementById('fFinSt').value, so = document.getElementById('fFinAtraso').checked;
        const lista = this.itens.filter(c => (!q || (c.irpf_processos?.irpf_contribuintes?.nome || '').toLowerCase().includes(q)) && (!st || c.status === st) && (!so || this.emAtraso(c)));
        document.getElementById('finCorpo').innerHTML = lista.length ? lista.map(c => {
            const [rot, cls] = this.STATUS[c.status];
            return `<tr data-id="${c.id}"><td><a href="#" data-proc="${c.processo_id}"><strong>${IRPF.esc(c.irpf_processos?.irpf_contribuintes?.nome)}</strong></a><br><small>${IRPF.esc(c.descricao || '')}</small></td>
              <td>${IRPF.fmtBRL(this.liquido(c))}${c.desconto > 0 ? `<br><small>desc. ${IRPF.fmtBRL(c.desconto)}</small>` : ''}</td>
              <td>${c.valor_pago != null ? IRPF.fmtBRL(c.valor_pago) : '—'}</td><td>${IRPF.fmtData(c.vencimento)}</td>
              <td><span class="chip chip-${cls}">${rot}</span>${this.emAtraso(c) && c.status !== 'inadimplente' ? '<span class="chip chip-critico">Em atraso</span>' : ''}
                ${c.comprovante_path ? '<span class="chip chip-info">Comprovante</span>' : ''}</td>
              <td><button class="btn btn-mini" data-a="gerir">Gerir</button></td></tr>`;
        }).join('') : '<tr><td colspan="6" class="vazio">Nenhuma cobrança.</td></tr>';
        document.querySelectorAll('#finCorpo [data-proc]').forEach(a => a.onclick = e => { e.preventDefault(); IRPF.mostrar('processo', a.dataset.proc); });
        document.querySelectorAll('#finCorpo [data-a=gerir]').forEach(b => b.onclick = () => this.gerir(this.itens.find(c => c.id === b.closest('tr').dataset.id)));
    },

    async marcarVencidas() {
        const venc = this.itens.filter(c => c.status === 'faturado' && this.emAtraso(c));
        if (!venc.length) return IRPF.avisar('Nenhuma cobrança faturada e vencida.');
        if (!await IRPF.confirmar(`Marcar ${venc.length} cobrança(s) vencida(s) como inadimplente(s)?`, 'Marcar')) return;
        const { error } = await IRPF.sb.from('irpf_cobrancas').update({ status: 'inadimplente' }).in('id', venc.map(c => c.id));
        if (error) return IRPF.falha(error);
        IRPF.avisar(`${venc.length} cobrança(s) marcada(s).`); IRPF.mostrar('financeiro');
    },

    async gerir(c) {
        const liq = this.liquido(c), nome = c.irpf_processos?.irpf_contribuintes?.nome;
        const ops = [['', 'Manter status atual'], ['faturado', 'Faturar'], ['pago', 'Registrar pagamento total'], ['pago_parcial', 'Registrar pagamento parcial'], ['inadimplente', 'Marcar inadimplente'], ['cortesia', 'Cortesia (sem cobrança)']];
        const ok = await IRPF.dialogo(`Cobrança — ${nome}`, `<div class="form-grade">
            ${IRPF.selecao('Ação', 'acao', ops, '', { largo: true })}
            ${IRPF.campo('Vencimento', 'venc', c.vencimento || '', { tipo: 'date' })}
            ${IRPF.campo('Forma de pagamento', 'forma', c.forma || '')}
            ${IRPF.campo('Desconto (R$)', 'desc', c.desconto, { tipo: 'moeda' })}
            ${IRPF.campo('Valor pago (R$)', 'pago', c.valor_pago ?? '', { tipo: 'moeda' })}
            ${IRPF.campo('Data do pagamento', 'pago_em', c.pago_em || '', { tipo: 'date' })}</div>
            ${c.comprovante_path ? '<p><button type="button" class="btn btn-mini" id="btComp">Ver comprovante enviado</button></p>' : ''}
            <p style="font-size:12.5px;color:var(--muted)">Líquido: ${IRPF.fmtBRL(liq)}. Desconto acima do limite do seu papel é recusado pelo banco.</p>`, {
            aoAbrir: dlg => dlg.querySelector('#btComp')?.addEventListener('click', () => this.comprovante(c.id)),
            aoEnviar: async form => {
                const campos = { vencimento: form.venc.value || null, forma: form.forma.value.trim() || null, desconto: IRPF.num(form.desc.value) || 0 };
                const ac = form.acao.value;
                if (ac) campos.status = ac;
                if (ac === 'pago' || ac === 'pago_parcial') {
                    campos.valor_pago = form.pago.value === '' ? (ac === 'pago' ? liq : null) : IRPF.num(form.pago.value);
                    if (ac === 'pago_parcial' && campos.valor_pago == null) { IRPF.avisar('Informe o valor pago.', 'erro'); return false; }
                    if (form.pago_em.value) campos.pago_em = form.pago_em.value;
                }
                if (campos.desconto === Number(c.desconto)) delete campos.desconto;   // não reenvia o desconto se não mudou
                const { error } = await IRPF.sb.from('irpf_cobrancas').update(campos).eq('id', c.id);
                if (error) { IRPF.avisar(IRPF.erroTexto(error), 'erro'); return false; }
            } });
        if (ok) IRPF.mostrar('financeiro');
    },

    async comprovante(cobrancaId) {
        const { data, error } = await IRPF.sb.functions.invoke('irpf-url-assinada', { body: { cobranca_id: cobrancaId } });
        if (error) { let m = error.message; try { m = (await error.context.json()).erro || m; } catch { /* sem corpo */ } return IRPF.avisar(m, 'erro'); }
        window.open(data.url, '_blank', 'noopener');
    },

    // ---------- Parâmetros ----------
    async parametros(area) {
        const [cfg, hon] = await Promise.all([
            IRPF.sb.from('irpf_config').select('*').in('chave', ['politica_cobranca', 'limites_desconto', 'cadencia_lembretes', 'retencao_meses', 'procuracao_outorgado']),
            IRPF.sb.from('irpf_honorarios_tabela').select('*').is('exercicio_id', null).order('tipo').order('codigo'),
        ]);
        if (cfg.error) throw cfg.error;
        const c = Object.fromEntries((cfg.data || []).map(x => [x.chave, x]));
        const adm = IRPF.papel === 'administrador';
        const ex = IRPF.exercicios.find(x => x.id === IRPF.exercicioId);
        const lim = (c.limites_desconto?.valor) || {};
        const dis = adm ? '' : 'disabled';
        area.innerHTML = `
          <form class="cartao" id="formLim"><h3>Limite de desconto por papel (%)</h3>
            <p style="font-size:12.5px;color:var(--muted)">Vazio = o papel não concede desconto. Só o administrador altera estes limites; o administrador não tem limite.</p>
            <div class="form-grade">${['coordenador', 'financeiro', 'atendimento'].map(r => IRPF.campo(IRPF.PAPEIS[r], r, lim[r] ?? '', { tipo: 'number', extra: `min="0" max="100" step="0.5" ${dis}` })).join('')}</div>
            ${adm ? '<button class="btn btn-primario" type="submit">Salvar limites</button>' : ''}</form>
          <form class="cartao" id="formPol"><h3>Política de cobrança e prazos</h3>
            <div class="form-grade">
              ${IRPF.selecao('Política de cobrança', 'pol', Object.entries(this.POLITICAS), c.politica_cobranca?.valor ?? '', { vazio: 'Aguardando definição da SCONT' })}
              ${IRPF.campo('Dias entre lembretes ao cliente', 'lemb', c.cadencia_lembretes?.valor?.dias_entre ?? '', { tipo: 'number', extra: 'min="1"' })}
              ${IRPF.campo('Máximo de lembretes', 'lembmax', c.cadencia_lembretes?.valor?.maximo ?? '', { tipo: 'number', extra: 'min="1"' })}
              ${IRPF.campo('Retenção de documentos (meses)', 'ret', c.retencao_meses?.valor ?? '', { tipo: 'number', extra: 'min="1"' })}</div>
            <p style="font-size:12.5px;color:var(--muted)">Estes valores ainda estão em branco por decisão pendente da SCONT. A retenção deve ser validada com o jurídico.</p>
            ${IRPF.papel === 'financeiro' ? '' : '<button class="btn btn-primario" type="submit">Salvar</button>'}</form>
          <form class="cartao" id="formProc"><h3>Procuração no e-CAC (dados da SCONT)</h3>
            <p style="font-size:12.5px;color:var(--muted)">Aparecem na página “Como fornecer a procuração”, aberta pelo formulário de captação. É quem o cliente indica como <strong>outorgado</strong> no e-CAC.</p>
            <div class="form-grade">
              ${IRPF.campo('Nome do outorgado', 'proc_nome', c.procuracao_outorgado?.valor?.nome ?? '', { extra: 'maxlength="150"' })}
              ${IRPF.campo('CPF ou CNPJ do outorgado', 'proc_doc', c.procuracao_outorgado?.valor?.documento ?? '', { extra: 'inputmode="numeric" maxlength="18" placeholder="Somente números ou formatado"' })}</div>
            ${['administrador', 'coordenador'].includes(IRPF.papel) ? '<button class="btn btn-primario" type="submit">Salvar</button>' : ''}</form>
          ${ex ? `<form class="cartao" id="formBloq"><h3>Download pelo cliente — Exercício ${ex.exercicio}</h3>
            <label style="display:flex;gap:8px"><input type="checkbox" name="bloq" ${ex.bloquear_download_sem_pagamento ? 'checked' : ''} ${dis}> Bloquear o download da declaração e do recibo até a confirmação do pagamento</label>
            <p style="font-size:12.5px;color:var(--muted)">Vale só para o download. A transmissão à Receita nunca depende do pagamento.</p>
            ${adm ? '<button class="btn btn-primario" type="submit">Salvar</button>' : ''}</form>` : ''}
          <form class="cartao" id="formHon"><h3>Tabela de honorários (padrão)</h3>
            <p style="font-size:12.5px;color:var(--muted)">Sem valores pré-definidos: preencha o que a SCONT praticar. O valor da base pela complexidade é sugerido ao definir o honorário do processo.</p>
            ${(hon.data || []).map(h => `<div class="doc"><div>${IRPF.esc(h.descricao)}</div><div><input data-h="${h.id}" type="text" data-mask="moeda" inputmode="numeric" value="${IRPF.moedaTxt(h.valor)}" placeholder="R$ 0,00" style="width:130px" ${IRPF.papel === 'financeiro' ? 'disabled' : ''}></div></div>`).join('')}
            ${['administrador', 'coordenador'].includes(IRPF.papel) ? '<button class="btn btn-primario" type="submit" style="margin-top:10px">Salvar tabela</button>' : ''}</form>`;
        const salvarCfg = async (chave, valor) => {
            const { error } = await IRPF.sb.from('irpf_config').update({ valor, aguardando_definicao: valor == null }).eq('chave', chave);
            if (error) throw error;
        };
        const num = v => v === '' ? null : Number(v);
        document.getElementById('formLim').onsubmit = async e => {
            e.preventDefault(); const f = e.target;
            try { await salvarCfg('limites_desconto', { coordenador: num(f.coordenador.value), financeiro: num(f.financeiro.value), atendimento: num(f.atendimento.value) }); IRPF.avisar('Limites salvos.'); } catch (x) { IRPF.falha(x); }
        };
        document.getElementById('formPol').onsubmit = async e => {
            e.preventDefault(); const f = e.target;
            try {
                await salvarCfg('politica_cobranca', f.pol.value || null);
                await salvarCfg('cadencia_lembretes', f.lemb.value && f.lembmax.value ? { dias_entre: num(f.lemb.value), maximo: num(f.lembmax.value) } : null);
                await salvarCfg('retencao_meses', num(f.ret.value)); IRPF.avisar('Parâmetros salvos.');
            } catch (x) { IRPF.falha(x); }
        };
        document.getElementById('formProc').onsubmit = async e => {
            e.preventDefault(); const f = e.target;
            try {
                const doc = f.proc_doc.value.replace(/\D/g, ''), nome = f.proc_nome.value.trim();
                if (doc && ![11, 14].includes(doc.length)) throw new Error('Informe um CPF (11 dígitos) ou CNPJ (14 dígitos).');
                if (doc && !nome) throw new Error('Informe também o nome do outorgado.');
                await salvarCfg('procuracao_outorgado', doc ? { nome, documento: doc.length === 14 ? doc.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : doc.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') } : null);
                IRPF.avisar('Dados da procuração salvos.');
            } catch (x) { IRPF.falha(x); }
        };
        document.getElementById('formBloq')?.addEventListener('submit', async e => {
            e.preventDefault();
            const { error } = await IRPF.sb.from('irpf_exercicios').update({ bloquear_download_sem_pagamento: e.target.bloq.checked }).eq('id', ex.id);
            if (error) return IRPF.falha(error);
            ex.bloquear_download_sem_pagamento = e.target.bloq.checked; IRPF.avisar('Salvo.');
        });
        document.getElementById('formHon').onsubmit = async e => {
            e.preventDefault();
            try {
                for (const i of e.target.querySelectorAll('[data-h]')) {
                    const { error } = await IRPF.sb.from('irpf_honorarios_tabela').update({ valor: IRPF.num(i.value) }).eq('id', i.dataset.h);
                    if (error) throw error;
                }
                IRPF.avisar('Tabela salva.');
            } catch (x) { IRPF.falha(x); }
        };
    },
};
