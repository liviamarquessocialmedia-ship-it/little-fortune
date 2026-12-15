import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Lancamento } from "../dominio";
import type { ContaFixa, LimiteOrcamento, Meta, MovimentoMeta, PagamentoFixo } from "../financas";
import type { RegraPessoal } from "../normalizar";

/* eslint-disable @typescript-eslint/no-explicit-any */
export const deLanc = (r: any): Lancamento => ({
  id: r.id, data: r.data, competencia: r.competencia, fonte: r.fonte, conta: r.conta, descricao: r.descricao,
  valorCentavos: Number(r.valor_centavos), tipo: r.tipo, categoria: r.categoria, subcategoria: r.subcategoria,
  natureza: r.natureza, essencial: r.essencial, parcela: r.parcela, origem: r.origem, chave: r.chave,
});
export const paraLanc = (l: Lancamento, extra: Record<string, unknown> = {}) => ({
  data: l.data, competencia: l.competencia, fonte: l.fonte, conta: l.conta, descricao: l.descricao.slice(0, 500),
  valor_centavos: l.valorCentavos, tipo: l.tipo, categoria: l.categoria, subcategoria: l.subcategoria, natureza: l.natureza,
  essencial: l.essencial, parcela: l.parcela, origem: l.origem, chave: l.chave, ...extra,
});
const deMeta = (r: any): Meta => ({ id: r.id, nome: r.nome, tipo: r.tipo, alvoCentavos: Number(r.alvo_centavos), prazo: r.prazo });
const deMov = (r: any): MovimentoMeta => ({ id: r.id, metaId: r.meta_id, data: r.data, valorCentavos: Number(r.valor_centavos) });
const deFixa = (r: any): ContaFixa => ({ id: r.id, nome: r.nome, categoria: r.categoria, valorCentavos: Number(r.valor_centavos), diaVencimento: r.dia_vencimento, padrao: r.padrao, ativa: r.ativa, inicio: r.inicio, fim: r.fim });
const dePag = (r: any): PagamentoFixo => ({ contaId: r.conta_id, competencia: r.competencia, pago: r.pago, pagoEm: r.pago_em });
const deOrc = (r: any): LimiteOrcamento => ({ categoria: r.categoria, limiteCentavos: Number(r.limite_centavos), competencia: r.competencia });
export const deRegra = (r: any): RegraPessoal => ({
  padrao: r.padrao, direcao: r.direcao ?? undefined, fonte: r.fonte, tipo: r.tipo ?? undefined, categoria: r.categoria,
  subcategoria: r.subcategoria, natureza: r.natureza, essencial: r.essencial, aPartirDe: r.a_partir_de, ate: r.ate,
});

async function tudo<T>(q: () => any, mapa: (r: any) => T): Promise<T[]> {
  const out: T[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await q().range(de, de + 999);
    if (error) throw new Error(error.message);
    out.push(...data.map(mapa));
    if (data.length < 1000) return out;
  }
}

export interface Estado {
  lancamentos: Lancamento[];
  metas: Meta[];
  movimentos: MovimentoMeta[];
  fixas: ContaFixa[];
  pagamentos: PagamentoFixo[];
  orcamento: LimiteOrcamento[];
  perfil: { titular: string | null; modoDiscreto: boolean; mascotePath: string | null };
}

/** userId só é usado pelo envio de lembretes (cron, chave de serviço); nas páginas quem filtra é o RLS. */
export async function carregarEstado(sb: SupabaseClient, userId?: string): Promise<Estado> {
  const de = (t: string) => (userId ? sb.from(t).select("*").eq("user_id", userId) : sb.from(t).select("*"));
  const [lancamentos, metas, movimentos, fixas, pagamentos, orcamento, perfil] = await Promise.all([
    tudo(() => de("lancamentos").order("data").order("criado_em"), deLanc),
    tudo(() => de("metas").order("ordem"), deMeta),
    tudo(() => de("movimentos_meta").order("data"), deMov),
    tudo(() => de("contas_fixas").order("ordem"), deFixa),
    tudo(() => de("pagamentos_fixos"), dePag),
    tudo(() => de("orcamento"), deOrc),
    de("perfil").maybeSingle(),
  ]);
  const p = (perfil as any).data;
  return { lancamentos, metas, movimentos, fixas, pagamentos, orcamento, perfil: { titular: p?.titular ?? null, modoDiscreto: p?.modo_discreto ?? true, mascotePath: p?.mascote_path ?? null } };
}

export async function carregarRegras(sb: SupabaseClient): Promise<RegraPessoal[]> {
  return tudo(() => sb.from("regras").select("*").order("ordem").order("criado_em"), deRegra);
}
