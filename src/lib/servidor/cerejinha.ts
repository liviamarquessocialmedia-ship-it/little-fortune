import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { brl, gasto, entrada, TIPOS_CONSUMO } from "../dominio";
export { hojeBrasil } from "../dominio";
import { NOMES_CATEGORIAS, curto } from "../categorias";
import { mesesDoPeriodo, orcamentoVsGasto, progressoMeta, resumir, statusFixos, ANUAL } from "../financas";
import { carregarEstado, type Estado } from "./dados";
import * as op from "./operacoes";

/**
 * A Cerejinha entende a frase e escolhe uma ação. Quem grava e quem faz as contas é o código:
 * valores, datas e categorias são conferidos antes de gravar, e toda alteração pode ser desfeita.
 * O que vai para a IA: a mensagem, as últimas mensagens da conversa, nomes das categorias,
 * das contas fixas (com valor e dia) e das metas, e o resultado das consultas que ela pedir.
 * Extratos, PDFs e o perfil financeiro completo nunca são enviados.
 */

export const MODELO = "claude-opus-5-5";

const nulo = <T extends object>(t: T) => ({ anyOf: [t, { type: "null" }] });
const DATA = { type: "string", description: "AAAA-MM-DD" };
const COMP = { type: "string", description: "AAAA-MM" };
const CENT = { type: "integer", description: "valor em centavos (R$ 300 = 30000)" };

function ferramentas(e: Estado): Anthropic.Beta.BetaTool[] {
  const cat = { type: "string", enum: NOMES_CATEGORIAS };
  const fixas = e.fixas.filter((f) => f.ativa).map((f) => f.nome);
  const metas = e.metas.map((m) => m.nome);
  const t = (name: string, description: string, properties: Record<string, unknown>): Anthropic.Beta.BetaTool => ({
    name, description, strict: true,
    input_schema: { type: "object", properties, required: Object.keys(properties), additionalProperties: false },
  });
  const lista: Anthropic.Beta.BetaTool[] = [
    t("registrar_gasto", "Registra um gasto que ela contou (ex.: 'hoje gastei R$ 300 no restaurante'). Use só quando o valor estiver claro.", {
      data: DATA, valor_centavos: CENT, descricao: { type: "string", description: "curta, ex.: 'Restaurante'" }, categoria: cat,
      subcategoria: nulo({ type: "string", description: "ex.: 'Restaurantes e lanches', 'Mercado', 'Uber/99', 'Gasolina'" }),
    }),
    t("registrar_entrada", "Registra dinheiro que entrou. tipo: 'receita' = pagamento de cliente ou auxílio; 'entrada_pessoas' = ajuda ou Pix de familiares/amigos; 'reembolso' = alguém devolveu um gasto dela.", {
      data: DATA, valor_centavos: CENT, descricao: { type: "string" }, tipo: { type: "string", enum: ["receita", "entrada_pessoas", "reembolso"] },
      categoria: nulo(cat),
    }),
    t("definir_orcamento", "Muda o limite de gasto de uma categoria. competencia nula = vale para todos os meses.", {
      categoria: cat, limite_centavos: CENT, competencia: nulo(COMP),
    }),
    t("buscar_lancamentos", "Procura lançamentos já registrados (para responder perguntas ou achar ids antes de recategorizar).", {
      texto: nulo({ type: "string" }), competencia: nulo(COMP), categoria: nulo(cat),
    }),
    t("recategorizar", "Muda a categoria de lançamentos existentes (ids vindos de buscar_lancamentos). Se ela disser que é sempre assim, passe em regra_padrao um trecho da descrição para os próximos extratos.", {
      ids: { type: "array", items: { type: "string" } }, categoria: cat, subcategoria: nulo({ type: "string" }), regra_padrao: nulo({ type: "string" }),
    }),
    t("consultar_resumo", "Números do painel calculados pelo sistema (entradas, despesas, saldo livre, guardado, categorias, orçamento, contas fixas). mes nulo = ano inteiro. Nunca some valores por conta própria: use esta ferramenta.", {
      ano: { type: "integer" }, mes: nulo({ type: "integer", description: "1 a 12" }),
    }),
    t("desfazer_ultima", "Desfaz a última alteração feita no site.", {}),
  ];
  if (fixas.length) lista.push(t("marcar_conta_fixa", "Marca (ou desmarca) uma conta fixa como paga no mês (ex.: 'paguei o apartamento').", {
    conta: { type: "string", enum: fixas }, competencia: COMP, pago: { type: "boolean" },
  }));
  if (metas.length) {
    lista.push(t("guardar_na_meta", "Registra dinheiro guardado numa meta (ex.: 'guardei 200 na intermediária'). retirar = true quando ela tirou dinheiro da meta.", {
      meta: { type: "string", enum: metas }, valor_centavos: CENT, data: DATA, retirar: { type: "boolean" },
    }));
    lista.push(t("ajustar_meta", "Muda o valor-alvo, o prazo ou o nome de uma meta (ex.: 'aumenta minha meta de 2027 para 10 mil'). Campos nulos ficam como estão.", {
      meta: { type: "string", enum: metas }, alvo_centavos: nulo(CENT), prazo: nulo(DATA), nome: nulo({ type: "string" }),
    }));
  }
  lista.push(t("criar_meta", "Cria uma meta nova (ex.: 'quero juntar 3 mil para uma viagem até julho'). Cada meta aparece no ano do seu prazo. tipo 'reserva' = a meta principal do ano, 'intermediaria' = a intermediária do ano, 'outra' = qualquer outra. Para a meta do ano ou a intermediária, use nomes como 'Reserva 2026' e 'Intermediária 2026'.", {
    nome: { type: "string" }, alvo_centavos: CENT, prazo: nulo(DATA), tipo: { type: "string", enum: ["reserva", "intermediaria", "outra"] },
  }));
  return lista;
}

