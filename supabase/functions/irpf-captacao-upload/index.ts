// IRPF — envio de documentos pelo cliente que confirmou interesse na captação (página pública, sem login).
// Segurança: o único "login" é o token secreto de 32 hex do link do e-mail. A função (service_role) só aceita
// token de destinatário que já virou processo; confere tamanho, tipo e assinatura real do arquivo (não confia no
// nome nem no Content-Type), limita a quantidade e grava no bucket privado irpf-documentos, na pasta
// {exercicio}/{contribuinte}/{processo}/documentos/. O arquivo vira um item "Captação — …" no checklist do processo.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const resp = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const CATEGORIAS: Record<string, string> = {
  informe_rendimentos: "Comprovante de rendimentos anual",
  informe_bancario: "Informe bancário / investimentos",
  financeiro: "Documento financeiro",
  saude: "Despesas médicas",
  educacao: "Despesas com educação",
  declaracao_anterior: "Declaração / recibo do ano anterior",
  bens: "Bens e direitos",
  outros: "Outros documentos",
};
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_DOCS = 30;

// Detecta o tipo pela assinatura (magic bytes). Retorna extensão e MIME ou null.
function tipoReal(b: Uint8Array): { ext: string; mime: string } | null {
  const h = (...x: number[]) => x.every((v, i) => b[i] === v);
  if (h(0x25, 0x50, 0x44, 0x46)) return { ext: "pdf", mime: "application/pdf" };
  if (h(0xff, 0xd8, 0xff)) return { ext: "jpg", mime: "image/jpeg" };
  if (h(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return { ext: "png", mime: "image/png" };
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return resp(405, { erro: "Método não permitido" });

  let form: FormData;
  try { form = await req.formData(); } catch { return resp(400, { erro: "Envio inválido." }); }
  const token = String(form.get("t") ?? "").trim();
  const categoria = String(form.get("categoria") ?? "");
  const arq = form.get("arquivo");
  if (!/^[0-9a-f]{32}$/.test(token)) return resp(400, { erro: "Link inválido." });
  if (!(categoria in CATEGORIAS)) return resp(400, { erro: "Escolha o tipo do documento." });
  if (!(arq instanceof File)) return resp(400, { erro: "Selecione um arquivo." });
  if (arq.size === 0) return resp(400, { erro: "Arquivo vazio." });
  if (arq.size > MAX_BYTES) return resp(413, { erro: "Arquivo acima de 10 MB." });

  const bytes = new Uint8Array(await arq.arrayBuffer());
  const tipo = tipoReal(bytes);
  if (!tipo) return resp(415, { erro: "Formato não aceito. Envie PDF, JPG ou PNG." });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: d } = await admin.from("irpf_campanha_destinatarios")
    .select("id, resposta, processo_id, contribuinte_id").eq("token", token).maybeSingle();
  if (!d || d.resposta !== "interessado" || !d.processo_id || !d.contribuinte_id) {
    return resp(403, { erro: "Confirme primeiro o seu interesse e o cadastro." });
  }
  const { data: p } = await admin.from("irpf_processos")
    .select("id, etapa_atual, situacao, contribuinte_id, irpf_exercicios(exercicio)").eq("id", d.processo_id).maybeSingle();
  // deno-lint-ignore no-explicit-any
  const ano = (p as any)?.irpf_exercicios?.exercicio;
  if (!p || !ano || p.contribuinte_id !== d.contribuinte_id) return resp(403, { erro: "Processo não encontrado." });
  if (p.situacao === "cancelado" || p.etapa_atual > 4) {
    return resp(409, { erro: "Este processo já avançou. Envie os documentos pela sua área do cliente ou fale com a SCONT." });
  }
  const { count } = await admin.from("irpf_processo_documentos").select("id", { count: "exact", head: true })
    .eq("processo_id", p.id).like("descricao", "Captação — %");
  if ((count ?? 0) >= MAX_DOCS) return resp(429, { erro: "Limite de documentos desta etapa atingido. Fale com a SCONT." });

  const path = `${ano}/${p.contribuinte_id}/${p.id}/documentos/captacao-${crypto.randomUUID()}.${tipo.ext}`;
  const { error: eu } = await admin.storage.from("irpf-documentos").upload(path, bytes, { contentType: tipo.mime, upsert: false });
  if (eu) return resp(500, { erro: "Não foi possível guardar o arquivo. Tente novamente." });

  const nome = arq.name.replace(/[\u0000-\u001f\u007f<>"'`]/g, "").slice(0, 100) || "arquivo";
  const { error: ei } = await admin.from("irpf_processo_documentos").insert({
    processo_id: p.id, descricao: `Captação — ${CATEGORIAS[categoria]}: ${nome}`, obrigatorio: false,
    status: "recebido", arquivo_path: path, enviado_em: new Date().toISOString(),
  });
  if (ei) { await admin.storage.from("irpf-documentos").remove([path]); return resp(500, { erro: "Não foi possível registrar o arquivo." }); }

  await admin.rpc("irpf_registrar_evento", {
    p_acao: "documento_captacao", p_processo: p.id, p_detalhes: { categoria, tipo: tipo.ext, bytes: bytes.length }, p_usuario: null });
  return resp(200, { ok: true, nome, categoria: CATEGORIAS[categoria] });
});
