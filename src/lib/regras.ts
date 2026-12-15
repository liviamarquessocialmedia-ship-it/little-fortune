/**
 * Regras de classificação. As regras GERAIS (lojas, redes, apps) ficam no código.
 * As regras PESSOAIS (nomes de pessoas, clientes, contas próprias) ficam só no banco de dados,
 * na tabela `regras`, e têm prioridade sobre estas.
 */
import type { Classificacao, Fonte, TipoMov } from "./dominio";

export interface Regra {
  padrao: string; // expressão regular aplicada à descrição em MAIÚSCULAS
  direcao?: "entrada" | "saida" | "qualquer";
  fonte?: Fonte | null; // limita a regra a conta ou cartão
  tipo?: TipoMov; // padrão: despesa (saída) / estorno (crédito no cartão)
  categoria: string;
  subcategoria?: string | null;
  natureza?: "fixo" | "variavel" | null;
  essencial?: boolean | null;
}

type T = [string, string, string, "fixo" | "variavel", boolean];
const r = ([padrao, categoria, subcategoria, natureza, essencial]: T): Regra => ({ padrao, categoria, subcategoria, natureza, essencial });

export const REGRAS_GERAIS: Regra[] = ([
  // encargos
  ["JUROS|MULTA|IOF|ENCARGOS|ROTATIVO SALDO|TARIFA", "Juros e encargos financeiros", "Juros, multas e IOF", "variavel", false],
  // profissional
  ["CANVA|CHATGPT|OPENAI", "Despesas profissionais", "Ferramentas e assinaturas", "fixo", true],
  ["RECEITA ?FEDERAL|ZPY\\*RECEITA", "Impostos e taxas", "DAS MEI", "fixo", true],
  ["PREF MUN", "Impostos e taxas", "Taxas municipais", "variavel", true],
  // educação
  ["FORMO BRASIL", "Educação", "Formatura", "fixo", true],
  ["AUTO ESCOLA", "Educação", "Cursos (autoescola / CNH)", "variavel", false],
  // moradia
  ["ELETROPAULO|ENEL", "Moradia", "Energia elétrica", "fixo", true],
  ["TIM POS|CLARO|RECARGA(?!PAY)", "Moradia", "Celular e internet", "fixo", true],
  ["IGREJA|MINISTERIO", "Dízimo e contribuições religiosas", "Dízimo", "fixo", true],
  // assinaturas
  ["SPOTIFY|GOOGLE ONE|GOOGLE\\*ONE|GOOGLE G1|APPLE\\.COM|AMAZON ?PRIME|IFOOD CLUB|NETFLIX", "Assinaturas", "Streaming e apps", "fixo", false],
  ["CONSORCIO", "Despesas extraordinárias", "Consórcio", "fixo", false],
  // transporte
  ["RECARGAPAY", "Transporte", "Passagens para faculdade", "fixo", true],
  ["UBER|99 ?RIDE|99APP|^99\\*|PG \\*99|DL\\*99|DL \\*UBER", "Transporte", "Uber e aplicativos", "variavel", false],
  ["POSTO|AUTOPOSTO|POSTO DE ABAST|CARBURANTE", "Transporte", "Gasolina", "variavel", true],
  ["AUTOPASS|PRODATA|BILHUNICO|BILHETE|ATM TMOB|SPTRANS|METRO", "Transporte", "Passagens para faculdade", "fixo", true],
  ["ESTACIONAMENTO|ZUL \\d|G1ESTAC|ESTAPAR", "Transporte", "Estacionamento", "variavel", false],
  ["PITSTOP|AUTO PECAS|AUTOPECAS|MECANICA|BORRACHARIA", "Transporte", "Manutenção do veículo", "variavel", true],
  // saúde
  ["RAIA|DROGASIL|DROGARIA|DROGA |FARMA(?!CIAS)|FARMACIA", "Saúde", "Farmácia", "variavel", true],
  // beleza
  ["ESPACOLASER|ESTETICA", "Beleza e autocuidado", "Procedimentos estéticos", "variavel", false],
  ["SALAO|HAIR|CABELO|BARBEARIA|MANICURE", "Beleza e autocuidado", "Cabelo", "variavel", false],
  ["BOTICARI|KIKO|EPOCA|SEPHORA|GRANADO|NATURA|PERFUMARIA|PLANETMAKE|PLENITUDE", "Beleza e autocuidado", "Cosméticos", "variavel", false],
  // moda
  ["MIDWAY|CEA PAY", "Moda e compras pessoais", "Roupas (cartão de loja)", "variavel", false],
  ["LARROUDE|NOVA ERA SPORTS|CENTAURO|NETSHOES", "Moda e compras pessoais", "Calçados", "variavel", false],
  ["BIJU|ACESSORIOS|CHROD", "Moda e compras pessoais", "Acessórios", "variavel", false],
  ["ZARA|COTTON ON|H&M|HM ANALIA|YOUCOM|RENNER|RIACHUELO|\\bCEA\\b|SHEIN|BERSHKA|FARM ECOM|CONFEC|ALFAIATARIA|MODAS|BLACKTAG|AZZUMI", "Moda e compras pessoais", "Roupas", "variavel", false],
  ["ALIEXPRESS|TIKTOK|AMAZON|MERCADOLIVRE|AMERICANAS|SHPP|SHOPEE|PIX MARKETPLACE", "Moda e compras pessoais", "Outras compras pessoais", "variavel", false],
  // presentes, viagens, lazer
  ["PRE\\*SENTE|FLORES|CACAU SHOW", "Presentes", "Presentes", "variavel", false],
  ["POUSADA|AIRBNB|HOTEL|BOOKING|BETO CARRERO", "Viagens", "Viagens e passeios", "variavel", false],
  ["TICKETMASTER|SYMPLA|INGRESSOS|CINEMARK|CINEMA|ADEGA|\\bBAR\\b|CHOPP", "Lazer", "Eventos, festas e bares", "variavel", false],
  // alimentação
  ["99FOOD|KEETA|IFD\\*|IFOOD|RAPPI", "Alimentação", "Delivery", "variavel", false],
  ["SUPERMERCADO|MINI PRECO|NAGUMO|TENDA|ASSAI|CARREFOUR|ATACADAO|SACOLAO|MERCAD|CARNES|HIPERBOI|PESCADOS|MERCEARIA|VERDUREIRA|HORTIFRUTI|OXXO|DIA BRASIL|PAO DE ACUCAR", "Alimentação", "Supermercado", "variavel", true],
  ["PADARIA|CAFE|KRISPY|GELATO|SORVET|DOCE|ACAI|DONUT|STARBUCKS", "Alimentação", "Cafés e doces", "variavel", false],
  ["BURGER|MC ?DONALDS|POPEYES|BKDRIVE|BOBS|FAST FOOD|LANCHE|PASTE|SALGAD|ARCOS DOURADOS|SANDUICHE|PIZZA|SUSHI|RESTAUR|OUTBACK|BUFFET|GASTRONOMIA|EMPORIO|HABIB", "Alimentação", "Restaurantes e lanches", "variavel", false],
] as T[]).map(r);

