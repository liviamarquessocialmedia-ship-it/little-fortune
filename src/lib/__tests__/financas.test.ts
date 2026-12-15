// Testes com dados 100% FICTÍCIOS.
import { describe, expect, it } from "vitest";
import { brl, entrada, gasto, type Lancamento } from "../dominio";
import { acumuladoMeta, dicas, mesesDoPeriodo, orcamentoVsGasto, progressoMeta, resumir, statusFixos, type ContaFixa } from "../financas";

const L = (p: Partial<Lancamento>): Lancamento => ({
  id: Math.random().toString(36).slice(2), data: "2027-01-10", competencia: "2027-01", fonte: "manual", conta: null,
  descricao: "x", valorCentavos: 0, parcela: null, origem: "teste", chave: Math.random().toString(), tipo: "despesa",
  categoria: "Alimentação", subcategoria: null, natureza: "variavel", essencial: false, ...p,
});

describe("sinais", () => {
  it("conta: saída negativa vira gasto positivo", () => expect(gasto({ fonte: "conta", valorCentavos: -4590 })).toBe(4590));
  it("cartão: compra positiva é gasto", () => expect(gasto({ fonte: "cartao", valorCentavos: 4590 })).toBe(4590));
  it("manual: positivo é gasto", () => expect(gasto({ fonte: "manual", valorCentavos: 30000 })).toBe(30000));
  it("entrada na conta é positiva", () => expect(entrada({ fonte: "conta", valorCentavos: 300000 })).toBe(300000));
});

describe("resumo do mês", () => {
  const ls = [
    L({ tipo: "receita", fonte: "conta", valorCentavos: 500000, categoria: "Receita PJ" }),
    L({ fonte: "conta", valorCentavos: -100000, categoria: "Apartamento" }),
    L({ fonte: "cartao", valorCentavos: 48000, categoria: "Moda e compras pessoais" }),
    L({ fonte: "cartao", valorCentavos: -8000, tipo: "estorno", categoria: "Moda e compras pessoais" }),
    L({ fonte: "conta", valorCentavos: 15000, tipo: "reembolso", categoria: "Educação" }),
    L({ fonte: "conta", valorCentavos: -30000, categoria: "Educação" }),
    L({ fonte: "conta", valorCentavos: -45000, tipo: "pagamento_fatura", categoria: "Pagamento de fatura" }), // neutro
    L({ fonte: "conta", valorCentavos: 20000, tipo: "entrada_pessoas", categoria: "Entradas de pessoas" }),
    L({ fonte: "cartao", valorCentavos: 1234, tipo: "encargo", categoria: "Juros e encargos financeiros" }),
    L({ competencia: "2027-02", fonte: "manual", valorCentavos: 99900 }), // outro mês
  ];
  const movs = [{ id: "m1", metaId: "reserva", data: "2027-01-20", valorCentavos: 50000 }];
  const r = resumir(ls, movs, ["2027-01"]);
  it("receita", () => expect(r.receita).toBe(500000));
  it("consumo líquido (estorno e reembolso descontam; fatura não conta)", () => expect(r.consumo).toBe(100000 + 48000 - 8000 - 15000 + 30000 + 1234));
  it("saldo livre = receita − consumo − guardado", () => expect(r.saldoLivre).toBe(500000 - r.consumo - 50000));
  it("entradas de pessoas não são renda", () => expect(r.entradasPessoas).toBe(20000));
  it("juros", () => expect(r.juros).toBe(1234));
  it("categorias ordenadas", () => expect(r.porCategoria[0]).toEqual({ categoria: "Apartamento", valor: 100000 }));
  it("ano tem 12 meses", () => expect(mesesDoPeriodo(2027, "anual")).toHaveLength(12));
});

describe("metas", () => {
  const movs = [
    { id: "1", metaId: "a", data: "2027-01-05", valorCentavos: 83333 },
    { id: "2", metaId: "a", data: "2027-02-05", valorCentavos: 83333 },
    { id: "3", metaId: "b", data: "2027-01-05", valorCentavos: 30000 },
  ];
  it("acumula só a meta certa, até o mês", () => {
    expect(acumuladoMeta("a", movs, "2027-01")).toBe(83333);
    expect(acumuladoMeta("a", movs, "2027-12")).toBe(166666);
  });
  it("porcentagem inteira, sem ponto flutuante", () => {
    const p = progressoMeta({ id: "b", nome: "Reserva", tipo: "reserva", alvoCentavos: 800000, prazo: null }, movs, "2027-01");
    expect(p).toEqual({ acumulado: 30000, falta: 770000, pct100: 375 });
  });
});

describe("orçamento, contas fixas e lembretes", () => {
  const ls = [L({ fonte: "cartao", valorCentavos: 48000, categoria: "Moda e compras pessoais" }), L({ fonte: "conta", descricao: "Transferência enviada pelo Pix — FULANO IMOVEIS", valorCentavos: -100000, categoria: "Apartamento", data: "2027-01-08" })];
  const r = resumir(ls, [], ["2027-01"]);
  const orc = [{ categoria: "Moda e compras pessoais", limiteCentavos: 40000, competencia: null }];
  it("excesso de orçamento", () => expect(orcamentoVsGasto(orc, r)[0]).toMatchObject({ limite: 40000, gasto: 48000, excesso: 8000 }));
  const contas: ContaFixa[] = [
    { id: "ap", nome: "Apartamento", categoria: "Apartamento", valorCentavos: 100000, diaVencimento: 10, padrao: "FULANO IMOVEIS", ativa: true, inicio: null, fim: null },
    { id: "luz", nome: "Luz", categoria: "Moradia", valorCentavos: 23500, diaVencimento: 15, padrao: null, ativa: true, inicio: null, fim: null },
  ];
  const fx = statusFixos(contas, [], ls, "2027-01");
  it("conta paga reconhecida pelo extrato", () => expect(fx.find((f) => f.conta.id === "ap")).toMatchObject({ pago: true, origem: "extrato" }));
  it("conta não paga", () => expect(fx.find((f) => f.conta.id === "luz")?.pago).toBe(false));
  it("lembretes: vencimento em 2 dias e orçamento estourado", () => {
    const d = dicas({ hoje: "2027-01-13", resumoMes: r, orc, fixos: fx, metas: [], movs: [] });
    expect(d.map((x) => x.texto)).toEqual([
      "Luz vence em 2 dias, dia 15 (R$ 235).",
      "Você ultrapassou seu orçamento de moda e compras pessoais em R$ 80. Vamos proteger suas metas no restante do mês?",
    ]);
  });
});

describe("formatação", () => {
  it("brl", () => {
    expect(brl(123456)).toBe("R$ 1.234,56");
    expect(brl(300000)).toBe("R$ 3.000");
    expect(brl(-81835)).toBe("−R$ 818,35");
  });
});
