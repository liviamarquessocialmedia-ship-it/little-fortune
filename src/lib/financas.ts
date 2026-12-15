/**
 * Todos os números do painel. Funções puras e determinísticas, em centavos inteiros.
 * A IA nunca faz conta: ela só pede ações, e estes cálculos refazem tudo.
 */
import { brl, entrada, gasto, TIPOS_CONSUMO, type Lancamento } from "./dominio";
import { regex } from "./regras";

export interface Meta { id: string; nome: string; tipo: "intermediaria" | "reserva" | "outra"; alvoCentavos: number; prazo: string | null }
export interface MovimentoMeta { id: string; metaId: string; data: string; valorCentavos: number }
export interface ContaFixa { id: string; nome: string; categoria: string; valorCentavos: number; diaVencimento: number; padrao: string | null; ativa: boolean; inicio: string | null; fim: string | null }
export interface PagamentoFixo { contaId: string; competencia: string; pago: boolean; pagoEm: string | null }
export interface LimiteOrcamento { categoria: string; limiteCentavos: number; competencia: string | null } // null = vale para todos os meses

export const ANUAL = "anual";

/** "2026-03" → ["2026-03"]; ("2026","anual") → os 12 meses */
export function mesesDoPeriodo(ano: number, mes: number | typeof ANUAL): string[] {
  if (mes === ANUAL) return Array.from({ length: 12 }, (_, i) => `${ano}-${String(i + 1).padStart(2, "0")}`);
  return [`${ano}-${String(mes).padStart(2, "0")}`];
}

export interface Resumo {
  meses: string[];
  receita: number; // trabalho (PJ) + auxílio
  consumo: number; // gastos líquidos (já descontados estornos e reembolsos)
  guardado: number; // o que foi para as metas no período
  saldoLivre: number;
  porCategoria: { categoria: string; valor: number }[]; // do maior para o menor; inclui negativos (reembolsos)
  entradasPessoas: number;
  juros: number;
  lancamentosDoPeriodo: Lancamento[];
}

export function resumir(ls: Lancamento[], movs: MovimentoMeta[], meses: string[]): Resumo {
  const set = new Set(meses);
  const doPeriodo = ls.filter((l) => set.has(l.competencia));
  let receita = 0, consumo = 0, entradasPessoas = 0, juros = 0;
  const cat = new Map<string, number>();
  for (const l of doPeriodo) {
    if (l.tipo === "receita") receita += entrada(l);
    else if (l.tipo === "entrada_pessoas") entradasPessoas += entrada(l);
    if ((TIPOS_CONSUMO as string[]).includes(l.tipo)) {
      const g = gasto(l);
      consumo += g;
      const c = l.categoria ?? "Outros";
      cat.set(c, (cat.get(c) ?? 0) + g);
      if (l.tipo === "encargo" || c === "Juros e encargos financeiros") juros += g;
    }
  }
  const guardado = movs.filter((m) => set.has(m.data.slice(0, 7))).reduce((a, m) => a + m.valorCentavos, 0);
  const porCategoria = [...cat.entries()].map(([categoria, valor]) => ({ categoria, valor })).filter((c) => c.valor !== 0).sort((a, b) => b.valor - a.valor);
  return { meses, receita, consumo, guardado, saldoLivre: receita - consumo - guardado, porCategoria, entradasPessoas, juros, lancamentosDoPeriodo: doPeriodo };
}

/** Quanto já foi guardado na meta até o fim do mês indicado (inclusive). */
export function acumuladoMeta(metaId: string, movs: MovimentoMeta[], ateCompetencia: string): number {
  return movs.filter((m) => m.metaId === metaId && m.data.slice(0, 7) <= ateCompetencia).reduce((a, m) => a + m.valorCentavos, 0);
}

export function progressoMeta(meta: Meta, movs: MovimentoMeta[], ate: string) {
  const acumulado = acumuladoMeta(meta.id, movs, ate);
  return {
    acumulado,
    falta: Math.max(0, meta.alvoCentavos - acumulado),
    // porcentagem em centésimos de ponto, inteira (ex.: 625 = 6,25%)
    pct100: meta.alvoCentavos > 0 ? Math.min(10000, Math.floor((acumulado * 10000) / meta.alvoCentavos)) : 0,
  };
}

export function limiteDoMes(orc: LimiteOrcamento[], categoria: string, competencia: string): number | null {
  const especifico = orc.find((o) => o.categoria === categoria && o.competencia === competencia);
  if (especifico) return especifico.limiteCentavos;
  return orc.find((o) => o.categoria === categoria && o.competencia === null)?.limiteCentavos ?? null;
}

