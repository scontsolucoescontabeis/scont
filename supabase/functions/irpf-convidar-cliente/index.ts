// IRPF — convite do cliente para a área própria (login próprio, separado do Portal SCONT).
// Quem convida: administrador, coordenador ou atendimento. A função cria (ou reaproveita) o usuário do
// Supabase Auth, liga ao contribuinte (irpf_contribuintes.user_id) e dispara o e-mail para definir a senha.
// Nunca define nem envia senha; o cliente escolhe a dele pelo link.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const resp = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return resp(405, { erro: "Método não permitido" });

  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return resp(401, { erro: "Não autenticado" });
  const url = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const usuario = createClient(url, anon, { global: { headers: { Authorization: auth } } });
  const { data: u } = await usuario.auth.getUser();
  if (!u?.user) return resp(401, { erro: "Sessão inválida" });

  const { data: papel } = await usuario.rpc("irpf_papel");
  if (!["administrador", "coordenador", "atendimento"].includes(papel)) return resp(403, { erro: "Sem permissão para convidar clientes" });

  let corpo: { contribuinte_id?: string; redirect_para?: string } = {};
  try { corpo = await req.json(); } catch { /* inválido */ }
  const cid = String(corpo.contribuinte_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(cid)) return resp(400, { erro: "contribuinte_id inválido" });

  // A página de destino precisa ser a de definir senha do cliente (o Supabase ainda confere a lista de URLs permitidas).
  let redirect: string;
  try {
    const r = new URL(String(corpo.redirect_para ?? ""));
    if (!r.pathname.endsWith("/Projeto IR/cliente/definir-senha.html") && !r.pathname.endsWith("/Projeto%20IR/cliente/definir-senha.html")) throw new Error();
    redirect = r.toString();
  } catch { return resp(400, { erro: "redirect_para inválido" }); }

  // RLS do usuário: só convida contribuinte que ele enxerga.
  const { data: c } = await usuario.from("irpf_contribuintes").select("id, nome, email, user_id, ativo").eq("id", cid).maybeSingle();
  if (!c || !c.ativo) return resp(404, { erro: "Contribuinte não encontrado" });
  const email = String(c.email ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return resp(422, { erro: "Cadastre um e-mail válido para o contribuinte antes de convidar" });

  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let userId: string | null = null;
  const { data: ex } = await admin.rpc("irpf_usuario_por_email", { p_email: email });
  if (ex && ex.length) {
    if (ex[0].eh_equipe_ou_outro_portal) return resp(409, { erro: "Este e-mail já pertence a um usuário da equipe ou de outro portal. Use outro e-mail para o cliente." });
    userId = ex[0].user_id;
  } else {
    const { data: novo, error } = await admin.auth.admin.createUser({
      email, email_confirm: true, user_metadata: { origem: "irpf_cliente", nome: c.nome },
    });
    if (error || !novo?.user) return resp(500, { erro: "Não foi possível criar o acesso" });
    userId = novo.user.id;
  }

  // O e-mail não pode estar ligado a outro contribuinte de outro titular? Famílias podem compartilhar e-mail: permitido.
  const { error: eu } = await admin.from("irpf_contribuintes").update({ user_id: userId }).eq("id", cid);
  if (eu) return resp(500, { erro: "Não foi possível vincular o acesso ao contribuinte" });

  const publico = createClient(url, anon, { auth: { persistSession: false } });
  const { error: ee } = await publico.auth.resetPasswordForEmail(email, { redirectTo: redirect });
  if (ee) return resp(502, { erro: "Acesso criado, mas o e-mail não pôde ser enviado: " + ee.message, vinculado: true });

  await admin.rpc("irpf_registrar_evento", {
    p_acao: "convite_cliente", p_processo: null, p_detalhes: { contribuinte_id: cid }, p_usuario: u.user.id,
  });
  return resp(200, { ok: true, email_mascarado: email.replace(/^(.).*(@.*)$/, "$1***$2") });
});
