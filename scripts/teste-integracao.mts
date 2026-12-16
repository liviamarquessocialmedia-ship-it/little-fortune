/**
 * Teste de integração das operações (gravar, desfazer, backup, restaurar, importar) contra
 * Postgres + PostgREST locais, com as mesmas políticas do Supabase. Dados 100% fictícios.
 * Uso: PGRST_URL=http://localhost:3300 JWT_SECRET=... npx tsx --conditions=react-server scripts/teste-integracao.mts
 */
import { createHmac } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import * as op from "../src/lib/servidor/operacoes";
import { carregarEstado } from "../src/lib/servidor/dados";
import { exportar, restaurar, Backup } from "../src/lib/servidor/backup";
import { estadoFicticio } from "../src/lib/previa";
import { resumir, mesesDoPeriodo, statusFixos } from "../src/lib/financas";
import { lerCSV } from "../src/lib/importacao/planilhas";
import { normalizar } from "../src/lib/normalizar";

const URL_ = process.env.PGRST_URL ?? "http://localhost:3300", SEGREDO = process.env.JWT_SECRET!;
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function jwt(sub: string, aal: string) {
  const h = b64({ alg: "HS256", typ: "JWT" }), p = b64({ sub, role: "authenticated", aal, exp: Math.floor(Date.now() / 1000) + 3600 });
  return `${h}.${p}.${createHmac("sha256", SEGREDO).update(`${h}.${p}`).digest("base64url")}`;
}
function cliente(sub: string, aal = "aal2"): SupabaseClient {
  return createClient("http://local.test", "anon", {
    auth: { persistSession: false },
    global: {
      headers: { Authorization: `Bearer ${jwt(sub, aal)}` },
      fetch: (u, init) => fetch(String(u).replace("http://local.test/rest/v1", URL_), init),
    },
  });
}
let falhas = 0;
const confere = (nome: string, ok: boolean, info = "") => { console.log(`${ok ? "OK  " : "FALHOU"} ${nome}${info ? " — " + info : ""}`); if (!ok) falhas++; };

const A = "11111111-1111-1111-1111-111111111111", B = "22222222-2222-2222-2222-222222222222";
const sa = cliente(A), sb2 = cliente(B);
const hoje = "2026-12-15";

// 1. carga inicial (backup fictício)
const e0 = estadoFicticio(hoje);
const backup: Backup = Backup.parse({
  formato: "little-fortune", versao: 1, perfil: { titular: "FULANA DE TESTE" },
  regras: [{ padrao: "CLIENTE AURORA", direcao: "entrada", categoria: "Receitas", tipo: "receita" }],
  metas: e0.metas.map((m) => ({ ref: m.id, nome: m.nome, tipo: m.tipo, alvo_centavos: m.alvoCentavos, prazo: m.prazo })),
  movimentos_meta: e0.movimentos.map((m) => ({ meta_ref: m.metaId, data: m.data, valor_centavos: m.valorCentavos })),
  contas_fixas: e0.fixas.map((c) => ({ ref: c.id, nome: c.nome, categoria: c.categoria, valor_centavos: c.valorCentavos, dia_vencimento: c.diaVencimento, padrao: c.padrao })),
  pagamentos_fixos: [], orcamento: e0.orcamento.map((o) => ({ categoria: o.categoria, limite_centavos: o.limiteCentavos, competencia: o.competencia })),
  lancamentos: e0.lancamentos.map((l) => ({ data: l.data, competencia: l.competencia, fonte: l.fonte, conta: l.conta, descricao: l.descricao, valor_centavos: l.valorCentavos, tipo: l.tipo, categoria: l.categoria, subcategoria: l.subcategoria, natureza: l.natureza, essencial: l.essencial, parcela: l.parcela, origem: l.origem, chave: l.chave })),
});
const r1 = await restaurar(sa, A, backup);
confere("restaurar carga inicial", r1.conta.lancamentos === e0.lancamentos.length && r1.conta.metas === 2 && r1.conta.contas_fixas === 4, r1.resumo);
const r2 = await restaurar(sa, A, backup);
confere("restaurar de novo não duplica", r2.conta.lancamentos === 0 && r2.conta.metas === 0 && r2.conta.orcamento === 0, r2.resumo);

