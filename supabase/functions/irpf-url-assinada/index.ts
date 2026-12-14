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

  let documentoId = "";
  try { documentoId = String((await req.json()).documento_id ?? ""); } catch { /* corpo inválido */ }
  if (!/^[0-9a-f-]{36}$/i.test(documentoId)) return resp(400, { erro: "documento_id inválido" });

  // RLS do usuário: se ele não enxerga o documento, não há arquivo para ele.
  const { data: doc } = await usuario.from("irpf_processo_documentos")
    .select("id, processo_id, arquivo_path, descricao").eq("id", documentoId).maybeSingle();
  if (!doc || !doc.arquivo_path) return resp(404, { erro: "Documento não encontrado" });

  // Bloqueio de download sem pagamento: só para o cliente e só se o exercício estiver configurado assim.
  const { data: papel } = await usuario.rpc("irpf_papel");
  if (!papel) {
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
    p_detalhes: { documento_id: doc.id, validade_s: VALIDADE_SEGUNDOS }, p_usuario: u.user.id,
  });
  if (ea) return resp(500, { erro: "Falha ao registrar a auditoria; link não liberado" }); // sem auditoria, sem link

  return resp(200, { url: assinada.signedUrl, expira_em_s: VALIDADE_SEGUNDOS });
});
