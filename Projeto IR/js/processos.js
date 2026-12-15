// IRPF — kanban de processos por etapa e criação de processo.
IRPF.Processos = {
    itens: [], visao: 'kanban',

    async render(alvo) {
        if (!IRPF.exercicios.length) {
            alvo.innerHTML = '<p class="vazio">Nenhum exercício cadastrado. O exercício é parametrizado no banco (irpf_exercicios).</p>';
            return;
        }
        const ex = IRPF.exercicios.find(x => x.id === IRPF.exercicioId);
        IRPF.aviso(ex && ex.aguardando_in_rfb ? `Exercício ${ex.exercicio}: aguardando a Instrução Normativa da RFB — datas, lotes e limites ainda não parametrizados.` : '');
        const { data, error } = await IRPF.sb.from('irpf_processos')
            .select('*, irpf_contribuintes(nome, cpf)').eq('exercicio_id', IRPF.exercicioId).order('created_at', { ascending: false });
        if (error) throw error;
        this.itens = data || [];

        const exOps = IRPF.exercicios.map(x => `<option value="${x.id}" ${x.id === IRPF.exercicioId ? 'selected' : ''}>Exercício ${x.exercicio}</option>`).join('');
        const prepOps = IRPF.equipe.map(m => `<option value="${m.user_id}">${IRPF.esc(m.nome)}</option>`).join('');
        alvo.innerHTML = `
          <div class="cab"><h2>Processos<span class="sub">Pipeline da declaração, da captação à conclusão</span></h2>
            ${IRPF.podeCriarProcesso() ? '<span style="display:flex;gap:8px"><button class="btn" id="renovarProc">Renovar clientes</button><button class="btn btn-primario" id="novoProc">+ Novo processo</button></span>' : ''}</div>
          <div class="filtros">
            <select id="fEx" aria-label="Exercício">${exOps}</select>
            <input class="busca" id="fBusca" type="search" placeholder="Buscar por nome do contribuinte" aria-label="Buscar processo">
            <select id="fPrep" aria-label="Preparador"><option value="">Todos os preparadores</option>${prepOps}</select>
            <select id="fSit" aria-label="Situação"><option value="">Todas as situações</option>
              ${Object.entries(IRPF.SITUACOES).map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>
            <select id="fVisao" aria-label="Visão"><option value="kanban">Kanban</option><option value="lista">Lista</option></select>
          </div>
          <div id="areaProc"></div>`;
        document.getElementById('novoProc')?.addEventListener('click', () => this.novo());
        document.getElementById('renovarProc')?.addEventListener('click', () => this.renovar());
        document.getElementById('fEx').onchange = e => { IRPF.exercicioId = e.target.value; IRPF.mostrar('processos'); };
        ['fBusca', 'fPrep', 'fSit'].forEach(i => document.getElementById(i).addEventListener('input', () => this.desenhar()));
        document.getElementById('fVisao').onchange = e => { this.visao = e.target.value; this.desenhar(); };
        document.getElementById('fVisao').value = this.visao;
        this.desenhar();
    },

    filtrados() {
        const q = document.getElementById('fBusca').value.trim().toLowerCase();
        const prep = document.getElementById('fPrep').value, sit = document.getElementById('fSit').value;
        return this.itens.filter(p =>
            (!q || (p.irpf_contribuintes?.nome || '').toLowerCase().includes(q)) &&
            (!prep || p.preparador_id === prep) && (!sit || p.situacao === sit));
    },

    slaVencido(p) {
        return p.situacao === 'ativo' && !p.concluido_em && p.sla_vence_em && new Date(p.sla_vence_em) < new Date();
    },
    chipCompl(p) {
        if (!p.complexidade) return '';
        const cls = { baixa: 'ok', media: 'atencao', alta: 'critico' }[p.complexidade];
        return `<span class="chip chip-${cls}">Complexidade ${p.complexidade}</span>`;
    },

    desenhar() {
        const area = document.getElementById('areaProc'), itens = this.filtrados();
        if (this.visao === 'lista') {
            area.innerHTML = `<div class="tabela-wrap"><table class="tabela"><thead><tr><th>Contribuinte</th><th>Etapa</th><th>Situação</th><th>Preparador</th><th>Prazo interno</th><th>SLA</th></tr></thead><tbody>
              ${itens.length ? itens.map(p => `<tr class="clicavel" data-id="${p.id}">
                <td><strong>${IRPF.esc(p.irpf_contribuintes?.nome)}</strong> ${this.chipCompl(p)}</td>
                <td>${IRPF.esc(IRPF.etapaNome(p.etapa_atual))}</td>
                <td>${IRPF.esc(IRPF.SITUACOES[p.situacao])}</td>
                <td>${IRPF.esc(IRPF.nomeEquipe(p.preparador_id))}</td>
                <td>${IRPF.fmtData(p.prazo_interno)}</td>
                <td>${this.slaVencido(p) ? '<span class="chip chip-critico">Vencido</span>' : (p.sla_vence_em ? IRPF.fmtDataHora(p.sla_vence_em) : '—')}</td></tr>`).join('')
                : '<tr><td colspan="6" class="vazio">Nenhum processo encontrado.</td></tr>'}</tbody></table></div>`;
        } else {
            area.innerHTML = `<div class="kanban">${IRPF.etapas.map(e => {
                const col = itens.filter(p => p.etapa_atual === e.codigo);
                return `<section class="coluna" data-etapa="${e.codigo}" aria-label="${IRPF.esc(e.nome)}"><h3><span>${String(e.codigo).padStart(2, '0')} · ${IRPF.esc(e.nome)}</span><small>${col.length}</small></h3>
                  <div class="cards">${col.map(p => `<div class="card-proc${this.slaVencido(p) ? ' sla-vencido' : ''}${p.situacao === 'pendente_cliente' ? ' pausado' : ''}" data-id="${p.id}" role="button" tabindex="0" ${this.podeArrastar() ? 'draggable="true" title="Clique para abrir ou arraste para outra etapa"' : ''}>
                    <strong>${IRPF.esc(p.irpf_contribuintes?.nome)}</strong>
                    <span class="meta">${IRPF.esc(IRPF.nomeEquipe(p.preparador_id))}${p.prazo_interno ? ' · prazo ' + IRPF.fmtData(p.prazo_interno) : ''}</span><br>
                    ${this.chipCompl(p)}${p.situacao !== 'ativo' ? `<span class="chip chip-neutro">${IRPF.esc(IRPF.SITUACOES[p.situacao])}</span>` : ''}
                    ${this.slaVencido(p) ? '<span class="chip chip-critico">SLA vencido</span>' : ''}
                    ${p.prioridade === 'urgente' || p.prioridade === 'alta' ? `<span class="chip chip-atencao">${IRPF.esc(IRPF.PRIORIDADES[p.prioridade])}</span>` : ''}
                  </div>`).join('')}</div></section>`;
            }).join('')}</div>`;
        }
        area.querySelectorAll('[data-id]').forEach(el => {
            el.onclick = () => IRPF.mostrar('processo', el.dataset.id);
            if (el.matches('.card-proc')) el.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); IRPF.mostrar('processo', el.dataset.id); } };
        });
        if (this.visao !== 'lista') this.ligarArrastar(area);
    },

    // ---------- Arrastar o cartão para outra etapa (mesmas regras do botão "Mover etapa") ----------
    podeArrastar() { return ['administrador', 'coordenador', 'preparador', 'revisor', 'atendimento'].includes(IRPF.papel); },
    ligarArrastar(area) {
        if (!this.podeArrastar()) return;
        let arrastando = null;
        area.querySelectorAll('.card-proc').forEach(c => {
            c.ondragstart = ev => { arrastando = c.dataset.id; ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', arrastando); c.classList.add('arrastando'); };
            c.ondragend = () => { arrastando = null; c.classList.remove('arrastando'); area.querySelectorAll('.coluna.alvo').forEach(x => x.classList.remove('alvo')); };
        });
        area.querySelectorAll('.coluna').forEach(col => {
            col.ondragover = ev => { if (!arrastando) return; ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; col.classList.add('alvo'); };
            col.ondragleave = ev => { if (!col.contains(ev.relatedTarget)) col.classList.remove('alvo'); };
            col.ondrop = ev => {
                ev.preventDefault(); col.classList.remove('alvo');
                const id = arrastando || ev.dataTransfer.getData('text/plain'); arrastando = null;
                if (id) this.moverArrastando(id, Number(col.dataset.etapa));
            };
        });
    },
    async moverArrastando(id, para) {
        const p = this.itens.find(x => x.id === id); if (!p || p.etapa_atual === para) return;
        const nome = p.irpf_contribuintes?.nome || 'o processo';
        if (p.situacao !== 'ativo') return IRPF.avisar(`${nome} está "${IRPF.SITUACOES[p.situacao]}": retome o processo antes de mudar de etapa.`, 'erro');
        if (para > p.etapa_atual + 1) return IRPF.avisar('Só é possível avançar uma etapa por vez. Solte o cartão na etapa seguinte.', 'erro');
        let motivo = null;
        if (para < p.etapa_atual) {      // retorno (retrabalho): exige motivo
            const ok = await IRPF.dialogo('Voltar etapa', `<p>Voltar <strong>${IRPF.esc(nome)}</strong> de “${IRPF.esc(IRPF.etapaNome(p.etapa_atual))}” para “${IRPF.esc(IRPF.etapaNome(para))}”?</p>
                <div class="campo"><label for="c_motivo_v">Motivo (obrigatório) *</label><textarea id="c_motivo_v" name="motivo" rows="3" required></textarea></div>`, {
                ok: 'Voltar etapa',
                aoEnviar: form => { const v = form.motivo.value.trim(); if (!v) { IRPF.erroCampo(form, 'motivo', 'Informe o motivo'); return false; } motivo = v; } });
            if (!ok) return;
        }
        let { error } = await IRPF.sb.rpc('irpf_mudar_etapa', { p_processo: id, p_para: para, p_motivo: motivo, p_override: false });
        if (error && error.code === 'IR001' && ['administrador', 'coordenador'].includes(IRPF.papel)) {
            const m = await IRPF.Processo.pedirExcecao(error.message);       // regra de passagem não satisfeita: exceção auditada
            if (!m) return;
            ({ error } = await IRPF.sb.rpc('irpf_mudar_etapa', { p_processo: id, p_para: para, p_motivo: m, p_override: true }));
        }
        if (error) return IRPF.avisar(IRPF.erroTexto(error), 'erro');
        IRPF.avisar(`${nome}: movido para ${IRPF.etapaNome(para)}.`);
        const r = await IRPF.sb.from('irpf_processos').select('*, irpf_contribuintes(nome, cpf)').eq('exercicio_id', IRPF.exercicioId).order('created_at', { ascending: false });
        if (!r.error) { this.itens = r.data || []; this.desenhar(); }
    },

    // Renovação: cria, no exercício selecionado, processos novos (etapa 01) a partir dos de outro exercício.
    async renovar() {
        const dst = IRPF.exercicios.find(x => x.id === IRPF.exercicioId);
        const outros = IRPF.exercicios.filter(x => x.id !== IRPF.exercicioId);
        if (!outros.length) return IRPF.avisar('Não há outro exercício cadastrado para renovar.', 'erro');
        const padrao = (outros.filter(x => x.exercicio < dst.exercicio).sort((a, b) => b.exercicio - a.exercicio)[0] || outros[0]).id;
        const html = `<p style="font-size:12.5px;color:var(--muted)">Cria processos <strong>novos</strong> no exercício ${dst.exercicio}, na etapa 01, para os clientes do exercício de origem. Mantém preparador, revisor, prioridade e as respostas da triagem (que precisam ser confirmadas de novo). <strong>Não</strong> copia documentos, honorários, resultado nem aprovações.</p>
            <div class="form-grade">${IRPF.selecao('Renovar a partir do exercício', 'origem', outros.map(x => [x.id, 'Exercício ' + x.exercicio]), padrao, { largo: true })}</div>
            <label style="display:flex;gap:8px;margin:8px 0"><input type="checkbox" id="rnTodos" checked> Selecionar todos os elegíveis</label>
            <div id="rnLista" style="max-height:300px;overflow:auto" aria-live="polite"><p class="vazio">Carregando…</p></div>`;
        const carregar = async dlg => {
            const lista = dlg.querySelector('#rnLista'); lista.innerHTML = '<p class="vazio">Carregando…</p>';
            const origem = dlg.querySelector('[name=origem]').value;
            const [o, d] = await Promise.all([
                IRPF.sb.from('irpf_processos').select('id, etapa_atual, situacao, contribuinte_id, irpf_contribuintes(nome, ativo)').eq('exercicio_id', origem).eq('tipo_declaracao', 'ajuste_original'),
                IRPF.sb.from('irpf_processos').select('contribuinte_id, situacao').eq('exercicio_id', IRPF.exercicioId).eq('tipo_declaracao', 'ajuste_original'),
            ]);
            if (o.error || d.error) { lista.innerHTML = `<p class="vazio">${IRPF.esc(IRPF.erroTexto(o.error || d.error))}</p>`; return; }
            const jaTem = new Set((d.data || []).filter(x => x.situacao !== 'cancelado').map(x => x.contribuinte_id));
            const linhas = (o.data || []).map(x => {
                const c = x.irpf_contribuintes || {};
                const motivo = x.situacao === 'cancelado' ? 'Cancelado na origem' : x.situacao === 'dispensado' ? 'Dispensado na origem' : c.ativo === false ? 'Contribuinte inativo' : jaTem.has(x.contribuinte_id) ? 'Já tem processo neste exercício' : '';
                return { id: x.id, nome: c.nome || '—', etapa: IRPF.etapaNome(x.etapa_atual), motivo };
            }).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
            lista.innerHTML = linhas.length ? `<table class="tabela"><thead><tr><th></th><th>Contribuinte</th><th>Etapa na origem</th><th>Situação</th></tr></thead><tbody>${linhas.map(l => `<tr>
                <td><input type="checkbox" name="rn" value="${l.id}" ${l.motivo ? 'disabled' : 'checked'} aria-label="Renovar ${IRPF.esc(l.nome)}"></td><td>${IRPF.esc(l.nome)}</td><td>${IRPF.esc(l.etapa)}</td>
                <td>${l.motivo ? `<span class="chip chip-neutro">${IRPF.esc(l.motivo)}</span>` : '<span class="chip chip-ok">Elegível</span>'}</td></tr>`).join('')}</tbody></table>`
                : '<p class="vazio">Nenhum processo de declaração original neste exercício.</p>';
        };
        let resultado = null;
        const ok = await IRPF.dialogo('Renovar clientes do exercício anterior', html, {
            ok: 'Criar processos',
            aoAbrir: dlg => {
                carregar(dlg);
                dlg.querySelector('[name=origem]').onchange = () => { dlg.querySelector('#rnTodos').checked = true; carregar(dlg); };
                dlg.querySelector('#rnTodos').onchange = e => dlg.querySelectorAll('[name=rn]:not(:disabled)').forEach(c => c.checked = e.target.checked);
            },
            aoEnviar: async form => {
                const ids = [...form.querySelectorAll('[name=rn]:checked')].map(c => c.value);
                if (!ids.length) { IRPF.avisar('Selecione ao menos um contribuinte.', 'erro'); return false; }
                const { data, error } = await IRPF.sb.rpc('irpf_clonar_exercicio', { p_origem: form.elements.origem.value, p_destino: IRPF.exercicioId, p_processos: ids });
                if (error) throw error;
                resultado = data;
            },
        });
        if (ok && resultado) {
            const ign = (resultado.ignorados || []).length;
            IRPF.avisar(`${resultado.criados} processo(s) criado(s) na etapa 01.` + (ign ? ` ${ign} ignorado(s): ${resultado.ignorados.map(x => x.nome).join(', ')}.` : ''));
            IRPF.mostrar('processos');
        }
    },

    async novo() {
        const { data: contr, error } = await IRPF.sb.from('irpf_contribuintes_lista').select('id, nome, cpf_mascarado').eq('ativo', true).order('nome');
        if (error) return IRPF.falha(error);
        if (!contr.length) return IRPF.avisar('Cadastre um contribuinte antes de abrir o processo.', 'erro');
        const preps = IRPF.equipe.filter(m => ['preparador', 'coordenador', 'administrador'].includes(m.papel));
        const tipos = Object.entries(IRPF.TIPOS).filter(([k]) => k !== 'ajuste_retificadora');   // retificadora nasce de um processo transmitido
        const html = `<div class="form-grade">
            ${IRPF.selecao('Contribuinte', 'contribuinte_id', contr.map(c => [c.id, `${c.nome} — ${c.cpf_mascarado}`]), '', { largo: true })}
            ${IRPF.selecao('Tipo de declaração', 'tipo_declaracao', tipos, 'ajuste_original')}
            ${IRPF.selecao('Preparador', 'preparador_id', preps.map(m => [m.user_id, m.nome]), '', { vazio: 'A definir' })}
            ${IRPF.selecao('Prioridade', 'prioridade', Object.entries(IRPF.PRIORIDADES), 'normal')}
            ${IRPF.campo('Prazo interno', 'prazo_interno', '', { tipo: 'date' })}</div>`;
        const ok = await IRPF.dialogo('Novo processo', html, {
            ok: 'Abrir processo',
            aoEnviar: async form => {
                const f = Object.fromEntries(new FormData(form));
                const { data, error } = await IRPF.sb.from('irpf_processos').insert({
                    contribuinte_id: f.contribuinte_id, exercicio_id: IRPF.exercicioId, tipo_declaracao: f.tipo_declaracao,
                    preparador_id: f.preparador_id || null, prioridade: f.prioridade, prazo_interno: f.prazo_interno || null,
                    criado_por: IRPF.uid }).select('id').single();
                if (error) throw error;
                IRPF.avisar('Processo aberto na etapa 01.');
                this._novoId = data.id;
            },
        });
        if (ok && this._novoId) IRPF.mostrar('processo', this._novoId);
    },
};
