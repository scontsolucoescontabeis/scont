// IRPF — núcleo: sessão, papel, utilitários e navegação.
// A autorização real está no banco (RLS + RPCs); aqui só se esconde o que o papel não pode usar.
window.IRPF = {
    sb: null, auth: null, uid: null, papel: null,
    etapas: [], exercicios: [], perfis: [], equipe: [],
    exercicioId: null,

    PAPEIS: { administrador: 'Administrador', coordenador: 'Coordenador IR', preparador: 'Preparador',
              revisor: 'Revisor', atendimento: 'Atendimento', financeiro: 'Financeiro' },
    SITUACOES: { ativo: 'Ativo', pendente_cliente: 'Pendente do cliente', dispensado: 'Dispensado', cancelado: 'Cancelado' },
    TIPOS: { ajuste_original: 'Original', ajuste_retificadora: 'Retificadora', espolio_inicial: 'Espólio — inicial',
             espolio_intermediaria: 'Espólio — intermediária', espolio_final: 'Espólio — final', saida_definitiva: 'Saída definitiva' },
    PRIORIDADES: { baixa: 'Baixa', normal: 'Normal', alta: 'Alta', urgente: 'Urgente' },
    PROCURACAO: { nao_possui: 'Não possui', solicitada: 'Solicitada', ativa: 'Ativa', vencida: 'Vencida', revogada: 'Revogada' },

    esc(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },
    fmtData(iso) {
        if (!iso) return '—';
        const [a, m, d] = String(iso).slice(0, 10).split('-');
        return d && m && a ? `${d}/${m}/${a}` : '—';
    },
    fmtDataHora(iso) {
        if (!iso) return '—';
        const d = new Date(iso);
        return isNaN(d) ? '—' : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    },
    fmtBRL(v) {
        return v == null ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    },

    // ---- Máscaras (CPF, telefone e moeda) ----
    moedaTxt(v) { return v == null || v === '' || isNaN(Number(v)) ? '' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); },
    num(v) { const s = String(v ?? '').trim(); if (!s) return null; const n = Number(s.replace(/\./g, '').replace(',', '.')); return isNaN(n) ? null : n; },
    fmtTel(v) {
        const d = IRPF.soDigitos(v).slice(0, 11);
        if (d.length <= 2) return d.length ? `(${d}` : '';
        if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
        const k = d.length > 10 ? 7 : 6;
        return `(${d.slice(0, 2)}) ${d.slice(2, k)}-${d.slice(k)}`;
    },
    aplicarMascara(el) {
        const m = el.dataset && el.dataset.mask; if (!m) return;
        let v = el.value;
        if (m === 'cpf') v = IRPF.fmtCpf(v);
        else if (m === 'tel') v = IRPF.fmtTel(v);
        else if (m === 'moeda') {
            const d = IRPF.soDigitos(v).replace(/^0+/, '').padStart(3, '0');
            v = IRPF.soDigitos(v).replace(/^0+/, '') ? (Number(d.slice(0, -2) + '.' + d.slice(-2))).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
        }
        if (v !== el.value) el.value = v;
    },

    // ---- CPF ----
    soDigitos(v) { return String(v || '').replace(/\D/g, ''); },
    cpfValido(v) {
        const c = IRPF.soDigitos(v);
        if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
        for (const t of [9, 10]) {
            let s = 0;
            for (let i = 0; i < t; i++) s += Number(c[i]) * (t + 1 - i);
            const d = (s * 10) % 11 % 10;
            if (d !== Number(c[t])) return false;
        }
        return true;
    },
    fmtCpf(v) {
        const c = IRPF.soDigitos(v).slice(0, 11);
        return c.replace(/(\d{3})(\d{3})?(\d{3})?(\d{2})?/, (_, a, b, d, e) => a + (b ? '.' + b : '') + (d ? '.' + d : '') + (e ? '-' + e : ''));
    },
    mascararCpf(v) {
        const c = IRPF.soDigitos(v);
        return c.length === 11 ? `***.${c.slice(3, 6)}.${c.slice(6, 9)}-**` : '—';
    },
    soDigitosWhats(v) { return IRPF.soDigitos(v); },

    // ---- Interface ----
    avisar(msg, tipo = 'ok') {
        const caixa = document.getElementById('toasts');
        const el = document.createElement('div');
        el.className = `toast toast-${tipo}`;
        el.textContent = msg;
        caixa.appendChild(el);
        setTimeout(() => el.remove(), tipo === 'erro' ? 8000 : 3200);
    },
    // Traduz erros do banco (códigos IR001/IR002/42501) para texto de usuário.
    erroTexto(e) {
        if (!e) return 'Erro desconhecido';
        if (e.code === '42501') return 'Sem permissão para esta ação' + (e.message && !/row-level|policy/i.test(e.message) ? ': ' + e.message : '.');
        if (e.code === '23505') return 'Já existe um registro com estes dados (CPF duplicado?).';
        if (e.code === '23514') return 'Dados inválidos: ' + (e.message || '');
        return e.message || String(e);
    },
    falha(e) { IRPF.avisar(IRPF.erroTexto(e), 'erro'); console.error(e); },

    // Diálogo genérico. corpoHtml é montado com esc() por quem chama.
    dialogo(titulo, corpoHtml, { ok = 'Salvar', aoEnviar, aoAbrir } = {}) {
        return new Promise(resolve => {
            const dlg = document.createElement('dialog');
            dlg.className = 'dlg';
            dlg.innerHTML = `<form method="dialog"><h3>${IRPF.esc(titulo)}</h3>${corpoHtml}
              <div class="acoes"><button type="button" class="btn" data-x>Cancelar</button>
              <button type="submit" class="btn btn-primario">${IRPF.esc(ok)}</button></div></form>`;
            document.body.appendChild(dlg);
            const fechar = v => { dlg.close(); dlg.remove(); resolve(v); };
            dlg.querySelector('[data-x]').onclick = () => fechar(false);
            dlg.addEventListener('cancel', e => { e.preventDefault(); fechar(false); });
            dlg.querySelector('form').addEventListener('submit', async e => {
                e.preventDefault();
                const btn = dlg.querySelector('[type=submit]');
                btn.disabled = true;
                try {
                    const r = await aoEnviar(dlg.querySelector('form'));
                    if (r === false) { btn.disabled = false; return; }   // validação falhou: mantém aberto
                    fechar(true);
                } catch (err) { IRPF.falha(err); btn.disabled = false; }
            });
            dlg.showModal();
            if (aoAbrir) aoAbrir(dlg);
        });
    },
    confirmar(msg, ok = 'Confirmar') {
        return IRPF.dialogo('Confirmar', `<p>${IRPF.esc(msg)}</p>`, { ok, aoEnviar: () => true });
    },
    campo(rotulo, nome, valor = '', { tipo = 'text', obrigatorio = false, largo = false, extra = '' } = {}) {
        if (tipo === 'moeda') { tipo = 'text'; valor = IRPF.moedaTxt(valor); extra += ' data-mask="moeda" inputmode="numeric" placeholder="0,00" autocomplete="off"'; }
        return `<div class="campo${largo ? ' largo' : ''}"><label for="c_${nome}">${IRPF.esc(rotulo)}${obrigatorio ? ' *' : ''}</label>
          <input id="c_${nome}" name="${nome}" type="${tipo}" value="${IRPF.esc(valor)}" ${obrigatorio ? 'required' : ''} ${extra}>
          <span class="erro" data-erro="${nome}"></span></div>`;
    },
    selecao(rotulo, nome, opcoes, valor = '', { vazio = null, largo = false, extra = '' } = {}) {
        const ops = (vazio != null ? [['', vazio]] : []).concat(opcoes)
            .map(([v, t]) => `<option value="${IRPF.esc(v)}" ${String(v) === String(valor ?? '') ? 'selected' : ''}>${IRPF.esc(t)}</option>`).join('');
        return `<div class="campo${largo ? ' largo' : ''}"><label for="c_${nome}">${IRPF.esc(rotulo)}</label>
          <select id="c_${nome}" name="${nome}" ${extra}>${ops}</select></div>`;
    },
    erroCampo(form, nome, msg) {
        const el = form.querySelector(`[data-erro="${nome}"]`);
        if (el) el.textContent = msg || '';
    },

    nomeEquipe(uid) {
        const m = IRPF.equipe.find(x => x.user_id === uid);
        return m ? m.nome : (uid ? 'Usuário' : '—');
    },
    etapaNome(cod) {
        const e = IRPF.etapas.find(x => x.codigo === cod);
        return e ? `${String(cod).padStart(2, '0')} · ${e.nome}` : String(cod);
    },
    // O papel só decide o que mostrar; o banco recusa o resto.
    podeCriarProcesso() { return ['administrador', 'coordenador', 'atendimento'].includes(IRPF.papel); },
    podeEditarContribuinte() { return ['administrador', 'coordenador', 'atendimento'].includes(IRPF.papel); },

    carregando(on) { document.getElementById('carregando').hidden = !on; },
    aviso(msg) {
        const el = document.getElementById('aviso');
        el.hidden = !msg; el.textContent = msg || '';
    },

    async mostrar(tela, arg) {
        document.querySelectorAll('.menu-item').forEach(b => b.classList.toggle('ativo', b.dataset.tela === tela));
        const alvo = document.getElementById('tela');
        alvo.innerHTML = '';
        IRPF.carregando(true);
        try {
            if (tela === 'contribuintes') await IRPF.Contribuintes.render(alvo);
            else if (tela === 'campanhas') { if (!arg) IRPF.Campanhas.atual = null; await IRPF.Campanhas.render(alvo); }
            else if (tela === 'manual') await IRPF.Manual.render(alvo);
            else if (tela === 'auditoria') await IRPF.Auditoria.render(alvo);
            else if (tela === 'painel') await IRPF.Painel.render(alvo);
            else if (tela === 'financeiro') await IRPF.Financeiro.render(alvo);
            else if (tela === 'equipe') await IRPF.Equipe.render(alvo);
            else if (tela === 'processo') await IRPF.Processo.render(alvo, arg);
            else await IRPF.Processos.render(alvo);
        } catch (e) {
            alvo.innerHTML = `<p class="vazio">Não foi possível carregar esta tela: ${IRPF.esc(IRPF.erroTexto(e))}</p>`;
            console.error(e);
        } finally { IRPF.carregando(false); }
        document.getElementById('conteudo').focus({ preventScroll: true });
    },

    async iniciar() {
        document.addEventListener('input', e => IRPF.aplicarMascara(e.target));
        const auth = await PortalAuthGuard.init(1);
        if (!auth) return;
        document.getElementById('authOverlay')?.remove();
        IRPF.auth = auth;
        IRPF.sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
        IRPF.uid = (await IRPF.sb.auth.getUser()).data.user?.id || null;
        document.querySelectorAll('.menu-item').forEach(b => b.onclick = () => IRPF.mostrar(b.dataset.tela));

        const sb = IRPF.sb;
        const [papel, etapas, exercicios, perfis, equipe] = await Promise.all([
            sb.rpc('irpf_papel'),
            sb.from('irpf_etapas').select('*').order('codigo'),
            sb.from('irpf_exercicios').select('*').order('exercicio', { ascending: false }),
            sb.from('irpf_perfis').select('*').eq('ativo', true).order('nome'),
            sb.rpc('irpf_listar_equipe'),
        ]);
        IRPF.papel = papel.data || null;
        document.getElementById('papelAtual').textContent = IRPF.papel ? `Papel: ${IRPF.PAPEIS[IRPF.papel] || IRPF.papel}` : '';
        if (!IRPF.papel) {
            document.getElementById('tela').innerHTML = '<p class="vazio">Seu usuário tem acesso à ferramenta, mas ainda não tem um papel no IRPF. Peça ao administrador para cadastrá-lo na equipe.</p>';
            return;
        }
        IRPF.etapas = etapas.data || [];
        IRPF.exercicios = exercicios.data || [];
        IRPF.perfis = perfis.data || [];
        IRPF.equipe = equipe.data || [];
        if (equipe.error) IRPF.aviso('Lista da equipe indisponível: rode _sql/schema_irpf_front.sql no Supabase.');
        const aberto = IRPF.exercicios.find(x => x.status === 'aberto') || IRPF.exercicios[0];
        IRPF.exercicioId = aberto ? aberto.id : null;
        document.getElementById('menuCampanhas').hidden = !['administrador', 'coordenador', 'atendimento'].includes(IRPF.papel);
        document.getElementById('menuEquipe').hidden = IRPF.papel !== 'administrador';
        document.getElementById('menuAuditoria').hidden = IRPF.papel !== 'administrador';
        document.getElementById('menuFinanceiro').hidden = !['administrador', 'coordenador', 'financeiro'].includes(IRPF.papel);
        IRPF.mostrar('processos');
    },
};
IRPF.Contribuintes = {}; IRPF.Processos = {}; IRPF.Processo = {}; IRPF.Equipe = {}; IRPF.Financeiro = {}; IRPF.Painel = {}; IRPF.Manual = {}; IRPF.Campanhas = {}; IRPF.Auditoria = {};
