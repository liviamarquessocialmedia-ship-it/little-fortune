/**
 * Leitores de documentos bancários a partir do texto em "layout" (colunas preservadas,
 * como o `pdftotext -layout`). Todos os valores em centavos inteiros, com o sinal do documento.
 * Nenhum nome de pessoa fica neste arquivo: o titular é detectado no próprio documento.
 */

export type FonteDoc = "conta_nubank" | "cartao_nubank" | "cartao_inter";

export interface LinhaDoc {
  data: string; // AAAA-MM-DD
  tipoDoc?: string; // ex.: "Transferência enviada pelo Pix" (extrato)
  descricao: string;
  valorCentavos: number; // conta: + entrada / − saída · cartão: + compra / − crédito
  secao?: "compras" | "pagamentos_financiamentos";
  cartaoFinal?: string | null;
  faturaVencimento?: string;
}

export interface Validacao {
  ok: boolean;
  detalhes: Record<string, number | string | boolean>;
}

export interface Resultado {
  fonte: FonteDoc;
  linhas: LinhaDoc[];
  validacao: Validacao;
}

const MES_UP: Record<string, number> = { JAN: 1, FEV: 2, MAR: 3, ABR: 4, MAI: 5, JUN: 6, JUL: 7, AGO: 8, SET: 9, OUT: 10, NOV: 11, DEZ: 12 };
const pad = (n: number) => String(n).padStart(2, "0");

/** "1.234,56" → 123456 */
export function centavos(s: string): number {
  return parseInt(s.replace(/\./g, "").replace(",", ""), 10);
}

const indentDe = (ln: string) => ln.length - ln.trimStart().length;

// ---------------------------------------------------------------- Extrato Nubank (conta)
const IGNORAR_EXTRATO =
  /^(Tem alguma dúvida|metropolitanas|Caso a solução|disponíveis em|Extrato gerado|CPF |\d{2} DE \w+ DE \d{4} a|O saldo líquido|Não nos resp|Asseguramos|Nu Financeira|Investimento|CNPJ:)/;

export function parseExtratoNubank(txt: string): Resultado {
  const linhas = txt.split("\n");
  const titular = (linhas.find((l) => l.trim()) ?? "").trim();
  // número da conta no cabeçalho (ex.: 12345678-9), repetido no topo de cada página
  const conta = linhas.slice(0, 8).map((l) => l.trim()).find((l) => /^\d{5,}-\d$/.test(l)) ?? null;
  const out: LinhaDoc[] = [];
  let data: string | null = null;
  let sinal = 0;
  let cur: LinhaDoc | null = null;
  let emMov = false;
  const dias: { sinal: number; v: number }[] = [];
  const totIn = txt.match(/Total de entradas\s+\+([\d.,]+)/);
  const totOut = txt.match(/Total de saídas\s+-([\d.,]+)/);

  for (const ln of linhas) {
    const s = ln.trim();
    if (!s) continue;
    if (s.startsWith("Movimentações")) { emMov = true; continue; }
    if (!emMov) continue;
    if (IGNORAR_EXTRATO.test(s) || (titular && s === titular) || (conta && s === conta)) {
      if (s.startsWith("O saldo")) cur = null;
      continue;
    }
    let m = s.match(/^(\d{2}) (\w{3}) (\d{4})\s+Total de (entradas|saídas)\s+([+-])\s*([\d.,]+)/);
    if (m) {
      data = `${m[3]}-${pad(MES_UP[m[2]])}-${m[1]}`;
      sinal = m[4] === "entradas" ? 1 : -1;
      dias.push({ sinal, v: centavos(m[6]) });
      cur = null;
      continue;
    }
    m = s.match(/^Total de (entradas|saídas)\s+([+-])\s*([\d.,]+)/);
    if (m) {
      sinal = m[1] === "entradas" ? 1 : -1;
      dias.push({ sinal, v: centavos(m[3]) });
      cur = null;
      continue;
    }
    const ind = indentDe(ln);
    const am = ln.match(/([\d.]+,\d{2})\s*$/);
    if (am && ind < 40 && data) {
      const corpo = ln.slice(0, am.index).trim();
      const partes = corpo.split(/\s{2,}/);
      cur = { data, tipoDoc: partes[0], descricao: partes.slice(1).join(" "), valorCentavos: sinal * centavos(am[1]) };
      out.push(cur);
    } else if (cur && ind >= 40 && !am) {
      cur.descricao = (cur.descricao + " " + s).trim();
    }
  }
  const si = out.filter((t) => t.valorCentavos > 0).reduce((a, t) => a + t.valorCentavos, 0);
  const so = -out.filter((t) => t.valorCentavos < 0).reduce((a, t) => a + t.valorCentavos, 0);
  const di = dias.filter((d) => d.sinal === 1).reduce((a, d) => a + d.v, 0);
  const dso = dias.filter((d) => d.sinal === -1).reduce((a, d) => a + d.v, 0);
  const docIn = totIn ? centavos(totIn[1]) : NaN;
  const docOut = totOut ? centavos(totOut[1]) : NaN;
  return {
    fonte: "conta_nubank",
    linhas: out,
    validacao: {
      ok: docIn === si && si === di && docOut === so && so === dso,
      detalhes: { entradasDoc: docIn, entradasLidas: si, saidasDoc: docOut, saidasLidas: so, n: out.length },
    },
  };
}

