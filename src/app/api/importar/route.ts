import { createHash } from "node:crypto";
import { exigirSessao, respostaDeErro } from "@/lib/supabase/servidor";
import { importarArquivo } from "@/lib/importacao";
import { carregarRegras } from "@/lib/servidor/dados";
import { gravarImportados } from "@/lib/servidor/operacoes";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX = 10 * 1024 * 1024;
const TIPOS_OK = /\.(pdf|csv|ofx|txt)$/i;
const NOMES: Record<string, string> = { conta_nubank: "Extrato Nubank", cartao_nubank: "Fatura Nubank", cartao_inter: "Fatura Inter" };
const MIME: Record<string, string> = { pdf: "application/pdf", csv: "text/csv", ofx: "application/x-ofx", txt: "text/plain" };

/**
 * Recebe um extrato ou fatura, guarda o arquivo original no armazenamento privado,
 * lê os lançamentos e coloca cada um no mês certo. Repetidos são ignorados.
 * O arquivo NÃO é enviado para a IA.
 */
export async function POST(req: Request) {
  try {
    const { sb, user } = await exigirSessao();
    const form = await req.formData();
    const arq = form.get("arquivo");
    if (!(arq instanceof File)) return Response.json({ erro: "Nenhum arquivo." }, { status: 400 });
    if (arq.size > MAX) return Response.json({ erro: "Arquivo grande demais (máximo 10 MB)." }, { status: 400 });
    if (!TIPOS_OK.test(arq.name)) return Response.json({ erro: "Envie PDF, CSV ou OFX." }, { status: 400 });
    const bytes = new Uint8Array(await arq.arrayBuffer());
    const sha = createHash("sha256").update(bytes).digest("hex");
    const nome = arq.name.replace(/[^\p{L}\p{N} ._()-]/gu, "_").slice(0, 120);

    const [regras, perfil] = await Promise.all([carregarRegras(sb), sb.from("perfil").select("titular").maybeSingle()]);
    let imp;
    try {
      imp = await importarArquivo(nome, bytes, { regrasPessoais: regras, titular: perfil.data?.titular ?? "" });
    } catch (e) {
      return Response.json({ erro: e instanceof Error && /Formato|reconhec/i.test(e.message) ? e.message : "Não consegui ler esse arquivo. É um extrato ou fatura do Nubank/Inter (PDF), ou um CSV/OFX?" }, { status: 422 });
    }
    if (!imp.lancamentos.length) return Response.json({ erro: "Não encontrei lançamentos nesse arquivo." }, { status: 422 });

    // documento original: guardado no armazenamento privado (pasta da própria usuária), uma vez só
    const ext = nome.split(".").pop()!.toLowerCase();
    const caminho = `${user.id}/documentos/${sha}.${ext}`;
    let doc = (await sb.from("documentos").select("id").eq("sha256", sha).maybeSingle()).data as { id: string } | null;
    if (!doc) {
      const up = await sb.storage.from("privado").upload(caminho, bytes, { contentType: MIME[ext] ?? "application/octet-stream", upsert: true });
      if (up.error) throw new Error(up.error.message);
      const r = await sb.from("documentos").insert({
        nome, storage_path: caminho, sha256: sha, fonte: imp.resultado.fonte, linhas: imp.lancamentos.length,
        valido: imp.resultado.validacao.ok, detalhes: imp.resultado.validacao.detalhes,
      }).select("id").single();
      if (r.error) throw new Error(r.error.message);
      doc = r.data as { id: string };
    }

    const feito = await gravarImportados(sb, imp.lancamentos, doc.id, `${NOMES[imp.resultado.fonte] ?? "Arquivo"} “${nome}”`);
    return Response.json({
      ...feito,
      conferido: imp.resultado.validacao.ok,
      aviso: imp.resultado.validacao.ok ? null : "Os totais do arquivo não bateram com a soma dos lançamentos. Vale conferir este documento.",
    });
  } catch (e) {
    return respostaDeErro(e);
  }
}
