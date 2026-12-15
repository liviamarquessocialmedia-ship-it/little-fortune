import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { TIPOS } from "../dominio";

/** Formato do backup (e da carga inicial). Datas AAAA-MM-DD, valores em centavos. */
const comp = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const int = z.number().int();
export const Backup = z.object({
  formato: z.literal("little-fortune"),
  versao: z.literal(1),
  perfil: z.object({ titular: z.string().nullable(), modo_discreto: z.boolean().optional(), hora_lembrete: int.optional() }).nullable().optional(),
  regras: z.array(z.object({
    ordem: int.optional(), padrao: z.string().min(1).max(2000), direcao: z.enum(["entrada", "saida", "qualquer"]).nullable().optional(),
    fonte: z.enum(["conta", "cartao", "manual"]).nullable().optional(), tipo: z.enum(TIPOS).nullable().optional(), categoria: z.string(),
    subcategoria: z.string().nullable().optional(), natureza: z.enum(["fixo", "variavel"]).nullable().optional(), essencial: z.boolean().nullable().optional(),
    a_partir_de: data.nullable().optional(), ate: data.nullable().optional(),
  })).default([]),
  metas: z.array(z.object({ ref: z.string(), nome: z.string(), tipo: z.enum(["intermediaria", "reserva", "outra"]), alvo_centavos: int.positive(), prazo: data.nullable(), ordem: int.optional() })).default([]),
  movimentos_meta: z.array(z.object({ meta_ref: z.string(), data, valor_centavos: int, origem: z.string().optional() })).default([]),
  contas_fixas: z.array(z.object({
    ref: z.string(), nome: z.string(), categoria: z.string(), valor_centavos: int.nonnegative(), dia_vencimento: int.min(1).max(31),
    padrao: z.string().nullable(), ativa: z.boolean().optional(), inicio: data.nullable().optional(), fim: data.nullable().optional(), ordem: int.optional(),
  })).default([]),
  pagamentos_fixos: z.array(z.object({ conta_ref: z.string(), competencia: comp, pago: z.boolean(), pago_em: data.nullable().optional() })).default([]),
  orcamento: z.array(z.object({ categoria: z.string(), limite_centavos: int.nonnegative(), competencia: comp.nullable() })).default([]),
  lancamentos: z.array(z.object({
    data, competencia: comp, fonte: z.enum(["conta", "cartao", "manual"]), conta: z.string().nullable(), descricao: z.string().max(500),
    valor_centavos: int, tipo: z.enum(TIPOS), categoria: z.string().nullable(), subcategoria: z.string().nullable(),
    natureza: z.enum(["fixo", "variavel"]).nullable(), essencial: z.boolean().nullable(), parcela: z.string().nullable(), origem: z.string(), chave: z.string(),
  })).default([]),
});
export type Backup = z.infer<typeof Backup>;

async function tudo(sb: SupabaseClient, tabela: string, colunas: string) {
  const out: Record<string, unknown>[] = [];
  for (let de = 0; ; de += 1000) {
    const { data: d, error } = await sb.from(tabela).select(colunas).range(de, de + 999);
    if (error) throw new Error(error.message);
    out.push(...(d as unknown as Record<string, unknown>[]));
    if (d.length < 1000) return out;
  }
}

export async function exportar(sb: SupabaseClient): Promise<Backup> {
  const [perfil, regras, metas, movs, fixas, pags, orc, lanc] = await Promise.all([
    sb.from("perfil").select("titular,modo_discreto,hora_lembrete").maybeSingle(),
    tudo(sb, "regras", "ordem,padrao,direcao,fonte,tipo,categoria,subcategoria,natureza,essencial,a_partir_de,ate"),
    tudo(sb, "metas", "id,nome,tipo,alvo_centavos,prazo,ordem"),
    tudo(sb, "movimentos_meta", "meta_id,data,valor_centavos,origem"),
    tudo(sb, "contas_fixas", "id,nome,categoria,valor_centavos,dia_vencimento,padrao,ativa,inicio,fim,ordem"),
    tudo(sb, "pagamentos_fixos", "conta_id,competencia,pago,pago_em"),
    tudo(sb, "orcamento", "categoria,limite_centavos,competencia"),
    tudo(sb, "lancamentos", "data,competencia,fonte,conta,descricao,valor_centavos,tipo,categoria,subcategoria,natureza,essencial,parcela,origem,chave"),
  ]);
  const n = (r: Record<string, unknown>) => ({ ...r, valor_centavos: r.valor_centavos == null ? undefined : Number(r.valor_centavos) });
  return Backup.parse({
    formato: "little-fortune", versao: 1, perfil: perfil.data ?? null, regras,
    metas: metas.map(({ id, ...m }) => ({ ...m, ref: id, alvo_centavos: Number(m.alvo_centavos) })),
    movimentos_meta: movs.map(({ meta_id, ...m }) => ({ ...n(m), meta_ref: meta_id })),
    contas_fixas: fixas.map(({ id, ...c }) => ({ ...n(c), ref: id })),
    pagamentos_fixos: pags.map(({ conta_id, ...p }) => ({ ...p, conta_ref: conta_id })),
    orcamento: orc.map((o) => ({ ...o, limite_centavos: Number(o.limite_centavos) })),
    lancamentos: lanc.map(n),
  });
}

