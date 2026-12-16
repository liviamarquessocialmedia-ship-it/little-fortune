/**
 * Quando chega um extrato ou fatura, cada lançamento dele pode "encontrar" um que ela digitou antes
 * (um gasto previsto ou anotado à mão). O do documento fica, com a categoria que ela escolheu,
 * e o digitado sai — assim nada conta duas vezes. Tudo determinístico, sem IA.
 */
import type { Lancamento, TipoMov } from "./dominio";

const CLASSE: Partial<Record<TipoMov, "gasto" | "entrada" | "reembolso">> = {
  despesa: "gasto", encargo: "gasto",
  receita: "entrada", entrada_pessoas: "entrada", emprestimo_recebido: "entrada",
  reembolso: "reembolso", estorno: "reembolso",
};

const dias = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const palavras = (s: string) => new Set(
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().split(/[^A-Z0-9]+/).filter((p) => p.length >= 4 && !/^\d+$/.test(p)),
);

/** Devolve pares [índice no documento, lançamento digitado]. Cada digitado casa com no máximo um do documento. */
export function casarComDigitados(doDocumento: Lancamento[], digitados: Lancamento[]): [number, Lancamento][] {
  const pares: { i: number; d: Lancamento; nota: number }[] = [];
  doDocumento.forEach((l, i) => {
    const c = CLASSE[l.tipo];
    if (!c) return;
    const pl = palavras(l.descricao);
    for (const d of digitados) {
      if (CLASSE[d.tipo] !== c || Math.abs(d.valorCentavos) !== Math.abs(l.valorCentavos)) continue;
      const dd = dias(l.data, d.data);
      if (d.competencia !== l.competencia && dd > 5) continue;
      const comum = [...palavras(d.descricao)].some((p) => pl.has(p));
      const mesmaParcela = !!d.parcela && d.parcela === l.parcela;
      // mesmo valor só não basta: precisa de data bem perto, uma palavra em comum ou a mesma parcela
      if (!comum && !mesmaParcela && dd > 3) continue;
      pares.push({ i, d, nota: (comum || mesmaParcela ? 0 : 100) + dd });
    }
  });
  pares.sort((a, b) => a.nota - b.nota);
  const usadosDoc = new Set<number>(), usadosDig = new Set<string>(), r: [number, Lancamento][] = [];
  for (const p of pares) {
    if (usadosDoc.has(p.i) || usadosDig.has(p.d.id)) continue;
    usadosDoc.add(p.i); usadosDig.add(p.d.id); r.push([p.i, p.d]);
  }
  return r;
}
