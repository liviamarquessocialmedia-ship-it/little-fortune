/** Ponto único de importação: PDF, CSV ou OFX → lançamentos classificados. */
import type { Lancamento } from "../dominio";
import { normalizar, type Contexto } from "../normalizar";
import { lerTextoLayout, type Resultado } from "./parsers";
import { lerCSV, lerOFX } from "./planilhas";

export interface Importacao {
  resultado: Resultado;
  lancamentos: Lancamento[];
}

export async function importarArquivo(nome: string, bytes: Uint8Array, ctx: Contexto): Promise<Importacao> {
  const ext = nome.toLowerCase().split(".").pop();
  let resultado: Resultado;
  if (ext === "pdf") {
    const { pdfParaTextoLayout } = await import("./pdfLayout");
    resultado = lerTextoLayout(await pdfParaTextoLayout(bytes));
  } else {
    const txt = new TextDecoder("utf-8").decode(bytes);
    if (ext === "ofx" || /<OFX>/i.test(txt)) resultado = lerOFX(txt);
    else if (ext === "csv" || ext === "txt") resultado = lerCSV(txt);
    else throw new Error("Formato não suportado. Envie PDF, CSV ou OFX.");
  }
  return { resultado, lancamentos: normalizar(resultado.fonte, resultado.linhas, ctx, nome) };
}
