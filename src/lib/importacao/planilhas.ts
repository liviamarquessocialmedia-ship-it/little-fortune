/** Leitura de CSV (Nubank conta e cartão, ou genérico) e OFX. */
import type { LinhaDoc, Resultado } from "./parsers";

function separar(txt: string): string[][] {
  const linhas = txt.replace(/^﻿/, "").replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (!linhas.length) return [];
  const cab = linhas[0];
  const sep = (cab.match(/;/g)?.length ?? 0) > (cab.match(/,/g)?.length ?? 0) ? ";" : ",";
  return linhas.map((l) => {
    const out: string[] = [];
    let c = "", q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (ch === '"') { if (q && l[i + 1] === '"') { c += '"'; i++; } else q = !q; }
      else if (ch === sep && !q) { out.push(c.trim()); c = ""; }
      else c += ch;
    }
    out.push(c.trim());
    return out;
  });
}

const sem = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

function dataISO(s: string): string | null {
  let m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = s.match(/^(\d{4})-?(\d{2})-?(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

/** "−1.234,56", "-1234.56", "R$ 45,90" → centavos com sinal */
export function valorTexto(s: string): number | null {
  const neg = /^\s*[−-]/.test(s) || /[−-]\s*$/.test(s);
  let t = s.replace(/[^\d,.]/g, "");
  if (!t) return null;
  if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else t = t.replace(/,/g, "");
  const v = Math.round(parseFloat(t) * 100);
  return Number.isFinite(v) ? (neg ? -v : v) : null;
}

export function lerCSV(txt: string): Resultado {
  const L = separar(txt);
  if (L.length < 2) throw new Error("A planilha está vazia.");
  const cab = L[0].map(sem);
  const iD = cab.findIndex((x) => /^(data|date)/.test(x));
  const iV = cab.findIndex((x) => /valor|amount|quantia/.test(x));
  const iT = cab.findIndex((x) => /descri|title|historico|estabelecimento/.test(x));
  if (iD < 0 || iV < 0) throw new Error("Não encontrei as colunas de data e valor na planilha.");
  // fatura do Nubank em CSV: date,title,amount (compra positiva)
  const cartao = cab.includes("title") || cab.includes("amount");
  const linhas: LinhaDoc[] = [];
  for (const r of L.slice(1)) {
    const data = dataISO(r[iD] ?? "");
    const v = valorTexto(r[iV] ?? "");
    if (!data || v === null || v === 0) continue;
    const desc = (r[iT] ?? "").trim();
    if (cartao) {
      linhas.push({ data, descricao: desc, valorCentavos: v, secao: "compras" });
    } else {
      // extrato do Nubank em CSV: "Transferência enviada pelo Pix - NOME - ..." (valor já com sinal)
      const i = desc.indexOf(" - ");
      linhas.push({ data, tipoDoc: i > 0 ? desc.slice(0, i) : desc, descricao: i > 0 ? desc.slice(i + 3) : "", valorCentavos: v });
    }
  }
  return { fonte: cartao ? "cartao_nubank" : "conta_nubank", linhas, validacao: { ok: linhas.length > 0, detalhes: { n: linhas.length } } };
}

export function lerOFX(txt: string): Resultado {
  const linhas: LinhaDoc[] = [];
  const cartao = /<CCSTMTRS>/i.test(txt);
  for (const bloco of txt.split(/<STMTTRN>/i).slice(1)) {
    const g = (k: string) => bloco.match(new RegExp("<" + k + ">([^<\\r\\n]+)", "i"))?.[1]?.trim();
    const data = dataISO(g("DTPOSTED") ?? "");
    const v = valorTexto(g("TRNAMT") ?? "");
    if (!data || !v) continue;
    const desc = g("MEMO") ?? g("NAME") ?? "";
    // OFX: negativo = saída da conta / compra no cartão
    linhas.push(cartao ? { data, descricao: desc, valorCentavos: -v, secao: "compras" } : { data, tipoDoc: "", descricao: desc, valorCentavos: v });
  }
  if (!linhas.length) throw new Error("Não encontrei lançamentos no OFX.");
  return { fonte: cartao ? "cartao_nubank" : "conta_nubank", linhas, validacao: { ok: true, detalhes: { n: linhas.length } } };
}
