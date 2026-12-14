// IRPF — Fase 7: painel gerencial e relatório CSV do exercício selecionado.
// Tudo é lido pela RLS do usuário: cada papel vê só o que já poderia ver nas outras telas
// (financeiro aparece apenas para administrador/coordenador/financeiro). Nenhum CPF sai no CSV.
IRPF.Painel = {
    hoje() { const d = new Date(), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; },

    async render(alvo) {
        const fin = ['administrador', 'coordenador', 'financeiro'].includes(IRPF.papel);
        const [pr, co, ce] = await Promise.all([
            IRPF.sb.from('irpf_processos').select('id, etapa_atual, situacao, preparador_id, revisor_id, prazo_interno, sla_vence_em, concluido_em, transmitido_em, resultado, tipo_declaracao, prioridade, complexidade, irpf_contribuintes(nome)').eq('exercicio_id', IRPF.exercicioId),
            fin ? IRPF.sb.from('irpf_cobrancas').select('processo_id, valor, desconto, status, valor_pago, vencimento, irpf_processos!inner(exercicio_id)').eq('irpf_processos.exercicio_id', IRPF.exercicioId) : { data: [] },
            IRPF.sb.from('irpf_comunicacoes').select('status, irpf_processos!inner(exercicio_id)').eq('irpf_processos.exercicio_id', IRPF.exercicioId),
        ]);
        if (pr.error) throw pr.error;
        if (co.error) throw co.error;
        const ps = (pr.data || []).filter(p => p.situacao !== 'cancelado');
        const hoje = this.hoje(), agora = new Date();
        const ativos = ps.filter(p => !p.concluido_em && p.situacao !== 'dispensado');
        const slaVenc = ativos.filter(p => p.situacao === 'ativo' && p.sla_vence_em && new Date(p.sla_vence_em) < agora);
        const prazoVenc = ativos.filter(p => p.prazo_interno && p.prazo_interno < hoje);
        const pendCli = ps.filter(p => p.situacao === 'pendente_cliente');
        const concl = ps.filter(p => p.concluido_em);
        const transm = ps.filter(p => p.transmitido_em);
        const falhas = (ce.data || []).filter(x => x.status === 'falhou').length;

        const porEtapa = IRPF.etapas.map(e => ({ e, n: ps.filter(p => p.etapa_atual === e.codigo).length }));
        const maxE = Math.max(1, ...porEtapa.map(x => x.n));
        const carga = {};
        ativos.forEach(p => { const k = p.preparador_id || '—'; carga[k] = (carga[k] || 0) + 1; });
        const cargaRev = {};
        ativos.filter(p => p.etapa_atual === 6).forEach(p => { const k = p.revisor_id || '—'; cargaRev[k] = (cargaRev[k] || 0) + 1; });

        const liquido = c => Number(c.valor) - Number(c.desconto);
        const emAtraso = c => ['faturado', 'pago_parcial', 'inadimplente'].includes(c.status) && c.vencimento && c.vencimento < hoje;
        const cobr = co.data || [];
        const recebido = cobr.reduce((t, c) => t + (['pago', 'pago_parcial'].includes(c.status) ? Number(c.valor_pago ?? liquido(c)) : 0), 0);
        const faturado = cobr.filter(c => ['faturado', 'pago_parcial', 'pago', 'inadimplente'].includes(c.status)).reduce((t, c) => t + liquido(c), 0);

        const cartao = (t, v, extra = '') => `<div class="cartao" style="margin:0"><dt>${t}</dt><dd>${v}</dd>${extra}</div>`;
        const lista = (obj, nomeFn) => Object.entries(obj).sort((a, b) => b[1] - a[1])
            .map(([k, n]) => `<li>${IRPF.esc(k === '—' ? 'Sem responsável' : nomeFn(k))} <strong>${n}</strong></li>`).join('') || '<li class="vazio">Sem dados.</li>';

        alvo.innerHTML = `<div class="cab"><h2>Painel<span class="sub">Exercício selecionado</span></h2>
            <button class="btn" id="btCsv">Exportar CSV</button></div>
          <div class="meta-grade" style="margin-bottom:14px">
            ${cartao('Processos', ps.length)}
            ${cartao('Em andamento', ativos.length)}
            ${cartao('Transmitidos', transm.length)}
            ${cartao('Concluídos', concl.length)}
            ${cartao('Pendentes do cliente', pendCli.length)}
            ${cartao('SLA vencido', slaVenc.length)}
            ${cartao('Prazo interno vencido', prazoVenc.length)}
            ${cartao('Falhas de e-mail', falhas)}
          </div>
          <div class="cartao"><h3>Processos por etapa</h3>
            ${porEtapa.map(({ e, n }) => `<div style="display:grid;grid-template-columns:230px 1fr 36px;gap:8px;align-items:center;margin:4px 0">
              <span>${IRPF.esc(IRPF.etapaNome(e.codigo))}</span>
              <span style="background:var(--border);height:10px"><span style="display:block;height:10px;width:${Math.round(n / maxE * 100)}%;background:var(--primary,#8B3A3A)"></span></span>
              <strong>${n}</strong></div>`).join('')}</div>
          <div class="meta-grade">
            <div class="cartao"><h3>Carga por preparador (em andamento)</h3><ul class="linha-tempo">${lista(carga, IRPF.nomeEquipe)}</ul></div>
            <div class="cartao"><h3>Fila de revisão por revisor</h3><ul class="linha-tempo">${lista(cargaRev, IRPF.nomeEquipe)}</ul></div>
          </div>
          ${fin ? `<div class="cartao"><h3>Financeiro</h3><div class="meta-grade">
            ${cartao('Faturado', IRPF.fmtBRL(faturado))}${cartao('Recebido', IRPF.fmtBRL(recebido))}
            ${cartao('Cobranças em atraso', cobr.filter(emAtraso).length)}${cartao('Inadimplentes', cobr.filter(c => c.status === 'inadimplente').length)}</div></div>` : ''}
          <div class="cartao"><h3>Atenção agora</h3><ul class="linha-tempo">
            ${[...slaVenc.map(p => [p, 'SLA vencido']), ...prazoVenc.filter(p => !slaVenc.includes(p)).map(p => [p, 'Prazo interno vencido'])].slice(0, 15)
              .map(([p, m]) => `<li><a href="#" data-proc="${p.id}"><strong>${IRPF.esc(p.irpf_contribuintes?.nome)}</strong></a> — ${m} · ${IRPF.esc(IRPF.etapaNome(p.etapa_atual))}</li>`).join('') || '<li class="vazio">Nada vencido.</li>'}</ul></div>`;
        alvo.querySelectorAll('[data-proc]').forEach(a => a.onclick = e => { e.preventDefault(); IRPF.mostrar('processo', a.dataset.proc); });
        document.getElementById('btCsv').onclick = () => this.exportar(ps);
    },

    // CSV com BOM e ';' (Excel pt-BR). Sem CPF; células que começam com = + - @ são neutralizadas (injeção de fórmula).
    exportar(ps) {
        const cel = v => {
            let s = v == null ? '' : String(v);
            if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
            return '"' + s.replace(/"/g, '""') + '"';
        };
        const cab = ['Contribuinte', 'Tipo', 'Etapa', 'Situação', 'Prioridade', 'Complexidade', 'Preparador', 'Revisor', 'Prazo interno', 'Transmitido em', 'Concluído em', 'Resultado'];
        const linhas = ps.map(p => [p.irpf_contribuintes?.nome, IRPF.TIPOS[p.tipo_declaracao], IRPF.etapaNome(p.etapa_atual), IRPF.SITUACOES[p.situacao],
            IRPF.PRIORIDADES[p.prioridade], p.complexidade, IRPF.nomeEquipe(p.preparador_id), IRPF.nomeEquipe(p.revisor_id),
            IRPF.fmtData(p.prazo_interno), p.transmitido_em ? IRPF.fmtDataHora(p.transmitido_em) : '', p.concluido_em ? IRPF.fmtDataHora(p.concluido_em) : '',
            IRPF.Processo.RESULTADOS[p.resultado] || p.resultado]);
        const csv = '\ufeff' + [cab, ...linhas].map(l => l.map(cel).join(';')).join('\r\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        a.download = `irpf-processos-${this.hoje()}.csv`; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        IRPF.avisar('Relatório exportado.');
    },
};
