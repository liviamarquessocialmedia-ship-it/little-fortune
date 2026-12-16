import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { brl, type Lancamento, type TipoMov, TIPOS } from "../dominio";
import { curto } from "../categorias";
import { deLanc, paraLanc } from "./dados";
import { casarComDigitados } from "../conciliacao";
import { normDesc } from "../regras";

/**
 * Toda alteração passa por aqui e fica registrada em `operacoes`, com o caminho de volta (Desfazer).
 * O texto de confirmação é montado pelo código, com os valores exatos gravados.
 */

type Passo = { acao: "apagar"; tabela: string; ids: string[] } | { acao: "restaurar"; tabela: string; linhas: Record<string, unknown>[] };
export type Origem = "chat" | "upload" | "manual";
export interface Feito { operacaoId: string; resumo: string; competencia?: string }

export class Invalido extends Error {}

const MAX = 100_000_00; // R$ 100 mil por lançamento: acima disso, provável erro de digitação
export function validarValor(v: unknown): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v <= 0 || v > MAX) throw new Invalido("Valor inválido.");
  return v;
}
export function validarData(d: unknown): string {
  if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d + "T12:00:00Z"))) throw new Invalido("Data inválida.");
  return d;
}
export function validarCompetencia(c: unknown): string {
  if (typeof c !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(c)) throw new Invalido("Mês inválido.");
  return c;
}
const texto = (s: unknown, max = 120) => {
  if (typeof s !== "string" || !s.trim()) throw new Invalido("Texto vazio.");
  return s.trim().slice(0, max);
};
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const mesAno = (c: string) => `${c.slice(5, 7)}/${c.slice(0, 4)}`;

async function ok<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}

async function abrir(sb: SupabaseClient, origem: Origem, resumo: string): Promise<string> {
  const r = await ok(sb.from("operacoes").insert({ origem, resumo }).select("id").single());
  return (r as { id: string }).id;
}
async function fechar(sb: SupabaseClient, id: string, resumo: string, passos: Passo[]) {
  await ok(sb.from("operacoes").update({ resumo, desfazer: passos }).eq("id", id));
}

export async function registrarLancamento(sb: SupabaseClient, a: {
  data: string; descricao: string; valorCentavos: number; tipo: TipoMov; categoria: string | null; subcategoria?: string | null;
  natureza?: "fixo" | "variavel" | null; essencial?: boolean | null;
  /** Mês em que conta no painel (ex.: compra no cartão que vem na fatura do mês seguinte). Padrão: o mês da data. */
  competencia?: string | null;
  /** Compra parcelada: o valor total é dividido e cada parcela entra num mês seguido, a partir da competência. */
  parcelas?: number | null;
}, origem: Origem): Promise<Feito> {
  const data = validarData(a.data), v = validarValor(a.valorCentavos);
  if (!TIPOS.includes(a.tipo)) throw new Invalido("Tipo inválido.");
  const comp0 = a.competencia ? validarCompetencia(a.competencia) : data.slice(0, 7);
  const n = a.parcelas ?? 1;
  if (!Number.isInteger(n) || n < 1 || n > 48) throw new Invalido("Número de parcelas inválido (de 1 a 48).");
  if (n > 1 && a.tipo !== "despesa") throw new Invalido("Só gastos podem ser parcelados.");
  if (v < n) throw new Invalido("Valor pequeno demais para tantas parcelas.");
  const opId = await abrir(sb, origem, "lançamento");
  const base = Math.floor(v / n), resto = v - base * n; // centavos que sobram vão para a 1ª parcela
  const desc = texto(a.descricao);
  const linhas = Array.from({ length: n }, (_, i) => {
    const vi = base + (i === 0 ? resto : 0);
    const l: Lancamento = {
      id: "", data, competencia: somarMeses(comp0, i), fonte: "manual", conta: null, descricao: desc,
      // manual: + é gasto (ou entrada, conforme o tipo); estorno e reembolso recebidos diminuem o consumo, então entram negativos
      valorCentavos: a.tipo === "estorno" || a.tipo === "reembolso" ? -vi : vi,
      tipo: a.tipo, categoria: a.categoria ? texto(a.categoria, 80) : null, subcategoria: a.subcategoria ? texto(a.subcategoria, 80) : null,
      natureza: a.natureza ?? null, essencial: a.essencial ?? null, parcela: n > 1 ? `${i + 1}/${n}` : null,
      origem: origem === "chat" ? "Cerejinha" : "Digitado", chave: `manual|${opId}|${i}`,
    };
    return paraLanc(l, { operacao_id: opId });
  });
  const r = (await ok(sb.from("lancamentos").insert(linhas).select("id"))) as { id: string }[];
  const ehEntrada = ["receita", "entrada_pessoas", "reembolso", "emprestimo_recebido"].includes(a.tipo);
  const quando = comp0 !== data.slice(0, 7) ? ` (conta em ${mesAno(comp0)})` : "";
  const resumo = ehEntrada
    ? `Entrada de ${brl(v)} registrada em ${dm(data)} (${desc})${quando}.`
    : n > 1
      ? `${desc}: ${brl(v)} em ${n}x em ${curto(a.categoria ?? "Outros")}, de ${mesAno(comp0)} a ${mesAno(somarMeses(comp0, n - 1))}.`
      : `${brl(v)} em ${curto(a.categoria ?? "Outros")}${a.subcategoria ? " › " + a.subcategoria : ""}, dia ${dm(data)}${quando}.`;
  await fechar(sb, opId, resumo, [{ acao: "apagar", tabela: "lancamentos", ids: r.map((x) => x.id) }]);
  return { operacaoId: opId, resumo, competencia: comp0 };
}

