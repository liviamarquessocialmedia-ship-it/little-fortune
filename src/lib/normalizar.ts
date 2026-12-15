/**
 * Transforma as linhas lidas de um documento em lançamentos classificados.
 * Regras estruturais (pagamento de fatura, aplicações, juros, parcelas) são fixas;
 * regras pessoais (do banco de dados) vêm antes das gerais.
 */
import { addMeses, type Classificacao, type Fonte, type Lancamento, type TipoMov } from "./dominio";
import type { FonteDoc, LinhaDoc } from "./importacao/parsers";
import { acharRegra, classificacaoDe, normDesc, REGRAS_GERAIS, type Regra } from "./regras";

export interface RegraPessoal extends Regra {
  aPartirDe?: string | null; // AAAA-MM-DD: só vale para lançamentos desta data em diante
  ate?: string | null;
}

export interface Contexto {
  regrasPessoais: RegraPessoal[];
  /** nome do titular em MAIÚSCULAS, para reconhecer transferências entre contas próprias */
  titular?: string | null;
}

const neutro = (tipo: TipoMov, categoria: string, subcategoria: string | null = null): Classificacao =>
  ({ tipo, categoria, subcategoria, natureza: null, essencial: null });

const nomeAntesDoTraco = (d: string) => d.split(" - ")[0].trim().slice(0, 40);

function pessoais(ctx: Contexto, data: string): Regra[] {
  return ctx.regrasPessoais.filter((r) => (!r.aPartirDe || data >= r.aPartirDe) && (!r.ate || data <= r.ate));
}

function classificarConta(l: LinhaDoc, ctx: Contexto): Classificacao {
  const tipo = l.tipoDoc ?? "";
  const entrada = l.valorCentavos > 0;
  if (tipo === "Pagamento de fatura") return neutro("pagamento_fatura", "Pagamento de fatura");
  if (tipo.startsWith("Valor adicionado")) return neutro("credito_cartao_para_conta", "Pix no crédito (entrada do cartão)");
  if (tipo === "Aplicação RDB" || tipo === "Aplicação em investimento") return neutro("aporte", "Investimentos", tipo);
  if (tipo === "Resgate RDB" || tipo.startsWith("Devolução - Aplicação")) return neutro("resgate", "Investimentos", tipo);
  if (tipo === "Resgate de empréstimo") return neutro("emprestimo_pagamento", "Pagamento de empréstimo");
  if (tipo === "Crédito em conta") return neutro("emprestimo_recebido", "Empréstimo recebido");
  if (tipo.startsWith("Estorno") && /recarga/i.test(tipo)) return { tipo: "estorno", categoria: "Moradia", subcategoria: "Celular e internet", natureza: null, essencial: null };
  if (tipo.startsWith("Estorno")) return classificacaoDe(acharRegra(l.descricao, [...pessoais(ctx, l.data), ...REGRAS_GERAIS], { fonte: "conta", entrada: false }), "estorno");
  if (tipo.startsWith("Reembolso")) return { ...classificacaoDe(acharRegra(l.descricao, [...pessoais(ctx, l.data), ...REGRAS_GERAIS], { fonte: "conta", entrada: false }), "reembolso"), tipo: "reembolso" };

  // entradas na conta só seguem regras pessoais marcadas como "entrada" (ex.: cliente, reembolso da família)
  const candidatas = pessoais(ctx, l.data).filter((r) => (entrada ? r.direcao === "entrada" : r.direcao !== "entrada"));
  const rp = acharRegra(l.descricao, candidatas, { fonte: "conta", entrada });
  if (rp) return classificacaoDe(rp, entrada ? "entrada_pessoas" : "despesa");

  if (ctx.titular && normDesc(l.descricao).startsWith(ctx.titular + " - ")) {
    return neutro("transferencia_interna", "Transferência entre contas próprias");
  }
  if (entrada) {
    return { tipo: "entrada_pessoas", categoria: "Entradas de pessoas (a confirmar)", subcategoria: nomeAntesDoTraco(l.descricao), natureza: null, essencial: null };
  }
  const c = classificacaoDe(acharRegra(l.descricao, REGRAS_GERAIS, { fonte: "conta", entrada: false }), "despesa");
  if (c.categoria === "Outros" && tipo.startsWith("Transferência enviada")) {
    return { ...c, categoria: "Pix para pessoas", subcategoria: nomeAntesDoTraco(l.descricao) };
  }
  if (tipo === "Recarga de celular") return { ...c, categoria: "Moradia", subcategoria: "Celular e internet", natureza: "fixo", essencial: true };
  return c;
}

