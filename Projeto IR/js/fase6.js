// IRPF — Fase 6 (comunicações por e-mail) e Fase 8 (pós-entrega: malha, retificadora, cotas e restituição).
// A regra de acesso é da RLS; aqui só se coleta o dado e se mostra a recusa do banco.
Object.assign(IRPF.Processo, {
    COMUNICACOES: {
        lembrete_pendencia: 'Lembrete de pendência', lembrete_cobranca: 'Lembrete de honorários em aberto',
        previa: 'Prévia pronta para aprovação', entrega: 'Declaração entregue', aviso: 'Aviso geral',
    },
    CANAIS: { email: 'E-mail', whatsapp: 'WhatsApp', interno: 'Interno' },
    STATUS_COM: { pendente: ['Pendente', 'neutro'], enviado: ['Enviado', 'ok'], falhou: ['Falhou', 'critico'], cancelado: ['Cancelado', 'neutro'] },
    MALHA: { sem_pendencia: 'Sem pendência', retida: 'Retida em malha', em_analise: 'Em análise', regularizada: 'Regularizada' },

    // ---------- Comunicações ----------
    async abaComunicacoes(area) {
        const p = this.p, c = p.irpf_contribuintes || {};
        const { data, error } = await IRPF.sb.from('irpf_comunicacoes').select('*').eq('processo_id', p.id).order('created_at', { ascending: false });
        if (error) throw error;
        const pode = ['administrador', 'coordenador', 'atendimento'].includes(IRPF.papel);
        area.innerHTML = `
          ${pode ? `<div class="cartao"><h3>Enviar e-mail ao cliente</h3>
            ${c.email ? `<p>Destino: <strong>${IRPF.esc(c.email)}</strong>. O texto é padronizado e não leva CPF nem valores.</p>
              <div class="campo"><label for="com_tipo">Tipo de comunicação</label>
                <select id="com_tipo">${Object.entries(this.COMUNICACOES).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></div>
              <button class="btn btn-primario" id="btEnviarCom">Enviar e-mail</button>`
              : '<p class="vazio">Contribuinte sem e-mail cadastrado.</p>'}
            <p style="color:var(--muted);margin-top:8px">WhatsApp ainda não está habilitado (canal a definir pela SCONT).</p></div>` : ''}
          <div class="cartao"><h3>Histórico de comunicações</h3>
            <ul class="linha-tempo">${data.map(x => { const [rot, cls] = this.STATUS_COM[x.status] || [x.status, 'neutro']; return `<li>
              <strong>${IRPF.esc(this.COMUNICACOES[x.tipo] || x.tipo)}</strong> · ${this.CANAIS[x.canal] || x.canal}
              <span class="chip chip-${cls}">${rot}</span>${x.erro ? ' — ' + IRPF.esc(x.erro) : ''}<br>
              <small style="color:var(--muted)">${x.enviado_por ? IRPF.esc(IRPF.nomeEquipe(x.enviado_por)) : 'Envio automático'} · ${IRPF.fmtDataHora(x.enviado_em || x.created_at)}</small></li>`; }).join('') || '<li class="vazio">Nenhuma comunicação registrada.</li>'}</ul></div>`;
        const bt = document.getElementById('btEnviarCom');
        if (bt) bt.onclick = async () => {
            bt.disabled = true;
            try {
                const { data: r, error: er } = await IRPF.sb.functions.invoke('irpf-lembretes', { body: { modo: 'manual', processo_id: p.id, tipo: document.getElementById('com_tipo').value } });
                if (er) { let m = er.message; try { m = (await er.context.json()).erro || m; } catch (_) { /* sem corpo */ } throw new Error(m); }
                IRPF.avisar('E-mail enviado.'); this.desenhar();
            } catch (e) { IRPF.falha(e); bt.disabled = false; }
        };
    },

    // ---------- Pós-entrega ----------
    async abaPos(area) {
        const p = this.p;
        const [pe, ct] = await Promise.all([
            IRPF.sb.from('irpf_pos_entrega').select('*').eq('processo_id', p.id).maybeSingle(),
            IRPF.sb.from('irpf_cotas').select('*').eq('processo_id', p.id).order('numero'),
        ]);
        if (pe.error) throw pe.error;
        if (ct.error) throw ct.error;
        const pos = pe.data || {}, cotas = ct.data || [];
        const pode = this.podeEditar();
        const dis = pode ? '' : 'disabled';
        const retif = pos.retificadora_id ? await IRPF.sb.from('irpf_processos').select('id, etapa_atual').eq('id', pos.retificadora_id).maybeSingle() : null;
        area.innerHTML = `
          <div class="cartao"><h3>Malha fina</h3>
            <form id="formMalha"><div class="grade-2">
              <div class="campo"><label for="m_sit">Situação</label><select id="m_sit" ${dis}><option value="">Não consultada</option>
                ${Object.entries(this.MALHA).map(([k, t]) => `<option value="${k}"${pos.malha_situacao === k ? ' selected' : ''}>${t}</option>`).join('')}</select></div>
              <div class="campo"><label for="m_dt">Última consulta</label><input id="m_dt" type="date" value="${pos.malha_consulta_em || ''}" ${dis}></div></div>
              ${pode ? '<button class="btn btn-primario" type="submit">Salvar malha</button>' : ''}</form></div>
          <div class="cartao"><h3>Restituição</h3>
            <p>Resultado da declaração: <strong>${IRPF.esc(this.RESULTADOS[p.resultado] || 'não informado')}</strong>${p.valor_resultado != null ? ' · ' + IRPF.fmtBRL(p.valor_resultado) : ''}</p>
            <form id="formRest"><div class="grade-2">
              <div class="campo"><label for="r_lote">Lote de restituição</label><input id="r_lote" type="number" min="1" step="1" value="${pos.restituicao_lote ?? ''}" ${dis}></div>
              <div class="campo"><label for="r_val">Valor restituído (R$)</label><input id="r_val" type="text" data-mask="moeda" inputmode="numeric" placeholder="0,00" value="${IRPF.moedaTxt(pos.restituicao_valor)}" ${dis}></div></div>
              ${pode ? '<button class="btn btn-primario" type="submit">Salvar restituição</button>' : ''}</form></div>
          <div class="cartao"><h3>Cotas do imposto a pagar</h3>
            ${cotas.length ? `<div class="tabela-wrap"><table class="tabela"><thead><tr><th>Cota</th><th>Vencimento</th><th>Valor</th><th>Paga</th><th></th></tr></thead><tbody>
              ${cotas.map(x => `<tr data-id="${x.id}"><td>${x.numero}ª</td><td>${IRPF.fmtData(x.vencimento)}</td><td>${x.valor != null ? IRPF.fmtBRL(x.valor) : '—'}</td>
                <td>${x.paga ? `<span class="chip chip-ok">Paga${x.paga_em ? ' em ' + IRPF.fmtData(x.paga_em) : ''}</span>` : '<span class="chip chip-atencao">Em aberto</span>'}</td>
                <td>${pode ? `<button class="btn btn-mini" data-a="editar">Editar</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
              : '<p class="vazio">Nenhuma cota cadastrada.</p>'}
            ${pode ? `<button class="btn" id="btGerarCotas">Adicionar cota${p.numero_cotas ? ` (processo prevê ${p.numero_cotas})` : ''}</button>` : ''}</div>
          <div class="cartao"><h3>Retificadora</h3>
            ${retif?.data ? `<p>Retificadora aberta: <a href="#" id="abrirRetif">ver processo</a> (etapa ${IRPF.esc(IRPF.etapaNome(retif.data.etapa_atual))}).</p>`
              : `<p>Abre um novo processo vinculado a este, na etapa 01. O original permanece intacto.</p>
                 ${['administrador', 'coordenador', 'atendimento'].includes(IRPF.papel) ? '<button class="btn" id="btRetif">Abrir retificadora</button>' : ''}`}</div>`;

        const salvarPos = async campos => {
            const { error } = await IRPF.sb.from('irpf_pos_entrega').upsert({ processo_id: p.id, ...campos, updated_at: new Date().toISOString() });
            if (error) return IRPF.falha(error);
            IRPF.avisar('Salvo.'); this.desenhar();
        };
        const fm = document.getElementById('formMalha'), fr = document.getElementById('formRest');
        if (pode) {
            fm.onsubmit = e => { e.preventDefault(); salvarPos({ malha_situacao: document.getElementById('m_sit').value || null, malha_consulta_em: document.getElementById('m_dt').value || null }); };
            fr.onsubmit = e => { e.preventDefault(); salvarPos({ restituicao_lote: this.numOuNulo(document.getElementById('r_lote').value), restituicao_valor: IRPF.num(document.getElementById('r_val').value) }); };
            document.getElementById('btGerarCotas').onclick = () => this.dialogoCota(null, cotas);
            area.querySelectorAll('[data-a=editar]').forEach(b => b.onclick = () => this.dialogoCota(cotas.find(x => x.id === b.closest('tr').dataset.id), cotas));
        }
        const bt = document.getElementById('btRetif');
        if (bt) bt.onclick = async () => {
            if (!await IRPF.confirmar('Abrir uma declaração retificadora vinculada a este processo?', 'Abrir')) return;
            const { data, error } = await IRPF.sb.from('irpf_processos').insert({
                contribuinte_id: p.contribuinte_id, exercicio_id: p.exercicio_id, tipo_declaracao: 'ajuste_retificadora',
                processo_origem_id: p.id, preparador_id: p.preparador_id, criado_por: IRPF.uid }).select('id').single();
            if (error) return IRPF.falha(error);
            const v = await IRPF.sb.from('irpf_pos_entrega').upsert({ processo_id: p.id, retificadora_id: data.id, updated_at: new Date().toISOString() });
            if (v.error) IRPF.falha(v.error);
            IRPF.avisar('Retificadora aberta.'); this.aba = 'resumo'; IRPF.mostrar('processo', data.id);
        };
        const ar = document.getElementById('abrirRetif');
        if (ar) ar.onclick = e => { e.preventDefault(); this.aba = 'resumo'; IRPF.mostrar('processo', pos.retificadora_id); };
    },

    dialogoCota(cota, cotas) {
        const usados = new Set(cotas.map(x => x.numero));
        const prox = cota ? cota.numero : ([1, 2, 3, 4, 5, 6, 7, 8].find(n => !usados.has(n)) || 1);
        return IRPF.dialogo(cota ? `Cota ${cota.numero}` : 'Nova cota', `
          <div class="campo"><label for="ct_n">Número da cota</label><input id="ct_n" name="numero" type="number" min="1" max="12" required value="${prox}" ${cota ? 'readonly' : ''}></div>
          <div class="campo"><label for="ct_v">Vencimento</label><input id="ct_v" name="vencimento" type="date" value="${cota?.vencimento || ''}"></div>
          <div class="campo"><label for="ct_val">Valor (R$)</label><input id="ct_val" name="valor" type="text" data-mask="moeda" inputmode="numeric" placeholder="0,00" value="${IRPF.moedaTxt(cota?.valor)}"></div>
          <label style="display:flex;gap:8px;margin:8px 0"><input type="checkbox" name="paga" ${cota?.paga ? 'checked' : ''}> Cota paga</label>
          <div class="campo"><label for="ct_pg">Paga em</label><input id="ct_pg" name="paga_em" type="date" value="${cota?.paga_em || ''}"></div>`, {
            aoEnviar: async form => {
                const f = new FormData(form), paga = f.get('paga') === 'on';
                const reg = { processo_id: this.p.id, numero: Number(f.get('numero')), vencimento: f.get('vencimento') || null,
                    valor: IRPF.num(f.get('valor')), paga, paga_em: paga ? (f.get('paga_em') || null) : null };
                const { error } = await IRPF.sb.from('irpf_cotas').upsert(reg, { onConflict: 'processo_id,numero' });
                if (error) throw error;
                IRPF.avisar('Cota salva.'); this.desenhar();
            } });
    },
});
