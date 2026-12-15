// IRPF — página pública de captação (link do e-mail da campanha).
// Sem login: o acesso é só pelas 3 funções do banco que exigem o token do link. Nenhuma tabela é lida aqui.
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = id => document.getElementById(id);
const TOKEN = (new URLSearchParams(location.search).get('t') || '').trim();
const so = v => String(v || '').replace(/\D/g, '');
function cpfValido(v) {
    const c = so(v); if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
    for (const n of [9, 10]) { let s = 0; for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i); if ((s * 10 % 11) % 10 !== Number(c[n])) return false; }
    return true;
}
const fmtCpf = v => { const c = so(v).slice(0, 11); return c.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2'); };
const fmtTel = v => { const d = so(v).slice(0, 11); if (d.length <= 2) return d ? `(${d}` : ''; if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`; const k = d.length > 10 ? 7 : 6; return `(${d.slice(0, 2)}) ${d.slice(2, k)}-${d.slice(k)}`; };
const alerta = (m, tipo = 'erro') => { const a = $('alerta'); a.hidden = !m; a.textContent = m || ''; a.className = 'cli-alerta ' + tipo; };
const tela = id => ['carregando', 'invalido', 'inicio', 'formCad', 'docs', 'fim'].forEach(x => $(x).hidden = x !== id);
const CATEGORIAS = { informe_rendimentos: 'Comprovante de rendimentos anual', informe_bancario: 'Informe bancário / investimentos', financeiro: 'Documento financeiro',
    saude: 'Despesas médicas', educacao: 'Despesas com educação', declaracao_anterior: 'Declaração / recibo do ano anterior', bens: 'Bens e direitos', outros: 'Outros documentos' };
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let msgFinal = '';
const linkProc = 'procuracao-ecac.html?t=' + encodeURIComponent(TOKEN);
['lnkProc', 'lnkProc2'].forEach(i => { const a = $(i); if (a) a.href = linkProc; });
$('d_cat').innerHTML = Object.entries(CATEGORIAS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
function docs(msg, final) { msgFinal = final; $('docsMsg').textContent = msg; tela('docs'); alerta(''); }

// Envia um arquivo por vez à função pública (o token do link é a única credencial; o servidor valida tudo de novo).
async function enviarDocs() {
    alerta('');
    const arqs = [...$('d_arq').files];
    if (!arqs.length) return alerta('Selecione ao menos um arquivo.');
    const cat = $('d_cat').value, btn = $('btDocs'); btn.disabled = true;
    for (const f of arqs) {
        const li = document.createElement('li'); li.textContent = `${f.name}: enviando…`; $('d_lista').appendChild(li);
        if (f.size > 10 * 1024 * 1024) { li.textContent = `${f.name}: acima de 10 MB (não enviado)`; continue; }
        if (!/\.(pdf|jpe?g|png)$/i.test(f.name)) { li.textContent = `${f.name}: formato não aceito (use PDF, JPG ou PNG)`; continue; }
        const fd = new FormData(); fd.append('t', TOKEN); fd.append('categoria', cat); fd.append('arquivo', f);
        try {
            const r = await fetch(SUPABASE_URL + '/functions/v1/irpf-captacao-upload', { method: 'POST', headers: { apikey: SUPABASE_KEY }, body: fd });
            const j = await r.json().catch(() => ({}));
            li.textContent = r.ok && j.ok ? `✓ ${f.name} enviado (${CATEGORIAS[cat]})` : `${f.name}: ${j.erro || 'não foi possível enviar'}`;
        } catch (_) { li.textContent = `${f.name}: falha de conexão, tente de novo`; }
    }
    $('d_arq').value = ''; btn.disabled = false;
}
$('btDocs').onclick = enviarDocs;
$('btConcluir').onclick = () => fim(msgFinal);
const fim = msg => { $('fimMsg').textContent = msg; tela('fim'); alerta(''); };
const erroTxt = e => (e && e.message) ? e.message.replace(/^.*?:\s*/, '') : 'Não foi possível concluir. Tente novamente em instantes.';
let dados = null;

async function recusar() {
    const { error } = await sb.rpc('irpf_captacao_recusar', { p_token: TOKEN });
    if (error) return alerta(erroTxt(error));
    fim('Tudo bem! Registramos que você não tem interesse e não enviaremos novos convites desta campanha. Obrigado pelo retorno.');
}

(async () => {
    if (!/^[0-9a-f]{32}$/.test(TOKEN)) return tela('invalido');
    const { data, error } = await sb.rpc('irpf_captacao_obter', { p_token: TOKEN });
    if (error || !data) return tela('invalido');
    dados = data;
    $('exercicio').textContent = data.exercicio ? `(exercício ${data.exercicio})` : '';
    $('ola').textContent = `Olá, ${data.nome}!`;
    if (data.cadastrado) return docs('Já recebemos o seu cadastro. Se quiser, envie abaixo os seus documentos.', 'Obrigado! Nossa equipe entrará em contato com a proposta.');
    if (data.resposta === 'sem_interesse') return fim('Você informou que não tem interesse. Se mudar de ideia, fale com a SCONT.');
    $('f_nome').value = data.nome || ''; $('f_email').value = data.email || '';
    $('perfis').innerHTML = (data.perfis || []).map(p => `<label><input type="checkbox" name="perfis" value="${p.codigo.replace(/[^a-z0-9_]/gi, '')}"> <span></span></label>`).join('');
    [...$('perfis').querySelectorAll('span')].forEach((s, i) => s.textContent = data.perfis[i].nome);
    // Botões do e-mail: "Tenho interesse" abre direto o formulário; "Não tenho interesse" pede a confirmação
    // na página (um clique no link nunca registra recusa sozinho: antivírus de e-mail abrem links).
    const acao = new URLSearchParams(location.search).get('a');
    if (acao === 'sim') { tela('formCad'); $('f_cpf').focus(); return; }
    tela('inicio');
    if (acao === 'nao') alerta('Para confirmar que você não tem interesse, clique em “Não tenho interesse” abaixo.');
})();

$('btInteresse').onclick = () => { alerta(''); tela('formCad'); $('f_cpf').focus(); };
$('btSem').onclick = recusar;
$('btVoltar').onclick = () => { alerta(''); tela('inicio'); };
$('f_cpf').addEventListener('input', e => { e.target.value = fmtCpf(e.target.value); });
$('f_whats').addEventListener('input', e => { e.target.value = fmtTel(e.target.value); });

$('formCad').addEventListener('submit', async e => {
    e.preventDefault(); alerta('');
    const f = e.target;
    if (f.nome.value.trim().length < 3) return alerta('Informe o nome completo.');
    if (!cpfValido(f.cpf.value)) return alerta('CPF inválido. Confira os números.');
    if (!f.data_nascimento.value) return alerta('Informe a data de nascimento.');
    if (!/^\S+@\S+\.\S+$/.test(f.email.value.trim())) return alerta('Informe um e-mail válido.');
    if (f.whatsapp.value && !(so(f.whatsapp.value).length >= 10)) return alerta('WhatsApp incompleto. Informe DDD e número.');
    if (!f.consentimento.checked) return alerta('Marque a autorização para continuar.');
    const btn = $('btEnviar'); btn.disabled = true;
    const { data, error } = await sb.rpc('irpf_captacao_confirmar', { p_token: TOKEN, p_dados: {
        nome: f.nome.value.trim(), cpf: so(f.cpf.value), data_nascimento: f.data_nascimento.value, email: f.email.value.trim(),
        whatsapp: so(f.whatsapp.value), perfis: [...f.querySelectorAll('[name=perfis]:checked')].map(i => i.value), consentimento: true } });
    btn.disabled = false;
    if (error) return alerta(erroTxt(error));
    docs(data && data.ja_cadastrado ? 'Já recebemos o seu cadastro.' : 'Cadastro recebido! Nossa equipe vai preparar a sua proposta e entrar em contato em breve.',
        'Obrigado pelo interesse! Nossa equipe entrará em contato com a proposta. Você pode voltar a este link para enviar mais documentos.');
});
