"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseNavegador } from "@/lib/supabase/navegador";
import { Mascote } from "@/components/Mascote";

export default function Login() {
  const r = useRouter();
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  async function entrar(e: React.FormEvent) {
    e.preventDefault(); setErro(""); setOcupado(true);
    const { error } = await supabaseNavegador().auth.signInWithPassword({ email, password: senha });
    setOcupado(false);
    if (error) { setErro("E-mail ou senha incorretos."); return; }
    r.replace("/mfa");
  }
  return (
    <main className="auth">
      <div style={{ display: "flex", gap: 14, alignItems: "center", marginBottom: 14 }}>
        <div className="avatar" style={{ width: 70, height: 86 }}><Mascote /></div>
        <div><div className="brand">Little Fortune ♡</div><h1 style={{ margin: 0 }}>Oi de novo!</h1></div>
      </div>
      <form className="card" onSubmit={entrar}>
        <label htmlFor="email">E-mail</label>
        <input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <label htmlFor="senha">Senha</label>
        <input id="senha" type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} required />
        <div style={{ marginTop: 18 }}><button className="btn" disabled={ocupado}>{ocupado ? "Entrando…" : "Entrar"}</button></div>
        {erro && <p className="erro" role="alert">{erro}</p>}
      </form>
    </main>
  );
}
