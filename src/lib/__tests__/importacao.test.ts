// Testes com documentos SINTÉTICOS (nomes e valores inventados), no mesmo layout dos bancos.
import { describe, expect, it } from "vitest";
import { lerTextoLayout, parseExtratoNubank } from "../importacao/parsers";
import { lerCSV, lerOFX, valorTexto } from "../importacao/planilhas";
import { normalizar } from "../normalizar";

const extrato = [
  "                                                                   Maria Exemplo Teste",
  "                                                                CPF •••.000.000-•• Agência 0001",
  "                                                                           12345678-9",
  "01 DE MARÇO DE 2027 a 31 DE MARÇO DE 2027                                VALORES EM R$",
  "                                  Total de entradas                       +3.000,00",
  "                                  Total de saídas                         -1.135,50",
  "Movimentações",
  "05 MAR 2027     Total de entradas                                          + 3.000,00",
  "                Transferência recebida pelo Pix  CLIENTE FICTICIO LTDA - 00.000.000/0001-00      3.000,00",
  "                                                 - BANCO EXEMPLO",
  "                Total de saídas                                              - 1.135,50",
  "                Transferência enviada pelo Pix   FULANO IMOVEIS - •••.000.000-••              1.000,00",
  "                Compra no débito                 PADARIA EXEMPLO                                 35,50",
  "                Pagamento de fatura                                                             100,00",
  "                                                                           12345678-9",
  "                                                 Maria Exemplo Teste",
].join("\n");

describe("extrato Nubank (layout)", () => {
  const r = parseExtratoNubank(extrato);
  it("lê e valida os totais", () => {
    expect(r.validacao.ok).toBe(true);
    expect(r.linhas.map((l) => l.valorCentavos)).toEqual([300000, -100000, -3550, -10000]);
  });
  it("junta a linha de continuação e ignora cabeçalho repetido", () => {
    expect(r.linhas[0].descricao).toBe("CLIENTE FICTICIO LTDA - 00.000.000/0001-00 - BANCO EXEMPLO");
  });
  it("classifica com regra pessoal, regra geral e estrutura", () => {
    const ls = normalizar("conta_nubank", r.linhas, {
      regrasPessoais: [
        { padrao: "CLIENTE FICTICIO", direcao: "entrada", tipo: "receita", categoria: "Receita PJ", subcategoria: "$nome" },
        { padrao: "^FULANO IMOVEIS", direcao: "saida", categoria: "Apartamento", subcategoria: "Parcelas mensais", natureza: "fixo", essencial: true },
      ],
      titular: "MARIA EXEMPLO TESTE",
    }, "extrato-teste.pdf");
    expect(ls.map((l) => [l.tipo, l.categoria, l.subcategoria])).toEqual([
      ["receita", "Receita PJ", "CLIENTE FICTICIO LTDA"],
      ["despesa", "Apartamento", "Parcelas mensais"],
      ["despesa", "Alimentação", "Cafés e doces"],
      ["pagamento_fatura", "Pagamento de fatura", null],
    ]);
  });
  it("detecta o tipo de documento", () => expect(lerTextoLayout(extrato).fonte).toBe("conta_nubank"));
});

describe("planilhas", () => {
  it("valores brasileiros", () => {
    expect(valorTexto("1.234,56")).toBe(123456);
    expect(valorTexto("-45.90")).toBe(-4590);
    expect(valorTexto("R$ 300")).toBe(30000);
  });
  it("CSV de conta Nubank", () => {
    const r = lerCSV("Data,Valor,Identificador,Descrição\n02/03/2027,-89.90,a1,Compra no débito - Mercadinho Exemplo\n05/03/2027,3000.00,a2,Transferência recebida pelo Pix - CLIENTE FICTICIO LTDA");
    expect(r.fonte).toBe("conta_nubank");
    expect(r.linhas[0]).toMatchObject({ data: "2027-03-02", tipoDoc: "Compra no débito", descricao: "Mercadinho Exemplo", valorCentavos: -8990 });
    const ls = normalizar(r.fonte, r.linhas, { regrasPessoais: [] }, "x.csv");
    expect(ls[0].categoria).toBe("Alimentação");
    expect(ls[1].tipo).toBe("entrada_pessoas"); // sem regra, entrada desconhecida não vira renda
  });
  it("CSV de fatura Nubank", () => {
    const r = lerCSV("date,title,amount\n2027-03-04,Uber *Trip,23.45\n2027-03-10,Pagamento recebido,-500.00");
    const ls = normalizar(r.fonte, r.linhas, { regrasPessoais: [] }, "f.csv");
    expect(ls.map((l) => l.tipo)).toEqual(["despesa", "pagamento_recebido_cartao"]);
    expect(ls[0].subcategoria).toBe("Uber e aplicativos");
  });
  it("OFX", () => {
    const r = lerOFX("<OFX><BANKMSGSRSV1><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20270305<TRNAMT>-35.50<MEMO>PADARIA EXEMPLO</STMTTRN></OFX>");
    expect(r.linhas[0]).toMatchObject({ data: "2027-03-05", valorCentavos: -3550 });
  });
  it("mesma linha duas vezes no mesmo documento não é tratada como duplicada", () => {
    const r = lerCSV("date,title,amount\n2027-03-04,Cafe Exemplo,8.00\n2027-03-04,Cafe Exemplo,8.00");
    const ls = normalizar(r.fonte, r.linhas, { regrasPessoais: [] }, "f.csv");
    expect(new Set(ls.map((l) => l.chave)).size).toBe(2);
  });
});
