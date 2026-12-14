const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const alerta = (msg, tipo = 'erro') => { const a = document.getElementById('alerta'); a.hidden = !msg; a.textContent = msg || ''; a.className = 'cli-alerta ' + tipo; };
const base = new URL('definir-senha.html', location.href).href;

document.getElementById('formLogin').addEventListener('submit', async e => {
    e.preventDefault(); alerta('');
    const btn = document.getElementById('btnEntrar'); btn.disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: senha.value });
    if (error) { alerta('E-mail ou senha incorretos.'); btn.disabled = false; return; }
    // Só entra quem está ligado a um contribuinte do IRPF (a equipe usa o Portal SCONT).
    const { data } = await sb.rpc('irpf_cliente_termo');
    if (!data || !data.length) {
        await sb.auth.signOut();
        alerta('Este acesso não está liberado para a área do cliente do IRPF. Fale com a SCONT.');
        btn.disabled = false; return;
    }
    location.replace('portal.html');
});

document.getElementById('btnEsqueci').onclick = async () => {
    const em = email.value.trim();
    if (!em) return alerta('Digite o seu e-mail acima e clique novamente.', 'erro');
    await sb.auth.resetPasswordForEmail(em, { redirectTo: base });
    // Mesma resposta exista ou não o cadastro (não revela quem é cliente).
    alerta('Se o e-mail estiver cadastrado, você receberá um link para definir a senha.', 'ok');
};
