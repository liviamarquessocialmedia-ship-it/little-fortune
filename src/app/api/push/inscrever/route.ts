import { z } from "zod";
import { exigirSessao, respostaDeErro } from "@/lib/supabase/servidor";

const Inscricao = z.object({ endpoint: z.string().url().startsWith("https://").max(1000), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) });

export async function POST(req: Request) {
  try {
    const { sb } = await exigirSessao();
    const p = Inscricao.safeParse(await req.json());
    if (!p.success) return Response.json({ erro: "Inscrição inválida." }, { status: 400 });
    const r = await sb.from("push_inscricoes").upsert({ endpoint: p.data.endpoint, p256dh: p.data.keys.p256dh, auth: p.data.keys.auth }, { onConflict: "endpoint" });
    if (r.error) throw new Error(r.error.message);
    return Response.json({ ok: true });
  } catch (e) {
    return respostaDeErro(e);
  }
}

export async function DELETE(req: Request) {
  try {
    const { sb } = await exigirSessao();
    const { endpoint } = (await req.json()) as { endpoint?: string };
    if (endpoint) await sb.from("push_inscricoes").delete().eq("endpoint", endpoint);
    return Response.json({ ok: true });
  } catch (e) {
    return respostaDeErro(e);
  }
}
