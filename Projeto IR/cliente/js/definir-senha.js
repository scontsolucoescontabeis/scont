const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const alerta = (msg) => { const a = document.getElementById('alerta'); a.hidden = !msg; a.textContent = msg || ''; a.className = 'cli-alerta erro'; };
const mostrar = id => ['verificando', 'formSenha', 'pronto', 'invalido'].forEach(x => document.getElementById(x).hidden = x !== id);
let ok = false;
sb.auth.onAuthStateChange((ev, s) => { if (ev === 'PASSWORD_RECOVERY' && s) { ok = true; mostrar('formSenha'); } });
setTimeout(() => {
    const h = new URLSearchParams(location.hash.replace(/^#/, '')), q = new URLSearchParams(location.search);
    if (!ok) mostrar('invalido');
    if (h.get('error') || q.get('error')) mostrar('invalido');
}, 900);
document.getElementById('formSenha').addEventListener('submit', async e => {
    e.preventDefault(); alerta('');
    if (nova.value !== conf.value) return alerta('As senhas não conferem.');
    const { error } = await sb.auth.updateUser({ password: nova.value });
    if (error) return alerta(error.message);
    await sb.auth.signOut(); mostrar('pronto');
});