// ---------------------------------------------------------------- Fatura Nubank (cartão)
const LINHA_NU = /^\s{5,20}(\d{2}) ([A-Z]{3})\s+(?:•••• (\d{4})\s+)?(.+?)\s{2,}([−-])?R\$ ([\d.]+,\d{2})\s*$/;
// cabeçalho do bloco de compras de cada portador: só letras (nome), seguido do subtotal
const PORTADOR = /^\s+([A-Za-zÀ-ÿ]+(?: [A-Za-zÀ-ÿ]+)+)\s{2,}R\$ ([\d.]+,\d{2})\s*$/;

function resumoNu(txt: string, rotulo: string): number {
  const m = txt.match(new RegExp(rotulo + "[^\\n]*?\\s([−-])?R\\$ ([\\d.]+,\\d{2})"));
  return m ? (m[1] ? -1 : 1) * centavos(m[2]) : 0;
}

export function parseFaturaNubank(txt: string): Resultado {
  const v = txt.match(/Data de vencimento: (\d{2}) (\w{3}) (\d{4})/);
  if (!v) throw new Error("Não encontrei a data de vencimento da fatura Nubank.");
  const vy = +v[3], vm = MES_UP[v[2]];
  const venc = `${vy}-${pad(vm)}-${v[1]}`;
  const out: LinhaDoc[] = [];
  let emTx = false;
  let secao: LinhaDoc["secao"] = "compras";
  let subtotaisPortadores = 0;
  for (const ln of txt.split("\n")) {
    if (/TRANSAÇÕES\s+DE/.test(ln)) { emTx = true; continue; }
    if (!emTx) continue;
    if (/^\s+Pagamentos( e Financiamentos)?\s+[−-]?R\$/.test(ln)) { secao = "pagamentos_financiamentos"; continue; }
    const pm = ln.match(PORTADOR);
    if (pm) { secao = "compras"; subtotaisPortadores += centavos(pm[2]); continue; }
    const m = ln.match(LINHA_NU);
    if (!m) continue;
    const mo = MES_UP[m[2]];
    const y = mo <= vm ? vy : vy - 1;
    out.push({
      data: `${y}-${pad(mo)}-${m[1]}`,
      cartaoFinal: m[3] ?? null,
      descricao: m[4].trim(),
      valorCentavos: centavos(m[6]) * (m[5] ? -1 : 1),
      secao,
      faturaVencimento: venc,
    });
  }
  const anterior = resumoNu(txt, "Fatura anterior");
  const tp = txt.match(/RESUMO DA FATURA ATUAL[\s\S]*?Total a pagar\s+R\$ ([\d.]+,\d{2})/);
  const totalPagar = tp ? centavos(tp[1]) : NaN;
  const compras = out.filter((t) => t.secao === "compras").reduce((a, t) => a + t.valorCentavos, 0);
  const soma = out.reduce((a, t) => a + t.valorCentavos, 0);
  return {
    fonte: "cartao_nubank",
    linhas: out,
    validacao: {
      // as compras precisam bater exatamente; a seção de pagamentos/financiamentos pode diferir
      // alguns centavos por arredondamento do banco (visto: até 16 centavos; no subtotal de compras, 1 centavo)
      ok: Math.abs(compras - subtotaisPortadores) <= 2 && Math.abs(soma - (totalPagar - anterior)) <= 100,
      detalhes: { vencimento: venc, compras, subtotaisPortadores, soma, esperado: totalPagar - anterior, n: out.length },
    },
  };
}

