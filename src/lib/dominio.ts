/** Modelo de dados do Little Fortune. Dinheiro sempre em centavos inteiros. */

/** conta: extrato (− saída / + entrada) · cartao: fatura (+ compra / − crédito) · manual: chat ou digitado (+ valor) */
export type Fonte = "conta" | "cartao" | "manual";

export const TIPOS = [
  "despesa", "estorno", "reembolso", "encargo", // consumo
  "receita", // renda (PJ, auxílio)
  "entrada_pessoas", "emprestimo_recebido", "resgate", // entram, mas não são renda
  "aporte", "emprestimo_pagamento", "investimento_negocio", // saem, mas não são consumo
  "transferencia_interna", "pagamento_fatura", "pagamento_recebido_cartao", "contabil", "pix_no_credito", "credito_cartao_para_conta", // neutros
] as const;
export type TipoMov = (typeof TIPOS)[number];

export const TIPOS_CONSUMO: readonly TipoMov[] = ["despesa", "estorno", "reembolso", "encargo"];

export interface Classificacao {
  tipo: TipoMov;
  categoria: string | null;
  subcategoria: string | null;
  natureza: "fixo" | "variavel" | null;
  essencial: boolean | null;
}

export interface Lancamento extends Classificacao {
  id: string;
  data: string; // AAAA-MM-DD
  competencia: string; // AAAA-MM (mês em que conta no orçamento)
  fonte: Fonte;
  conta: string | null; // ex.: "Nubank", "Cartão Nubank ••1234", "Cartão Inter ••3003"
  descricao: string;
  valorCentavos: number;
  parcela: string | null;
  origem: string; // nome do documento ou "Cerejinha"
  chave: string; // impressão digital para não importar duas vezes
}

/** Quanto o lançamento pesa no consumo (positivo = gastou). */
export function gasto(l: Pick<Lancamento, "fonte" | "valorCentavos">): number {
  return l.fonte === "conta" ? -l.valorCentavos : l.valorCentavos;
}

/** Quanto entrou (para receitas e entradas). Na conta e no manual, + é entrada. */
export function entrada(l: Pick<Lancamento, "fonte" | "valorCentavos">): number {
  return l.fonte === "cartao" ? -l.valorCentavos : l.valorCentavos;
}

export function addMeses(ym: string, k: number): string {
  let [y, m] = ym.split("-").map(Number);
  m += k;
  while (m > 12) { m -= 12; y++; }
  while (m < 1) { m += 12; y--; }
  return `${y}-${String(m).padStart(2, "0")}`;
}

export const brl = (c: number, casas: "auto" | 2 = "auto"): string => {
  const abs = Math.abs(c) / 100;
  const temCentavos = c % 100 !== 0;
  const s = abs.toLocaleString("pt-BR", {
    minimumFractionDigits: casas === 2 || temCentavos ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return (c < 0 ? "−" : "") + "R$ " + s;
};

/** Data de hoje no horário de Brasília (AAAA-MM-DD). */
export function hojeBrasil(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(agora);
}
