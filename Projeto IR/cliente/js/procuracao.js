// IRPF — página pública "como fornecer a procuração no e-CAC". Mostra os dados do outorgado (SCONT) vindos dos Parâmetros.
const T = (new URLSearchParams(location.search).get('t') || '').trim();
const caixa = document.getElementById('outorgado');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const semDados = () => { caixa.textContent = 'A nossa equipe vai enviar o nome e o CPF/CNPJ do outorgado para você preencher.'; };
if (/^[0-9a-f]{32}$/.test(T)) {
    document.getElementById('voltar').href = 'captacao.html?t=' + T + '&a=sim';
    window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY).rpc('irpf_captacao_obter', { p_token: T }).then(({ data }) => {
        const o = data && data.outorgado;
        if (o && o.documento) caixa.innerHTML = `<strong>${esc(o.nome || 'SCONT')}</strong><br>CPF/CNPJ: <strong>${esc(o.documento)}</strong>`;
        else semDados();
    }).catch(semDados);
} else { document.getElementById('voltar').hidden = true; semDados(); }