function sistema(e: Estado, hoje: string): string {
  const fixas = e.fixas.filter((f) => f.ativa).map((f) => `- ${f.nome}: ${brl(f.valorCentavos)}, vence dia ${f.diaVencimento} (${curto(f.categoria)})`).join("\n") || "- nenhuma cadastrada";
  const metas = e.metas.map((m) => `- ${m.nome}: alvo ${brl(m.alvoCentavos)}${m.prazo ? `, prazo ${m.prazo}` : ""}`).join("\n") || "- nenhuma cadastrada";
  return `Você é a Cerejinha, a assistente do site particular de finanças da Lívia (Little Fortune). Ela é social media PJ/MEI, mora no Brasil e escreve em português.
Hoje é ${hoje} (horário de Brasília).

Como agir:
- Quando ela contar algo que mexe no dinheiro (um gasto, uma conta paga, uma entrada, dinheiro guardado ou retirado de uma meta, um limite novo, uma meta nova ou ajustada), use a ferramenta certa direto, sem pedir confirmação. Toda alteração aparece com um botão "Desfazer".
- Datas: "hoje" = ${hoje}; "ontem", "dia 10", "12/12" são relativas a hoje. Sem data, use hoje.
- Valores em centavos inteiros: "R$ 300" = 30000, "45,90" = 4590, "1.200" = 120000.
- Se faltar o valor, ou se não der para saber o que ela quis, pergunte em uma frase. Não invente valor, data, categoria ou lançamento.
- Escolha a categoria pela lista. Restaurante, mercado, lanche e café são Alimentação; Uber, gasolina e recarga do transporte são Transporte; roupas e acessórios são "Moda e compras pessoais".
- Para qualquer número do painel (quanto gastou, quanto sobrou, quanto falta), chame consultar_resumo e repita os valores que ela devolver. Não faça somas nem porcentagens de cabeça.
- Responda curto e carinhoso, em 1 a 3 frases, sem markdown. Pode dar uma dica gentil quando fizer sentido, sem sermão.
- Nunca peça senha de banco, código de segurança, token ou número completo de cartão. Você não faz pagamentos, Pix nem transferências: só registra o que ela conta.

Contas fixas:
${fixas}

Metas:
${metas}`;
}

type Bloco = Anthropic.Beta.BetaContentBlockParam;

export interface RespostaChat { texto: string; acoes: op.Feito[] }

