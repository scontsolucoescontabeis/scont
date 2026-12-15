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
        let banco = null, bancoVisivel = false;
        if (id) {
            const r = await IRPF.sb.from('irpf_dados_bancarios').select('*').eq('contribuinte_id', id).maybeSingle();
            bancoVisivel = !r.error; banco = r.data;      // erro de permissão = papel sem acesso: a seção some
        } else bancoVisivel = IRPF.podeEditarContribuinte();
        const bk = banco || {};
        const ro = IRPF.podeEditarContribuinte() ? '' : 'disabled';
        const html = `<div class="form-grade">
            ${IRPF.campo('Nome completo', 'nome', c.nome, { obrigatorio: true, largo: true, extra: ro })}
            ${IRPF.campo('CPF', 'cpf', IRPF.fmtCpf(c.cpf), { obrigatorio: true, extra: `data-mask="cpf" inputmode="numeric" maxlength="14" ${ro}` })}
            ${IRPF.campo('Data de nascimento', 'data_nascimento', c.data_nascimento || '', { tipo: 'date', extra: ro })}
            ${IRPF.campo('E-mail', 'email', c.email || '', { tipo: 'email', extra: ro })}
            ${IRPF.campo('WhatsApp', 'whatsapp', IRPF.fmtTel(c.whatsapp || ''), { extra: `data-mask="tel" inputmode="tel" maxlength="15" placeholder="(00) 00000-0000" ${ro}` })}
            ${IRPF.selecao('Empresa vinculada (opcional)', 'codigo_empresa',
                empresas.map(e => [e.codigo_empresa, `${e.codigo_empresa} — ${e.nome_empresa}`]), c.codigo_empresa || '', { vazio: 'Nenhuma', largo: true })}
            ${IRPF.selecao('Procuração e-CAC', 'procuracao_status', Object.entries(IRPF.PROCURACAO), c.procuracao_status)}
            ${IRPF.campo('Validade da procuração', 'procuracao_validade', c.procuracao_validade || '', { tipo: 'date', extra: ro })}
            <div class="campo largo"><label for="c_observacoes">Observações</label><textarea id="c_observacoes" name="observacoes" rows="3" ${ro}>${IRPF.esc(c.observacoes || '')}</textarea></div>
            <p class="largo" style="grid-column:1/-1;font-size:12.5px;color:var(--muted);margin:0">Nunca registre a senha do gov.br. A procuração eletrônica guarda apenas situação e validade.</p>
          </div>
          ${bancoVisivel ? `<h3 style="margin-top:18px">Dados bancários (restituição)</h3><div class="form-grade">
            ${IRPF.campo('Banco', 'banco', bk.banco || '', { extra: ro })}
            ${IRPF.campo('Agência', 'agencia', bk.agencia || '', { extra: ro })}
            ${IRPF.campo('Conta', 'conta', bk.conta || '', { extra: ro })}
            ${IRPF.selecao('Tipo de conta', 'tipo_conta', [['corrente', 'Corrente'], ['poupanca', 'Poupança'], ['pagamento', 'Pagamento']], bk.tipo_conta || '', { vazio: 'Não informado' })}
            ${IRPF.campo('Chave PIX', 'chave_pix', bk.chave_pix || '', { largo: true, extra: ro })}</div>
            <p style="font-size:12.5px;color:var(--muted)">Dados bancários ficam mascarados na auditoria e só aparecem para quem tem acesso ao contribuinte.</p>` : ''}
          ${id && IRPF.podeEditarContribuinte() ? `<h3 style="margin-top:18px">Área do cliente</h3>
            <p style="margin:0 0 8px">${c.user_id ? '<span class="chip chip-ok">Acesso liberado</span>' : '<span class="chip chip-neutro">Sem acesso</span>'}
              O cliente entra com login próprio, separado do Portal SCONT.</p>
            <button type="button" class="btn btn-mini" id="btnConvite" ${c.email ? '' : 'disabled title="Cadastre o e-mail e salve antes"'}>${c.user_id ? 'Reenviar link de acesso' : 'Enviar convite por e-mail'}</button>` : ''}
          ${id && ['administrador', 'coordenador'].includes(IRPF.papel) ? `<h3 style="margin-top:18px">Excluir contribuinte</h3>
            <p style="margin:0 0 8px;font-size:12.5px;color:var(--muted)">Remove o cadastro, dependentes, dados bancários e processos que ainda não tiveram movimento. Se houver processo avançado, o administrador precisa excluir o processo antes. A exclusão fica na auditoria.</p>
            <button type="button" class="btn btn-mini btn-perigo" id="btnExcluirContr">Excluir contribuinte</button>` : ''}
          ${id ? `<h3 style="margin-top:18px">Dependentes</h3><div id="listaDeps">${this.htmlDeps(deps)}</div>
            ${IRPF.podeEditarContribuinte() ? '<button type="button" class="btn btn-mini" id="addDep">+ Dependente</button>' : ''}` : ''}`;

        const salvo = await IRPF.dialogo(id ? 'Contribuinte' : 'Novo contribuinte', html, {
            ok: IRPF.podeEditarContribuinte() ? 'Salvar' : 'Fechar',
            aoAbrir: dlg => { const b = dlg.querySelector('#addDep'); if (b) b.onclick = () => this.novoDep(id, dlg); if (id) this.listarDeps(id, dlg); const ex = dlg.querySelector('#btnExcluirContr'); if (ex) ex.onclick = () => this.excluir(id, c.nome, dlg); const cv = dlg.querySelector('#btnConvite'); if (cv) cv.onclick = () => this.convidar(id, cv); },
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
                let cid = id;
                if (id) {
                    const { error } = await IRPF.sb.from('irpf_contribuintes').update(reg).eq('id', id);
                    if (error) throw error;
                } else {
                    const { data, error } = await IRPF.sb.from('irpf_contribuintes').insert({ ...reg, criado_por: IRPF.uid }).select('id').single();
                    if (error) throw error;
                    cid = data.id;
                }
                if (bancoVisivel && (f.banco || f.agencia || f.conta || f.chave_pix || banco)) {
                    const { error } = await IRPF.sb.from('irpf_dados_bancarios').upsert({
                        contribuinte_id: cid, banco: f.banco.trim() || null, agencia: f.agencia.trim() || null, conta: f.conta.trim() || null,
                        tipo_conta: f.tipo_conta || null, chave_pix: f.chave_pix.trim() || null }, { onConflict: 'contribuinte_id' });
                    if (error) throw error;
                }
                IRPF.avisar('Contribuinte salvo.');
            },
        });
        if (salvo) IRPF.mostrar('contribuintes');
    },

    async excluir(id, nome, dlg) {
        if (!await IRPF.confirmar(`Excluir o contribuinte "${nome}" definitivamente? Esta ação não pode ser desfeita.`, 'Excluir')) return;
        const { error } = await IRPF.sb.rpc('irpf_excluir_contribuinte', { p_id: id });
        if (error) return IRPF.falha(error);
        IRPF.avisar('Contribuinte excluído.');
        dlg.close(); IRPF.mostrar('contribuintes');
    },

    async convidar(id, btn) {
        if (!await IRPF.confirmar('Enviar ao cliente um e-mail com o link para criar a senha da área do cliente?', 'Enviar')) return;
        btn.disabled = true;
        const { data, error } = await IRPF.sb.functions.invoke('irpf-convidar-cliente', {
            body: { contribuinte_id: id, redirect_para: new URL('cliente/definir-senha.html', location.href).href } });
        btn.disabled = false;
        if (error) {
            let msg = error.message;
            try { msg = (await error.context.json()).erro || msg; } catch { /* sem corpo */ }
            return IRPF.avisar(msg, 'erro');
        }
        IRPF.avisar(`Convite enviado para ${data.email_mascarado}.`);
    },

    async depForm(contribuinteId, dep, dlgPai) {
        const d = dep || { nome: '', cpf: '', parentesco: '', data_nascimento: '' };
        await IRPF.dialogo(dep ? 'Editar dependente' : 'Novo dependente', `<div class="form-grade">
            ${IRPF.campo('Nome', 'nome', d.nome, { obrigatorio: true, largo: true })}
            ${IRPF.campo('CPF (opcional)', 'cpf', IRPF.fmtCpf(d.cpf || ''), { extra: 'data-mask="cpf" inputmode="numeric" maxlength="14"' })}
            ${IRPF.campo('Parentesco', 'parentesco', d.parentesco || '')}
            ${IRPF.campo('Nascimento', 'data_nascimento', d.data_nascimento || '', { tipo: 'date' })}</div>`, {
            aoEnviar: async form => {
                const f = Object.fromEntries(new FormData(form));
                IRPF.erroCampo(form, 'cpf', '');
                if (f.cpf.trim() && !IRPF.cpfValido(f.cpf)) { IRPF.erroCampo(form, 'cpf', 'CPF inválido'); return false; }
                const reg = { nome: f.nome.trim(), cpf: IRPF.soDigitos(f.cpf) || null,
                    parentesco: f.parentesco.trim() || null, data_nascimento: f.data_nascimento || null };
                const { error } = dep
                    ? await IRPF.sb.from('irpf_dependentes').update(reg).eq('id', dep.id)
                    : await IRPF.sb.from('irpf_dependentes').insert({ ...reg, contribuinte_id: contribuinteId });
                if (error) throw error;
            },
        });
        await this.listarDeps(contribuinteId, dlgPai);
    },
    novoDep(contribuinteId, dlgPai) { return this.depForm(contribuinteId, null, dlgPai); },

    async listarDeps(contribuinteId, dlg) {
        const { data } = await IRPF.sb.from('irpf_dependentes').select('*').eq('contribuinte_id', contribuinteId).eq('ativo', true).order('nome');
        const alvo = dlg.querySelector('#listaDeps');
        alvo.innerHTML = this.htmlDeps(data || []);
        alvo.querySelectorAll('[data-dep]').forEach(b => b.onclick = async () => {
            const dep = data.find(x => x.id === b.dataset.dep);
            if (b.dataset.ac === 'editar') return this.depForm(contribuinteId, dep, dlg);
            if (!await IRPF.confirmar(`Remover o dependente ${dep.nome}?`, 'Remover')) return;
            const { error } = await IRPF.sb.from('irpf_dependentes').update({ ativo: false }).eq('id', dep.id);   // desativa; nada é apagado
            if (error) return IRPF.falha(error);
            this.listarDeps(contribuinteId, dlg);
        });
    },

    htmlDeps(deps) {
        if (!deps.length) return '<p class="vazio" style="padding:8px">Nenhum dependente.</p>';
        const pode = IRPF.podeEditarContribuinte();
        return deps.map(d => `<div class="doc"><div><strong>${IRPF.esc(d.nome)}</strong>
            <small>${IRPF.esc(d.parentesco || '—')} · ${d.cpf ? IRPF.mascararCpf(d.cpf) : 'sem CPF'} · ${IRPF.fmtData(d.data_nascimento)}</small></div>
            ${pode ? `<div class="acoes"><button type="button" class="btn btn-mini" data-dep="${d.id}" data-ac="editar">Editar</button>
              <button type="button" class="btn btn-mini btn-perigo" data-dep="${d.id}" data-ac="remover">Remover</button></div>` : ''}</div>`).join('');
    },
};
