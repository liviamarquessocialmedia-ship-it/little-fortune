/** Categorias do painel: nome, emoji e cor. A cor segue a categoria (nunca a posição no ranking). */
export interface Cat { nome: string; emoji: string; cor: string | null }

// 7 categorias com cor própria (paleta validada para daltonismo, com rótulos ao lado); as demais aparecem em cinza no gráfico.
export const CATEGORIAS: Cat[] = [
  { nome: "Apartamento", emoji: "🏠", cor: "#A8587A" },
  { nome: "Alimentação", emoji: "🍓", cor: "#D6A73E" },
  { nome: "Transporte", emoji: "🚗", cor: "#5E8FD0" },
  { nome: "Moda e compras pessoais", emoji: "🎀", cor: "#E393AE" },
  { nome: "Dízimo e contribuições religiosas", emoji: "♡", cor: "#76A562" },
  { nome: "Educação", emoji: "🎓", cor: "#9C78CC" },
  { nome: "Moradia", emoji: "💡", cor: "#D9875F" },
  { nome: "Beleza e autocuidado", emoji: "💅", cor: null },
  { nome: "Lazer", emoji: "🎈", cor: null },
  { nome: "Saúde", emoji: "🩺", cor: null },
  { nome: "Pix para pessoas", emoji: "💸", cor: null },
  { nome: "Presentes", emoji: "🎁", cor: null },
  { nome: "Viagens", emoji: "✈️", cor: null },
  { nome: "Assinaturas", emoji: "📺", cor: null },
  { nome: "Despesas profissionais", emoji: "💼", cor: null },
  { nome: "Impostos e taxas", emoji: "🧾", cor: null },
  { nome: "Juros e encargos financeiros", emoji: "⚠️", cor: null },
  { nome: "Cartão/conta BB (gastos não detalhados)", emoji: "🏦", cor: null },
  { nome: "Despesas extraordinárias", emoji: "📌", cor: null },
  { nome: "Intermediação (encomenda de bolo)", emoji: "🎂", cor: null },
  { nome: "Reembolsos de terceiros", emoji: "↩️", cor: null },
  { nome: "Outros", emoji: "✨", cor: null },
];

export const CINZA = "#B3A6AB";
const MAPA = new Map(CATEGORIAS.map((c) => [c.nome, c]));
export const infoCat = (nome: string): Cat => MAPA.get(nome) ?? { nome, emoji: "✨", cor: null };
export const NOMES_CATEGORIAS = CATEGORIAS.map((c) => c.nome);

/** Nome curto para a tela. */
export const curto = (nome: string) =>
  ({ "Moda e compras pessoais": "Roupas e compras", "Dízimo e contribuições religiosas": "Dízimo", "Juros e encargos financeiros": "Juros e encargos", "Cartão/conta BB (gastos não detalhados)": "Banco do Brasil", "Intermediação (encomenda de bolo)": "Encomenda de bolo" } as Record<string, string>)[nome] ?? nome;