/**
 * Restaura um backup sem apagar nada: só acrescenta o que ainda não existe
 * (lançamentos pela chave; metas e contas fixas pelo nome; regras só se ainda não houver nenhuma).
 */
export async function restaurar(sb: SupabaseClient, userId: string, b: Backup) {
  const conta = { lancamentos: 0, regras: 0, metas: 0, contas_fixas: 0, movimentos_meta: 0, orcamento: 0, pagamentos_fixos: 0 };
  const ok = <T,>(r: { data: T; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data; };
  const op = ok(await sb.from("operacoes").insert({ origem: "upload", resumo: "Restauração de backup" }).select("id").single()) as { id: string };
  const desfazer: { acao: "apagar"; tabela: string; ids: string[] }[] = [];
  const registra = (tabela: string, ids: string[]) => { if (ids.length) desfazer.push({ acao: "apagar", tabela, ids }); };

  if (b.perfil) ok(await sb.from("perfil").upsert({ user_id: userId, titular: b.perfil.titular, ...(b.perfil.modo_discreto != null ? { modo_discreto: b.perfil.modo_discreto } : {}), ...(b.perfil.hora_lembrete != null ? { hora_lembrete: b.perfil.hora_lembrete } : {}) }));

  const temRegras = (ok(await sb.from("regras").select("id").limit(1)) as unknown[]).length > 0;
  if (!temRegras && b.regras.length) {
    const r = ok(await sb.from("regras").insert(b.regras).select("id")) as { id: string }[];
    conta.regras = r.length; registra("regras", r.map((x) => x.id));
  }

  const metasAtuais = ok(await sb.from("metas").select("id,nome")) as { id: string; nome: string }[];
  const refMeta = new Map<string, string>();
  for (const m of b.metas) {
    const ja = metasAtuais.find((x) => x.nome === m.nome);
    if (ja) { refMeta.set(m.ref, ja.id); continue; }
    const { ref, ...resto } = m;
    const r = ok(await sb.from("metas").insert(resto).select("id").single()) as { id: string };
    refMeta.set(ref, r.id); conta.metas++;
  }
  const movsAtuais = ok(await sb.from("movimentos_meta").select("meta_id,data,valor_centavos")) as { meta_id: string; data: string; valor_centavos: number }[];
  const novosMovs = b.movimentos_meta.filter((m) => refMeta.has(m.meta_ref)).map(({ meta_ref, ...m }) => ({ ...m, meta_id: refMeta.get(meta_ref)!, origem: m.origem ?? "backup", operacao_id: op.id }))
    .filter((m) => !movsAtuais.some((x) => x.meta_id === m.meta_id && x.data === m.data && Number(x.valor_centavos) === m.valor_centavos));
  if (novosMovs.length) { const r = ok(await sb.from("movimentos_meta").insert(novosMovs).select("id")) as { id: string }[]; conta.movimentos_meta = r.length; registra("movimentos_meta", r.map((x) => x.id)); }

  const fixasAtuais = ok(await sb.from("contas_fixas").select("id,nome")) as { id: string; nome: string }[];
  const refConta = new Map<string, string>();
  for (const c of b.contas_fixas) {
    const ja = fixasAtuais.find((x) => x.nome === c.nome);
    if (ja) { refConta.set(c.ref, ja.id); continue; }
    const { ref, ...resto } = c;
    const r = ok(await sb.from("contas_fixas").insert(resto).select("id").single()) as { id: string };
    refConta.set(ref, r.id); conta.contas_fixas++;
  }
  const pags = b.pagamentos_fixos.filter((p) => refConta.has(p.conta_ref)).map(({ conta_ref, ...p }) => ({ ...p, conta_id: refConta.get(conta_ref)!, operacao_id: op.id }));
  if (pags.length) { const r = ok(await sb.from("pagamentos_fixos").upsert(pags, { onConflict: "conta_id,competencia", ignoreDuplicates: true }).select("id")) as { id: string }[]; conta.pagamentos_fixos = r.length; registra("pagamentos_fixos", r.map((x) => x.id)); }

  if (b.orcamento.length) {
    const r = ok(await sb.from("orcamento").upsert(b.orcamento, { onConflict: "user_id,categoria,competencia", ignoreDuplicates: true }).select("id")) as { id: string }[];
    conta.orcamento = r.length; registra("orcamento", r.map((x) => x.id));
  }

  const ids: string[] = [];
  for (let i = 0; i < b.lancamentos.length; i += 500) {
    const lote = b.lancamentos.slice(i, i + 500).map((l) => ({ ...l, operacao_id: op.id }));
    const r = ok(await sb.from("lancamentos").upsert(lote, { onConflict: "user_id,chave", ignoreDuplicates: true }).select("id")) as { id: string }[];
    ids.push(...r.map((x) => x.id));
  }
  conta.lancamentos = ids.length; registra("lancamentos", ids);

  const resumo = `Backup restaurado: ${conta.lancamentos} lançamentos, ${conta.metas} metas, ${conta.contas_fixas} contas fixas, ${conta.orcamento} limites de orçamento e ${conta.regras} regras novas.`;
  // movimentos e pagamentos dependem de metas/contas: ao desfazer, apagam-se primeiro (a lista é percorrida de trás para frente)
  ok(await sb.from("operacoes").update({ resumo, desfazer }).eq("id", op.id));
  return { operacaoId: op.id, resumo, conta };
}