let e = await carregarEstado(sa);
const dez = mesesDoPeriodo(2026, 12);
const consumoEsperado = resumir(e0.lancamentos, e0.movimentos, dez).consumo;
confere("números do banco = números calculados", resumir(e.lancamentos, e.movimentos, dez).consumo === consumoEsperado, `consumo ${consumoEsperado}`);

// 2. outra usuária e sessão sem 2 fatores não veem nada
confere("outra usuária não vê os dados", (await carregarEstado(sb2)).lancamentos.length === 0);
confere("sessão sem 2 fatores não vê os dados", (await carregarEstado(cliente(A, "aal1"))).lancamentos.length === 0);

// 3. gasto pelo chat + desfazer
const g = await op.registrarLancamento(sa, { data: hoje, descricao: "Restaurante", valorCentavos: 30000, tipo: "despesa", categoria: "Alimentação", subcategoria: "Restaurantes e lanches" }, "chat");
e = await carregarEstado(sa);
const c1 = resumir(e.lancamentos, e.movimentos, dez).consumo;
confere("gasto de R$ 300 entra no mês", c1 === consumoEsperado + 30000, g.resumo);
await op.desfazer(sa, g.operacaoId);
e = await carregarEstado(sa);
confere("desfazer remove o gasto", resumir(e.lancamentos, e.movimentos, dez).consumo === consumoEsperado);
confere("desfazer duas vezes é seguro", (await op.desfazer(sa, g.operacaoId)).resumo.includes("já tinha"));

// 4. reembolso diminui consumo
const rb = await op.registrarLancamento(sa, { data: hoje, descricao: "Amiga devolveu", valorCentavos: 5000, tipo: "reembolso", categoria: "Reembolsos de terceiros" }, "chat");
e = await carregarEstado(sa);
confere("reembolso diminui as despesas", resumir(e.lancamentos, e.movimentos, dez).consumo === consumoEsperado - 5000);
await op.desfazer(sa, rb.operacaoId);

// 5. conta fixa: marcar, desmarcar, desfazer
const celular = e.fixas.find((f) => f.nome === "Celular")!;
const m1 = await op.marcarFixo(sa, celular.id, "2026-12", true, "chat");
e = await carregarEstado(sa);
confere("marcar conta fixa como paga", statusFixos(e.fixas, e.pagamentos, e.lancamentos, "2026-12").find((f) => f.conta.id === celular.id)!.pago, m1.resumo);
const m2 = await op.marcarFixo(sa, celular.id, "2026-12", false, "manual");
await op.desfazer(sa, m2.operacaoId);
e = await carregarEstado(sa);
confere("desfazer desmarcação volta para paga", statusFixos(e.fixas, e.pagamentos, e.lancamentos, "2026-12").find((f) => f.conta.id === celular.id)!.pago);

// 6. orçamento: alterar e desfazer volta ao valor anterior
const o1 = await op.definirOrcamento(sa, "Alimentação", 40000, null, "chat");
await op.desfazer(sa, o1.operacaoId);
e = await carregarEstado(sa);
confere("desfazer orçamento volta a R$ 320", e.orcamento.find((o) => o.categoria === "Alimentação")!.limiteCentavos === 32000, o1.resumo);

// 7. recategorizar + regra + desfazer
const alvo = e.lancamentos.find((l) => l.descricao === "Salão" && l.competencia === "2026-12")!;
const rc = await op.recategorizar(sa, [alvo.id], { categoria: "Presentes", subcategoria: null }, "manual");
e = await carregarEstado(sa);
confere("recategorizar", e.lancamentos.find((l) => l.id === alvo.id)!.categoria === "Presentes", rc.resumo);
await op.desfazer(sa, rc.operacaoId);
e = await carregarEstado(sa);
confere("desfazer recategorização", e.lancamentos.find((l) => l.id === alvo.id)!.categoria === "Beleza e autocuidado");

