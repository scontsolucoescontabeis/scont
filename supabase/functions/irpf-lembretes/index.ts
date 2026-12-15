// IRPF — comunicações por e-mail ao cliente (Fase 6; WhatsApp fica para depois da decisão do canal).
// Dois modos:
//  • "cron"  : chamada diária agendada (pg_cron). Envia lembretes de pendência e de cobrança vencida,
//              respeitando a cadência definida pela SCONT em irpf_config.cadencia_lembretes
//              ({"dias_entre": N, "maximo": M}, como a tela Parâmetros grava). Sem cadência definida, NÃO envia nada.
//  • "manual": equipe (administrador/coordenador/atendimento) envia um aviso de um processo.
// Todo envio (ou falha) é registrado em irpf_comunicacoes. O texto nunca leva CPF, valores nem senha.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const resp = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const PORTAL = Deno.env.get("IRPF_CLIENTE_URL") ||
  "https://scontsolucoescontabeis.github.io/scont/Projeto%20IR/cliente/index.html";

const MODELOS: Record<string, { assunto: string; titulo: string; mensagem: string }> = {
  lembrete_pendencia: {
    assunto: "IRPF — precisamos de informações suas",
    titulo: "Seu Imposto de Renda está aguardando você",
    mensagem: "Há itens pendentes na sua declaração de Imposto de Renda. Entre na sua área para enviar os documentos ou responder à equipe.",
  },
  lembrete_cobranca: {
    assunto: "IRPF — honorários em aberto",
    titulo: "Honorários em aberto",
    mensagem: "Consta um pagamento em aberto referente à sua declaração. Se já pagou, envie o comprovante pela sua área; se tiver dúvidas, fale com a equipe.",
  },
  previa: {
    assunto: "IRPF — sua prévia está pronta",
    titulo: "A prévia da sua declaração está pronta",
    mensagem: "Preparamos a prévia da sua declaração. Entre na sua área para conferir e aprovar antes da transmissão.",
  },
  entrega: {
    assunto: "IRPF — sua declaração foi entregue",
    titulo: "Declaração entregue",
    mensagem: "Sua declaração foi transmitida e os documentos finais estão disponíveis na sua área.",
  },
  aviso: {
    assunto: "IRPF — aviso da sua declaração",
    titulo: "Aviso sobre a sua declaração",
    mensagem: "Há uma atualização sobre a sua declaração. Entre na sua área para ver os detalhes.",
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return resp(405, { erro: "Método não permitido" });

  const url = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, service);
  let corpo: { modo?: string; processo_id?: string; tipo?: string } = {};
  try { corpo = await req.json(); } catch { /* corpo vazio */ }

  async function enviar(proc: { id: string; contribuinte_id: string }, c: { nome: string; email: string | null }, tipo: string, por: string | null) {
    const m = MODELOS[tipo];
    let status = "enviado", erro: string | null = null;
    try {
      const r = await fetch(`${url}/functions/v1/enviar-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${service}` },
        body: JSON.stringify({
          destinatario: c.email, nomeDestinatario: c.nome, assunto: m.assunto,
          params: { tipo: "irpf_comunicado", titulo: m.titulo, mensagem: m.mensagem, link: PORTAL },
        }),
      });
      if (!r.ok) { status = "falhou"; erro = `envio recusado (${r.status})`; }
    } catch (_e) { status = "falhou"; erro = "falha de rede no envio"; }
    await admin.from("irpf_comunicacoes").insert({
      processo_id: proc.id, contribuinte_id: proc.contribuinte_id, canal: "email", tipo, template: tipo,
      status, erro, enviado_por: por, enviado_em: status === "enviado" ? new Date().toISOString() : null,
    });
    if (status === "enviado") await admin.rpc("irpf_registrar_evento", { p_acao: "comunicacao_enviada", p_processo: proc.id, p_detalhes: { canal: "email", tipo }, p_usuario: por });
    return status;
  }

  // ---------- Manual (equipe) ----------
  if (corpo.modo === "manual") {
    const auth = req.headers.get("Authorization") ?? "";
    if (!auth.startsWith("Bearer ")) return resp(401, { erro: "Não autenticado" });
    const usuario = createClient(url, anon, { global: { headers: { Authorization: auth } } });
    const { data: u } = await usuario.auth.getUser();
    if (!u?.user) return resp(401, { erro: "Sessão inválida" });
    const { data: papel } = await usuario.rpc("irpf_papel");
    if (!["administrador", "coordenador", "atendimento"].includes(papel)) return resp(403, { erro: "Sem permissão" });
    const tipo = String(corpo.tipo ?? "");
    if (!MODELOS[tipo]) return resp(400, { erro: "Tipo de comunicação inválido" });
    // A RLS do chamador decide se ele enxerga o processo.
    const { data: p } = await usuario.from("irpf_processos").select("id, contribuinte_id").eq("id", String(corpo.processo_id ?? "")).maybeSingle();
    if (!p) return resp(404, { erro: "Processo não encontrado" });
    const { data: c } = await admin.from("irpf_contribuintes").select("nome, email, ativo").eq("id", p.contribuinte_id).single();
    if (!c?.ativo) return resp(409, { erro: "Contribuinte inativo" });
    if (!c.email) return resp(409, { erro: "Contribuinte sem e-mail cadastrado" });
    const st = await enviar(p, c, tipo, u.user.id);
    return st === "enviado" ? resp(200, { ok: true }) : resp(502, { erro: "Não foi possível enviar o e-mail" });
  }

  // ---------- Cron (diário) ----------
  const { data: cfg } = await admin.from("irpf_config").select("valor").eq("chave", "cadencia_lembretes").maybeSingle();
  const cad = cfg?.valor as { dias_entre?: number; intervalo_dias?: number; maximo?: number } | null;
  const intervalo = Number(cad?.dias_entre ?? cad?.intervalo_dias), maximo = Number(cad?.maximo);
  if (!cad || !(intervalo >= 1) || !(maximo >= 1)) return resp(200, { ok: true, enviados: 0, motivo: "cadência não definida" });

  const hoje = new Date().toISOString().slice(0, 10);
  const alvos: { proc: { id: string; contribuinte_id: string }; tipo: string }[] = [];

  const { data: pend } = await admin.from("irpf_processos").select("id, contribuinte_id").eq("situacao", "pendente_cliente");
  (pend ?? []).forEach((p) => alvos.push({ proc: p, tipo: "lembrete_pendencia" }));

  const { data: cob } = await admin.from("irpf_cobrancas").select("processo_id, irpf_processos!inner(id, contribuinte_id, situacao)")
    .in("status", ["faturado", "pago_parcial", "inadimplente"]).lt("vencimento", hoje);
  (cob ?? []).forEach((c: any) => {
    const p = c.irpf_processos;
    if (p && p.situacao !== "cancelado" && !alvos.some((a) => a.proc.id === p.id && a.tipo === "lembrete_cobranca"))
      alvos.push({ proc: { id: p.id, contribuinte_id: p.contribuinte_id }, tipo: "lembrete_cobranca" });
  });

  let enviados = 0, ignorados = 0, falhas = 0;
  for (const a of alvos) {
    const { data: hist } = await admin.from("irpf_comunicacoes").select("enviado_em")
      .eq("processo_id", a.proc.id).eq("tipo", a.tipo).eq("status", "enviado").order("enviado_em", { ascending: false });
    const n = hist?.length ?? 0;
    const ultimo = hist?.[0]?.enviado_em ? new Date(hist[0].enviado_em).getTime() : 0;
    if (n >= maximo || (ultimo && Date.now() - ultimo < intervalo * 86400000 - 3600000)) { ignorados++; continue; }
    const { data: c } = await admin.from("irpf_contribuintes").select("nome, email, ativo").eq("id", a.proc.contribuinte_id).single();
    if (!c?.ativo || !c.email) { ignorados++; continue; }
    (await enviar(a.proc, c, a.tipo, null)) === "enviado" ? enviados++ : falhas++;
  }
  return resp(200, { ok: true, candidatos: alvos.length, enviados, ignorados, falhas });
});