export function orcamentoVsGasto(orc: LimiteOrcamento[], resumo: Resumo) {
  const cats = [...new Set(orc.map((o) => o.categoria))];
  return cats.map((categoria) => {
    const limite = resumo.meses.reduce((a, m) => a + (limiteDoMes(orc, categoria, m) ?? 0), 0);
    const gastoCat = resumo.porCategoria.find((c) => c.categoria === categoria)?.valor ?? 0;
    return { categoria, limite, gasto: gastoCat, excesso: Math.max(0, gastoCat - limite) };
  });
}

/** Conta fixa está paga se foi marcada, ou se apareceu um lançamento que casa com o padrão dela no mês. */
export function statusFixos(contas: ContaFixa[], pags: PagamentoFixo[], ls: Lancamento[], competencia: string) {
  return contas
    .filter((c) => c.ativa && (!c.inicio || c.inicio.slice(0, 7) <= competencia) && (!c.fim || c.fim.slice(0, 7) >= competencia))
    .map((c) => {
      const marcado = pags.find((p) => p.contaId === c.id && p.competencia === competencia);
      const auto = c.padrao ? ls.find((l) => l.competencia === competencia && gasto(l) > 0 && regex(c.padrao!).test(l.descricao.toUpperCase())) : undefined;
      const pago = marcado ? marcado.pago : Boolean(auto);
      return { conta: c, pago, origem: marcado ? ("marcado" as const) : auto ? ("extrato" as const) : null, lancamento: auto ?? null };
    })
    .sort((a, b) => a.conta.diaVencimento - b.conta.diaVencimento);
}

export interface Dica { chave: string; texto: string; prioridade: number }

/** Lembretes da Cerejinha: regras fixas, sem IA. A chave evita mandar o mesmo lembrete duas vezes. */
export function dicas(args: {
  hoje: string; // AAAA-MM-DD
  resumoMes: Resumo;
  orc: LimiteOrcamento[];
  fixos: ReturnType<typeof statusFixos>;
  metas: Meta[];
  movs: MovimentoMeta[];
}): Dica[] {
  const { hoje, resumoMes, orc, fixos } = args;
  const comp = hoje.slice(0, 7);
  const dia = +hoje.slice(8, 10);
  const out: Dica[] = [];
  for (const f of fixos) {
    if (f.pago) continue;
    const faltam = f.conta.diaVencimento - dia;
    if (faltam >= 0 && faltam <= 2) {
      out.push({ chave: `fixo:${f.conta.id}:${comp}:${faltam}`, prioridade: 1,
        texto: faltam === 0 ? `${f.conta.nome} vence hoje (${brl(f.conta.valorCentavos)}).` : `${f.conta.nome} vence em ${faltam} dia${faltam > 1 ? "s" : ""}, dia ${f.conta.diaVencimento} (${brl(f.conta.valorCentavos)}).` });
    } else if (faltam < 0 && faltam >= -5) {
      out.push({ chave: `atraso:${f.conta.id}:${comp}`, prioridade: 0, texto: `${f.conta.nome} venceu dia ${f.conta.diaVencimento} e ainda não está marcada como paga.` });
    }
  }
  for (const o of orcamentoVsGasto(orc, resumoMes)) {
    if (o.excesso > 0) {
      out.push({ chave: `orc:${o.categoria}:${comp}:${Math.floor(o.excesso / 5000)}`, prioridade: 2,
        texto: `Você ultrapassou seu orçamento de ${o.categoria.toLowerCase()} em ${brl(o.excesso)}. Vamos proteger suas metas no restante do mês?` });
    } else if (o.limite > 0 && o.gasto * 10 >= o.limite * 8) {
      out.push({ chave: `orc80:${o.categoria}:${comp}`, prioridade: 3, texto: `Você já usou ${Math.floor((o.gasto * 100) / o.limite)}% do orçamento de ${o.categoria.toLowerCase()} este mês. Restam ${brl(o.limite - o.gasto)}.` });
    }
  }
  if (resumoMes.juros > 0) {
    out.push({ chave: `juros:${comp}:${resumoMes.juros}`, prioridade: 2, texto: `Apareceram ${brl(resumoMes.juros)} de juros ou IOF este mês. Pagar a fatura inteira até o vencimento evita isso.` });
  }
  return out.sort((a, b) => a.prioridade - b.prioridade);
}
