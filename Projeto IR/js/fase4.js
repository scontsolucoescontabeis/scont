// IRPF — Fase 4: contratação/honorário, elaboração, revisão técnica, aprovação, transmissão, arquivos e entrega.
// Tudo que é regra (gates, segregação, recibo inegociável) está no banco; aqui só se coleta o dado e mostra a recusa.
Object.assign(IRPF.Processo, {
    TIPOS_ARQ: { declaracao: 'Declaração (PDF)', recibo: 'Recibo de entrega (PDF)', darf: 'DARF / cotas', comprovante_debito: 'Comprovante de débito automático', outro: 'Outro' },
    RESULTADOS: { restituir: 'A restituir', pagar: 'A pagar', sem_saldo: 'Sem saldo' },
    RESULT_REV: { pendente: 'Pendente', conforme: 'Conforme', nao_conforme: 'Não conforme', na: 'Não se aplica' },

    podeEditar() { return ['administrador', 'coordenador', 'preparador', 'atendimento'].includes(IRPF.papel); },
    podeFinanceiro() { return ['administrador', 'coordenador', 'financeiro'].includes(IRPF.papel); },
    numOuNulo(v) { return v === '' || v == null ? null : Number(v); },
    paraLocalInput(iso) {
        if (!iso) return '';
        const d = new Date(iso), z = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
    },
    async gravarProcesso(campos, msg) {
        const { error } = await IRPF.sb.from('irpf_processos').update(campos).eq('id', this.p.id);
        if (error) { IRPF.falha(error); return false; }
        IRPF.avisar(msg || 'Salvo.'); await this.recarregar(); return true;
    },

    // ---------- Resumo: contratação, honorário e aprovação por outro canal ----------
    async blocosResumo(area) {
        const p = this.p;
        const pode = this.podeEditar(), fin = this.podeFinanceiro();
        // só financeiro/coordenação/administrador enxergam cobranças (RLS); para os demais não se mostra "não definido"
        const { data: cobr } = fin ? await IRPF.sb.from('irpf_cobrancas').select('*').eq('processo_id', p.id) : { data: [] };
        const div = document.createElement('div');
        div.innerHTML = `
          <div class="cartao"><h3>Contratação e honorário</h3>
            <p>Aceite do cliente: ${p.aceite_contratacao_em ? `<strong>${IRPF.fmtDataHora(p.aceite_contratacao_em)}</strong> (${IRPF.esc(p.aceite_contratacao_canal || '—')})` : '<span class="chip chip-atencao">Não registrado</span>'}
              ${pode && !p.aceite_contratacao_em ? '<button class="btn btn-mini" id="btAceite">Registrar aceite</button>' : ''}</p>
            ${(cobr || []).map(c => `<p>Honorário: <strong>${IRPF.fmtBRL(c.valor - c.desconto)}</strong>${c.desconto > 0 ? ` (desconto ${IRPF.fmtBRL(c.desconto)})` : ''} · vencimento ${IRPF.fmtData(c.vencimento)} · <span class="chip chip-neutro">${IRPF.esc(c.status)}</span></p>`).join('') || (fin ? '<p><span class="chip chip-atencao">Honorário não definido</span></p>' : '<p style="color:var(--muted)">Valores de honorário são visíveis apenas ao financeiro e à coordenação.</p>')}
            ${fin && !(cobr || []).length ? '<button class="btn btn-mini" id="btHonor">Definir honorário</button>' : ''}
            <p style="font-size:12.5px;color:var(--muted);margin:8px 0 0">Valores são digitados; a tabela de honorários do exercício ainda não tem preços definidos.</p></div>
          ${p.etapa_atual === 7 && !p.aprovacao_cliente_em && pode ? `<div class="cartao"><h3>Aprovação do cliente</h3>
            <p>O cliente aprova pela área dele. Se ele aprovou por outro canal (WhatsApp, e-mail, presencial), registre aqui com o canal.</p>
            <button class="btn" id="btAprovCanal">Registrar aprovação por outro canal</button></div>` : ''}
          ${p.aprovacao_cliente_em ? `<div class="cartao"><h3>Aprovação do cliente</h3><p>Aprovada em <strong>${IRPF.fmtDataHora(p.aprovacao_cliente_em)}</strong> pelo canal <strong>${IRPF.esc(p.aprovacao_cliente_canal)}</strong>.</p></div>` : ''}`;
        area.appendChild(div);
        div.querySelector('#btAceite')?.addEventListener('click', () => this.aceite());
        div.querySelector('#btHonor')?.addEventListener('click', () => this.honorario());
        div.querySelector('#btAprovCanal')?.addEventListener('click', () => this.aprovarCanal());
    },

    async aceite() {
        const ok = await IRPF.dialogo('Registrar aceite de contratação', `<div class="form-grade">
            ${IRPF.campo('Canal do aceite (ex.: WhatsApp, e-mail, assinado)', 'canal', '', { obrigatorio: true, largo: true })}</div>`, {
            aoEnviar: async form => {
                const { error } = await IRPF.sb.from('irpf_processos').update({ aceite_contratacao_em: new Date().toISOString(), aceite_contratacao_canal: form.canal.value.trim() }).eq('id', this.p.id);
                if (error) throw error;
            } });
        if (ok) this.recarregar();
    },
    async honorario() {
        // sugestão: valor-base da tabela para a complexidade do processo (se a SCONT já preencheu)
        let sug = '';
        if (this.p.complexidade) {
            const { data } = await IRPF.sb.from('irpf_honorarios_tabela').select('valor').is('exercicio_id', null).eq('tipo', 'base').eq('complexidade', this.p.complexidade).maybeSingle();
            sug = data?.valor ?? '';
        }
        const ok = await IRPF.dialogo('Definir honorário', `<div class="form-grade">
            ${IRPF.campo('Valor (R$)', 'valor', sug, { tipo: 'number', obrigatorio: true, extra: 'step="0.01" min="0"' })}
            ${IRPF.campo('Desconto (R$)', 'desconto', '0', { tipo: 'number', extra: 'step="0.01" min="0"' })}
            ${IRPF.campo('Vencimento', 'venc', '', { tipo: 'date' })}
            ${IRPF.campo('Descrição', 'desc', 'Declaração de IRPF', { largo: true })}</div>
            <p style="font-size:12.5px;color:var(--muted)">Desconto acima do limite do seu papel é recusado pelo banco.</p>`, {
            aoEnviar: async form => {
                const { error } = await IRPF.sb.from('irpf_cobrancas').insert({ processo_id: this.p.id, valor: Number(form.valor.value), desconto: Number(form.desconto.value || 0),
                    vencimento: form.venc.value || null, descricao: form.desc.value.trim() || null });
                if (error) { IRPF.avisar(IRPF.erroTexto(error), 'erro'); return false; }
            } });
        if (ok) this.recarregar();
    },
    async aprovarCanal() {
        const ok = await IRPF.dialogo('Registrar aprovação do cliente', `<div class="form-grade">
            ${IRPF.campo('Canal (WhatsApp, e-mail, presencial…)', 'canal', '', { obrigatorio: true, largo: true })}</div>
            <p style="font-size:12.5px;color:var(--muted)">Fica na auditoria com o seu usuário, o canal e o horário.</p>`, {
            aoEnviar: async form => {
                const { error } = await IRPF.sb.rpc('irpf_aprovar_previa', { p_processo: this.p.id, p_canal: form.canal.value.trim() });
                if (error) { IRPF.avisar(IRPF.erroTexto(error), 'erro'); return false; }
            } });
        if (ok) this.recarregar();
    },

    // ---------- Aba Declaração ----------
    async abaDeclaracao(area) {
        const p = this.p, pode = this.podeEditar(), dis = pode ? '' : 'disabled';
        const { data: ent, error } = await IRPF.sb.from('irpf_entregaveis').select('*').eq('processo_id', p.id).order('created_at', { ascending: false });
        if (error) throw error;
        area.innerHTML = `
          <form class="cartao" id="formElab"><h3>Resumo da elaboração</h3>
            <div class="form-grade">
              ${IRPF.selecao('Modelo', 'modelo', [['completa', 'Completa'], ['simplificada', 'Simplificada']], p.modelo, { vazio: 'Não definido' })}
              ${IRPF.selecao('Resultado', 'resultado', Object.entries(this.RESULTADOS), p.resultado, { vazio: 'Não definido' })}
              ${IRPF.campo('Valor do resultado (R$)', 'valor', p.valor_resultado ?? '', { tipo: 'number', extra: `step="0.01" min="0" ${dis}` })}
              ${IRPF.campo('Nº de cotas (se a pagar)', 'cotas', p.numero_cotas ?? '', { tipo: 'number', extra: `min="1" max="12" ${dis}` })}
              ${IRPF.selecao('Débito automático?', 'debito', [['true', 'Sim'], ['false', 'Não']], p.debito_automatico == null ? '' : String(p.debito_automatico), { vazio: 'Não informado' })}
            </div>
            <p style="font-size:12.5px;color:var(--muted)">Os valores vêm do programa da Receita. O portal não calcula imposto.</p>
            ${pode ? '<button class="btn btn-primario" type="submit">Salvar resumo</button>' : ''}</form>
          <form class="cartao" id="formTransm"><h3>Transmissão</h3>
            <div class="form-grade">
              ${IRPF.campo('Nº do recibo', 'recibo', p.numero_recibo || '', { extra: `${dis}` })}
              ${IRPF.campo('Data e hora da transmissão', 'em', this.paraLocalInput(p.transmitido_em), { tipo: 'datetime-local', extra: `${dis}` })}
            </div>
            <p style="font-size:12.5px;color:var(--muted)">A transmissão não depende da situação financeira do cliente.</p>
            ${pode ? '<button class="btn btn-primario" type="submit">Salvar transmissão</button>' : ''}</form>
          <div class="cartao"><h3>Arquivos da declaração</h3>
            ${ent.length ? ent.map(x => `<div class="doc"><div><strong>${IRPF.esc(this.TIPOS_ARQ[x.tipo] || x.tipo)}</strong>
                ${x.removido_em ? '<span class="chip chip-neutro">Retirado</span>' : x.publicado_em ? `<span class="chip chip-ok">Publicado ao cliente em ${IRPF.fmtData(x.publicado_em)}</span>` : '<span class="chip chip-atencao">Não publicado</span>'}
                <small>Anexado em ${IRPF.fmtDataHora(x.created_at)}</small></div>
              <div class="acoes" data-ent="${x.id}"><button class="btn btn-mini" data-a="baixar">Baixar</button>
                ${pode && !x.removido_em && !x.publicado_em ? '<button class="btn btn-mini" data-a="publicar">Publicar ao cliente</button>' : ''}
                ${pode && !x.removido_em ? '<button class="btn btn-mini btn-perigo" data-a="retirar">Retirar</button>' : ''}</div></div>`).join('')
              : '<p class="vazio">Nenhum arquivo anexado.</p>'}
            ${pode ? '<button class="btn" id="btAnexar" style="margin-top:8px">+ Anexar arquivo</button>' : ''}</div>
          <div class="cartao"><h3>Entrega ao cliente</h3>
            <p>Cliente notificado: ${p.cliente_notificado_em ? `<strong>${IRPF.fmtDataHora(p.cliente_notificado_em)}</strong>` : '<span class="chip chip-atencao">Ainda não</span>'}</p>
            ${pode && !p.cliente_notificado_em ? '<button class="btn" id="btNotif">Registrar notificação ao cliente</button>' : ''}
            <p style="font-size:12.5px;color:var(--muted);margin:8px 0 0">Para concluir: declaração e recibo publicados, DARF/cotas (ou débito automático) quando houver valor a pagar, e cliente notificado.</p></div>`;
        document.getElementById('formElab').onsubmit = async e => {
            e.preventDefault(); const f = e.target;
            await this.gravarProcesso({ modelo: f.modelo.value || null, resultado: f.resultado.value || null, valor_resultado: this.numOuNulo(f.valor.value),
                numero_cotas: this.numOuNulo(f.cotas.value), debito_automatico: f.debito.value === '' ? null : f.debito.value === 'true' }, 'Resumo salvo.');
        };
        document.getElementById('formTransm').onsubmit = async e => {
            e.preventDefault(); const f = e.target;
            await this.gravarProcesso({ numero_recibo: f.recibo.value.trim() || null, transmitido_em: f.em.value ? new Date(f.em.value).toISOString() : null }, 'Transmissão salva.');
        };
        area.querySelectorAll('[data-ent] [data-a]').forEach(b => b.onclick = () => this.acaoArquivo(b.closest('[data-ent]').dataset.ent, b.dataset.a));
        document.getElementById('btAnexar')?.addEventListener('click', () => this.anexarEntregavel());
        document.getElementById('btNotif')?.addEventListener('click', () => this.notificar());
    },

    async acaoArquivo(id, a) {
        if (a === 'baixar') {
            const { data, error } = await IRPF.sb.functions.invoke('irpf-url-assinada', { body: { entregavel_id: id } });
            if (error) { let m = error.message; try { m = (await error.context.json()).erro || m; } catch { /* sem corpo */ } return IRPF.avisar(m, 'erro'); }
            return void window.open(data.url, '_blank', 'noopener');
        }
        if (a === 'retirar' && !await IRPF.confirmar('Retirar este arquivo? O cliente deixa de vê-lo.', 'Retirar')) return;
        const campos = a === 'publicar' ? { publicado_em: new Date().toISOString(), publicado_por: IRPF.uid } : { removido_em: new Date().toISOString() };
        const { error } = await IRPF.sb.from('irpf_entregaveis').update(campos).eq('id', id);
        if (error) return IRPF.falha(error);
        IRPF.avisar(a === 'publicar' ? 'Publicado ao cliente.' : 'Arquivo retirado.'); this.desenhar();
    },

    async anexarEntregavel() {
        let arquivo = null;
        const ok = await IRPF.dialogo('Anexar arquivo', `<div class="form-grade">
            ${IRPF.selecao('Tipo', 'tipo', Object.entries(this.TIPOS_ARQ), 'declaracao', { largo: true })}
            <div class="campo largo"><label for="c_arq">Arquivo (PDF, imagem, XLSX, XML ou DEC — até 15 MB) *</label><input id="c_arq" name="arq" type="file" accept=".pdf,.jpg,.jpeg,.png,.xlsx,.xml,.dec" required></div></div>`, {
            ok: 'Anexar',
            aoEnviar: async form => {
                const f = form.arq.files[0]; if (!f) return false;
                if (f.size > 15 * 1024 * 1024) { IRPF.avisar('Arquivo acima de 15 MB.', 'erro'); return false; }
                const ext = (f.name.split('.').pop() || '').toLowerCase(), p = this.p;
                const path = `${p.irpf_exercicios.exercicio}/${p.contribuinte_id}/${p.id}/entregaveis/${crypto.randomUUID()}.${ext}`;
                const up = await IRPF.sb.storage.from('irpf-documentos').upload(path, f, { upsert: false, contentType: f.type || undefined });
                if (up.error) throw up.error;
                const { error } = await IRPF.sb.from('irpf_entregaveis').insert({ processo_id: p.id, tipo: form.tipo.value, arquivo_path: path, enviado_por: IRPF.uid });
                if (error) throw error;
                arquivo = f;
            } });
        if (ok && arquivo) { IRPF.avisar('Arquivo anexado. Publique ao cliente quando estiver pronto.'); this.desenhar(); }
    },

    async notificar() {
        const ok = await IRPF.dialogo('Registrar notificação ao cliente', `<p>Registra que o cliente foi avisado de que a declaração está disponível na área dele.
            Opcionalmente deixa uma mensagem visível a ele.</p>
            <div class="campo"><label for="c_msg">Mensagem ao cliente (opcional)</label><textarea id="c_msg" name="msg" rows="3">Sua declaração foi transmitida e os arquivos estão disponíveis nesta área.</textarea></div>`, {
            ok: 'Registrar',
            aoEnviar: async form => {
                const msg = form.msg.value.trim();
                if (msg) {
                    const c = await IRPF.sb.from('irpf_comentarios').insert({ processo_id: this.p.id, autor_id: IRPF.uid, autor_tipo: 'equipe', visivel_cliente: true, texto: msg });
                    if (c.error) throw c.error;
                }
                const { error } = await IRPF.sb.from('irpf_processos').update({ cliente_notificado_em: new Date().toISOString() }).eq('id', this.p.id);
                if (error) throw error;
            } });
        if (ok) this.recarregar();
    },

    // ---------- Aba Revisão ----------
    async abaRevisao(area) {
        const p = this.p;
        const { data, error } = await IRPF.sb.from('irpf_revisao_itens').select('*, irpf_revisao_modelo(ordem)').eq('processo_id', p.id);
        if (error) throw error;
        const itens = (data || []).sort((a, b) => (a.irpf_revisao_modelo?.ordem ?? 0) - (b.irpf_revisao_modelo?.ordem ?? 0));
        const revisa = ['administrador', 'coordenador', 'revisor'].includes(IRPF.papel);
        if (!itens.length) {
            area.innerHTML = '<div class="cartao"><p class="vazio">O checklist de revisão é gerado ao sair da etapa 05 (elaboração), quando modelo, resultado, valor e revisor estão definidos.</p></div>'; return;
        }
        const nc = itens.filter(i => i.resultado === 'nao_conforme').length, pend = itens.filter(i => i.resultado === 'pendente').length;
        area.innerHTML = `<div class="cartao"><h3>Revisão técnica · ${itens.length - pend} de ${itens.length} avaliados${nc ? ` · ${nc} não conforme(s)` : ''}</h3>
          <p style="font-size:12.5px;color:var(--muted)">Revisor: ${IRPF.esc(IRPF.nomeEquipe(p.revisor_id))}. O revisor nunca pode ser o preparador do mesmo processo.</p>
          ${itens.map(i => `<div class="doc" data-id="${i.id}"><div><strong>${IRPF.esc(i.descricao)}</strong>
              ${i.observacao ? `<small>Observação: ${IRPF.esc(i.observacao)}</small>` : ''}</div>
            <div class="acoes">${revisa ? Object.entries(this.RESULT_REV).map(([k, t]) => `<button class="btn btn-mini${i.resultado === k ? ' btn-primario' : ''}" data-r="${k}">${t}</button>`).join('')
              : `<span class="chip chip-neutro">${this.RESULT_REV[i.resultado]}</span>`}</div></div>`).join('')}
          ${nc && IRPF.papel !== 'financeiro' ? '<button class="btn btn-perigo" id="btDevolver" style="margin-top:10px">Devolver à elaboração (etapa 05)</button>' : ''}</div>`;
        area.querySelectorAll('[data-r]').forEach(b => b.onclick = () => this.avaliar(itens.find(i => i.id === b.closest('.doc').dataset.id), b.dataset.r));
        document.getElementById('btDevolver')?.addEventListener('click', async () => {
            const motivo = itens.filter(i => i.resultado === 'nao_conforme').map(i => `${i.descricao}: ${i.observacao}`).join(' | ');
            const { error } = await IRPF.sb.rpc('irpf_mudar_etapa', { p_processo: p.id, p_para: 5, p_motivo: motivo, p_override: false });
            if (error) return IRPF.avisar(IRPF.erroTexto(error), 'erro');
            IRPF.avisar('Processo devolvido à elaboração.'); this.recarregar();
        });
    },

    async avaliar(item, resultado) {
        let obs = item.observacao;
        if (resultado === 'nao_conforme') {
            obs = null;
            const ok = await IRPF.dialogo('Item não conforme', `<p>${IRPF.esc(item.descricao)}</p><div class="campo"><label for="c_obs">O que precisa ser corrigido? *</label><textarea id="c_obs" name="obs" rows="3" required></textarea></div>`, {
                ok: 'Registrar', aoEnviar: form => { const v = form.obs.value.trim(); if (!v) return false; obs = v; } });
            if (!ok) return;
        }
        const { error } = await IRPF.sb.from('irpf_revisao_itens').update({ resultado, observacao: obs }).eq('id', item.id);
        if (error) return IRPF.falha(error);
        this.desenhar();
    },
});