// ---------------------------------------------------------------- Fatura Inter (cartão)
const MES_LOW: Record<string, number> = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
const LINHA_INTER = /^\s*(\d{2}) de (\w{3})\. (\d{4})\s+(.+?)\s{2,}-\s{2,}(\+ )?R\$ ([\d.]+,\d{2})\s*$/;

export function parseFaturaInter(txt: string): Resultado {
  const vm = txt.match(/Este é o valor que você precisa pagar nesse mês\s+(\d{2})\/(\d{2})\/(\d{4})/);
  if (!vm) throw new Error("Não encontrei o vencimento da fatura Inter.");
  const venc = `${vm[3]}-${vm[2]}-${vm[1]}`;
  const out: LinhaDoc[] = [];
  let cartao: string | null = null;
  const totais: Record<string, number> = {};
  for (const ln of txt.split("\n")) {
    let m = ln.match(/^\s*CARTÃO (\d{4}\*{4}\d{4})/);
    if (m) { cartao = m[1].slice(-4); continue; }
    m = ln.match(/^\s*Total CARTÃO \d{4}\*{4}(\d{4})\s+R\$ ([\d.,]+)/);
    if (m) { totais[m[1]] = centavos(m[2]); continue; }
    m = ln.match(LINHA_INTER);
    if (m) {
      out.push({
        data: `${m[3]}-${pad(MES_LOW[m[2]])}-${m[1]}`,
        cartaoFinal: cartao,
        descricao: m[4].trim(),
        valorCentavos: centavos(m[6]) * (m[5] ? -1 : 1),
        faturaVencimento: venc,
      });
    }
  }
  const dm = txt.match(/Despesas do mês\s+R\$ ([\d.,]+)/);
  const despesas = dm ? centavos(dm[1]) : NaN;
  // o banco soma no "Total CARTÃO" só as linhas positivas (pagamentos aparecem com "+")
  const porCartao: Record<string, number> = {};
  for (const t of out) if (t.valorCentavos > 0) porCartao[t.cartaoFinal ?? "?"] = (porCartao[t.cartaoFinal ?? "?"] ?? 0) + t.valorCentavos;
  const okCartoes = Object.entries(totais).every(([k, v]) => (porCartao[k] ?? 0) === v);
  const somaTotais = Object.values(totais).reduce((a, b) => a + b, 0);
  return {
    fonte: "cartao_inter",
    linhas: out,
    validacao: { ok: okCartoes && somaTotais === despesas, detalhes: { vencimento: venc, despesas, somaTotais, n: out.length } },
  };
}

/** Descobre o tipo de documento pelo texto. */
export function detectar(txt: string): FonteDoc | null {
  if (/Este é o valor que você precisa pagar nesse mês/.test(txt) && /CARTÃO \d{4}\*{4}\d{4}/.test(txt)) return "cartao_inter";
  if (/Data de vencimento: \d{2} \w{3} \d{4}/.test(txt) && /TRANSAÇÕES\s+DE/.test(txt)) return "cartao_nubank";
  if (/Movimentações/.test(txt) && /Total de (entradas|saídas)/.test(txt)) return "conta_nubank";
  return null;
}

export function lerTextoLayout(txt: string): Resultado {
  const tipo = detectar(txt);
  if (tipo === "conta_nubank") return parseExtratoNubank(txt);
  if (tipo === "cartao_nubank") return parseFaturaNubank(txt);
  if (tipo === "cartao_inter") return parseFaturaInter(txt);
  throw new Error("Não reconheci este documento. Por enquanto leio extrato e fatura do Nubank e fatura do Inter.");
}
