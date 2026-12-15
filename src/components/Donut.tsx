import { brl } from "@/lib/dominio";

export interface Fatia { nome: string; valor: number; cor: string }

/** Rosca de despesas: fatias com 2 px de respiro, cor fixa por categoria. O centro mostra o total líquido. */
export function Donut({ fatias, total, rotulo = "Total de despesas" }: { fatias: Fatia[]; total: number; rotulo?: string }) {
  const soma = fatias.reduce((a, f) => a + f.valor, 0);
  const R = 150, r = 100, cx = 160, cy = 160, gap = 0.012;
  const P = (raio: number, ang: number) => `${(cx + raio * Math.cos(ang)).toFixed(2)},${(cy + raio * Math.sin(ang)).toFixed(2)}`;
  let a0 = -Math.PI / 2;
  const caminhos = soma > 0 ? fatias.map((f) => {
    const a1 = a0 + (f.valor / soma) * 2 * Math.PI;
    const A = a0 + gap, B = Math.max(A + 0.001, a1 - gap), L = B - A > Math.PI ? 1 : 0;
    a0 = a1;
    if (fatias.length === 1) return <circle key={f.nome} cx={cx} cy={cy} r={(R + r) / 2} fill="none" stroke={f.cor} strokeWidth={R - r}><title>{`${f.nome}: ${brl(f.valor)} (100%)`}</title></circle>;
    return (
      <path key={f.nome} d={`M${P(R, A)} A${R},${R} 0 ${L} 1 ${P(R, B)} L${P(r, B)} A${r},${r} 0 ${L} 0 ${P(r, A)} Z`} fill={f.cor}>
        <title>{`${f.nome}: ${brl(f.valor)} (${Math.round((f.valor * 100) / soma)}%)`}</title>
      </path>
    );
  }) : [<circle key="vazio" cx={cx} cy={cy} r={(R + r) / 2} fill="none" stroke="#F2E1E7" strokeWidth={R - r} />];
  return (
    <svg className="donut" viewBox="0 0 320 320" role="img" aria-label={`Despesas por categoria, total ${brl(total)}`}>
      {caminhos}
      <text x="160" y="165" textAnchor="middle" fontSize={brl(total).length > 11 ? 28 : 34} fontWeight="700" fill="#782D46">{brl(total)}</text>
      <text x="160" y="194" textAnchor="middle" fontSize="16" fill="#8B6F79">{rotulo}</text>
    </svg>
  );
}