/** "2026-11" + 3 meses = "2027-02". */
function somarMeses(comp: string, k: number): string {
  const t = +comp.slice(0, 4) * 12 + (+comp.slice(5, 7) - 1) + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

export async function marcarFixo(sb: SupabaseClient, contaId: string, competencia: string, pago: boolean, origem: Origem): Promise<Feito> {
  validarCompetencia(competencia);
  const conta = (await ok(sb.from("contas_fixas").select("id,nome,valor_centavos").eq("id", contaId).maybeSingle())) as { id: string; nome: string; valor_centavos: number } | null;
  if (!conta) throw new Invalido("Conta fixa não encontrada.");
  const antes = (await ok(sb.from("pagamentos_fixos").select("*").eq("conta_id", contaId).eq("competencia", competencia).maybeSingle())) as Record<string, unknown> | null;
  const resumo = `${conta.nome} marcada como ${pago ? "paga" : "não paga"} em ${mesAno(competencia)}.`;
  const opId = await abrir(sb, origem, resumo);
  const hoje = new Date().toISOString().slice(0, 10);
  const r = (await ok(sb.from("pagamentos_fixos").upsert({ conta_id: contaId, competencia, pago, pago_em: pago ? hoje : null, operacao_id: opId }, { onConflict: "conta_id,competencia" }).select("id").single())) as { id: string };
  await fechar(sb, opId, resumo, [antes ? { acao: "restaurar", tabela: "pagamentos_fixos", linhas: [antes] } : { acao: "apagar", tabela: "pagamentos_fixos", ids: [r.id] }]);
  return { operacaoId: opId, resumo, competencia };
}

export async function definirOrcamento(sb: SupabaseClient, categoria: string, limite: number, competencia: string | null, origem: Origem): Promise<Feito> {
  const cat = texto(categoria, 80);
  if (!Number.isInteger(limite) || limite < 0 || limite > MAX) throw new Invalido("Limite inválido.");
  if (competencia) validarCompetencia(competencia);
  let q = sb.from("orcamento").select("*").eq("categoria", cat);
  q = competencia ? q.eq("competencia", competencia) : q.is("competencia", null);
  const antes = (await ok(q.maybeSingle())) as Record<string, unknown> | null;
  const resumo = `Orçamento de ${curto(cat)}: ${brl(limite)} ${competencia ? "em " + mesAno(competencia) : "por mês"}${antes ? ` (antes ${brl(Number(antes.limite_centavos))})` : ""}.`;
  const opId = await abrir(sb, origem, resumo);
  let r: { id: string };
  if (antes) r = (await ok(sb.from("orcamento").update({ limite_centavos: limite }).eq("id", antes.id as string).select("id").single())) as { id: string };
  else r = (await ok(sb.from("orcamento").insert({ categoria: cat, limite_centavos: limite, competencia }).select("id").single())) as { id: string };
  await fechar(sb, opId, resumo, [antes ? { acao: "restaurar", tabela: "orcamento", linhas: [antes] } : { acao: "apagar", tabela: "orcamento", ids: [r.id] }]);
  return { operacaoId: opId, resumo };
}

export async function guardarNaMeta(sb: SupabaseClient, metaId: string, valor: number, data: string, origem: Origem, retirar = false): Promise<Feito> {
  const v = validarValor(valor), d = validarData(data);
  const meta = (await ok(sb.from("metas").select("id,nome").eq("id", metaId).maybeSingle())) as { id: string; nome: string } | null;
  if (!meta) throw new Invalido("Meta não encontrada.");
  const resumo = retirar ? `${brl(v)} retirados de “${meta.nome}” (${dm(d)}).` : `${brl(v)} guardados em “${meta.nome}” (${dm(d)}).`;
  const opId = await abrir(sb, origem, resumo);
  const r = (await ok(sb.from("movimentos_meta").insert({ meta_id: metaId, data: d, valor_centavos: retirar ? -v : v, origem, operacao_id: opId }).select("id").single())) as { id: string };
  await fechar(sb, opId, resumo, [{ acao: "apagar", tabela: "movimentos_meta", ids: [r.id] }]);
  return { operacaoId: opId, resumo, competencia: d.slice(0, 7) };
}

export async function recategorizar(sb: SupabaseClient, ids: string[], a: { categoria: string; subcategoria: string | null; tipo?: TipoMov | null }, origem: Origem): Promise<Feito> {
  if (!ids.length || ids.length > 200) throw new Invalido("Nenhum lançamento escolhido.");
  if (a.tipo && !TIPOS.includes(a.tipo)) throw new Invalido("Tipo inválido.");
  const antes = (await ok(sb.from("lancamentos").select("*").in("id", ids))) as Record<string, unknown>[];
  if (!antes.length) throw new Invalido("Lançamentos não encontrados.");
  const novo: Record<string, unknown> = { categoria: texto(a.categoria, 80), subcategoria: a.subcategoria ? texto(a.subcategoria, 80) : null };
  if (a.tipo) novo.tipo = a.tipo;
  const resumo = `${antes.length} lançamento${antes.length > 1 ? "s" : ""} agora em ${curto(String(novo.categoria))}${novo.subcategoria ? " › " + novo.subcategoria : ""}.`;
  const opId = await abrir(sb, origem, resumo);
  await ok(sb.from("lancamentos").update(novo).in("id", antes.map((x) => x.id as string)));
  await fechar(sb, opId, resumo, [{ acao: "restaurar", tabela: "lancamentos", linhas: antes }]);
  return { operacaoId: opId, resumo };
}

export async function criarRegra(sb: SupabaseClient, r: { padrao: string; direcao: "entrada" | "saida" | "qualquer"; categoria: string; subcategoria: string | null; tipo: TipoMov | null }, origem: Origem): Promise<Feito> {
  const padrao = normDesc(texto(r.padrao, 120)).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); // texto literal, não expressão livre
  const resumo = `Daqui pra frente, “${r.padrao}” vai para ${curto(r.categoria)}${r.subcategoria ? " › " + r.subcategoria : ""}.`;
  const opId = await abrir(sb, origem, resumo);
  const x = (await ok(sb.from("regras").insert({ ordem: 10, padrao, direcao: r.direcao, categoria: texto(r.categoria, 80), subcategoria: r.subcategoria, tipo: r.tipo }).select("id").single())) as { id: string };
  await fechar(sb, opId, resumo, [{ acao: "apagar", tabela: "regras", ids: [x.id] }]);
  return { operacaoId: opId, resumo };
}

