/**
 * Extrai o texto de um PDF preservando colunas (equivalente ao `pdftotext -layout`),
 * para que os leitores em parsers.ts funcionem igual no servidor do site.
 */
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

interface Item { x: number; y: number; w: number; s: string }

/** Remove bytes nulos antes do cabeçalho %PDF (aconteceu com PDFs do Inter baixados pelo celular). */
export function limparPdf(buf: Uint8Array): Uint8Array {
  const assinatura = [0x25, 0x50, 0x44, 0x46]; // %PDF
  for (let i = 0; i < Math.min(buf.length - 4, 2_000_000); i++) {
    if (buf[i] === assinatura[0] && buf[i + 1] === assinatura[1] && buf[i + 2] === assinatura[2] && buf[i + 3] === assinatura[3]) {
      return i === 0 ? buf : buf.slice(i);
    }
  }
  throw new Error("O arquivo não parece ser um PDF.");
}

export async function pdfParaTextoLayout(dados: Uint8Array, opts: { colunaPt?: number } = {}): Promise<string> {
  const tarefa = getDocument({ data: limparPdf(dados), useSystemFonts: false, isEvalSupported: false, disableFontFace: true, verbosity: 0 });
  const pdf = await tarefa.promise;
  const paginas: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const itens: Item[] = [];
    for (const it of tc.items as { str: string; transform: number[]; width: number }[]) {
      if (!it.str || !it.str.trim()) continue;
      itens.push({ x: it.transform[4], y: it.transform[5], w: it.width, s: it.str });
    }
    // largura de uma "coluna" de texto: a mesma escala em todas as páginas
    const cw = opts.colunaPt ?? 4.75; // calibrado: 4,5–5,0 pt reproduzem 35 de 35 documentos reais
    // agrupa por linha (y), de cima para baixo
    itens.sort((a, b) => b.y - a.y || a.x - b.x);
    const linhas: Item[][] = [];
    for (const it of itens) {
      const l = linhas.find((g) => Math.abs(g[0].y - it.y) < 2.5);
      if (l) l.push(it); else linhas.push([it]);
    }
    linhas.sort((a, b) => b[0].y - a[0].y);
    // como o pdftotext, a margem esquerda da página vira a coluna 0
    const x0 = itens.length ? Math.min(...itens.map((i) => i.x)) : 0;
    const out: string[] = [];
    let yAnt: number | null = null;
    for (const l of linhas) {
      l.sort((a, b) => a.x - b.x);
      if (yAnt !== null && yAnt - l[0].y > 22) out.push(""); // espaço vertical grande vira linha em branco
      yAnt = l[0].y;
      let s = "";
      let fimAnt = -Infinity;
      for (const it of l) {
        let col = Math.round((it.x - x0) / cw);
        const gap = it.x - fimAnt;
        if (s.length) {
          // itens colados continuam a palavra; separação visível ganha espaço(s)
          if (gap < cw * 0.15) col = s.length;
          else col = Math.max(col, s.length + (gap > cw * 1.6 ? 2 : 1));
        }
        s = s.padEnd(col, " ") + it.s;
        fimAnt = it.x + it.w;
      }
      out.push(s.replace(/\s+$/, ""));
    }
    paginas.push(out.join("\n"));
  }
  await tarefa.destroy();
  return paginas.join("\n\f");
}
