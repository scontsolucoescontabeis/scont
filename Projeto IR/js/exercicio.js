// IRPF — aba "Exercício" dos Parâmetros: datas, lotes de restituição, vencimentos das cotas, limites e referência da IN da RFB.
// Nenhum valor legal vem fixo aqui: a SCONT digita o que a Instrução Normativa fixar. Só o administrador grava (RLS no banco).
Object.assign(IRPF.Financeiro, {
    LIMIARES: {
        irpfm_total_anual: 'Rendimentos totais no ano acima de (R$) — tributação mínima',
        dividendos_pj_mensal: 'Lucros/dividendos de uma mesma PJ no mês acima de (R$)',
    },
    STATUS_EX: { planejado: 'Planejado', aberto: 'Aberto', encerrado: 'Encerrado' },

    async exercicio(area) {
        const ex = IRPF.exercicios.find(x => x.id === IRPF.exercicioId);
        if (!ex) { area.innerHTML = '<p class="vazio">Nenhum exercício selecionado.</p>'; return; }
        const adm = IRPF.papel === 'administrador', dis = adm ? '' : 'disabled';
        const lia = ex.limiares_alerta || {};
        const linhas = (lista, chave, rot) => (lista || []).map(x => `<div class="doc" data-l="${chave}">
            <input type="number" min="1" max="12" step="1" value="${IRPF.esc(x[chave] ?? '')}" aria-label="${rot}" style="width:80px" data-k ${dis}>
            <input type="date" value="${IRPF.esc(x.data || '')}" aria-label="Data" data-d ${dis}>
            ${adm ? '<button type="button" class="btn btn-mini" data-rm>Remover</button>' : ''}</div>`).join('');
        area.innerHTML = `
          <form class="cartao" id="formEx"><h3>Exercício ${ex.exercicio} (ano-calendário ${ex.ano_calendario})</h3>
            ${adm ? '' : '<p style="font-size:12.5px;color:var(--muted)">Somente o administrador altera estes parâmetros.</p>'}
            <div class="form-grade">
              ${IRPF.campo('Início da entrega', 'ini', ex.entrega_inicio || '', { tipo: 'date', extra: dis })}
              ${IRPF.campo('Fim da entrega', 'fim', ex.entrega_fim || '', { tipo: 'date', extra: dis })}
              ${IRPF.campo('Referência normativa (nº da IN RFB)', 'ref', ex.referencia_normativa || '', { extra: dis })}
              ${IRPF.selecao('Situação do exercício', 'st', Object.entries(this.STATUS_EX), ex.status, { extra: dis })}</div>
            <h3 style="margin-top:16px">Lotes de restituição</h3>
            <div id="lotes">${linhas(ex.lotes_restituicao, 'lote', 'Número do lote')}</div>
            ${adm ? '<button type="button" class="btn btn-mini" id="addLote">+ Lote</button>' : ''}
            <h3 style="margin-top:16px">Vencimentos das cotas</h3>
            <div id="cotasv">${linhas(ex.cotas_vencimentos, 'cota', 'Número da cota')}</div>
            ${adm ? '<button type="button" class="btn btn-mini" id="addCota">+ Cota</button>' : ''}
            <h3 style="margin-top:16px">Limiares de alerta da triagem</h3>
            <p style="font-size:12.5px;color:var(--muted)">Só disparam o alerta se o valor estiver preenchido. São alertas operacionais, não cálculo de imposto.</p>
            <div class="form-grade">${Object.entries(this.LIMIARES).map(([k, t]) =>
                IRPF.campo(t, 'lia_' + k, lia[k]?.valor ?? '', { tipo: 'moeda', extra: dis })).join('')}</div>
            <label style="display:flex;gap:8px;margin:8px 0"><input type="checkbox" name="conf" ${Object.values(lia).some(v => v && v.confirmar_na_norma) ? '' : 'checked'} ${dis}> Valores conferidos na norma</label>
            <h3 style="margin-top:16px">Limites de obrigatoriedade (JSON)</h3>
            <div class="campo"><textarea name="lob" rows="5" class="mono" aria-label="Limites de obrigatoriedade em JSON" ${dis}>${IRPF.esc(JSON.stringify(ex.limites_obrigatoriedade || {}, null, 2))}</textarea></div>
            <label style="display:flex;gap:8px;margin:8px 0"><input type="checkbox" name="parametrizado" ${ex.aguardando_in_rfb ? '' : 'checked'} ${dis}> Parâmetros definidos conforme a IN publicada (remove o aviso “aguardando a IN”)</label>
            ${adm ? '<button class="btn btn-primario" type="submit">Salvar exercício</button>' : ''}</form>`;
        if (!adm) return;
        if (IRPF.ExercicioIN) IRPF.ExercicioIN.montar(area, ex);
        const nova = (id, chave) => {
            const d = document.createElement('div'); d.className = 'doc'; d.dataset.l = chave;
            d.innerHTML = `<input type="number" min="1" max="12" step="1" aria-label="Número" style="width:80px" data-k><input type="date" aria-label="Data" data-d><button type="button" class="btn btn-mini" data-rm>Remover</button>`;
            document.getElementById(id).appendChild(d);
        };
        document.getElementById('addLote').onclick = () => nova('lotes', 'lote');
        document.getElementById('addCota').onclick = () => nova('cotasv', 'cota');
        area.addEventListener('click', e => { if (e.target.matches('[data-rm]')) e.target.closest('.doc').remove(); });
        const ler = id => [...document.querySelectorAll(`#${id} .doc`)].map(r => ({ [r.dataset.l]: Number(r.querySelector('[data-k]').value), data: r.querySelector('[data-d]').value }))
            .filter(x => x[Object.keys(x)[0]] > 0 && x.data);
        document.getElementById('formEx').onsubmit = async e => {
            e.preventDefault(); const f = e.target;
            try {
                let lob; try { lob = JSON.parse(f.lob.value || '{}'); } catch { throw new Error('Limites de obrigatoriedade: JSON inválido.'); }
                if (lob === null || typeof lob !== 'object' || Array.isArray(lob)) throw new Error('Limites de obrigatoriedade deve ser um objeto JSON.');
                if (f.ini.value && f.fim.value && f.fim.value < f.ini.value) throw new Error('O fim da entrega não pode ser antes do início.');
                const novosLia = { ...lia };
                for (const k of Object.keys(this.LIMIARES)) {
                    const v = f['lia_' + k].value;
                    novosLia[k] = { ...(lia[k] || {}), valor: IRPF.num(v), confirmar_na_norma: !f.conf.checked };
                }
                const campos = {
                    entrega_inicio: f.ini.value || null, entrega_fim: f.fim.value || null,
                    referencia_normativa: f.ref.value.trim() || null, status: f.st.value,
                    lotes_restituicao: ler('lotes'), cotas_vencimentos: ler('cotasv'),
                    limiares_alerta: novosLia, limites_obrigatoriedade: lob, aguardando_in_rfb: !f.parametrizado.checked,
                    updated_at: new Date().toISOString(),
                };
                const { error } = await IRPF.sb.from('irpf_exercicios').update(campos).eq('id', ex.id);
                if (error) throw error;
                Object.assign(ex, campos); IRPF.aviso('');
                IRPF.avisar('Exercício salvo.'); this.exercicio(area);
            } catch (x) { IRPF.falha(x); }
        };
    },
});
