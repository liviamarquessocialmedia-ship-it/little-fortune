"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseNavegador } from "@/lib/supabase/navegador";

// Verificação em duas etapas (app autenticador: Google Authenticator, Microsoft Authenticator, 1Password…)
export default function Mfa() {
  const r = useRouter();
  const sb = supabaseNavegador();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [segredo, setSegredo] = useState<string | null>(null);
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    (async () => {
      const { data, error } = await sb.auth.mfa.listFactors();
      if (error) { setErro("Sessão expirada. Entre de novo."); return; }
      const ativo = data.totp.find((f) => f.status === "verified");
      if (ativo) { setFactorId(ativo.id); return; }
      // primeira vez: cadastra o autenticador
      for (const f of data.all.filter((f) => f.status === "unverified")) await sb.auth.mfa.unenroll({ factorId: f.id });
      const en = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "Little Fortune" });
      if (en.error) { setErro("Não consegui gerar o QR code."); return; }
      setFactorId(en.data.id); setQr(en.data.totp.qr_code); setSegredo(en.data.totp.secret);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function confirmar(e: React.FormEvent) {
    e.preventDefault(); if (!factorId) return; setErro(""); setOcupado(true);
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code: codigo.replace(/\s/g, "") });
    setOcupado(false);
    if (error) { setErro("Código inválido ou expirado. Confira a hora do celular e tente o código novo."); return; }
    r.replace("/"); r.refresh();
  }

  return (
    <main className="auth">
      <div className="brand">Little Fortune ♡</div>
      <h1>Verificação em duas etapas</h1>
      <form className="card" onSubmit={confirmar}>
        {qr ? (
          <>
            <p className="sub">Primeira vez: abra seu app autenticador, toque em “adicionar” e leia este QR code.</p>
            <div className="qr"><img src={qr} alt="QR code para o app autenticador" /></div>
            <p className="sub" style={{ fontSize: 13 }}>Sem câmera? Digite esta chave no app:</p>
            <p className="codigo">{segredo}</p>
          </>
        ) : (
          <p className="sub">Digite o código de 6 dígitos do seu app autenticador.</p>
        )}
        <label htmlFor="cod">Código</label>
        <input id="cod" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={codigo} onChange={(e) => setCodigo(e.target.value)} required />
        <div style={{ marginTop: 18, display: "flex", gap: 12, alignItems: "center" }}>
          <button className="btn" disabled={ocupado || !factorId}>{ocupado ? "Conferindo…" : "Confirmar"}</button>
          <button type="button" className="lnk" onClick={async () => { await sb.auth.signOut(); r.replace("/login"); }}>Sair</button>
        </div>
        {erro && <p className="erro" role="alert">{erro}</p>}
      </form>
    </main>
  );
}
