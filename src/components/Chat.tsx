"use client";
import { useEffect, useRef, useState } from "react";
import { Mascote } from "./Mascote";

export interface Acao { operacaoId: string; resumo: string; desfeita?: boolean }
export interface Msg { id: string; papel: "usuario" | "assistente"; texto: string; acoes?: Acao[]; local?: boolean }

const SUGESTOES = ["hoje fui no restaurante e gastei R$ 300", "paguei o apartamento", "quanto gastei com comida este mês?", "muda o orçamento de roupas para 350", "desfazer"];

export function Chat(props: {
  aberto: boolean; fechar: () => void; abrir: () => void; mascote: string | null;
  msgs: Msg[]; ocupado: boolean; enviar: (t: string) => void; desfazer: (a: Acao) => void; anexar: (f: File) => void;
}) {
  const { aberto, msgs, ocupado } = props;
  const [texto, setTexto] = useState("");
  const lista = useRef<HTMLDivElement>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  const entrada = useRef<HTMLInputElement>(null);
  useEffect(() => { lista.current?.scrollTo({ top: 1e9 }); }, [msgs, ocupado, aberto]);
  useEffect(() => { if (aberto) entrada.current?.focus(); }, [aberto]);

  const mandar = (t: string) => { const s = t.trim(); if (!s || ocupado) return; setTexto(""); props.enviar(s); };

  return (
    <>
      {!aberto && (
        <button className="fab" onClick={props.abrir} aria-label="Abrir conversa com a assistente">
          <span className="ava"><Mascote src={props.mascote} /></span><span>Fale com a Cerejinha</span>
        </button>
      )}
      <div className={`chat${aberto ? " on" : ""}`} role="dialog" aria-label="Conversa com a assistente" aria-hidden={!aberto}>
        <header>
          <span className="hava" aria-hidden="true"><Mascote src={props.mascote} /></span>
          <div><b>Cerejinha</b><small>sua assistente financeira</small></div>
          <button onClick={props.fechar} aria-label="Fechar">×</button>
        </header>
        <div className="msgs" ref={lista} aria-live="polite">
          {msgs.map((m) => (
            <div key={m.id} className={`m ${m.papel === "usuario" ? "me" : "bot"}`}>
              {m.texto}
              {!!m.acoes?.length && (
                <div className="acoes">
                  {m.acoes.map((a, i) => (
                    <span key={a.operacaoId || i} className={`acao${a.desfeita ? " desfeita" : ""}`}>
                      ✓ {a.resumo}
                      {a.operacaoId && !a.desfeita && <> · <button className="undo" onClick={() => props.desfazer(a)}>Desfazer</button></>}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
          {ocupado && <div className="m bot digitando">Cerejinha está pensando…</div>}
        </div>
        <div className="sug">{SUGESTOES.map((s) => <button key={s} type="button" onClick={() => mandar(s)} disabled={ocupado}>{s}</button>)}</div>
        <form onSubmit={(e) => { e.preventDefault(); mandar(texto); }}>
          <button type="button" className="clip" aria-label="Enviar extrato ou fatura" onClick={() => arquivo.current?.click()} disabled={ocupado}>📎</button>
          <input ref={entrada} value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={1000} placeholder="Ex.: hoje gastei R$ 300 no restaurante" autoComplete="off" aria-label="Mensagem" />
          <button disabled={ocupado || !texto.trim()}>Enviar</button>
        </form>
        <input ref={arquivo} type="file" accept=".pdf,.csv,.ofx,application/pdf,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) props.anexar(f); e.target.value = ""; }} />
      </div>
    </>
  );
}