export const SEM_CLASSIFICACAO = { categoria: "Outros", subcategoria: "Não identificado", natureza: "variavel" as const, essencial: false };

export const normDesc = (s: string) => s.toUpperCase().replace(/\s+/g, " ");

const cache = new Map<string, RegExp>();
export function regex(p: string): RegExp {
  let rx = cache.get(p);
  if (!rx) { rx = new RegExp(p); cache.set(p, rx); }
  return rx;
}

/** Primeira regra que casar (pessoais antes das gerais). */
export function acharRegra(desc: string, regras: Regra[], ctx: { fonte: Fonte; entrada: boolean }): Regra | null {
  const u = normDesc(desc);
  for (const rg of regras) {
    if (rg.fonte && rg.fonte !== ctx.fonte) continue;
    if (rg.direcao === "entrada" && !ctx.entrada) continue;
    if (rg.direcao === "saida" && ctx.entrada) continue;
    if (regex(rg.padrao).test(u)) return rg;
  }
  return null;
}

export function classificacaoDe(rg: Regra | null, tipoPadrao: TipoMov): Classificacao {
  if (!rg) return { tipo: tipoPadrao, ...SEM_CLASSIFICACAO };
  return {
    tipo: rg.tipo ?? tipoPadrao,
    categoria: rg.categoria,
    subcategoria: rg.subcategoria ?? null,
    natureza: rg.natureza ?? null,
    essencial: rg.essencial ?? null,
  };
}