export async function excluirLancamentos(sb: SupabaseClient, ids: string[], origem: Origem): Promise<Feito> {
  const antes = (await ok(sb.from("lancamentos").select("*").in("id", ids))) as Record<string, unknown>[];
  if (!antes.length) throw new Invalido("Lançamentos não encontrados.");
  const resumo = `${antes.length} lançamento${antes.length > 1 ? "s" : ""} excluído${antes.length > 1 ? "s" : ""}.`;
  const opId = await abrir(sb, origem, resumo);
  await ok(sb.from("lancamentos").delete().in("id", antes.map((x) => x.id as string)));
  await fechar(sb, opId, resumo, [{ acao: "restaurar", tabela: "lancamentos", linhas: antes }]);
  return { operacaoId: opId, resumo };
}

/** Grava lançamentos importados; os que já existem (mesma chave) são ignorados. */
export async function gravarImportados(sb: SupabaseClient, ls: Lancamento[], documentoId: string | null, resumoBase: string): Promise<Feito & { novos: number; repetidos: number; meses: string[]; substituidos: number }> {
  const opId = await abrir(sb, "upload", resumoBase);
  const inseridos: { id: string; chave: string }[] = [];
  for (let i = 0; i < ls.length; i += 500) {
    const lote = ls.slice(i, i + 500).map((l) => paraLanc(l, { documento_id: documentoId, operacao_id: opId }));
    const r = (await ok(sb.from("lancamentos").upsert(lote, { onConflict: "user_id,chave", ignoreDuplicates: true }).select("id,chave"))) as { id: string; chave: string }[];
    inseridos.push(...r);
  }
  const ids = inseridos.map((x) => x.id);
  const meses = [...new Set(ls.map((l) => l.competencia))].sort();

  // o que ela digitou antes (gasto previsto ou anotado) e agora chegou no documento: fica o do documento, com a categoria dela
  const idPorChave = new Map(inseridos.map((x) => [x.chave, x.id]));
  const novos = ls.filter((l) => idPorChave.has(l.chave));
  const passos: Passo[] = ids.length ? [{ acao: "apagar", tabela: "lancamentos", ids }] : [];
  let substituidos = 0;
  if (novos.length) {
    const comps = [...new Set(novos.flatMap((l) => [l.competencia, somarMeses(l.competencia, -1), somarMeses(l.competencia, 1)]))];
    const linhasDig = (await ok(sb.from("lancamentos").select("*").eq("fonte", "manual").in("competencia", comps))) as Record<string, unknown>[];
    const pares = casarComDigitados(novos, linhasDig.map(deLanc));
    if (pares.length) {
      for (const [i, d] of pares) {
        if (d.categoria && ["despesa", "encargo"].includes(d.tipo)) {
          await ok(sb.from("lancamentos").update({ categoria: d.categoria, subcategoria: d.subcategoria }).eq("id", idPorChave.get(novos[i].chave)!));
        }
      }
      const sair = new Set(pares.map(([, d]) => d.id));
      await ok(sb.from("lancamentos").delete().in("id", [...sair]));
      passos.push({ acao: "restaurar", tabela: "lancamentos", linhas: linhasDig.filter((r) => sair.has(String(r.id))) });
      substituidos = pares.length;
    }
  }

  const freq = new Map<string, number>();
  for (const l of ls) freq.set(l.competencia, (freq.get(l.competencia) ?? 0) + 1);
  const principal = [...freq.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0]?.[0];
  const rep = ls.length - ids.length;
  const resumo = `${resumoBase}: ${ids.length} lançamento${ids.length === 1 ? "" : "s"} novo${ids.length === 1 ? "" : "s"}`
    + `${rep ? `, ${rep} já existia${rep === 1 ? "" : "m"}` : ""}`
    + `${substituidos ? `; ${substituidos} que você tinha digitado ${substituidos === 1 ? "foi trocado" : "foram trocados"} pelo do documento, sem contar duas vezes` : ""}.`;
  await fechar(sb, opId, resumo, passos);
  return { operacaoId: opId, resumo, competencia: principal, novos: ids.length, repetidos: rep, meses, substituidos };
}

