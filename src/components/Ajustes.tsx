"use client";
import { useEffect, useRef, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/navegador";
import { Mascote } from "./Mascote";

function chaveBytes(b64: string) {
  const p = (b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(p);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Reduz a imagem no próprio aparelho antes de enviar (no máximo 640 px, JPG). */
async function reduzir(f: File): Promise<Blob> {
  const url = URL.createObjectURL(f);
  try {
    const im = await new Promise<HTMLImageElement>((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = erro; i.src = url; });
    const W = 520, H = 640, esc = Math.max(W / im.width, H / im.height);
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    c.getContext("2d")!.drawImage(im, (W - im.width * esc) / 2, (H - im.height * esc) / 2, im.width * esc, im.height * esc);
    return await new Promise<Blob>((ok) => c.toBlob((b) => ok(b!), "image/jpeg", 0.88));
  } finally { URL.revokeObjectURL(url); }
}

export function Ajustes(p: {
  previa: boolean; vapid: string | null; modoDiscreto: boolean; mascote: string | null; setMascote: (u: string | null) => void;
  agir: (c: Record<string, unknown>) => Promise<unknown>; atualizar: () => void; avisar: (t: string, erro?: boolean) => void;
}) {
  const [push, setPush] = useState<"carregando" | "sem-suporte" | "ativo" | "inativo" | "bloqueado">("carregando");
  const [ocupado, setOcupado] = useState(false);
  const imgRef = useRef<HTMLInputElement>(null);
  const backupRef = useRef<HTMLInputElement>(null);
  const ios = typeof navigator !== "undefined" && /iPhone|iPad/.test(navigator.userAgent);
  const instalado = typeof window !== "undefined" && (window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true);

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setPush("sem-suporte");
      if (Notification.permission === "denied") return setPush("bloqueado");
      const reg = await navigator.serviceWorker.getRegistration();
      setPush((await reg?.pushManager.getSubscription()) ? "ativo" : "inativo");
    })().catch(() => setPush("sem-suporte"));
  }, []);

  const ativarPush = async () => {
    if (p.previa) return p.avisar("Prévia: notificações desligadas.", true);
    if (!p.vapid) return p.avisar("Faltam as chaves de notificação (VAPID) na configuração do site.", true);
    setOcupado(true);
    try {
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      if ((await Notification.requestPermission()) !== "granted") { setPush("bloqueado"); return; }
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveBytes(p.vapid) });
      const r = await fetch("/api/push/inscrever", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
      if (!r.ok) throw new Error();
      setPush("ativo"); p.avisar("Notificações ativadas neste aparelho. ♡");
    } catch { p.avisar("Não consegui ativar as notificações neste aparelho.", true); } finally { setOcupado(false); }
  };
  const desativarPush = async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await fetch("/api/push/inscrever", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
      await sub.unsubscribe();
    }
    setPush("inativo");
  };

  const trocarMascote = async (f: File) => {
    if (p.previa) { p.setMascote(URL.createObjectURL(f)); return; }
    setOcupado(true);
    try {
      const fd = new FormData(); fd.append("imagem", new File([await reduzir(f)], "mascote.jpg", { type: "image/jpeg" }));
      const r = await fetch("/api/mascote", { method: "POST", body: fd });
      const j = await r.json();
      if (!r.ok) throw new Error(j.erro);
      p.setMascote(j.url); p.avisar("Mascote atualizada. ♡");
    } catch (e) { p.avisar(e instanceof Error && e.message ? e.message : "Não consegui trocar a imagem.", true); } finally { setOcupado(false); }
  };

  const restaurar = async (f: File) => {
    if (p.previa) return p.avisar("Prévia: nada é gravado.", true);
    if (!confirm("Restaurar este arquivo? Nada será apagado: só entra o que ainda não existe.")) return;
    setOcupado(true);
    try {
      const fd = new FormData(); fd.append("arquivo", f);
      const r = await fetch("/api/restaurar", { method: "POST", body: fd });
      const j = await r.json();
      if (!r.ok) throw new Error(j.erro);
      p.avisar(j.resumo); p.atualizar();
    } catch (e) { p.avisar(e instanceof Error && e.message ? e.message : "Não consegui restaurar.", true); } finally { setOcupado(false); }
  };

  const sair = async () => { await supabaseNavegador().auth.signOut(); location.href = "/login"; };

  return (
    <div className={`card cfg${ocupado ? " carregando" : ""}`}>
      <h2>Ajustes</h2>

      <div className="linha">
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <span className="avatar" style={{ width: 64, height: 78 }}><Mascote src={p.mascote} /></span>
          <div><b>Mascote</b><br /><small className="sub">Use uma foto sua (por exemplo, do seu Sonny Angel). Fica guardada no armazenamento privado.</small></div>
        </div>
        <button className="btn" onClick={() => imgRef.current?.click()} disabled={ocupado}>Trocar imagem</button>
        <input ref={imgRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void trocarMascote(f); e.target.value = ""; }} />
      </div>

      <div className="linha">
        <div><b>Notificações no celular</b><br />
          <small className="sub">
            {push === "ativo" && "Ativas neste aparelho. A Cerejinha avisa sobre contas perto do vencimento e orçamento estourado (1 vez por dia, no máximo)."}
            {push === "inativo" && (ios && !instalado ? "No iPhone: primeiro adicione o site à Tela de Início (Compartilhar → Adicionar à Tela de Início), abra por lá e volte aqui." : "Receba os lembretes da Cerejinha neste aparelho.")}
            {push === "bloqueado" && "As notificações foram bloqueadas. Libere nas configurações do navegador/celular para este site."}
            {push === "sem-suporte" && (ios ? "No iPhone, abra o site pelo ícone da Tela de Início (iOS 16.4 ou mais novo)." : "Este navegador não aceita notificações.")}
            {push === "carregando" && "…"}
          </small>
        </div>
        {push === "ativo" ? <button className="btn" onClick={() => void desativarPush()}>Desativar</button>
          : push === "inativo" ? <button className="btn" onClick={() => void ativarPush()} disabled={ocupado}>Ativar</button> : null}
      </div>

      <div className="linha">
        <div><b>Modo discreto</b><br /><small className="sub">Na tela de bloqueio aparece só “A Cerejinha tem um lembrete para você ♡”, sem valores.</small></div>
        <label className="fx" style={{ border: 0, padding: 0 }}>
          <input type="checkbox" checked={p.modoDiscreto} onChange={(e) => void p.agir({ acao: "modoDiscreto", ativo: e.target.checked })} /> {p.modoDiscreto ? "ligado" : "desligado"}
        </label>
      </div>

      <div className="linha">
        <div><b>Backup</b><br /><small className="sub">Baixe uma cópia de tudo de vez em quando (o plano gratuito do banco não faz backup sozinho). Guarde no seu computador ou Drive pessoal.</small></div>
        <div className="topo-acoes" style={{ marginTop: 0 }}>
          <a className="btn" href="/api/exportar" download>Baixar backup</a>
          <button className="btn" style={{ background: "#fff", color: "var(--bord)", border: "1px solid var(--line)" }} onClick={() => backupRef.current?.click()} disabled={ocupado}>Restaurar / carga inicial</button>
          <input ref={backupRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void restaurar(f); e.target.value = ""; }} />
        </div>
      </div>

      <div className="linha">
        <div><b>O que a IA vê</b><br /><small className="sub">
          Vão para a IA do Claude (Anthropic): suas mensagens no chat, as últimas mensagens da conversa, os nomes das categorias, das contas fixas (com valor e dia) e das metas, e o resultado das buscas que ela pedir. Extratos, PDFs, faturas e o resto do seu histórico não são enviados. As contas são sempre feitas pelo site, nunca pela IA.
        </small></div>
      </div>

      <div className="linha"><div><b>Sair</b><br /><small className="sub">Para entrar de novo, e-mail, senha e o código do autenticador.</small></div><button className="btn" onClick={() => void sair()}>Sair</button></div>
    </div>
  );
}
