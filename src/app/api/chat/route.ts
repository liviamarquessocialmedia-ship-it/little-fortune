import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { exigirSessao, respostaDeErro } from "@/lib/supabase/servidor";
import { conversar, hojeBrasil } from "@/lib/servidor/cerejinha";

export const runtime = "nodejs";
export const maxDuration = 60;

const Corpo = z.object({ mensagem: z.string().trim().min(1).max(1000) });

export async function GET() {
  try {
    const { sb } = await exigirSessao();
    const { data, error } = await sb.from("chat_mensagens").select("id,papel,texto,operacao_id,criado_em").order("criado_em", { ascending: false }).limit(30);
    if (error) throw new Error(error.message);
    const ids = data.map((m) => m.operacao_id).filter(Boolean) as string[];
    const ops = ids.length ? ((await sb.from("operacoes").select("id,resumo,desfeita").in("id", ids)).data ?? []) : [];
    return Response.json({ mensagens: data.reverse(), operacoes: ops });
  } catch (e) {
    return respostaDeErro(e);
  }
}

export async function POST(req: Request) {
  try {
    const { sb } = await exigirSessao();
    const p = Corpo.safeParse(await req.json());
    if (!p.success) return Response.json({ erro: "Mensagem vazia ou longa demais." }, { status: 400 });
    if (!process.env.ANTHROPIC_API_KEY) return Response.json({ erro: "A chave da IA ainda não foi configurada (ANTHROPIC_API_KEY)." }, { status: 503 });

    const hist = (await sb.from("chat_mensagens").select("papel,texto").order("criado_em", { ascending: false }).limit(10)).data ?? [];
    await sb.from("chat_mensagens").insert({ papel: "usuario", texto: p.data.mensagem });

    let r;
    try {
      r = await conversar(sb, p.data.mensagem, hist.reverse(), hojeBrasil());
    } catch (e) {
      const msg = e instanceof Anthropic.RateLimitError ? "Muitas mensagens seguidas. Espere um minutinho e tente de novo."
        : e instanceof Anthropic.AuthenticationError ? "A chave da IA não foi aceita. Confira a ANTHROPIC_API_KEY na Vercel."
        : e instanceof Anthropic.APIError && e.status === 400 && /credit|billing|limit/i.test(e.message) ? "O limite de gastos da IA foi atingido no console da Anthropic."
        : e instanceof Anthropic.APIError ? "A IA está indisponível agora. Tente de novo em instantes."
        : null;
      if (!msg) throw e;
      return Response.json({ erro: msg }, { status: 502 });
    }
    const opId = r.acoes.find((a) => a.operacaoId)?.operacaoId ?? null;
    await sb.from("chat_mensagens").insert({ papel: "assistente", texto: r.texto.slice(0, 4000), operacao_id: opId });
    return Response.json(r);
  } catch (e) {
    return respostaDeErro(e);
  }
}
