import { z } from "zod";
import { exigirSessao, respostaDeErro } from "@/lib/supabase/servidor";
import { TIPOS } from "@/lib/dominio";
import * as op from "@/lib/servidor/operacoes";

// Ações feitas pelos botões do painel (marcar conta paga, mudar orçamento, recategorizar, desfazer...).
const uuid = z.string().uuid();
const Corpo = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("marcarFixo"), contaId: uuid, competencia: z.string(), pago: z.boolean() }),
  z.object({ acao: z.literal("definirOrcamento"), categoria: z.string(), limiteCentavos: z.number().int(), competencia: z.string().nullable() }),
  z.object({ acao: z.literal("recategorizar"), ids: z.array(uuid).min(1).max(200), categoria: z.string(), subcategoria: z.string().nullable(), tipo: z.enum(TIPOS).nullable().optional() }),
  z.object({ acao: z.literal("excluir"), ids: z.array(uuid).min(1).max(200) }),
  z.object({ acao: z.literal("guardarNaMeta"), metaId: uuid, valorCentavos: z.number().int(), data: z.string(), retirar: z.boolean().optional() }),
  z.object({ acao: z.literal("salvarMeta"), id: uuid.nullable(), nome: z.string(), alvoCentavos: z.number().int(), prazo: z.string().nullable(), tipo: z.enum(["reserva", "intermediaria", "outra"]).nullable().optional() }),
  z.object({ acao: z.literal("lancar"), data: z.string(), descricao: z.string(), valorCentavos: z.number().int(), tipo: z.enum(["despesa", "receita", "entrada_pessoas", "reembolso"]), categoria: z.string().nullable(), competencia: z.string().nullable(), parcelas: z.number().int().nullable() }),
  z.object({ acao: z.literal("desfazer"), operacaoId: uuid }),
  z.object({ acao: z.literal("modoDiscreto"), ativo: z.boolean() }),
  z.object({ acao: z.literal("salvarFixa"), id: uuid.nullable(), nome: z.string(), categoria: z.string(), valorCentavos: z.number().int(), diaVencimento: z.number().int(), padrao: z.string().nullable() }),
  z.object({ acao: z.literal("arquivarFixa"), id: uuid }),
]);

export async function POST(req: Request) {
  try {
    const { sb, user } = await exigirSessao();
    const parsed = Corpo.safeParse(await req.json());
    if (!parsed.success) return Response.json({ erro: "Pedido inválido." }, { status: 400 });
    const c = parsed.data;
    if (c.acao === "modoDiscreto") {
      const r = await sb.from("perfil").upsert({ user_id: user.id, modo_discreto: c.ativo });
      if (r.error) throw new Error(r.error.message);
      return Response.json({ ok: true });
    }
    let feito: op.Feito;
    switch (c.acao) {
      case "marcarFixo": feito = await op.marcarFixo(sb, c.contaId, c.competencia, c.pago, "manual"); break;
      case "definirOrcamento": feito = await op.definirOrcamento(sb, c.categoria, c.limiteCentavos, c.competencia, "manual"); break;
      case "recategorizar": feito = await op.recategorizar(sb, c.ids, { categoria: c.categoria, subcategoria: c.subcategoria, tipo: c.tipo ?? null }, "manual"); break;
      case "excluir": feito = await op.excluirLancamentos(sb, c.ids, "manual"); break;
      case "guardarNaMeta": feito = await op.guardarNaMeta(sb, c.metaId, c.valorCentavos, c.data, "manual", c.retirar ?? false); break;
      case "salvarMeta": feito = await op.salvarMeta(sb, c.id, c, "manual"); break;
      case "salvarFixa": feito = await op.salvarFixa(sb, c.id, c, "manual"); break;
      case "arquivarFixa": feito = await op.arquivarFixa(sb, c.id, "manual"); break;
      case "lancar": feito = await op.registrarLancamento(sb, {
        data: c.data, descricao: c.descricao, valorCentavos: c.valorCentavos, tipo: c.tipo, competencia: c.competencia, parcelas: c.parcelas,
        categoria: c.tipo === "despesa" ? c.categoria ?? "Outros" : c.tipo === "receita" ? "Receitas" : c.tipo === "entrada_pessoas" ? "Entradas de pessoas" : c.categoria ?? "Reembolsos de terceiros",
        natureza: c.tipo === "despesa" ? "variavel" : null,
      }, "manual"); break;
      case "desfazer": feito = await op.desfazer(sb, c.operacaoId); break;
    }
    return Response.json(feito);
  } catch (e) {
    if (e instanceof op.Invalido) return Response.json({ erro: e.message }, { status: 400 });
    return respostaDeErro(e);
  }
}