const TABELAS = new Set(["lancamentos", "pagamentos_fixos", "orcamento", "movimentos_meta", "regras", "contas_fixas", "metas"]);

export async function desfazer(sb: SupabaseClient, operacaoId: string): Promise<Feito> {
  const op = (await ok(sb.from("operacoes").select("*").eq("id", operacaoId).maybeSingle())) as { id: string; resumo: string; desfazer: Passo[]; desfeita: boolean } | null;
  if (!op) throw new Invalido("Alteração não encontrada.");
  if (op.desfeita) return { operacaoId, resumo: "Isso já tinha sido desfeito." };
  for (const p of [...op.desfazer].reverse()) {
    if (!TABELAS.has(p.tabela)) continue;
    if (p.acao === "apagar") await ok(sb.from(p.tabela).delete().in("id", p.ids));
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    else await ok(sb.from(p.tabela).upsert(p.linhas.map(({ criado_em: _c, ...resto }) => resto)));
  }
  await ok(sb.from("operacoes").update({ desfeita: true }).eq("id", operacaoId));
  return { operacaoId, resumo: `Desfeito: ${op.resumo}` };
}

export async function ultimaOperacao(sb: SupabaseClient): Promise<string | null> {
  const r = (await ok(sb.from("operacoes").select("id").eq("desfeita", false).order("criado_em", { ascending: false }).limit(1).maybeSingle())) as { id: string } | null;
  return r?.id ?? null;
}

export interface DadosFixa { nome: string; categoria: string; valorCentavos: number; diaVencimento: number; padrao: string | null }
function validarFixa(d: DadosFixa) {
  if (!Number.isInteger(d.valorCentavos) || d.valorCentavos < 0 || d.valorCentavos > MAX) throw new Invalido("Valor inválido.");
  if (!Number.isInteger(d.diaVencimento) || d.diaVencimento < 1 || d.diaVencimento > 31) throw new Invalido("Dia de vencimento inválido.");
  return { nome: texto(d.nome, 80), categoria: texto(d.categoria, 80), valor_centavos: d.valorCentavos, dia_vencimento: d.diaVencimento, padrao: d.padrao?.trim() ? normDesc(d.padrao.trim()).slice(0, 200) : null };
}