export async function conversar(sb: SupabaseClient, mensagem: string, historico: { papel: string; texto: string }[], hoje: string): Promise<RespostaChat> {
  const cliente = new Anthropic(); // lê ANTHROPIC_API_KEY do ambiente
  let estado = await carregarEstado(sb);
  const acoes: op.Feito[] = [];

  const conversa = historico.map((m) => `${m.papel === "usuario" ? "Lívia" : "Cerejinha"}: ${m.texto}`).join("\n");
  const messages: Anthropic.Beta.BetaMessageParam[] = [{
    role: "user",
    content: (conversa ? `Conversa recente (só para contexto):\n${conversa}\n\n` : "") + `Mensagem nova da Lívia: ${mensagem}`,
  }];

  for (let volta = 0; volta < 6; volta++) {
    const r = await cliente.beta.messages.create({
      model: MODELO,
      max_tokens: 2000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system: sistema(estado, hoje),
      tools: ferramentas(estado),
      tool_choice: { type: "auto" },
      messages,
    });
    await sb.from("uso_ia").insert({ modelo: r.model, tokens_entrada: r.usage.input_tokens, tokens_saida: r.usage.output_tokens });

    if (r.stop_reason === "refusal") return { texto: "Não consigo ajudar com isso por aqui. Pode me contar de outro jeito?", acoes };
    const texto = r.content.filter((b) => b.type === "text").map((b) => (b as Anthropic.Beta.BetaTextBlock).text).join("").trim();
    if (r.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: r.content as Bloco[] }); continue; }
    if (r.stop_reason !== "tool_use") return { texto: texto || (acoes.length ? "Prontinho! ♡" : "Hmm, não entendi. Pode repetir?"), acoes };
    if (r.stop_reason === "tool_use" && r.content.length === 0) break;

    messages.push({ role: "assistant", content: r.content as Bloco[] });
    const resultados: Bloco[] = [];
    for (const b of r.content) {
      if (b.type !== "tool_use") continue;
      let saida: string, erro = false;
      try {
        const res = await executar(sb, estado, b.name, b.input as Record<string, unknown>);
        if (res.feito) { acoes.push(res.feito); estado = await carregarEstado(sb); }
        saida = res.texto;
      } catch (e) {
        erro = true;
        saida = e instanceof op.Invalido ? e.message : "Não consegui fazer isso agora.";
        if (!(e instanceof op.Invalido)) console.error("ferramenta", b.name, e instanceof Error ? e.message : "");
      }
      resultados.push({ type: "tool_result", tool_use_id: b.id, content: saida, is_error: erro });
    }
    messages.push({ role: "user", content: resultados });
  }
  return { texto: acoes.length ? "Prontinho! ♡" : "Me perdi aqui. Pode repetir de outro jeito?", acoes };
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