// 8. guardar na meta
const meta = e.metas.find((m) => m.tipo === "intermediaria")!;
const gm = await op.guardarNaMeta(sa, meta.id, 20000, hoje, "chat");
e = await carregarEstado(sa);
confere("guardar na meta", resumir(e.lancamentos, e.movimentos, dez).guardado === 80000 + 20000, gm.resumo);
await op.desfazer(sa, gm.operacaoId);

// 8b. metas: ajustar valor/prazo, desfazer, retirada e meta nova
const reserva = e.metas.find((m) => m.tipo === "reserva")!;
const am = await op.salvarMeta(sa, reserva.id, { nome: reserva.nome, alvoCentavos: 1000000, prazo: "2027-12-31" }, "chat");
e = await carregarEstado(sa);
confere("ajustar meta para R$ 10.000", e.metas.find((m) => m.id === reserva.id)!.alvoCentavos === 1000000, am.resumo);
await op.desfazer(sa, am.operacaoId);
e = await carregarEstado(sa);
confere("desfazer ajuste da meta volta a R$ 8.000", e.metas.find((m) => m.id === reserva.id)!.alvoCentavos === 800000);
const rt = await op.guardarNaMeta(sa, reserva.id, 10000, hoje, "manual", true);
e = await carregarEstado(sa);
confere("retirada diminui o guardado", resumir(e.lancamentos, e.movimentos, dez).guardado === 80000 - 10000, rt.resumo);
await op.desfazer(sa, rt.operacaoId);
const nm = await op.salvarMeta(sa, null, { nome: "Viagem", alvoCentavos: 300000, prazo: "2027-07-31" }, "chat");
e = await carregarEstado(sa);
confere("criar meta nova", e.metas.some((m) => m.nome === "Viagem" && m.tipo === "outra"), nm.resumo);
await op.desfazer(sa, nm.operacaoId);
e = await carregarEstado(sa);
confere("desfazer meta nova", !e.metas.some((m) => m.nome === "Viagem"));
const pc = await op.registrarLancamento(sa, { data: "2026-12-10", descricao: "Tênis fictício", valorCentavos: 10000, tipo: "despesa", categoria: "Moda e compras pessoais", competencia: "2027-01", parcelas: 3 }, "manual");
e = await carregarEstado(sa);
const ps = e.lancamentos.filter((l) => l.descricao === "Tênis fictício").sort((x, y) => x.competencia.localeCompare(y.competencia));
confere("parcelado em 3x a partir da fatura de jan/2027", ps.length === 3 && ps.map((l) => l.competencia).join() === "2027-01,2027-02,2027-03" && ps.reduce((t, l) => t + l.valorCentavos, 0) === 10000 && ps[0].valorCentavos === 3334 && ps[2].parcela === "3/3", pc.resumo);
await op.desfazer(sa, pc.operacaoId);
e = await carregarEstado(sa);
confere("desfazer parcelado apaga as 3 parcelas", !e.lancamentos.some((l) => l.descricao === "Tênis fictício"));
const r26 = await op.salvarMeta(sa, null, { nome: "Reserva 2026", alvoCentavos: 300000, prazo: "2026-12-31", tipo: "reserva" }, "manual");
e = await carregarEstado(sa);
const reservas = e.metas.filter((m) => m.tipo === "reserva");
confere("meta do ano por ano: 2026 e 2027 separadas", reservas.length === 2 && reservas.some((m) => m.prazo === "2026-12-31" && m.alvoCentavos === 300000) && reservas.some((m) => m.id === reserva.id && m.alvoCentavos === 800000), r26.resumo);
await op.desfazer(sa, r26.operacaoId);
e = await carregarEstado(sa);
confere("desfazer meta de 2026", e.metas.filter((m) => m.tipo === "reserva").length === 1);

