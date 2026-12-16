// Testes com dados 100% FICTÍCIOS.
import { describe, expect, it } from "vitest";
import type { Lancamento } from "../dominio";
import { casarComDigitados } from "../conciliacao";

const L = (p: Partial<Lancamento>): Lancamento => ({
  id: Math.random().toString(36).slice(2), data: "2027-01-10", competencia: "2027-01", fonte: "manual", conta: null,
  descricao: "x", valorCentavos: 0, parcela: null, origem: "teste", chave: Math.random().toString(), tipo: "despesa",
  categoria: null, subcategoria: null, natureza: null, essencial: null, ...p,
});

describe("casar lançamentos do extrato com os digitados", () => {
  it("compra no cartão digitada antes: mesma data e valor", () => {
    const dig = L({ descricao: "Restaurante", valorCentavos: 30000, data: "2026-12-16", competencia: "2027-01" });
    const doc = [L({ fonte: "cartao", descricao: "PADARIA FICTICIA", valorCentavos: 30000, data: "2026-12-16", competencia: "2027-01" })];
    expect(casarComDigitados(doc, [dig]).map(([, d]) => d.id)).toEqual([dig.id]);
  });
  it("Pix saindo da conta (valor negativo) casa com gasto digitado com uma palavra em comum", () => {
    const dig = L({ descricao: "Formatura março", valorCentavos: 31100, data: "2027-03-01", competencia: "2027-03" });
    const doc = [L({ fonte: "conta", descricao: "Pix enviado FORMATURA FICTICIA", valorCentavos: -31100, data: "2027-03-12", competencia: "2027-03" })];
    expect(casarComDigitados(doc, [dig])).toHaveLength(1);
  });
  it("mesmo valor mas sem nada em comum e datas longe: não casa", () => {
    const dig = L({ descricao: "Cinema", valorCentavos: 5000, data: "2027-01-02", competencia: "2027-01" });
    const doc = [L({ fonte: "cartao", descricao: "FARMACIA FICTICIA", valorCentavos: 5000, data: "2027-01-25", competencia: "2027-01" })];
    expect(casarComDigitados(doc, [dig])).toHaveLength(0);
  });
  it("valor diferente nunca casa", () => {
    const dig = L({ descricao: "Restaurante", valorCentavos: 30000, data: "2027-01-10" });
    const doc = [L({ fonte: "cartao", descricao: "RESTAURANTE", valorCentavos: 30050, data: "2027-01-10" })];
    expect(casarComDigitados(doc, [dig])).toHaveLength(0);
  });
  it("gasto não casa com entrada do mesmo valor", () => {
    const dig = L({ descricao: "Cliente", valorCentavos: 50000, tipo: "receita" });
    const doc = [L({ fonte: "conta", descricao: "Cliente", valorCentavos: -50000, tipo: "despesa" })];
    expect(casarComDigitados(doc, [dig])).toHaveLength(0);
  });
  it("parcelas: cada parcela digitada casa com a sua", () => {
    const d1 = L({ descricao: "Tênis", valorCentavos: 10000, parcela: "1/2", competencia: "2027-01", data: "2026-12-05" });
    const d2 = L({ descricao: "Tênis", valorCentavos: 10000, parcela: "2/2", competencia: "2027-02", data: "2026-12-05" });
    const doc = [L({ fonte: "cartao", descricao: "LOJA FICTICIA", valorCentavos: 10000, parcela: "2/2", competencia: "2027-02", data: "2026-12-05" })];
    expect(casarComDigitados(doc, [d1, d2]).map(([, d]) => d.id)).toEqual([d2.id]);
  });
  it("dois gastos iguais no documento e um digitado: só um sai", () => {
    const dig = L({ descricao: "Uber", valorCentavos: 2000, data: "2027-01-10" });
    const doc = [L({ descricao: "UBER TRIP", valorCentavos: 2000, data: "2027-01-10", fonte: "cartao" }), L({ descricao: "UBER TRIP", valorCentavos: 2000, data: "2027-01-11", fonte: "cartao" })];
    expect(casarComDigitados(doc, [dig])).toEqual([[0, dig]]);
  });
});
