// IRPF — importação da Instrução Normativa da RFB na aba "Exercício".
// Lê o PDF/TXT (ou texto colado), PROPÕE valores (referência, prazo de entrega, lotes, cotas, limites de
// obrigatoriedade) e mostra a prévia com o trecho de origem. Nada é gravado aqui: ao aplicar, os campos do
// formulário são preenchidos e o administrador revisa e clica em "Salvar exercício".
// A leitura é heurística (o texto das INs varia); por isso a conferência humana é obrigatória.
IRPF.ExercicioIN = {
    MESES: { janeiro: 1, fevereiro: 2, 'março': 3, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12 },
    PDFJS: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
    PDFJS_WORKER: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
    DATA_RE: '(\\d{1,2})\\s*(?:º|°|o)?\\s+de\\s+(janeiro|fevereiro|mar[çc]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)(?:\\s+de\\s+(\\d{4}))?',
    // Chaves dos limites de obrigatoriedade reconhecidas (ordem importa: a primeira que casar vence).
    CLASSES: [
        ['rendimentos_tributaveis', 'Rendimentos tributáveis no ano', /tribut[áa]veis/i],
        ['rendimentos_isentos_exclusivos', 'Rendimentos isentos, não tributáveis ou de tributação exclusiva', /(isentos|n[ãa]o tribut[áa]veis|tributa[çc][ãa]o exclusiva)/i],
        ['receita_rural', 'Receita bruta da atividade rural', /(receita bruta|rural)/i],
        ['bens_direitos', 'Bens e direitos (posse ou propriedade)', /(bens|direitos)/i],
        ['ganho_capital', 'Ganho de capital / alienação de bens', /(alien|ganho de capital)/i],
    ],

    normalizar(t) { return String(t || '').replace(/­/g, '').replace(/[ \t ]+/g, ' ').replace(/\s*\n\s*/g, ' ').trim(); },
    iso(d, m, a, anoPadrao) {
        const mes = this.MESES[String(m).toLowerCase().replace('ç', 'ç')] || this.MESES[String(m).toLowerCase().replace('ç', 'c')];
        const ano = a ? Number(a) : anoPadrao; const dia = Number(d);
        if (!mes || !ano || dia < 1 || dia > 31) return null;
        return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
    },
    trecho(t, i, antes = 70, depois = 140) { return (i > antes ? '…' : '') + t.slice(Math.max(0, i - antes), i + depois).trim() + '…'; },
    moeda(s) { return Number(String(s).replace(/\./g, '').replace(',', '.')); },

    // Texto → lista de propostas. Função pura (testável sem DOM).
    analisar(texto, anoEntrega) {
        const t = this.normalizar(texto), itens = [], ano = Number(anoEntrega) || new Date().getFullYear();
        const D = () => new RegExp(this.DATA_RE, 'gi');
        const add = it => itens.push({ id: 'i' + itens.length, ...it });

        // 1) Referência normativa
        const mr = /Instru[çc][ãa]o Normativa\s+RFB\s+n[º°o.]*\s*([\d.]+)\s*,?\s*de\s+(\d{1,2})\s*(?:º|°)?\s+de\s+([a-zçã]+)\s+de\s+(\d{4})/i.exec(t);
        if (mr) add({ tipo: 'ref', rotulo: 'Referência normativa', valor: `Instrução Normativa RFB nº ${mr[1]}, de ${mr[2]} de ${mr[3]} de ${mr[4]}`, trecho: this.trecho(t, mr.index) });

        // 2) Prazo de entrega: duas datas na janela que segue "a partir d…" perto de "declaração"
        const reIni = /a partir d[ea]s?\b/gi; let m;
        while ((m = reIni.exec(t))) {
            const jan = t.slice(m.index, m.index + 420);
            if (!/(declara[çc][ãa]o|entrega|apresenta)/i.test(t.slice(Math.max(0, m.index - 250), m.index + 420))) continue;
            const ds = [...jan.matchAll(D())]; if (ds.length < 2) continue;
            const ini = this.iso(ds[0][1], ds[0][2], ds[0][3], ano), fim = this.iso(ds[1][1], ds[1][2], ds[1][3], Number(ds[1][3]) || ano);
            if (ini && fim && fim >= ini) { add({ tipo: 'entrega', rotulo: 'Prazo de entrega da declaração', valor: { ini, fim }, trecho: this.trecho(t, m.index) }); break; }
        }

        // 3) Lotes de restituição e 4) cotas: "1º lote ... 29 de maio", "1ª quota ... 29 de maio de 2026"
        const lista = (re, tipo, rot, chave) => {
            const vistos = new Set(), saida = []; let x;
            while ((x = re.exec(t))) {
                const n = Number(x[1]); if (!(n >= 1 && n <= 12) || vistos.has(n)) continue;
                const jan = t.slice(x.index, x.index + 200), d = new RegExp(this.DATA_RE, 'i').exec(jan); if (!d) continue;
                const iso = this.iso(d[1], d[2], d[3], ano); if (!iso) continue;
                vistos.add(n); saida.push({ [chave]: n, data: iso, _i: x.index });
            }
            if (saida.length) add({ tipo, rotulo: rot, valor: saida.sort((a, b) => a[chave] - b[chave]).map(({ _i, ...r }) => r), trecho: this.trecho(t, saida[0]._i) });
        };
        lista(/(\d{1,2})\s*[ªº°a]?\s*lote\b/gi, 'lotes', 'Lotes de restituição', 'lote');
        lista(/(\d{1,2})\s*[ªº°a]?\s*(?:quota|cota)\b/gi, 'cotas', 'Vencimentos das cotas', 'cota');
        const mq = /(?:em at[ée]|at[ée])\s+(\d{1,2}|oito|sete|seis|cinco|quatro|tr[êe]s)\s*(?:\([a-zê]+\)\s*)?(?:quotas|cotas)/i.exec(t);
        if (mq && !itens.some(i => i.tipo === 'cotas')) add({ tipo: 'info', rotulo: 'Número máximo de cotas (informativo; as datas não vieram no texto)', valor: mq[1], trecho: this.trecho(t, mq.index) });

        // 5) Limites de obrigatoriedade: valores em R$ perto do trecho "obrigada a apresentar"
        const ini = t.search(/obrigad[oa]s?\s+a\s+apresentar|est[ãa]o\s+obrigad/i);
        const base = ini >= 0 ? t.slice(ini, ini + 5000) : t, off = ini >= 0 ? ini : 0;
        const limites = {}, vistosL = new Set(); let n = 0, v; const reV = /R\$\s*([\d.]+,\d{2})/g;
        while ((v = reV.exec(base)) && n < 12) {
            const ctx = base.slice(Math.max(0, v.index - 220), v.index);
            const cl = this.CLASSES.slice().sort((a, b) => 0).map(c => ({ c, p: ctx.search(c[2]) })).filter(o => o.p >= 0).sort((a, b) => b.p - a.p)[0];   // a mais próxima do valor
            const valor = this.moeda(v[1]); let chave = cl ? cl.c[0] : 'outro_' + (n + 1), desc = cl ? cl.c[1] : 'Valor citado na IN (classifique)';
            const k = chave + '|' + valor; if (vistosL.has(k)) continue; vistosL.add(k);
            if (limites[chave]) chave = chave + '_' + (n + 1);
            limites[chave] = { valor, descricao: desc, fonte: 'IN RFB (importado)' }; n++;
            add({ tipo: 'limite', rotulo: `Limite: ${desc}`, valor: { chave, valor }, trecho: this.trecho(base, v.index, 150, 60), _off: off });
        }
        return itens;
    },

    // ---------- Leitura de arquivo ----------
    async carregarPdfJs() {
        if (window.pdfjsLib) return window.pdfjsLib;
        await new Promise((ok, no) => { const s = document.createElement('script'); s.src = this.PDFJS; s.onload = ok; s.onerror = () => no(new Error('Não foi possível carregar o leitor de PDF (verifique a conexão).')); document.head.appendChild(s); });
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = this.PDFJS_WORKER;
        return window.pdfjsLib;
    },
    async lerArquivo(arq) {
        if (arq.size > 25 * 1024 * 1024) throw new Error('Arquivo acima de 25 MB.');
        if (/\.txt$/i.test(arq.name) || arq.type === 'text/plain') return arq.text();
        if (!/\.pdf$/i.test(arq.name) && arq.type !== 'application/pdf') throw new Error('Envie o PDF ou TXT da Instrução Normativa, ou cole o texto.');
        const pdfjs = await this.carregarPdfJs();
        const pdf = await pdfjs.getDocument({ data: new Uint8Array(await arq.arrayBuffer()) }).promise;
        let out = '';
        for (let p = 1; p <= pdf.numPages; p++) {
            const c = await (await pdf.getPage(p)).getTextContent();
            out += c.items.map(i => i.str + (i.hasEOL ? '\n' : ' ')).join('') + '\n';
        }
        if (this.normalizar(out).length < 200) throw new Error('Não foi possível extrair texto do PDF (pode ser imagem escaneada). Cole o texto da norma no campo ao lado.');
        return out;
    },

    // ---------- Interface ----------
    montar(area, ex) {
        const sec = document.createElement('div'); sec.className = 'cartao'; sec.id = 'cartaoIN';
        sec.innerHTML = `<h3>Importar a Instrução Normativa</h3>
          <p style="font-size:12.5px;color:var(--muted);margin:0 0 8px">Quando a IN for publicada, envie o PDF (ou cole o texto). O sistema <strong>propõe</strong> referência, prazo de entrega, lotes, cotas e limites de obrigatoriedade; você confere cada item antes de aplicar e ainda precisa salvar o exercício. Nada é gravado automaticamente.</p>
          <div class="form-grade"><div class="campo"><label for="inArq">Arquivo (PDF ou TXT)</label><input type="file" id="inArq" accept=".pdf,.txt,application/pdf,text/plain"></div>
            <div class="campo largo"><label for="inTxt">…ou cole o texto da IN</label><textarea id="inTxt" rows="4" aria-label="Texto da Instrução Normativa"></textarea></div></div>
          <button type="button" class="btn btn-primario" id="inAnalisar">Analisar</button>`;
        area.prepend(sec);
        sec.querySelector('#inAnalisar').onclick = async ev => {
            const b = ev.currentTarget; b.disabled = true;
            try {
                const arq = sec.querySelector('#inArq').files[0];
                const texto = arq ? await this.lerArquivo(arq) : sec.querySelector('#inTxt').value;
                if (this.normalizar(texto).length < 50) throw new Error('Selecione um arquivo ou cole o texto da norma.');
                const itens = this.analisar(texto, ex.exercicio);
                if (!itens.length) throw new Error('Nenhum parâmetro reconhecido no texto. Confira se é a IN do exercício ou preencha manualmente.');
                await this.previa(itens, area);
            } catch (e) { IRPF.falha(e); } finally { b.disabled = false; }
        };
    },
    descrever(it) {
        const f = IRPF.fmtData;
        if (it.tipo === 'entrega') return `${f(it.valor.ini)} a ${f(it.valor.fim)}`;
        if (it.tipo === 'lotes') return it.valor.map(x => `${x.lote}º lote: ${f(x.data)}`).join(' · ');
        if (it.tipo === 'cotas') return it.valor.map(x => `${x.cota}ª cota: ${f(x.data)}`).join(' · ');
        if (it.tipo === 'limite') return IRPF.moedaTxt ? 'R$ ' + IRPF.moedaTxt(it.valor.valor) : String(it.valor.valor);
        return String(it.valor);
    },
    async previa(itens, area) {
        const html = `<p style="font-size:12.5px;color:var(--muted)">Confira cada proposta com o trecho da norma. Desmarque o que não estiver correto. O que for aplicado <strong>substitui</strong> o valor atual do campo correspondente (lotes e cotas são substituídos por inteiro).</p>
          ${itens.map(it => `<label class="doc" style="display:block;margin-bottom:8px;${it.tipo === 'info' ? 'opacity:.8' : ''}">
            ${it.tipo === 'info' ? '<span class="chip chip-neutro">Informativo</span>' : `<input type="checkbox" name="${it.id}" checked>`}
            <strong>${IRPF.esc(it.rotulo)}</strong><br><span>${IRPF.esc(this.descrever(it))}</span><br>
            <small style="color:var(--muted)">“${IRPF.esc(it.trecho)}”</small></label>`).join('')}`;
        const ok = await IRPF.dialogo('Conferir parâmetros da IN', html, {
            ok: 'Aplicar nos campos',
            aoEnviar: form => {
                const marcados = itens.filter(i => i.tipo !== 'info' && form.elements[i.id] && form.elements[i.id].checked);
                if (!marcados.length) { IRPF.avisar('Nenhum item marcado.', 'erro'); return false; }
                this.aplicar(marcados, area);
            } });
        if (ok) IRPF.avisar('Campos preenchidos. Revise e clique em “Salvar exercício”.');
    },
    // Preenche o formulário (não grava).
    aplicar(itens, area) {
        const f = area.querySelector('#formEx'); if (!f) return;
        const set = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
        const linhas = (id, chave, lista) => {
            const c = area.querySelector('#' + id); c.innerHTML = '';
            lista.forEach(x => {
                const d = document.createElement('div'); d.className = 'doc'; d.dataset.l = chave;
                d.innerHTML = `<input type="number" min="1" max="12" step="1" aria-label="Número" style="width:80px" data-k><input type="date" aria-label="Data" data-d><button type="button" class="btn btn-mini" data-rm>Remover</button>`;
                d.querySelector('[data-k]').value = x[chave]; d.querySelector('[data-d]').value = x.data; c.appendChild(d);
            });
        };
        let lob = null;
        for (const it of itens) {
            if (it.tipo === 'ref') set(f.ref, it.valor);
            else if (it.tipo === 'entrega') { set(f.ini, it.valor.ini); set(f.fim, it.valor.fim); }
            else if (it.tipo === 'lotes') linhas('lotes', 'lote', it.valor);
            else if (it.tipo === 'cotas') linhas('cotasv', 'cota', it.valor);
            else if (it.tipo === 'limite') {
                if (!lob) { try { lob = JSON.parse(f.lob.value || '{}') || {}; } catch { lob = {}; } }
                lob[it.valor.chave] = { valor: it.valor.valor, descricao: it.rotulo.replace(/^Limite: /, ''), fonte: 'IN RFB (importado)' };
            }
        }
        if (lob) f.lob.value = JSON.stringify(lob, null, 2);
    },
};
