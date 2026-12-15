import { timingSafeEqual } from "node:crypto";
import * as webpush from "web-push";
import { supabaseServico, env } from "@/lib/supabase/servidor";
import { carregarEstado } from "@/lib/servidor/dados";
import { hojeBrasil } from "@/lib/servidor/cerejinha";
import { dicas, mesesDoPeriodo, resumir, statusFixos } from "@/lib/financas";

export const runtime = "nodejs";

/**
 * Chamado 1x por dia pela Vercel (vercel.json). Protegido pelo CRON_SECRET.
 * Manda no máximo um lembrete por dia, e nunca o mesmo duas vezes.
 * No modo discreto, a tela de bloqueio mostra só "A Cerejinha tem um lembrete para você ♡", sem valores.
 */
export async function GET(req: Request) {
  const segredo = process.env.CRON_SECRET ?? "";
  const veio = req.headers.get("authorization") ?? "";
  const esperado = `Bearer ${segredo}`;
  if (!segredo || veio.length !== esperado.length || !timingSafeEqual(Buffer.from(veio), Buffer.from(esperado))) {
    return new Response("não autorizado", { status: 401 });
  }
  webpush.setVapidDetails(env("VAPID_SUBJECT"), env("NEXT_PUBLIC_VAPID_PUBLIC_KEY"), env("VAPID_PRIVATE_KEY"));
  const sb = supabaseServico();
  const hoje = hojeBrasil();
  const { data: inscricoes } = await sb.from("push_inscricoes").select("id,user_id,endpoint,p256dh,auth");
  const usuarios = [...new Set((inscricoes ?? []).map((i) => i.user_id as string))];
  let enviados = 0;

  for (const uid of usuarios) {
    const e = await carregarEstado(sb, uid);
    const comp = hoje.slice(0, 7);
    const resumoMes = resumir(e.lancamentos, e.movimentos, mesesDoPeriodo(+comp.slice(0, 4), +comp.slice(5, 7)));
    const fixos = statusFixos(e.fixas, e.pagamentos, e.lancamentos, comp);
    const lista = dicas({ hoje, resumoMes, orc: e.orcamento, fixos, metas: e.metas, movs: e.movimentos });
    const { data: ja } = await sb.from("lembretes_enviados").select("chave").eq("user_id", uid);
    const enviadas = new Set((ja ?? []).map((x) => x.chave as string));
    const dica = lista.find((d) => !enviadas.has(d.chave));
    if (!dica) continue;

    const corpo = e.perfil.modoDiscreto ? "A Cerejinha tem um lembrete para você ♡" : dica.texto;
    const payload = JSON.stringify({ title: "Little Fortune ♡", body: corpo, url: "/" });
    for (const i of (inscricoes ?? []).filter((x) => x.user_id === uid)) {
      try {
        await webpush.sendNotification({ endpoint: i.endpoint, keys: { p256dh: i.p256dh, auth: i.auth } }, payload, { TTL: 60 * 60 * 12 });
        enviados++;
      } catch (err) {
        const st = (err as { statusCode?: number }).statusCode;
        if (st === 404 || st === 410) await sb.from("push_inscricoes").delete().eq("id", i.id); // celular cancelou a inscrição
      }
    }
    await sb.from("lembretes_enviados").insert({ user_id: uid, chave: dica.chave });
  }
  return Response.json({ ok: true, enviados });
}