export async function salvarFixa(sb: SupabaseClient, id: string | null, d: DadosFixa, origem: Origem): Promise<Feito> {
  const novo = validarFixa(d);
  if (novo.padrao) { try { new RegExp(novo.padrao); } catch { throw new Invalido("Texto para reconhecer no extrato inválido."); } }
  if (id) {
    const antes = (await ok(sb.from("contas_fixas").select("*").eq("id", id).maybeSingle())) as Record<string, unknown> | null;
    if (!antes) throw new Invalido("Conta fixa não encontrada.");
    const resumo = `${novo.nome}: ${brl(novo.valor_centavos)}, vence dia ${novo.dia_vencimento}.`;
    const opId = await abrir(sb, origem, resumo);
    await ok(sb.from("contas_fixas").update(novo).eq("id", id));
    await fechar(sb, opId, resumo, [{ acao: "restaurar", tabela: "contas_fixas", linhas: [antes] }]);
    return { operacaoId: opId, resumo };
  }
  const resumo = `Nova conta fixa: ${novo.nome}, ${brl(novo.valor_centavos)}, vence dia ${novo.dia_vencimento}.`;
  const opId = await abrir(sb, origem, resumo);
  const r = (await ok(sb.from("contas_fixas").insert({ ...novo, ordem: 50 }).select("id").single())) as { id: string };
  await fechar(sb, opId, resumo, [{ acao: "apagar", tabela: "contas_fixas", ids: [r.id] }]);
  return { operacaoId: opId, resumo };
}

export async function arquivarFixa(sb: SupabaseClient, id: string, origem: Origem): Promise<Feito> {
  const antes = (await ok(sb.from("contas_fixas").select("*").eq("id", id).maybeSingle())) as Record<string, unknown> | null;
  if (!antes) throw new Invalido("Conta fixa não encontrada.");
  const resumo = `${antes.nome} não aparece mais nos gastos fixos.`;
  const opId = await abrir(sb, origem, resumo);
  await ok(sb.from("contas_fixas").update({ ativa: false }).eq("id", id));
  await fechar(sb, opId, resumo, [{ acao: "restaurar", tabela: "contas_fixas", linhas: [antes] }]);
  return { operacaoId: opId, resumo };
}

export type TipoMeta = "reserva" | "intermediaria" | "outra";
export interface DadosMeta { nome: string; alvoCentavos: number; prazo: string | null; tipo?: TipoMeta | null }

/** Cria (id nulo) ou ajusta uma meta: nome, valor e prazo. O ano do prazo diz em que ano a meta aparece no painel.
 *  O tipo (meta do ano / intermediária / outra) só é escolhido ao criar. */
export async function salvarMeta(sb: SupabaseClient, id: string | null, d: DadosMeta, origem: Origem): Promise<Feito> {
  const alvo = validarValor(d.alvoCentavos);
  const prazo = d.prazo ? validarData(d.prazo) : null;
  const nome = texto(d.nome, 60);
  const prazoTxt = prazo ? `, até ${dm(prazo)}` : "";
  if (id) {
    const antes = (await ok(sb.from("metas").select("*").eq("id", id).maybeSingle())) as Record<string, unknown> | null;
    if (!antes) throw new Invalido("Meta não encontrada.");
    const resumo = `Meta “${nome}”: ${brl(alvo)}${prazoTxt}${Number(antes.alvo_centavos) !== alvo ? ` (antes ${brl(Number(antes.alvo_centavos))})` : ""}.`;
    const opId = await abrir(sb, origem, resumo);
    await ok(sb.from("metas").update({ nome, alvo_centavos: alvo, prazo }).eq("id", id));
    await fechar(sb, opId, resumo, [{ acao: "restaurar", tabela: "metas", linhas: [antes] }]);
    return { operacaoId: opId, resumo };
  }
  const resumo = `Nova meta “${nome}”: ${brl(alvo)}${prazoTxt}.`;
  const opId = await abrir(sb, origem, resumo);
  const r = (await ok(sb.from("metas").insert({ nome, tipo: d.tipo ?? "outra", alvo_centavos: alvo, prazo, ordem: d.tipo === "reserva" ? 0 : d.tipo === "intermediaria" ? 1 : 10 }).select("id").single())) as { id: string };
  await fechar(sb, opId, resumo, [{ acao: "apagar", tabela: "metas", ids: [r.id] }]);
  return { operacaoId: opId, resumo };
}
