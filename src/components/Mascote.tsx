// Mascote e ilustrações originais (SVG). A imagem da mascote pode ser trocada pela foto que você escolher.
/* eslint-disable @next/next/no-img-element */
export function Mascote({ src, alt = "" }: { src?: string | null; alt?: string }) {
  if (src) return <span className="masc"><img src={src} alt={alt} /></span>;
  return (
    <span className="masc" aria-hidden="true">
      <svg viewBox="0 0 100 135" width="80%" height="80%">
      <ellipse cx="50" cy="128" rx="24" ry="4" fill="#000" opacity=".08"/>
      <path d="M36 92 q-2 30 6 34 h6 l2-14 2 14 h6 q8-4 6-34 z" fill="#FBE3D3"/>
      <ellipse cx="50" cy="96" rx="19" ry="20" fill="#FCE7DA"/>
      <path d="M32 88 q-8 8 -6 18" stroke="#F6D3C0" strokeWidth="7" strokeLinecap="round" fill="none"/>
      <path d="M68 88 q8 8 6 18" stroke="#F6D3C0" strokeWidth="7" strokeLinecap="round" fill="none"/>
      <circle cx="50" cy="52" r="28" fill="#FCE7DA"/>
      <path d="M20 56 a30 30 0 0 1 60 0 q0 -6 -4 -6 q-8 -16 -26 -16 q-18 0 -26 16 q-4 0 -4 6 z" fill="#C2334F"/>
      <path d="M21 56 q0-30 29-32 q29 2 29 32 q-6-12-29-14 q-23 2-29 14z" fill="#D8435F"/>
      <ellipse cx="38" cy="33" rx="6" ry="3" fill="#fff" opacity=".45" transform="rotate(-25 38 33)"/>
      <path d="M50 24 q2-12 10-16" stroke="#6E8F45" strokeWidth="3" fill="none" strokeLinecap="round"/>
      <path d="M58 9 q12-4 16 4 q-10 6-16-4z" fill="#8DB062"/>
      <ellipse cx="41" cy="60" rx="2.6" ry="3.4" fill="#4A2A36"/>
      <ellipse cx="59" cy="60" rx="2.6" ry="3.4" fill="#4A2A36"/>
      <circle cx="35" cy="67" r="4.5" fill="#F4A9B8" opacity=".7"/>
      <circle cx="65" cy="67" r="4.5" fill="#F4A9B8" opacity=".7"/>
      <path d="M47 68 q3 3 6 0" stroke="#B0566E" strokeWidth="1.8" fill="none" strokeLinecap="round"/>
    </svg>
    </span>
  );
}
export function Porquinho() {
  return <svg viewBox="0 0 100 100" width="66" height="66" aria-hidden="true">
      <ellipse cx="50" cy="84" rx="30" ry="4" fill="#000" opacity=".07"/>
      <rect x="30" y="70" width="9" height="13" rx="4" fill="#F2B3C4"/><rect x="61" y="70" width="9" height="13" rx="4" fill="#F2B3C4"/>
      <ellipse cx="50" cy="58" rx="34" ry="25" fill="#F8C9D6"/>
      <path d="M27 40 l-4-14 14 8z" fill="#F2B3C4"/><path d="M73 40 l4-14 -14 8z" fill="#F2B3C4"/>
      <rect x="42" y="34" width="16" height="3.5" rx="1.75" fill="#C98299"/>
      <ellipse cx="50" cy="62" rx="11" ry="8" fill="#F2B3C4"/><circle cx="46" cy="62" r="2" fill="#C98299"/><circle cx="54" cy="62" r="2" fill="#C98299"/>
      <circle cx="36" cy="52" r="2.6" fill="#4A2A36"/><circle cx="64" cy="52" r="2.6" fill="#4A2A36"/>
      <path d="M40 22 q-10-8 -12 2 q8 6 12-2z M40 22 q10-8 12 2 q-8 6-12-2z" fill="#F2D07A"/><circle cx="40" cy="22" r="3" fill="#E6B84C"/>
      <circle cx="80" cy="80" r="5" fill="#F2D07A"/><circle cx="88" cy="74" r="3" fill="#F2D07A"/>
    </svg>;
}
export function Casinha() {
  return <svg viewBox="0 0 100 100" width="66" height="66" aria-hidden="true">
      <ellipse cx="50" cy="88" rx="32" ry="4" fill="#000" opacity=".07"/>
      <rect x="24" y="44" width="52" height="42" rx="4" fill="#F8C9D6"/>
      <path d="M16 48 L50 18 L84 48 z" fill="#782D46" stroke="#782D46" strokeWidth="4" strokeLinejoin="round"/>
      <rect x="62" y="24" width="8" height="14" fill="#9A4766"/>
      <rect x="43" y="62" width="14" height="24" rx="7" fill="#FFF9F0"/>
      <circle cx="54" cy="75" r="1.4" fill="#C2486F"/>
      <rect x="29" y="54" width="10" height="10" rx="2" fill="#FFF9F0"/><rect x="61" y="54" width="10" height="10" rx="2" fill="#FFF9F0"/>
      <path d="M50 34 c-3-3-7 0-4 4 l4 4 4-4 c3-4-1-7-4-4z" fill="#F8C9D6"/>
      <circle cx="22" cy="84" r="6" fill="#C8D9B5"/><circle cx="80" cy="84" r="6" fill="#C8D9B5"/>
    </svg>;
}
