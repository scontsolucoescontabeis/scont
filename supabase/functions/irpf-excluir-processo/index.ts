// IRPF — exclusão de processo (somente administrador, em qualquer etapa).
// A RPC irpf_excluir_processo (RLS/papel no banco) apaga o processo e as dependências, grava a auditoria
// e devolve os caminhos dos arquivos; esta função apaga os arquivos do armazenamento com a service_role.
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

  let corpo: { processo_id?: string; motivo?: string } = {};
  try { corpo = await req.json(); } catch { /* inválido */ }
  const pid = String(corpo.processo_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(pid)) return resp(400, { erro: "processo_id inválido" });

  // Quem decide é o banco: só administrador passa.
  const { data, error } = await usuario.rpc("irpf_excluir_processo", { p_id: pid, p_motivo: String(corpo.motivo ?? "") });
  if (error) return resp(error.code === "42501" ? 403 : 422, { erro: error.message });

  const caminhos: string[] = Array.isArray(data?.arquivos) ? data.arquivos.filter((x: unknown) => typeof x === "string") : [];
  let falhas = 0;
  if (caminhos.length) {
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    for (let i = 0; i < caminhos.length; i += 100) {
      const { error: e } = await admin.storage.from("irpf-documentos").remove(caminhos.slice(i, i + 100));
      if (e) falhas += 1;
    }
  }
  return resp(200, { ok: true, retificadoras_excluidas: data?.retificadoras_excluidas ?? 0, arquivos: caminhos.length, arquivos_com_falha: falhas });
});