async function executar(sb: SupabaseClient, e: Estado, nome: string, a: Record<string, unknown>): Promise<{ texto: string; feito?: op.Feito }> {
  const s = (k: string) => (a[k] == null ? null : String(a[k]));
  switch (nome) {
    case "registrar_gasto": {
      const f = await op.registrarLancamento(sb, {
        data: String(a.data), valorCentavos: a.valor_centavos as number, descricao: String(a.descricao), tipo: "despesa",
        categoria: String(a.categoria), subcategoria: s("subcategoria"), natureza: "variavel",
      }, "chat");
      return { texto: `Feito: ${f.resumo}`, feito: f };
    }
    case "registrar_entrada": {
      const tipo = a.tipo as "receita" | "entrada_pessoas" | "reembolso";
      const f = await op.registrarLancamento(sb, {
        data: String(a.data), valorCentavos: a.valor_centavos as number, descricao: String(a.descricao), tipo,
        categoria: tipo === "reembolso" ? s("categoria") ?? "Reembolsos de terceiros" : tipo === "receita" ? "Receitas" : "Entradas de pessoas",
        subcategoria: null,
      }, "chat");
      return { texto: `Feito: ${f.resumo}`, feito: f };
    }
    case "marcar_conta_fixa": {
      const c = e.fixas.find((x) => norm(x.nome) === norm(String(a.conta)));
      if (!c) throw new op.Invalido("Conta fixa não encontrada.");
      const f = await op.marcarFixo(sb, c.id, String(a.competencia), Boolean(a.pago), "chat");
      return { texto: `Feito: ${f.resumo}`, feito: f };
    }
    case "definir_orcamento": {
      const f = await op.definirOrcamento(sb, String(a.categoria), a.limite_centavos as number, s("competencia"), "chat");
      return { texto: `Feito: ${f.resumo}`, feito: f };
    }
    case "guardar_na_meta": {
      const m = e.metas.find((x) => norm(x.nome) === norm(String(a.meta)));
      if (!m) throw new op.Invalido("Meta não encontrada.");
      const f = await op.guardarNaMeta(sb, m.id, a.valor_centavos as number, String(a.data), "chat", a.retirar === true);
      return { texto: `Feito: ${f.resumo}`, feito: f };
    }
    case "ajustar_meta": {
      const m = e.metas.find((x) => norm(x.nome) === norm(String(a.meta)));
      if (!m) throw new op.Invalido("Meta não encontrada.");
      const f = await op.salvarMeta(sb, m.id, { nome: s("nome") ?? m.nome, alvoCentavos: (a.alvo_centavos as number | null) ?? m.alvoCentavos, prazo: s("prazo") ?? m.prazo }, "chat");
      return { texto: `Feito: ${f.resumo}`, feito: f };
    }
    case "criar_meta": {
      const f = await op.salvarMeta(sb, null, { nome: String(a.nome), alvoCentavos: a.alvo_centavos as number, prazo: s("prazo"), tipo: (["reserva", "intermediaria", "outra"].includes(String(a.tipo)) ? a.tipo : "outra") as op.TipoMeta }, "chat");
      return { texto: `Feito: ${f.resumo}`, feito: f };
    }
    case "buscar_lancamentos": {
      const t = s("texto") ? norm(s("texto")!) : null;
      const achados = e.lancamentos
        .filter((l) => (!t || norm(l.descricao).includes(t)) && (!a.competencia || l.competencia === a.competencia) && (!a.categoria || l.categoria === a.categoria))
        .sort((x, y) => (x.data < y.data ? 1 : -1));
      const linhas = achados.slice(0, 25).map((l) => {
        const v = (TIPOS_CONSUMO as string[]).includes(l.tipo) ? brl(gasto(l)) : `+${brl(entrada(l))}`;
        return `${l.id} | ${l.data} | ${l.descricao} | ${v} | ${l.categoria ?? "-"} | ${l.tipo}`;
      });
      return { texto: achados.length ? `${achados.length} encontrado(s)${achados.length > 25 ? ", mostrando os 25 mais recentes" : ""}:\nid | data | descrição | valor | categoria | tipo\n${linhas.join("\n")}` : "Nenhum lançamento encontrado." };
    }
    case "recategorizar": {
      const f = await op.recategorizar(sb, (a.ids as string[]) ?? [], { categoria: String(a.categoria), subcategoria: s("subcategoria") }, "chat");
      let texto = `Feito: ${f.resumo}`;
      if (s("regra_padrao")) {
        const r = await op.criarRegra(sb, { padrao: s("regra_padrao")!, direcao: "saida", categoria: String(a.categoria), subcategoria: s("subcategoria"), tipo: null }, "chat");
        texto += ` ${r.resumo}`;
        return { texto, feito: { operacaoId: f.operacaoId, resumo: `${f.resumo} ${r.resumo}` } };
      }
      return { texto, feito: f };
    }
    case "consultar_resumo": {
      const ano = Number(a.ano), mes = a.mes == null ? ANUAL : Number(a.mes);
      if (!Number.isInteger(ano) || (mes !== ANUAL && (mes < 1 || mes > 12))) throw new op.Invalido("Período inválido.");
      const meses = mesesDoPeriodo(ano, mes);
      const r = resumir(e.lancamentos, e.movimentos, meses);
      const ate = meses[meses.length - 1];
      const linhas = [
        `Período: ${mes === ANUAL ? ano : meses[0]}`,
        `Entradas (trabalho/auxílio): ${brl(r.receita)}`,
        `Entradas de pessoas (não contam como renda): ${brl(r.entradasPessoas)}`,
        `Despesas: ${brl(r.consumo)}`, `Guardado nas metas: ${brl(r.guardado)}`, `Saldo livre: ${brl(r.saldoLivre)}`,
        `Juros e encargos: ${brl(r.juros)}`,
        `Por categoria: ${r.porCategoria.map((c) => `${curto(c.categoria)} ${brl(c.valor)}`).join("; ") || "nada"}`,
      ];
      const orc = orcamentoVsGasto(e.orcamento, r).filter((o) => o.limite > 0);
      if (orc.length) linhas.push(`Orçamento: ${orc.map((o) => `${curto(o.categoria)} ${brl(o.gasto)} de ${brl(o.limite)}${o.excesso ? ` (passou ${brl(o.excesso)})` : ""}`).join("; ")}`);
      if (mes !== ANUAL) linhas.push(`Contas fixas: ${statusFixos(e.fixas, e.pagamentos, e.lancamentos, meses[0]).map((f) => `${f.conta.nome} ${f.pago ? "paga" : "a pagar"}`).join("; ") || "nenhuma"}`);
      for (const m of e.metas) { const p = progressoMeta(m, e.movimentos, ate); linhas.push(`Meta ${m.nome}: ${brl(p.acumulado)} de ${brl(m.alvoCentavos)}, faltam ${brl(p.falta)}`); }
      return { texto: linhas.join("\n") };
    }
    case "desfazer_ultima": {
      const id = await op.ultimaOperacao(sb);
      if (!id) return { texto: "Não há nada para desfazer." };
      const f = await op.desfazer(sb, id);
      return { texto: f.resumo, feito: { operacaoId: "", resumo: f.resumo } };
    }
  }
  throw new op.Invalido("Ferramenta desconhecida.");
}

