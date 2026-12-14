// IRPF — contribuintes e dependentes.
IRPF.Contribuintes = {
    lista: [], empresas: null,

    async render(alvo) {
        const sb = IRPF.sb;
        const { data, error } = await sb.from('irpf_contribuintes_lista').select('*').order('nome');
        if (error) throw error;
        this.lista = data || [];
        alvo.innerHTML = `
          <div class="cab"><h2>Contribuintes<span class="sub">CPF sempre mascarado nas listas</span></h2>
            ${IRPF.podeEditarContribuinte() ? '<button class="btn btn-primario" id="novoContr">+ Novo contribuinte</button>' : ''}</div>
          <div class="filtros"><input class="busca" id="buscaContr" type="search" placeholder="Buscar por nome ou CPF (11 dígitos)" aria-label="Buscar contribuinte"></div>
          <div class="tabela-wrap"><table class="tabela"><thead><tr>
            <th>Nome</th><th>CPF</th><th>Procuração e-CAC</th><th>Acesso do cliente</th><th></th></tr></thead>
            <tbody id="corpoContr"></tbody></table></div>`;
        document.getElementById('novoContr')?.addEventListener('click', () => this.editar(null));
        document.getElementById('buscaContr').addEventListener('input', e => this.filtrar(e.target.value));
        this.desenhar(this.lista);
    },

    async filtrar(q) {
        q = q.trim();
        const dig = IRPF.soDigitos(q);
        if (dig.length === 11) {   // busca por CPF completo é feita no banco (a lista só traz o CPF mascarado)
            const { data } = await IRPF.sb.from('irpf_contribuintes_lista').select('*').eq('id', await this.idPorCpf(dig));
            return this.desenhar(data || []);
        }
        const t = q.toLowerCase();
        this.desenhar(this.lista.filter(c => c.nome.toLowerCase().includes(t)));
    },
    async idPorCpf(cpf) {
        const { data } = await IRPF.sb.from('irpf_contribuintes').select('id').eq('cpf', cpf).maybeSingle();
        return data ? data.id : '00000000-0000-0000-0000-000000000000';
    },

    desenhar(itens) {
        const corpo = document.getElementById('corpoContr');
        if (!itens.length) { corpo.innerHTML = '<tr><td colspan="5" class="vazio">Nenhum contribuinte encontrado.</td></tr>'; return; }
        corpo.innerHTML = itens.map(c => {
            const cls = { ativa: 'ok', vencida: 'critico', revogada: 'critico', solicitada: 'atencao' }[c.procuracao_status] || 'neutro';
            const val = c.procuracao_validade ? ` · até ${IRPF.fmtData(c.procuracao_validade)}` : '';
            return `<tr class="clicavel" data-id="${c.id}">
              <td><strong>${IRPF.esc(c.nome)}</strong>${c.ativo ? '' : ' <span class="chip chip-neutro">Inativo</span>'}</td>
              <td class="mono">${IRPF.esc(c.cpf_mascarado)}</td>
              <td><span class="chip chip-${cls}">${IRPF.esc(IRPF.PROCURACAO[c.procuracao_status] || c.procuracao_status)}</span>${IRPF.esc(val)}</td>
              <td>${c.tem_acesso_cliente ? '<span class="chip chip-ok">Com acesso</span>' : '<span class="chip chip-neutro">Sem acesso</span>'}</td>
              <td><button class="btn btn-mini">${IRPF.podeEditarContribuinte() ? 'Editar' : 'Ver'}</button></td></tr>`;
        }).join('');
        corpo.querySelectorAll('tr.clicavel').forEach(tr => tr.onclick = () => this.editar(tr.dataset.id));
    },

    async carregarEmpresas() {
        if (this.empresas) return this.empresas;
        const { data } = await IRPF.sb.from('rh_empresas').select('codigo_empresa, nome_empresa').order('nome_empresa');
        this.empresas = data || [];
        return this.empresas;
    },

    async editar(id) {
        let c = { nome: '', cpf: '', data_nascimento: '', email: '', whatsapp: '', codigo_empresa: '',
                  procuracao_status: 'nao_possui', procuracao_validade: '', observacoes: '', ativo: true };
        let deps = [];
        if (id) {
            const [r, d] = await Promise.all([
                IRPF.sb.from('irpf_contribuintes').select('*').eq('id', id).single(),
                IRPF.sb.from('irpf_dependentes').select('*').eq('contribuinte_id', id).eq('ativo', true).order('nome'),
            ]);
            if (r.error) return IRPF.falha(r.error);
            c = r.data; deps = d.data || [];
        }
        const empresas = await this.carregarEmpresas();
        const ro = IRPF.podeEditarContribuinte() ? '' : 'disabled';
        const html = `<div class="form-grade">
            ${IRPF.campo('Nome completo', 'nome', c.nome, { obrigatorio: true, largo: true, extra: ro })}
            ${IRPF.campo('CPF', 'cpf', IRPF.fmtCpf(c.cpf), { obrigatorio: true, extra: `inputmode="numeric" maxlength="14" ${ro}` })}
            ${IRPF.campo('Data de nascimento', 'data_nascimento', c.data_nascimento || '', { tipo: 'date', extra: ro })}
            ${IRPF.campo('E-mail', 'email', c.email || '', { tipo: 'email', extra: ro })}
            ${IRPF.campo('WhatsApp', 'whatsapp', c.whatsapp || '', { extra: `inputmode="tel" ${ro}` })}
            ${IRPF.selecao('Empresa vinculada (opcional)', 'codigo_empresa',
                empresas.map(e => [e.codigo_empresa, `${e.codigo_empresa} — ${e.nome_empresa}`]), c.codigo_empresa || '', { vazio: 'Nenhuma', largo: true })}
            ${IRPF.selecao('Procuração e-CAC', 'procuracao_status', Object.entries(IRPF.PROCURACAO), c.procuracao_status)}
            ${IRPF.campo('Validade da procuração', 'procuracao_validade', c.procuracao_validade || '', { tipo: 'date', extra: ro })}
            <div class="campo largo"><label for="c_observacoes">Observações</label><textarea id="c_observacoes" name="observacoes" rows="3" ${ro}>${IRPF.esc(c.observacoes || '')}</textarea></div>
            <p class="largo" style="grid-column:1/-1;font-size:12.5px;color:var(--muted);margin:0">Nunca registre a senha do gov.br. A procuração eletrônica guarda apenas situação e validade.</p>
          </div>
          ${id ? `<h3 style="margin-top:18px">Dependentes</h3><div id="listaDeps">${this.htmlDeps(deps)}</div>
            ${IRPF.podeEditarContribuinte() ? '<button type="button" class="btn btn-mini" id="addDep">+ Dependente</button>' : ''}` : ''}`;

        const salvo = await IRPF.dialogo(id ? 'Contribuinte' : 'Novo contribuinte', html, {
            ok: IRPF.podeEditarContribuinte() ? 'Salvar' : 'Fechar',
            aoAbrir: dlg => { const b = dlg.querySelector('#addDep'); if (b) b.onclick = () => this.novoDep(id, dlg); },
            aoEnviar: async form => {
                if (!IRPF.podeEditarContribuinte()) return true;
                const f = Object.fromEntries(new FormData(form));
                IRPF.erroCampo(form, 'cpf', '');
                if (!IRPF.cpfValido(f.cpf)) { IRPF.erroCampo(form, 'cpf', 'CPF inválido'); return false; }
                const reg = {
                    nome: f.nome.trim(), cpf: IRPF.soDigitos(f.cpf),
                    data_nascimento: f.data_nascimento || null, email: f.email.trim() || null,
                    whatsapp: IRPF.soDigitos(f.whatsapp) || null, codigo_empresa: f.codigo_empresa || null,
                    procuracao_status: f.procuracao_status, procuracao_validade: f.procuracao_validade || null,
                    observacoes: f.observacoes.trim() || null,
                };
                const q = id ? IRPF.sb.from('irpf_contribuintes').update(reg).eq('id', id)
                             : IRPF.sb.from('irpf_contribuintes').insert({ ...reg, criado_por: IRPF.uid });
                const { error } = await q;
                if (error) throw error;
                IRPF.avisar('Contribuinte salvo.');
            },
        });
        if (salvo) IRPF.mostrar('contribuintes');
    },

    async novoDep(contribuinteId, dlgPai) {
        await IRPF.dialogo('Novo dependente', `<div class="form-grade">
            ${IRPF.campo('Nome', 'nome', '', { obrigatorio: true, largo: true })}
            ${IRPF.campo('CPF (opcional)', 'cpf', '', { extra: 'inputmode="numeric" maxlength="14"' })}
            ${IRPF.campo('Parentesco', 'parentesco', '')}
            ${IRPF.campo('Nascimento', 'data_nascimento', '', { tipo: 'date' })}</div>`, {
            aoEnviar: async form => {
                const f = Object.fromEntries(new FormData(form));
                IRPF.erroCampo(form, 'cpf', '');
                if (f.cpf.trim() && !IRPF.cpfValido(f.cpf)) { IRPF.erroCampo(form, 'cpf', 'CPF inválido'); return false; }
                const { error } = await IRPF.sb.from('irpf_dependentes').insert({
                    contribuinte_id: contribuinteId, nome: f.nome.trim(), cpf: IRPF.soDigitos(f.cpf) || null,
                    parentesco: f.parentesco.trim() || null, data_nascimento: f.data_nascimento || null });
                if (error) throw error;
            },
        });
        const { data } = await IRPF.sb.from('irpf_dependentes').select('*').eq('contribuinte_id', contribuinteId).eq('ativo', true).order('nome');
        dlgPai.querySelector('#listaDeps').innerHTML = this.htmlDeps(data || []);
    },

    htmlDeps(deps) {
        if (!deps.length) return '<p class="vazio" style="padding:8px">Nenhum dependente.</p>';
        return deps.map(d => `<div class="doc"><div><strong>${IRPF.esc(d.nome)}</strong>
            <small>${IRPF.esc(d.parentesco || '—')} · ${d.cpf ? IRPF.mascararCpf(d.cpf) : 'sem CPF'} · ${IRPF.fmtData(d.data_nascimento)}</small></div></div>`).join('');
    },
};