// 8b. gasto previsto digitado e depois o mesmo gasto chega no extrato: não conta duas vezes
const prev = await op.registrarLancamento(sa, { data: "2026-11-05", descricao: "Padaria prevista", valorCentavos: 4590, tipo: "despesa", categoria: "Lazer" }, "manual");
const csvP = "Data,Valor,Identificador,Descrição\n05/11/2026,-45.90,p1,Compra no débito - Padaria Fictícia\n";
const lsP = normalizar("conta_nubank", lerCSV(csvP).linhas, { regrasPessoais: [], titular: "FULANA DE TESTE" }, "extrato-previsto.csv");
const gp = await op.gravarImportados(sa, lsP, null, "Extrato previsto");
e = await carregarEstado(sa);
const padarias = e.lancamentos.filter((l) => /padaria/i.test(l.descricao) && l.competencia === "2026-11");
confere("previsto digitado é trocado pelo do extrato (1 só, com a categoria dela)", gp.substituidos === 1 && padarias.length === 1 && padarias[0].fonte !== "manual" && padarias[0].categoria === "Lazer", gp.resumo);
await op.desfazer(sa, gp.operacaoId);
e = await carregarEstado(sa);
const volta = e.lancamentos.filter((l) => /padaria/i.test(l.descricao) && l.competencia === "2026-11");
confere("desfazer a importação devolve o digitado", volta.length === 1 && volta[0].fonte === "manual");
await op.desfazer(sa, prev.operacaoId);

// 9. importação de extrato CSV fictício: entra no mês certo, repetidos ignorados, desfazer
const csv = "Data,Valor,Identificador,Descrição\n02/11/2026,-45.90,a1,Compra no débito - Padaria Fictícia\n03/11/2026,-12.00,a2,Compra no débito - Café Fictício\n";
const ls = normalizar("conta_nubank", lerCSV(csv).linhas, { regrasPessoais: [], titular: "FULANA DE TESTE" }, "extrato-ficticio.csv");
const i1 = await op.gravarImportados(sa, ls, null, "Extrato teste");
const i2 = await op.gravarImportados(sa, ls, null, "Extrato teste");
confere("importar CSV", i1.novos === 2 && i1.competencia === "2026-11", i1.resumo);
confere("reimportar ignora repetidos", i2.novos === 0 && i2.repetidos === 2, i2.resumo);
await op.desfazer(sa, i1.operacaoId);
e = await carregarEstado(sa);
confere("desfazer importação", !e.lancamentos.some((l) => l.descricao.includes("Padaria Fictícia")));

// 10. backup completo ida e volta
const bk = await exportar(sa);
confere("backup exporta tudo", bk.lancamentos.length === e0.lancamentos.length && bk.metas.length === 2 && bk.contas_fixas.length === 4 && bk.regras.length === 1);
const rB = await restaurar(sb2, B, bk);
const eB = await carregarEstado(sb2);
confere("backup restaurado em conta vazia dá os mesmos números", resumir(eB.lancamentos, eB.movimentos, dez).consumo === consumoEsperado && eB.pagamentos.length === 1, rB.resumo);
await op.desfazer(sb2, rB.operacaoId);
confere("desfazer restauração", (await carregarEstado(sb2)).lancamentos.length === 0);

// 11. validações
for (const [nome, f] of [
  ["valor negativo", () => op.registrarLancamento(sa, { data: hoje, descricao: "x", valorCentavos: -1, tipo: "despesa", categoria: "Outros" }, "chat")],
  ["data inválida", () => op.registrarLancamento(sa, { data: "2026-13-01", descricao: "x", valorCentavos: 100, tipo: "despesa", categoria: "Outros" }, "chat")],
  ["meta de outra usuária", () => op.guardarNaMeta(sb2, meta.id, 100, hoje, "chat")],
] as const) {
  let recusou = false; try { await f(); } catch { recusou = true; }
  confere(`recusa ${nome}`, recusou);
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTODOS OS TESTES PASSARAM");
process.exit(falhas ? 1 : 0);
