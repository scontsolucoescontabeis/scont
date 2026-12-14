// IRPF — URL assinada de curta duração para um documento do processo, com auditoria.
// O acesso é decidido pela RLS do próprio usuário (ele só enxerga documentos que pode ver);
// o service_role é usado apenas para assinar a URL e gravar o evento de auditoria.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const resp = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const VALIDADE_SEGUNDOS = 300; // máximo permitido: 600

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return resp(405, { erro: "Método não permitido" });

  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return resp(401, { erro: "Não autenticado" });

  const url = Deno.env.get("SUPABASE_URL")!;
  const usuario = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: u, error: eu } = await usuario.auth.getUser();
  if (eu || !u?.user) return resp(401, { erro: "Sessão inválida" });

  // Aceita documento_id (checklist) ou entregavel_id (arquivos entregues ao cliente).
  let corpo: { documento_id?: string; entregavel_id?: string; cobranca_id?: string } = {};
  try { corpo = await req.json(); } catch { /* corpo inválido */ }
  const uuid = /^[0-9a-f-]{36}$/i;
  const docId = String(corpo.documento_id ?? ""), entId = String(corpo.entregavel_id ?? ""), cobId = String(corpo.cobranca_id ?? "");
  if (!uuid.test(docId) && !uuid.test(entId) && !uuid.test(cobId)) return resp(400, { erro: "documento_id, entregavel_id ou cobranca_id inválido" });

  // RLS do usuário: se ele não enxerga o registro (cliente só vê entregável publicado), não há arquivo para ele.
  // cobranca_id = comprovante de pagamento (RLS: financeiro/coordenação ou o próprio cliente)
  const { data: cob } = uuid.test(cobId)
    ? await usuario.from("irpf_cobrancas").select("id, processo_id, comprovante_path").eq("id", cobId).maybeSingle()
    : { data: null };
  const { data: doc0 } = uuid.test(cobId) ? { data: null } : uuid.test(entId)
    ? await usuario.from("irpf_entregaveis").select("id, processo_id, arquivo_path, removido_em").eq("id", entId).maybeSingle()
    : await usuario.from("irpf_processo_documentos").select("id, processo_id, arquivo_path").eq("id", docId).maybeSingle();
  const doc = cob ? { id: cob.id, processo_id: cob.processo_id, arquivo_path: cob.comprovante_path } : doc0;
  // deno-lint-ignore no-explicit-any
  if (!doc || !doc.arquivo_path || (doc as any).removido_em) return resp(404, { erro: "Arquivo não encontrado" });
  const detalhe = cob ? { cobranca_id: doc.id } : uuid.test(entId) ? { entregavel_id: doc.id } : { documento_id: doc.id };

  // Bloqueio de download sem pagamento: só para o cliente e só se o exercício estiver configurado assim.
  const { data: papel } = await usuario.rpc("irpf_papel");
  if (!papel && !cob) {
    const { data: proc } = await usuario.from("irpf_processos")
      .select("irpf_exercicios(bloquear_download_sem_pagamento)").eq("id", doc.processo_id).maybeSingle();
    // deno-lint-ignore no-explicit-any
    const bloqueia = (proc as any)?.irpf_exercicios?.bloquear_download_sem_pagamento === true;
    if (bloqueia) {
      const { data: cob } = await usuario.from("irpf_cobrancas").select("status").eq("processo_id", doc.processo_id);
      const quitado = (cob ?? []).length > 0 && (cob ?? []).every((c: { status: string }) => ["pago", "cortesia"].includes(c.status));
      if (!quitado) return resp(402, { erro: "Download liberado após a confirmação do pagamento" });
    }
  }

  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: assinada, error: es } = await admin.storage.from("irpf-documentos")
    .createSignedUrl(doc.arquivo_path, VALIDADE_SEGUNDOS);
  if (es || !assinada) return resp(500, { erro: "Falha ao gerar o link" });

  const { error: ea } = await admin.rpc("irpf_registrar_evento", {
    p_acao: "download_documento", p_processo: doc.processo_id,
    p_detalhes: { ...detalhe, validade_s: VALIDADE_SEGUNDOS }, p_usuario: u.user.id,
  });
  if (ea) return resp(500, { erro: "Falha ao registrar a auditoria; link não liberado" }); // sem auditoria, sem link

  return resp(200, { url: assinada.signedUrl, expira_em_s: VALIDADE_SEGUNDOS });
});
