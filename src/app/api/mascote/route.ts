import { exigirSessao, respostaDeErro } from "@/lib/supabase/servidor";

// A imagem da mascote fica no armazenamento privado, na pasta da própria usuária.
export async function POST(req: Request) {
  try {
    const { sb, user } = await exigirSessao();
    const arq = (await req.formData()).get("imagem");
    if (!(arq instanceof File) || !/^image\/(png|jpeg|webp)$/.test(arq.type)) return Response.json({ erro: "Envie uma imagem PNG, JPG ou WebP." }, { status: 400 });
    if (arq.size > 2 * 1024 * 1024) return Response.json({ erro: "Imagem grande demais (máximo 2 MB)." }, { status: 400 });
    const caminho = `${user.id}/mascote/${Date.now()}.${arq.type.split("/")[1]}`;
    const up = await sb.storage.from("privado").upload(caminho, await arq.arrayBuffer(), { contentType: arq.type });
    if (up.error) throw new Error(up.error.message);
    const antigo = (await sb.from("perfil").select("mascote_path").maybeSingle()).data?.mascote_path as string | undefined;
    const r = await sb.from("perfil").upsert({ user_id: user.id, mascote_path: caminho });
    if (r.error) throw new Error(r.error.message);
    if (antigo) await sb.storage.from("privado").remove([antigo]);
    const url = (await sb.storage.from("privado").createSignedUrl(caminho, 3600)).data?.signedUrl ?? null;
    return Response.json({ url });
  } catch (e) {
    return respostaDeErro(e);
  }
}
