// IRPF — detalhe do processo: resumo/etapa, triagem, documentos e histórico.
IRPF.Processo = {
    p: null, aba: 'resumo', alvo: null,

    async render(alvo, id) {
        this.alvo = alvo;
        await this.carregar(id);
        this.desenhar();
    },

    async carregar(id) {
        const { data, error } = await IRPF.sb.from('irpf_processos')
            .select('*, irpf_contribuintes(nome, cpf, email, whatsapp, procuracao_status), irpf_exercicios(exercicio)').eq('id', id).single();
        if (error) throw error;
        this.p = data;
    },
    async recarregar() { await this.carregar(this.p.id); this.desenhar(); },

    desenhar() {
        const p = this.p, c = p.irpf_contribuintes || {};
        const abas = [['resumo', 'Resumo'], ['triagem', 'Triagem'], ['documentos', 'Documentos'], ['declaracao', 'Declaração e entrega'], ['revisao', 'Revisão'], ['comunicacoes', 'Comunicações'], ...(p.etapa_atual >= 9 ? [['pos', 'Pós-entrega']] : []), ['historico', 'Histórico e comentários']];
        this.alvo.innerHTML = `
          <div class="cab"><button class="btn" id="voltarLista">← Processos</button>
            ${IRPF.papel === 'administrador' ? '<button class="btn btn-perigo" id="btExcluirProc">Excluir processo</button>' : ''}</div>
          <div class="ficha"><h2>${IRPF.esc(c.nome)} <span class="chip chip-info">Exercício ${p.irpf_exercicios?.exercicio}</span>
              <span class="chip chip-neutro">${IRPF.esc(IRPF.TIPOS[p.tipo_declaracao])}</span></h2>
            <div>${IRPF.esc(IRPF.etapaNome(p.etapa_atual))} · <strong>${IRPF.esc(IRPF.SITUACOES[p.situacao])}</strong>
              ${p.situacao_motivo ? ' — ' + IRPF.esc(p.situacao_motivo) : ''} ${IRPF.Processos.chipCompl(p)}</div>
            <dl class="meta-grade">
              <div><dt>CPF</dt><dd class="mono">${IRPF.mascararCpf(c.cpf)}</dd></div>
              <div><dt>Preparador</dt><dd>${IRPF.esc(IRPF.nomeEquipe(p.preparador_id))}</dd></div>
              <div><dt>Revisor</dt><dd>${IRPF.esc(IRPF.nomeEquipe(p.revisor_id))}</dd></div>
              <div><dt>Prioridade</dt><dd>${IRPF.esc(IRPF.PRIORIDADES[p.prioridade])}</dd></div>
              <div><dt>Prazo interno</dt><dd>${IRPF.fmtData(p.prazo_interno)}</dd></div>
              <div><dt>SLA da etapa</dt><dd>${p.sla_pausado_em ? 'Pausado (aguardando cliente)' : (p.sla_vence_em ? IRPF.fmtDataHora(p.sla_vence_em) : 'Sem SLA definido')}</dd></div>
            </dl></div>
          <div class="abas" role="tablist">${abas.map(([k, t]) => `<button class="aba${this.aba === k ? ' ativa' : ''}" role="tab" data-aba="${k}">${t}</button>`).join('')}</div>
          <div id="conteudoAba"></div>`;
        document.getElementById('voltarLista').onclick = () => IRPF.mostrar('processos');
        document.getElementById('btExcluirProc')?.addEventListener('click', () => this.excluirProcesso());
        this.alvo.querySelectorAll('[data-aba]').forEach(b => b.onclick = () => { this.aba = b.dataset.aba; this.desenhar(); });
        const area = document.getElementById('conteudoAba');
        const f = { resumo: 'abaResumo', triagem: 'abaTriagem', documentos: 'abaDocumentos', declaracao: 'abaDeclaracao', revisao: 'abaRevisao', comunicacoes: 'abaComunicacoes', pos: 'abaPos', historico: 'abaHistorico' }[this.aba];
        this[f](area).catch(e => { area.innerHTML = `<p class="vazio">${IRPF.esc(IRPF.erroTexto(e))}</p>`; });
    },

    async excluirProcesso() {
        const p = this.p, c = p.irpf_contribuintes || {};
        const ok = await IRPF.dialogo('Excluir processo', `<p>Excluir definitivamente o processo de <strong>${IRPF.esc(c.nome)}</strong> (${IRPF.esc(IRPF.etapaNome(p.etapa_atual))})?
            Documentos, entregáveis, cobranças, histórico de etapas e retificadoras ligadas a ele serão apagados, inclusive os arquivos. Não pode ser desfeito; a exclusão e o motivo ficam na auditoria.</p>
            <div class="form-grade">${IRPF.campo('Motivo da exclusão', 'motivo', '', { obrigatorio: true, largo: true })}</div>`, {
            ok: 'Excluir processo',
            aoEnviar: async form => {
                const motivo = new FormData(form).get('motivo').trim();
                if (motivo.length < 5) { IRPF.erroCampo(form, 'motivo', 'Informe o motivo (mínimo de 5 caracteres)'); return false; }
                const { data, error } = await IRPF.sb.functions.invoke('irpf-excluir-processo', { body: { processo_id: p.id, motivo } });
                if (error) {
                    let msg = error.message;
                    try { const j = await error.context.json(); if (j && j.erro) msg = j.erro; } catch (_) { /* mantém */ }
                    throw new Error(msg);
                }
                IRPF.avisar('Processo excluído.' + (data && data.arquivos_com_falha ? ' Alguns arquivos não puderam ser apagados do armazenamento.' : ''));
            } });
        if (ok) IRPF.mostrar('processos');
    },

    // ---------- Resumo: etapa, situação, responsáveis ----------
    async abaResumo(area) {
        const p = this.p, mostrarAcoes = ['administrador', 'coordenador', 'preparador', 'revisor', 'atendimento'].includes(IRPF.papel);
        const al = p.alertas || {};
        const alertas = [];
        if (al.irpfm_total_anual === true) alertas.push('Rendimentos acima do limiar de alerta da Lei 15.270/2025 (parametrizado no exercício)');
        if (al.dividendos_pj_mensal === true) alertas.push('Dividendos mensais de uma PJ acima do limiar de alerta (parametrizado)');
        if (al.faixa_reducao === true) alertas.push('Possível enquadramento em faixa de redução — conferir na norma');
        const aguard = ['irpfm_total_anual', 'dividendos_pj_mensal'].filter(k => al[k] === null || al[k] === undefined);
        area.innerHTML = `
          ${alertas.length ? `<div class="cartao"><h3>Alertas da triagem</h3>${alertas.map(a => `<span class="chip chip-atencao">${IRPF.esc(a)}</span>`).join('<br>')}
            <p style="font-size:12.5px;color:var(--muted);margin:8px 0 0">Alertas apenas orientam a conferência; não são cálculo de imposto.</p></div>` : ''}
          ${aguard.length && p.etapa_atual >= 1 ? '<div class="cartao"><h3>Limiares aguardando definição</h3><span class="chip chip-neutro">Alguns limiares do exercício ainda não foram definidos — alertas correspondentes ficam desligados.</span></div>' : ''}
          <div class="cartao"><h3>Andamento</h3>
            ${mostrarAcoes ? `<button class="btn btn-primario" id="btMover">Mover etapa…</button>
              <button class="btn" id="btSituacao">Alterar situação…</button>
              <button class="btn" id="btResp">Responsáveis e prazo…</button>` : '<p class="vazio">Seu papel não altera o andamento.</p>'}
            ${p.numero_recibo ? `<p>Recibo de entrega: <span class="mono">${IRPF.esc(p.numero_recibo)}</span></p>` : ''}
            <p style="font-size:12.5px;color:var(--muted)">As regras de passagem (documentos, revisão, aprovação do cliente, recibo) são verificadas no banco; se alguma não estiver satisfeita, a mensagem aparece aqui.</p>
          </div>`;
        await this.blocosResumo(area);
        document.getElementById('btMover')?.addEventListener('click', () => this.mover());
        document.getElementById('btSituacao')?.addEventListener('click', () => this.situacao());
        document.getElementById('btResp')?.addEventListener('click', () => this.responsaveis());
    },

    async mover() {
        const p = this.p;
        const ops = IRPF.etapas.filter(e => e.codigo !== p.etapa_atual).map(e => [e.codigo, IRPF.etapaNome(e.codigo)]);
        const prox = Math.min(p.etapa_atual + 1, 10);
        const ok = await IRPF.dialogo('Mover etapa', `<div class="form-grade">
            ${IRPF.selecao('Para a etapa', 'para', ops, prox, { largo: true })}
            <div class="campo largo"><label for="c_motivo">Motivo (obrigatório ao voltar etapa)</label><textarea id="c_motivo" name="motivo" rows="2"></textarea></div></div>`, {
            ok: 'Mover',
            aoEnviar: async form => {
                const f = Object.fromEntries(new FormData(form));
                const para = Number(f.para), motivo = f.motivo.trim() || null;
                let { error } = await IRPF.sb.rpc('irpf_mudar_etapa', { p_processo: p.id, p_para: para, p_motivo: motivo, p_override: false });
                if (error && error.code === 'IR001' && ['administrador', 'coordenador'].includes(IRPF.papel)) {
                    // Gate não satisfeito: admin/coordenador podem autorizar exceção, sempre com motivo e auditada.
                    const m = await this.pedirExcecao(error.message);
                    if (!m) return false;
                    ({ error } = await IRPF.sb.rpc('irpf_mudar_etapa', { p_processo: p.id, p_para: para, p_motivo: m, p_override: true }));
                }
                if (error) { IRPF.avisar(IRPF.erroTexto(error), 'erro'); return false; }
                IRPF.avisar('Etapa atualizada.');
            },
        });
        if (ok) this.recarregar();
    },
    async pedirExcecao(msg) {
        let motivo = null;
        await IRPF.dialogo('Regra de passagem não satisfeita', `<p>${IRPF.esc(msg)}</p>
          <p>Como ${IRPF.esc(IRPF.PAPEIS[IRPF.papel])}, você pode autorizar uma exceção. Ela fica registrada na auditoria com o seu nome e o motivo.</p>
          <div class="campo"><label for="c_exc">Motivo da exceção *</label><textarea id="c_exc" name="exc" rows="3" required></textarea></div>`, {
            ok: 'Autorizar exceção',
            aoEnviar: form => { const v = form.exc.value.trim(); if (!v) return false; motivo = v; },
        });
        return motivo;
    },

    async situacao() {
        const p = this.p;
        const ok = await IRPF.dialogo('Alterar situação', `<div class="form-grade">
            ${IRPF.selecao('Situação', 'sit', Object.entries(IRPF.SITUACOES), p.situacao, { largo: true })}
            <div class="campo largo"><label for="c_mot">Motivo (obrigatório se não for “Ativo”)</label><textarea id="c_mot" name="mot" rows="2"></textarea></div></div>`, {
            aoEnviar: async form => {
                const { error } = await IRPF.sb.rpc('irpf_mudar_situacao', { p_processo: p.id, p_situacao: form.sit.value, p_motivo: form.mot.value.trim() || null });
                if (error) { IRPF.avisar(IRPF.erroTexto(error), 'erro'); return false; }
                IRPF.avisar('Situação atualizada.');
            },
        });
        if (ok) this.recarregar();
    },

    async responsaveis() {
        const p = this.p;
        const pessoas = papeis => IRPF.equipe.filter(m => papeis.includes(m.papel)).map(m => [m.user_id, m.nome]);
        const ok = await IRPF.dialogo('Responsáveis e prazo', `<div class="form-grade">
            ${IRPF.selecao('Preparador', 'prep', pessoas(['preparador', 'coordenador', 'administrador']), p.preparador_id, { vazio: 'A definir' })}
            ${IRPF.selecao('Revisor (diferente do preparador)', 'rev', pessoas(['revisor', 'coordenador', 'administrador']), p.revisor_id, { vazio: 'A definir' })}
            ${IRPF.selecao('Prioridade', 'prio', Object.entries(IRPF.PRIORIDADES), p.prioridade)}
            ${IRPF.campo('Prazo interno', 'prazo', p.prazo_interno || '', { tipo: 'date' })}</div>`, {
            aoEnviar: async form => {
                const prep = form.prep.value || null, rev = form.rev.value || null;
                if (prep && rev && prep === rev) { IRPF.avisar('O revisor não pode ser o próprio preparador.', 'erro'); return false; }
                const { error } = await IRPF.sb.from('irpf_processos').update({
                    preparador_id: prep, revisor_id: rev, prioridade: form.prio.value, prazo_interno: form.prazo.value || null }).eq('id', p.id);
                if (error) throw error;
                IRPF.avisar('Dados atualizados.');
            },
        });
        if (ok) this.recarregar();
    },

    // ---------- Triagem ----------
    async abaTriagem(area) {
        const p = this.p;
        const { data: t } = await IRPF.sb.from('irpf_triagem').select('*').eq('processo_id', p.id).maybeSingle();
        const resp = (t && t.respostas) || {};
        const editavel = ['administrador', 'coordenador', 'preparador', 'atendimento'].includes(IRPF.papel);
        const dis = editavel ? '' : 'disabled';
        area.innerHTML = `<form class="cartao" id="formTriagem"><h3>Perfil do contribuinte</h3>
            <div class="perfis">${IRPF.perfis.map(f => `<label><input type="checkbox" name="perfil" value="${IRPF.esc(f.codigo)}" ${resp[f.codigo] === true || resp[f.codigo] === 'true' ? 'checked' : ''} ${dis}> <span>${IRPF.esc(f.nome)}</span></label>`).join('')}</div>
            <h3 style="margin-top:16px">Valores de referência para os alertas</h3>
            <div class="form-grade">
              ${IRPF.campo('Rendimentos totais no ano (R$)', 'total', t?.rendimentos_total_ano ?? '', { tipo: 'moeda', extra: dis })}
              ${IRPF.campo('Maior dividendo mensal de uma PJ (R$)', 'div', t?.dividendos_mensal_max_pj ?? '', { tipo: 'moeda', extra: dis })}
              <div class="campo"><label for="c_faixa">Enquadra faixa de redução?</label><select id="c_faixa" name="faixa" ${dis}>
                <option value="">Não avaliado</option><option value="true" ${t?.enquadra_faixa_reducao === true ? 'selected' : ''}>Sim</option><option value="false" ${t?.enquadra_faixa_reducao === false ? 'selected' : ''}>Não</option></select></div>
            </div>
            <label style="display:flex;gap:8px;margin-top:14px"><input type="checkbox" name="concluida" ${t?.concluida ? 'checked' : ''} ${dis}> Triagem concluída (gera o checklist de documentos)</label>
            ${editavel ? '<div class="acoes" style="margin-top:14px"><button class="btn btn-primario" type="submit">Salvar triagem</button></div>' : ''}</form>`;
        document.getElementById('formTriagem').onsubmit = async e => {
            e.preventDefault();
            const form = e.target, respostas = {};
            form.querySelectorAll('[name=perfil]').forEach(i => { if (i.checked) respostas[i.value] = true; });
            const num = v => v === '' ? null : Number(v);
            const reg = { processo_id: p.id, respostas, rendimentos_total_ano: IRPF.num(form.total.value), dividendos_mensal_max_pj: IRPF.num(form.div.value),
                enquadra_faixa_reducao: form.faixa.value === '' ? null : form.faixa.value === 'true', concluida: form.concluida.checked };
            const { error } = await IRPF.sb.from('irpf_triagem').upsert(reg, { onConflict: 'processo_id' });
            if (error) return IRPF.falha(error);
            if (reg.concluida) {
                const g = await IRPF.sb.rpc('irpf_gerar_checklist', { p_processo: p.id });
                if (g.error) return IRPF.falha(g.error);
                IRPF.avisar(g.data ? `Triagem salva. ${g.data} documento(s) adicionado(s) ao checklist.` : 'Triagem salva. Checklist já estava completo.');
            } else IRPF.avisar('Triagem salva.');
            this.recarregar();
        };
    },

    // ---------- Documentos ----------
    STATUS_DOC: { pendente: ['Pendente', 'atencao'], recebido: ['Recebido', 'info'], aceito: ['Aceito', 'ok'], rejeitado: ['Rejeitado', 'critico'], nao_se_aplica: ['Não se aplica', 'neutro'] },

    async abaDocumentos(area) {
        const { data, error } = await IRPF.sb.from('irpf_processo_documentos').select('*').eq('processo_id', this.p.id).order('created_at');
        if (error) throw error;
        const editavel = ['administrador', 'coordenador', 'preparador', 'atendimento'].includes(IRPF.papel);
        if (!data.length) {
            area.innerHTML = '<div class="cartao"><p class="vazio">O checklist ainda não foi gerado. Conclua a triagem para gerar a lista de documentos.</p></div>'; return;
        }
        const obrig = data.filter(d => d.obrigatorio), ok = obrig.filter(d => ['aceito', 'nao_se_aplica'].includes(d.status)).length;
        area.innerHTML = `<div class="cartao"><h3>Checklist · ${ok} de ${obrig.length} obrigatórios resolvidos</h3>
          ${data.map(d => {
            const [rot, cls] = this.STATUS_DOC[d.status];
            return `<div class="doc" data-id="${d.id}"><div><strong>${IRPF.esc(d.descricao)}</strong> ${d.obrigatorio ? '' : '<span class="chip chip-neutro">Opcional</span>'}
                <span class="chip chip-${cls}">${rot}</span>
                ${d.orientacao_cliente ? `<small>${IRPF.esc(d.orientacao_cliente)}</small>` : ''}
                ${d.arquivo_path ? `<small>Arquivo enviado em ${IRPF.fmtDataHora(d.enviado_em)}</small>` : ''}
                ${d.motivo_rejeicao ? `<small>Motivo da rejeição: ${IRPF.esc(d.motivo_rejeicao)}</small>` : ''}
                ${d.justificativa_na ? `<small>Justificativa: ${IRPF.esc(d.justificativa_na)}</small>` : ''}</div>
              <div class="acoes">${d.arquivo_path ? '<button class="btn btn-mini" data-ac="baixar">Baixar</button>' : ''}${editavel ? `
                <button class="btn btn-mini" data-ac="enviar">${d.arquivo_path ? 'Substituir arquivo' : 'Anexar arquivo'}</button>
                ${d.status === 'recebido' ? '<button class="btn btn-mini" data-ac="aceitar">Aceitar</button><button class="btn btn-mini btn-perigo" data-ac="rejeitar">Rejeitar</button>' : ''}
                ${['pendente', 'rejeitado'].includes(d.status) ? '<button class="btn btn-mini" data-ac="na">Não se aplica</button>' : ''}` : ''}</div></div>`;
          }).join('')}
          <p style="font-size:12.5px;color:var(--muted);margin:10px 0 0">O download gera um link que expira em poucos minutos, e cada acesso fica registrado na auditoria.</p></div>`;
        area.querySelectorAll('.doc [data-ac]').forEach(b => b.onclick = () => this.acaoDoc(b.closest('.doc').dataset.id, b.dataset.ac, data));
    },

    async acaoDoc(id, ac, docs) {
        const d = docs.find(x => x.id === id);
        const atualizar = async campos => {
            const { error } = await IRPF.sb.from('irpf_processo_documentos').update(campos).eq('id', id);
            if (error) throw error;
        };
        if (ac === 'baixar') {
            const { data, error } = await IRPF.sb.functions.invoke('irpf-url-assinada', { body: { documento_id: id } });
            if (error) {
                let msg = error.message;
                try { msg = (await error.context.json()).erro || msg; } catch { /* sem corpo */ }
                return IRPF.avisar(msg, 'erro');
            }
            window.open(data.url, '_blank', 'noopener');
            return;
        }
        if (ac === 'aceitar') { try { await atualizar({ status: 'aceito' }); this.desenhar(); } catch (e) { IRPF.falha(e); } return; }
        const pedir = (titulo, rotulo, chave) => IRPF.dialogo(titulo, `<div class="campo"><label for="c_t">${rotulo} *</label><textarea id="c_t" name="t" rows="3" required></textarea></div>`, {
            aoEnviar: async form => { const v = form.t.value.trim(); if (!v) return false; await atualizar({ status: chave === 'motivo_rejeicao' ? 'rejeitado' : 'nao_se_aplica', [chave]: v }); } });
        if (ac === 'rejeitar') { if (await pedir('Rejeitar documento', 'Motivo (o cliente verá este texto)', 'motivo_rejeicao')) this.desenhar(); return; }
        if (ac === 'na') { if (await pedir('Documento não se aplica', 'Justificativa', 'justificativa_na')) this.desenhar(); return; }
        if (ac === 'enviar') {
            const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.pdf,.jpg,.jpeg,.png,.xlsx,.xml,.dec';
            inp.onchange = async () => {
                const f = inp.files[0]; if (!f) return;
                if (f.size > 15 * 1024 * 1024) return IRPF.avisar('Arquivo acima de 15 MB.', 'erro');
                const ext = (f.name.split('.').pop() || '').toLowerCase();
                const p = this.p, nome = crypto.randomUUID() + '.' + ext;
                const path = `${p.irpf_exercicios.exercicio}/${p.contribuinte_id}/${p.id}/documentos/${nome}`;
                try {
                    const up = await IRPF.sb.storage.from('irpf-documentos').upload(path, f, { upsert: false, contentType: f.type || undefined });
                    if (up.error) throw up.error;
                    await atualizar({ arquivo_path: path, status: 'recebido', motivo_rejeicao: null });
                    IRPF.avisar('Arquivo anexado.'); this.desenhar();
                } catch (e) { IRPF.falha(e); }
            };
            inp.click();
        }
    },

    // ---------- Histórico e comentários ----------
    async abaHistorico(area) {
        const id = this.p.id;
        const [h, c] = await Promise.all([
            IRPF.sb.from('irpf_historico_etapas').select('*').eq('processo_id', id).order('em', { ascending: false }),
            IRPF.sb.from('irpf_comentarios').select('*').eq('processo_id', id).order('created_at', { ascending: false }),
        ]);
        if (h.error) throw h.error;
        if (c.error) throw c.error;
        area.innerHTML = `
          <div class="cartao"><h3>Comentários</h3>
            <form id="formCom"><div class="campo"><label for="c_com">Novo comentário</label><textarea id="c_com" rows="2" required></textarea></div>
              <label style="display:flex;gap:8px;margin:8px 0"><input type="checkbox" id="c_vis"> Visível para o cliente</label>
              <button class="btn btn-primario" type="submit">Comentar</button></form>
            <ul class="linha-tempo" style="margin-top:12px">${c.data.map(x => `<li>${IRPF.esc(x.texto)}<br>
              <small style="color:var(--muted)">${x.autor_tipo === 'cliente' ? 'Cliente' : IRPF.esc(IRPF.nomeEquipe(x.autor_id))} · ${IRPF.fmtDataHora(x.created_at)}${x.visivel_cliente ? ' · visível ao cliente' : ' · interno'}</small></li>`).join('') || '<li class="vazio">Sem comentários.</li>'}</ul></div>
          <div class="cartao"><h3>Histórico de etapas</h3><ul class="linha-tempo">${h.data.map(x => `<li>
            ${x.etapa_de ? IRPF.esc(IRPF.etapaNome(x.etapa_de)) + ' → ' : ''}<strong>${IRPF.esc(IRPF.etapaNome(x.etapa_para))}</strong>
            ${x.override ? '<span class="chip chip-atencao">Exceção autorizada</span>' : ''}
            ${x.motivo ? `<br>${IRPF.esc(x.motivo)}` : ''}<br>
            <small style="color:var(--muted)">${IRPF.esc(IRPF.nomeEquipe(x.usuario_id))} · ${IRPF.fmtDataHora(x.em)}</small></li>`).join('') || '<li class="vazio">Sem movimentações.</li>'}</ul></div>`;
        document.getElementById('formCom').onsubmit = async e => {
            e.preventDefault();
            const { error } = await IRPF.sb.from('irpf_comentarios').insert({
                processo_id: id, autor_id: IRPF.uid, autor_tipo: 'equipe',
                texto: document.getElementById('c_com').value.trim(), visivel_cliente: document.getElementById('c_vis').checked });
            if (error) return IRPF.falha(error);
            this.desenhar();
        };
    },
};
