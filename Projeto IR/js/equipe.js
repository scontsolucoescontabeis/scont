// IRPF — equipe: quem tem papel no módulo. Só administrador (a RLS também exige).
IRPF.Equipe = {
    async render(alvo) {
        const { data, error } = await IRPF.sb.rpc('irpf_listar_candidatos');
        if (error) throw error;
        const papeis = Object.entries(IRPF.PAPEIS).filter(([k]) => k !== 'administrador');
        alvo.innerHTML = `<div class="cab"><h2>Equipe IRPF<span class="sub">Usuários com a ferramenta liberada em Gerenciar Acessos. Administradores do portal já têm acesso total.</span></h2></div>
          <div class="tabela-wrap"><table class="tabela"><thead><tr><th>Usuário</th><th>Papel no IRPF</th><th>Ativo</th></tr></thead><tbody>
          ${data.length ? data.map(u => `<tr data-id="${u.user_id}"><td><strong>${IRPF.esc(u.nome)}</strong><br><small>${IRPF.esc(u.email)}</small></td>
            <td><select data-campo="papel" aria-label="Papel de ${IRPF.esc(u.nome)}"><option value="">Sem papel</option>
              ${papeis.map(([k, t]) => `<option value="${k}" ${u.papel === k ? 'selected' : ''}>${t}</option>`).join('')}</select></td>
            <td><input type="checkbox" data-campo="ativo" ${u.ativo !== false ? 'checked' : ''} ${u.papel ? '' : 'disabled'} aria-label="Ativo"></td></tr>`).join('')
            : '<tr><td colspan="3" class="vazio">Nenhum usuário com a ferramenta IRPF liberada.</td></tr>'}</tbody></table></div>`;
        alvo.querySelectorAll('tr[data-id]').forEach(tr => {
            const sel = tr.querySelector('[data-campo=papel]'), at = tr.querySelector('[data-campo=ativo]');
            const salvar = async () => {
                const uid = tr.dataset.id;
                const r = sel.value
                    ? await IRPF.sb.from('irpf_membros').upsert({ user_id: uid, papel: sel.value, ativo: at.checked, criado_por: IRPF.uid }, { onConflict: 'user_id' })
                    : await IRPF.sb.from('irpf_membros').update({ ativo: false }).eq('user_id', uid);   // sem papel = inativo (nada é apagado)
                if (r.error) return IRPF.falha(r.error);
                at.disabled = !sel.value; if (!sel.value) at.checked = false;
                IRPF.avisar('Equipe atualizada.');
            };
            sel.onchange = () => { if (sel.value) at.checked = true; salvar(); };
            at.onchange = salvar;
        });
    },
};
