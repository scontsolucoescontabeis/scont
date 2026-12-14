// IRPF — área do cliente. Reaproveita utilitários do app.js da equipe (esc, datas, diálogo, avisos).
// A autorização é do banco: RLS + funções irpf_cliente_*. Nada aqui libera o que o banco recusa.
const C = {
    sb: null, uid: null, etapas: [], processos: [], atual: null,
    STATUS_DOC: { pendente: ['Enviar', 'atencao'], recebido: ['Recebido — em análise', 'info'], aceito: ['Aceito', 'ok'], rejeitado: ['Precisa reenviar', 'critico'], nao_se_aplica: ['Não se aplica', 'neutro'] },
    TIPO_ENTREGA: { declaracao: 'Declaração', recibo: 'Recibo de entrega', darf: 'DARF', comprovante_debito: 'Comprovante de débito automático', outro: 'Outro documento' },
    STATUS_COBR: { a_faturar: 'A faturar', faturado: 'Em aberto', pago_parcial: 'Pago parcialmente', pago: 'Pago', inadimplente: 'Em atraso', cortesia: 'Cortesia' },

    async iniciar() {
        C.sb = IRPF.sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
        const { data: { session } } = await C.sb.auth.getSession();
        if (!session) return location.replace('index.html');
        C.uid = IRPF.uid = session.user.id;
        document.getElementById('quem').textContent = session.user.email;
        document.getElementById('btnSair').onclick = async () => { await C.sb.auth.signOut(); location.replace('index.html'); };

        const { data: termo } = await C.sb.rpc('irpf_cliente_termo');
        if (!termo || !termo.length) {   // não é cliente do IRPF
            await C.sb.auth.signOut(); return location.replace('index.html');
        }
        if (!termo[0].aceito) await C.pedirAceite(termo[0].versao);
        await C.carregar();
    },

    // Termo de ciência/consentimento (LGPD). Sem aceite não há acesso aos dados.
    pedirAceite(versao) {
        return new Promise(resolve => {
            IRPF.dialogo('Termo de tratamento de dados', `
              <div class="termo"><p>Para elaborar e entregar a sua declaração de Imposto de Renda, a SCONT precisa tratar os seus dados pessoais,
              financeiros e, quando houver, os de seus dependentes.</p>
              <p>Eles serão usados apenas para essa finalidade, poderão ser informados à Receita Federal na declaração, ficam acessíveis só à equipe
              responsável e são guardados com controle de acesso e registro de consultas.</p>
              <p>Você pode pedir acesso, correção ou exclusão dos seus dados à SCONT, nos termos da LGPD.</p>
              <p><small>Termo versão ${IRPF.esc(versao)}.</small></p></div>
              <label style="display:flex;gap:8px;margin-top:12px"><input type="checkbox" name="de_acordo" required> Li e estou de acordo.</label>`, {
                ok: 'Aceitar e continuar',
                aoEnviar: async form => {
                    if (!form.de_acordo.checked) return false;
                    const { error } = await C.sb.rpc('irpf_aceitar_lgpd');
                    if (error) throw error;
                    resolve();
                },
            });
            // sem "cancelar": se fechar sem aceitar, volta ao login
            const dlg = document.querySelector('dialog.dlg'); const x = dlg.querySelector('[data-x]');
            x.textContent = 'Sair'; x.onclick = async () => { await C.sb.auth.signOut(); location.replace('index.html'); };
        });
    },

    async carregar() {
        const [p, e] = await Promise.all([C.sb.rpc('irpf_cliente_processos'), C.sb.rpc('irpf_cliente_etapas')]);
        if (p.error) return C.erro(p.error);
        C.processos = p.data || []; C.etapas = e.data || [];
        C.lista();
    },
    erro(e) { const a = document.getElementById('alerta'); a.hidden = false; a.className = 'cli-alerta erro'; a.textContent = IRPF.erroTexto(e); },

    lista() {
        C.atual = null;
        const t = document.getElementById('tela');
        if (!C.processos.length) { t.innerHTML = '<div class="cartao"><p class="vazio">Você ainda não tem uma declaração em andamento. A SCONT entrará em contato.</p></div>'; return; }
        if (C.processos.length === 1) return C.detalhe(C.processos[0].id);
        t.innerHTML = '<h2 style="font-size:18px">Suas declarações</h2>' + C.processos.map(p => `<button class="proc-card" data-id="${p.id}">
            <strong>${IRPF.esc(p.contribuinte_nome)}</strong> · Exercício ${p.exercicio}<br>
            <small>${IRPF.esc(IRPF.TIPOS[p.tipo_declaracao])} — ${IRPF.esc(p.etapa_nome)}</small></button>`).join('');
        t.querySelectorAll('[data-id]').forEach(b => b.onclick = () => C.detalhe(b.dataset.id));
    },

    async detalhe(id) {
        const p = C.processos.find(x => x.id === id); C.atual = p;
        const t = document.getElementById('tela');
        const [docs, ent, com, cob] = await Promise.all([
            C.sb.from('irpf_processo_documentos').select('*').eq('processo_id', id).order('created_at'),
            C.sb.from('irpf_entregaveis').select('*').eq('processo_id', id).order('created_at', { ascending: false }),
            C.sb.from('irpf_comentarios').select('*').eq('processo_id', id).order('created_at', { ascending: false }),
            C.sb.from('irpf_cobrancas').select('*').eq('processo_id', id),
        ]);
        const pend = (docs.data || []).filter(d => d.obrigatorio && ['pendente', 'rejeitado'].includes(d.status)).length;
        t.innerHTML = `
          ${C.processos.length > 1 ? '<button class="btn" id="voltar" style="margin-bottom:12px">← Minhas declarações</button>' : ''}
          <div class="ficha"><h2>${IRPF.esc(p.contribuinte_nome)} · Exercício ${p.exercicio}</h2>
            <div>${IRPF.esc(IRPF.TIPOS[p.tipo_declaracao])} · <strong>${IRPF.esc(p.etapa_nome)}</strong></div>
            <ol class="passos" style="margin-top:12px">${C.etapas.map(e => `<li class="${e.codigo < p.etapa_atual ? 'feito' : e.codigo === p.etapa_atual ? 'atual' : ''}">${IRPF.esc(e.nome)}</li>`).join('')}</ol></div>
          ${p.situacao === 'pendente_cliente' ? `<div class="cli-alerta"><strong>A SCONT aguarda uma ação sua:</strong> ${IRPF.esc(p.situacao_motivo || 'verifique os documentos abaixo')}</div>` : ''}
          ${['dispensado', 'cancelado'].includes(p.situacao) ? `<div class="cli-alerta">Esta declaração está ${p.situacao === 'cancelado' ? 'cancelada' : 'dispensada'}. ${IRPF.esc(p.situacao_motivo || '')}</div>` : ''}
          ${C.blocoAprovacao(p)}
          <div class="cartao"><h3>Seus documentos${pend ? ` · ${pend} pendente(s)` : ''}</h3>${C.htmlDocs(docs.data || [])}</div>
          ${(ent.data || []).length ? `<div class="cartao"><h3>Arquivos da sua declaração</h3>${ent.data.map(x => `<div class="doc"><div><strong>${IRPF.esc(C.TIPO_ENTREGA[x.tipo] || x.tipo)}</strong>
              <small>Disponível desde ${IRPF.fmtData(x.publicado_em)}</small></div><div class="acoes"><button class="btn btn-mini" data-baixar="${x.id}">Baixar</button></div></div>`).join('')}</div>` : ''}
          ${(cob.data || []).length ? `<div class="cartao"><h3>Honorários</h3>${cob.data.map(c => `<div class="doc"><div>${IRPF.esc(c.descricao || 'Declaração de IRPF')}
              <small>Vencimento: ${IRPF.fmtData(c.vencimento)}</small></div><div><strong>${IRPF.fmtBRL(c.valor - c.desconto)}</strong> <span class="chip chip-neutro">${IRPF.esc(C.STATUS_COBR[c.status] || c.status)}</span>
              ${['faturado', 'inadimplente', 'pago_parcial'].includes(c.status) ? `<br><button class="btn btn-mini" data-comp="${c.id}" style="margin-top:6px">${c.comprovante_path ? 'Enviar outro comprovante' : 'Enviar comprovante de pagamento'}</button>` : ''}
              ${c.comprovante_path ? '<br><small>Comprovante enviado — em conferência pela SCONT</small>' : ''}</div></div>`).join('')}</div>` : ''}
          <div class="cartao"><h3>Mensagens</h3>
            <form id="formCom"><div class="campo"><label for="c_com">Escreva para a equipe</label><textarea id="c_com" rows="2" required></textarea></div>
              <button class="btn btn-primario" type="submit" style="margin-top:8px">Enviar mensagem</button></form>
            <ul class="linha-tempo" style="margin-top:12px">${(com.data || []).map(x => `<li>${IRPF.esc(x.texto)}<br><small style="color:var(--muted)">${x.autor_tipo === 'cliente' ? 'Você' : 'SCONT'} · ${IRPF.fmtDataHora(x.created_at)}</small></li>`).join('') || '<li class="vazio">Nenhuma mensagem.</li>'}</ul></div>`;
        document.getElementById('voltar')?.addEventListener('click', () => C.lista());
        t.querySelectorAll('[data-enviar]').forEach(b => b.onclick = () => C.enviar(p, b.dataset.enviar));
        t.querySelectorAll('[data-comp]').forEach(b => b.onclick = () => C.comprovante(p, b.dataset.comp));
        t.querySelectorAll('[data-baixar]').forEach(b => b.onclick = () => C.baixar({ entregavel_id: b.dataset.baixar }));
        document.getElementById('btnAprovar')?.addEventListener('click', () => C.aprovar(p));
        document.getElementById('formCom').onsubmit = async e => {
            e.preventDefault();
            const { error } = await C.sb.from('irpf_comentarios').insert({ processo_id: id, autor_id: C.uid, autor_tipo: 'cliente', visivel_cliente: true, texto: c_com.value.trim() });
            if (error) return IRPF.falha(error);
            C.detalhe(id);
        };
    },

    blocoAprovacao(p) {
        if (p.aprovacao_cliente_em) return `<div class="cli-alerta ok">Você aprovou a declaração em ${IRPF.fmtDataHora(p.aprovacao_cliente_em)}.</div>`;
        if (p.etapa_atual === 7 && p.situacao === 'ativo') return `<div class="cartao"><h3>Sua aprovação é necessária</h3>
            <p>A sua declaração está pronta para conferência. Veja os arquivos disponíveis abaixo e, estando de acordo, aprove para a SCONT transmitir à Receita Federal.</p>
            <button class="btn btn-primario" id="btnAprovar">Estou de acordo — aprovar a declaração</button></div>`;
        return '';
    },

    htmlDocs(docs) {
        if (!docs.length) return '<p class="vazio">A lista de documentos será liberada pela SCONT após a triagem.</p>';
        return docs.map(d => {
            const [rot, cls] = C.STATUS_DOC[d.status];
            const pode = ['pendente', 'rejeitado', 'recebido'].includes(d.status);
            return `<div class="doc"><div><strong>${IRPF.esc(d.descricao)}</strong> ${d.obrigatorio ? '' : '<span class="chip chip-neutro">Opcional</span>'}
                <span class="chip chip-${cls}">${rot}</span>
                ${d.orientacao_cliente ? `<small>${IRPF.esc(d.orientacao_cliente)}</small>` : ''}
                ${d.motivo_rejeicao ? `<small style="color:var(--danger)">Motivo: ${IRPF.esc(d.motivo_rejeicao)}</small>` : ''}</div>
              <div class="acoes">${pode ? `<button class="btn btn-mini" data-enviar="${d.id}">${d.arquivo_path ? 'Enviar outro arquivo' : 'Enviar arquivo'}</button>` : ''}</div></div>`;
        }).join('');
    },

    async enviar(p, docId) {
        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.pdf,.jpg,.jpeg,.png,.xlsx,.xml,.dec';
        inp.onchange = async () => {
            const f = inp.files[0]; if (!f) return;
            if (f.size > 15 * 1024 * 1024) return IRPF.avisar('O arquivo passa de 15 MB.', 'erro');
            const ext = (f.name.split('.').pop() || '').toLowerCase();
            if (!['pdf', 'jpg', 'jpeg', 'png', 'xlsx', 'xml', 'dec'].includes(ext)) return IRPF.avisar('Formato não aceito. Envie PDF, imagem, XLSX, XML ou DEC.', 'erro');
            const { data: c } = await C.sb.from('irpf_processos').select('contribuinte_id').eq('id', p.id).single();
            const path = `${p.exercicio}/${c.contribuinte_id}/${p.id}/documentos/${crypto.randomUUID()}.${ext}`;
            try {
                const up = await C.sb.storage.from('irpf-documentos').upload(path, f, { upsert: false, contentType: f.type || undefined });
                if (up.error) throw up.error;
                const { error } = await C.sb.from('irpf_processo_documentos').update({ arquivo_path: path, status: 'recebido' }).eq('id', docId);
                if (error) throw error;
                IRPF.avisar('Arquivo enviado. A equipe vai conferir.'); C.detalhe(p.id);
            } catch (e) { IRPF.falha(e); }
        };
        inp.click();
    },

    async comprovante(p, cobId) {
        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.pdf,.jpg,.jpeg,.png';
        inp.onchange = async () => {
            const f = inp.files[0]; if (!f) return;
            const ext = (f.name.split('.').pop() || '').toLowerCase();
            if (!['pdf', 'jpg', 'jpeg', 'png'].includes(ext)) return IRPF.avisar('Envie o comprovante em PDF ou imagem.', 'erro');
            if (f.size > 15 * 1024 * 1024) return IRPF.avisar('O arquivo passa de 15 MB.', 'erro');
            const { data: c } = await C.sb.from('irpf_processos').select('contribuinte_id').eq('id', p.id).single();
            const path = `${p.exercicio}/${c.contribuinte_id}/${p.id}/comprovantes/${crypto.randomUUID()}.${ext}`;
            try {
                const up = await C.sb.storage.from('irpf-documentos').upload(path, f, { upsert: false, contentType: f.type || undefined });
                if (up.error) throw up.error;
                const { error } = await C.sb.rpc('irpf_cliente_enviar_comprovante', { p_cobranca: cobId, p_path: path });
                if (error) throw error;
                IRPF.avisar('Comprovante enviado. A SCONT vai conferir.'); C.detalhe(p.id);
            } catch (e) { IRPF.falha(e); }
        };
        inp.click();
    },

    async baixar(corpo) {
        const { data, error } = await C.sb.functions.invoke('irpf-url-assinada', { body: corpo });
        if (error) {
            let msg = error.message;
            try { msg = (await error.context.json()).erro || msg; } catch { /* sem corpo */ }
            return IRPF.avisar(msg, 'erro');
        }
        window.open(data.url, '_blank', 'noopener');
    },

    async aprovar(p) {
        const ok = await IRPF.dialogo('Aprovar a declaração', `<p>Ao aprovar, você confirma que conferiu a sua declaração e autoriza a SCONT a transmiti-la à Receita Federal.
            Fica registrado o dia, a hora e o seu usuário.</p>`, {
            ok: 'Aprovar', aoEnviar: async () => {
                const { error } = await C.sb.rpc('irpf_aprovar_previa', { p_processo: p.id, p_canal: 'portal' });
                if (error) { IRPF.avisar(IRPF.erroTexto(error), 'erro'); return false; }
            },
        });
        if (ok) { await C.carregar(); }
    },
};
C.iniciar().catch(e => C.erro(e));
