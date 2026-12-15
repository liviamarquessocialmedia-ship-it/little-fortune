import { exigirSessao, respostaDeErro } from "@/lib/supabase/servidor";
import { Backup, restaurar } from "@/lib/servidor/backup";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const { sb, user } = await exigirSessao();
    const arq = (await req.formData()).get("arquivo");
    if (!(arq instanceof File) || arq.size > 20 * 1024 * 1024) return Response.json({ erro: "Envie o arquivo .json do backup (até 20 MB)." }, { status: 400 });
    let json: unknown;
    try { json = JSON.parse(await arq.text()); } catch { return Response.json({ erro: "O arquivo não é um JSON válido." }, { status: 400 }); }
    const p = Backup.safeParse(json);
    if (!p.success) return Response.json({ erro: "Esse arquivo não parece um backup do Little Fortune." }, { status: 400 });
    return Response.json(await restaurar(sb, user.id, p.data));
  } catch (e) {
    return respostaDeErro(e);
  }
}
