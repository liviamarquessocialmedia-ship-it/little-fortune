/**
 * Dados FICTÍCIOS para ver o visual localmente (npm run previa). Nada aqui é real.
 * Só funciona em desenvolvimento; no site publicado esta rota de prévia não existe.
 */
import type { Estado } from "./servidor/dados";
import type { Lancamento } from "./dominio";

export const previaAtiva = () => process.env.NODE_ENV === "development" && process.env.LF_PREVIA === "1";

export function estadoFicticio(hoje: string): Estado {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const L: Lancamento[] = [];
  let n = 0;
  const add = (data: string, descricao: string, categoria: string | null, valor: number, tipo: Lancamento["tipo"] = "despesa", fonte: Lancamento["fonte"] = "cartao", sub: string | null = null) =>
    L.push({ id: `f${++n}`, data, competencia: data.slice(0, 7), fonte, conta: fonte === "conta" ? "Conta (fictícia)" : "Cartão (fictício)", descricao, valorCentavos: valor, tipo, categoria, subcategoria: sub, natureza: null, essencial: null, parcela: null, origem: fonte === "conta" ? "Extrato fictício" : "Fatura fictícia", chave: `f${n}` });
  const [ah, mh] = [+hoje.slice(0, 4), +hoje.slice(5, 7)];
  for (let k = 0; k < 12; k++) {
    let a = ah, m = mh - k; while (m < 1) { m += 12; a--; }
    const d = (dia: number) => `${a}-${String(m).padStart(2, "0")}-${String(Math.min(dia, 28)).padStart(2, "0")}`;
    add(d(5), "Cliente Aurora (fictício)", "Receitas", 300000, "receita", "conta");
    add(d(12), "Cliente Bela (fictício)", "Receitas", 200000, "receita", "conta");
    add(d(10), "Pix — Parcela do apartamento", "Apartamento", -100000, "despesa", "conta");
    add(d(11), "Pix — Dízimo", "Dízimo e contribuições religiosas", -50000, "despesa", "conta");
    add(d(15), "Pix — Luz (repasse)", "Moradia", -23000, "despesa", "conta", "Energia");
    add(d(20), "Boleto — Formatura", "Educação", -30000, "despesa", "conta");
    for (let i = 0; i < 6; i++) add(d(1 + Math.floor(rnd() * 27)), ["Mercadinho da rua", "Restaurante universitário", "Lanchonete", "Café da tarde"][i % 4], "Alimentação", Math.round((1500 + rnd() * 9000) / 100) * 100, "despesa", "cartao", ["Mercado", "Restaurantes e lanches", "Restaurantes e lanches", "Cafés e doces"][i % 4]);
    for (let i = 0; i < 3; i++) add(d(1 + Math.floor(rnd() * 27)), ["Recarga transporte", "Posto de gasolina", "Corrida de app"][i], "Transporte", Math.round((2000 + rnd() * 9000) / 100) * 100);
    add(d(18), "Loja de roupas", "Moda e compras pessoais", Math.round((8000 + rnd() * 15000) / 100) * 100);
    add(d(22), "Salão", "Beleza e autocuidado", 6000);
    add(d(24), "Streaming", "Assinaturas", 2990);
    if (k === 0) add(d(9), "Estorno loja", "Moda e compras pessoais", -4000, "estorno");
  }
  const meta = (id: string, nome: string, tipo: "reserva" | "intermediaria", alvo: number, prazo: string) => ({ id, nome, tipo, alvoCentavos: alvo, prazo });
  return {
    lancamentos: L,
    metas: [meta("m1", "Reserva", "reserva", 800000, `${ah + 1}-12-31`), meta("m2", "Intermediária", "intermediaria", 500000, `${ah + 1}-06-30`)],
    movimentos: [
      { id: "v1", metaId: "m1", data: `${ah}-${String(mh).padStart(2, "0")}-06`, valorCentavos: 50000 },
      { id: "v2", metaId: "m2", data: `${ah}-${String(mh).padStart(2, "0")}-06`, valorCentavos: 30000 },
    ],
    fixas: [
      { id: "c1", nome: "Apartamento", categoria: "Apartamento", valorCentavos: 100000, diaVencimento: 10, padrao: "APARTAMENTO", ativa: true, inicio: null, fim: null },
      { id: "c2", nome: "Luz", categoria: "Moradia", valorCentavos: 23000, diaVencimento: 15, padrao: "LUZ", ativa: true, inicio: null, fim: null },
      { id: "c3", nome: "Formatura", categoria: "Educação", valorCentavos: 30000, diaVencimento: 20, padrao: "FORMATURA", ativa: true, inicio: null, fim: null },
      { id: "c4", nome: "Celular", categoria: "Moradia", valorCentavos: 4500, diaVencimento: 28, padrao: null, ativa: true, inicio: null, fim: null },
    ],
    pagamentos: [],
    orcamento: [
      { categoria: "Alimentação", limiteCentavos: 32000, competencia: null },
      { categoria: "Moda e compras pessoais", limiteCentavos: 15000, competencia: null },
      { categoria: "Transporte", limiteCentavos: 20000, competencia: null },
    ],
    perfil: { titular: null, modoDiscreto: true, mascotePath: null },
  };
}