const CONTABIL_NU = /^(SALDO EM ATRASO|CRÉDITO DE ATRASO|SALDO EM ROTATIVO|CRÉDITO DE ROTATIVO|ENCERRAMENTO DE DÍVIDA|SALDO RESTANTE)/;

function classificarCartaoNubank(l: LinhaDoc, ctx: Contexto): Classificacao {
  const u = normDesc(l.descricao);
  if (u.startsWith("PAGAMENTO EM") || u.startsWith("PAGAMENTO RECEBIDO")) return neutro("pagamento_recebido_cartao", "Pagamento de fatura (lado do cartão)");
  if (CONTABIL_NU.test(u)) return neutro("contabil", "Lançamento contábil do banco (neutro)");
  if (/JUROS|MULTA|IOF|ESTORNO DE JUROS/.test(u)) return { tipo: "encargo", categoria: "Juros e encargos financeiros", subcategoria: "Atraso/rotativo do cartão Nubank", natureza: "variavel", essencial: false };
  if (l.secao && l.secao !== "compras") return neutro("pix_no_credito", "Pix no crédito (dívida no cartão)", l.descricao.slice(0, 40));
  const todas = [...pessoais(ctx, l.data), ...REGRAS_GERAIS];
  if (l.valorCentavos < 0) {
    const limpa = l.descricao.replace(/^"|"$/g, "").replace(/^(Estorno de|Crédito de|Desconto Antecipação)\s*/i, "");
    return classificacaoDe(acharRegra(limpa, todas, { fonte: "cartao", entrada: true }), "estorno");
  }
  return classificacaoDe(acharRegra(l.descricao, todas, { fonte: "cartao", entrada: false }), "despesa");
}

function classificarCartaoInter(l: LinhaDoc, ctx: Contexto): Classificacao {
  const u = normDesc(l.descricao);
  if (/PAGAMENTO ON LINE|DEB AUT|DEBITO AUTOMATICO|DEB AUTOM/.test(u)) return neutro("pagamento_recebido_cartao", "Pagamento de fatura Inter (lado do cartão)");
  if (/ENCARGOS|^IOF|ROTATIVO/.test(u)) return { tipo: "encargo", categoria: "Juros e encargos financeiros", subcategoria: "Rotativo do cartão Inter", natureza: "variavel", essencial: false };
  const todas = [...pessoais(ctx, l.data), ...REGRAS_GERAIS];
  if (l.valorCentavos < 0) return classificacaoDe(acharRegra(l.descricao, todas, { fonte: "cartao", entrada: true }), "estorno");
  return classificacaoDe(acharRegra(l.descricao, todas, { fonte: "cartao", entrada: false }), "despesa");
}

export function normalizar(fonteDoc: FonteDoc, linhas: LinhaDoc[], ctx: Contexto, origem: string): Lancamento[] {
  const vistos = new Map<string, number>();
  return linhas.map((l) => {
    let fonte: Fonte, conta: string | null, competencia = l.data.slice(0, 7), parcela: string | null = null, c: Classificacao;
    let descricao = l.descricao;
    if (fonteDoc === "conta_nubank") {
      fonte = "conta"; conta = "Nubank"; c = classificarConta(l, ctx);
      descricao = [l.tipoDoc, l.descricao].filter(Boolean).join(" — ");
    } else if (fonteDoc === "cartao_nubank") {
      fonte = "cartao"; conta = "Cartão Nubank" + (l.cartaoFinal ? ` ••${l.cartaoFinal}` : "");
      const p = normDesc(l.descricao).match(/PARCELA (\d+)\/(\d+)/); if (p) parcela = `${p[1]}/${p[2]}`;
      c = classificarCartaoNubank(l, ctx);
    } else {
      fonte = "cartao"; conta = "Cartão Inter" + (l.cartaoFinal ? ` ••${l.cartaoFinal}` : "");
      const p = normDesc(l.descricao).match(/PARCELA (\d+) DE (\d+)/);
      if (p) { parcela = `${+p[1]}/${+p[2]}`; competencia = addMeses(competencia, +p[1] - 1); }
      c = classificarCartaoInter(l, ctx);
    }
    // mesma linha repetida no mesmo documento (ex.: dois cafés iguais) recebe um número de ordem
    const base = [fonteDoc, l.cartaoFinal ?? "", l.data, l.tipoDoc ?? "", l.descricao, l.valorCentavos].join("|");
    const k = (vistos.get(base) ?? 0) + 1; vistos.set(base, k);
    if (c.subcategoria === "$nome") c = { ...c, subcategoria: l.descricao.split(/ - |\s\d/)[0].trim().slice(0, 40) };
    return { id: "", data: l.data, competencia, fonte, conta, descricao, valorCentavos: l.valorCentavos, parcela, origem, chave: `${base}|${k}`, ...c };
  });
}
