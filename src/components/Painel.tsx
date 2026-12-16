"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Estado } from "@/lib/servidor/dados";
import { brl, entrada, gasto, TIPOS_CONSUMO, type Lancamento } from "@/lib/dominio";
import { ANUAL, dicas, mesesDoPeriodo, orcamentoVsGasto, progressoMeta, resumir, statusFixos } from "@/lib/financas";
import { CINZA, NOMES_CATEGORIAS, curto, infoCat } from "@/lib/categorias";
import { Mascote, Porquinho, Casinha } from "./Mascote";
import { Donut, type Fatia } from "./Donut";
import { Chat, type Acao, type Msg } from "./Chat";
import { Ajustes } from "./Ajustes";

const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
/** Primeiro ano que aparece nas abas. Para esconder 2026 no futuro, é só mudar para 2027. */
const PRIMEIRO_ANO = 2026;
const MESES_LONGOS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
type Aba = "geral" | "lanc" | "fixos" | "orc" | "ajustes";
type Mes = number | typeof ANUAL;
const consumo = (l: Lancamento) => (TIPOS_CONSUMO as string[]).includes(l.tipo);
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const pct = (p100: number) => (p100 / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
let seq = 0;
const novoId = () => `l${++seq}`;

const ICONES = {
  entradas: <svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="14" rx="3" /><path d="M3 10h18M16 15h2" /><path d="M6 6l9-3 2 3" /></svg>,
  despesas: <svg viewBox="0 0 24 24"><path d="M5 8h14l-1 12H6z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>,
  saldo: <svg viewBox="0 0 24 24"><circle cx="9" cy="9" r="5" /><circle cx="15" cy="15" r="5" /></svg>,
  guardado: <svg viewBox="0 0 24 24"><path d="M3 17l6-6 4 4 8-8" /><path d="M14 7h7v7" /></svg>,
};

async function postar<T>(url: string, corpo: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro ?? "Algo deu errado. Tente de novo.");
  return j as T;
}

export function Painel({ estado, mascoteUrl, hoje, vapid, previa = false }: { estado: Estado; mascoteUrl: string | null; hoje: string; vapid: string | null; previa?: boolean }) {
  const router = useRouter();
  const anoHoje = +hoje.slice(0, 4), mesHoje = +hoje.slice(5, 7);
  const [ano, setAno] = useState(anoHoje);
  const [mes, setMes] = useState<Mes>(mesHoje);
  const [aba, setAba] = useState<Aba>("geral");
  const [aberta, setAberta] = useState<string | null>(null);
  const [chatAberto, setChatAberto] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; acao?: Acao; erro?: boolean } | null>(null);
  const [mascote, setMascote] = useState(mascoteUrl);
  const [busca, setBusca] = useState("");
  const [lancando, setLancando] = useState(false);
  const [limite, setLimite] = useState(300);
  const [arrastando, setArrastando] = useState(false);
  const historicoCarregado = useRef(false);
  const arquivoRef = useRef<HTMLInputElement>(null);

  const atualizar = useCallback(() => router.refresh(), [router]);
  const irPara = (competencia?: string) => {
    if (!competencia) return;
    setAno(+competencia.slice(0, 4)); setMes(+competencia.slice(5, 7));
  };

  /* ---------- números (sempre calculados pelo código, em centavos) ---------- */
  const anos = useMemo(() => {
    const s = new Set<number>([anoHoje, anoHoje + 1]);
    for (const l of estado.lancamentos) s.add(+l.competencia.slice(0, 4));
    // anos que ela pediu para não acompanhar mais ficam fora das abas (os dados continuam guardados)
    return [...s].filter((a) => a >= PRIMEIRO_ANO).sort();
  }, [estado.lancamentos, anoHoje]);
  const meses = useMemo(() => mesesDoPeriodo(ano, mes), [ano, mes]);
  const r = useMemo(() => resumir(estado.lancamentos, estado.movimentos, meses), [estado, meses]);
  const ate = meses[meses.length - 1];
  const competenciaHoje = hoje.slice(0, 7);
  const fixos = useMemo(() => (mes === ANUAL ? [] : statusFixos(estado.fixas, estado.pagamentos, estado.lancamentos, meses[0])), [estado, mes, meses]);
  const orc = useMemo(() => orcamentoVsGasto(estado.orcamento, r), [estado.orcamento, r]);
  // Cada meta pertence ao ano do seu prazo; meta sem prazo aparece em todos os anos.
  const metasDoAno = estado.metas.filter((m) => !m.prazo || +m.prazo.slice(0, 4) === ano);
  const reserva = metasDoAno.find((m) => m.tipo === "reserva");
  const intermediaria = metasDoAno.find((m) => m.tipo === "intermediaria");
  const outrasMetas = metasDoAno.filter((m) => m !== reserva && m !== intermediaria);

  const dica = useMemo(() => {
    const ehHoje = mes !== ANUAL && meses[0] === competenciaHoje;
    const lista = dicas({ hoje: ehHoje ? hoje : `${meses[0]}-01`, resumoMes: r, orc: estado.orcamento, fixos: ehHoje ? fixos : [], metas: estado.metas, movs: estado.movimentos });
    if (lista.length) return mes === ANUAL ? lista[0].texto.replace("restante do mês", "restante do ano").replace(" este mês", " este ano") : lista[0].texto;
    if (!estado.lancamentos.length) return "Me mande seu extrato ou fatura pelo 📎, ou me conte um gasto. Eu organizo tudo aqui no mês certo. ♡";
    if (!r.lancamentosDoPeriodo.length) return "Ainda não há lançamentos neste período.";
    return `Tudo dentro do orçamento até aqui. Seu saldo livre ${mes === ANUAL ? "no ano" : "no mês"} é ${brl(r.saldoLivre)}.`;
  }, [mes, meses, competenciaHoje, hoje, r, estado, fixos]);

  const { fatias, descontos } = useMemo(() => {
    const pos = r.porCategoria.filter((c) => c.valor > 0);
    const coloridas: Fatia[] = [];
    let outras = 0;
    for (const c of pos) {
      const cor = infoCat(c.categoria).cor;
      if (cor) coloridas.push({ nome: curto(c.categoria), valor: c.valor, cor });
      else outras += c.valor;
    }
    if (outras > 0) coloridas.push({ nome: "Outras categorias", valor: outras, cor: CINZA });
    return { fatias: coloridas, descontos: r.porCategoria.filter((c) => c.valor < 0).reduce((a, c) => a + c.valor, 0) };
  }, [r]);

  const lancamentos = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return [...r.lancamentosDoPeriodo]
      .filter((l) => !t || l.descricao.toLowerCase().includes(t) || (l.categoria ?? "").toLowerCase().includes(t))
      .sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));
  }, [r, busca]);

  /* ---------- conversa ---------- */
  const carregarHistorico = useCallback(async () => {
    if (historicoCarregado.current || previa) return;
    historicoCarregado.current = true;
    try {
      const j = await (await fetch("/api/chat")).json() as { mensagens: { id: string; papel: "usuario" | "assistente"; texto: string; operacao_id: string | null }[]; operacoes: { id: string; resumo: string; desfeita: boolean }[] };
      const ops = new Map(j.operacoes.map((o) => [o.id, o]));
      const antigas: Msg[] = j.mensagens.map((m) => {
        const o = m.operacao_id ? ops.get(m.operacao_id) : undefined;
        return { id: m.id, papel: m.papel, texto: m.texto, acoes: o ? [{ operacaoId: o.id, resumo: o.resumo, desfeita: o.desfeita }] : undefined };
      });
      setMsgs((atual) => [...antigas, ...atual]);
    } catch { /* sem histórico, segue a conversa */ }
  }, [previa]);

  useEffect(() => {
    setMsgs([{ id: novoId(), papel: "assistente", local: true, texto: "Oi, Lívia! Me conte um gasto (“hoje fui no restaurante e gastei R$ 300”), uma conta que você pagou, uma entrada, ou mande seu extrato pelo 📎. Eu atualizo o site na hora, e toda alteração tem o botão “Desfazer”." }]);
  }, []);

  const abrirChat = () => { setChatAberto(true); void carregarHistorico(); };
  const bot = (texto: string, acoes?: Acao[]) => setMsgs((m) => [...m, { id: novoId(), papel: "assistente", texto, acoes }]);

  const enviar = async (texto: string) => {
    setMsgs((m) => [...m, { id: novoId(), papel: "usuario", texto }]);
    if (previa) { bot("Esta é a prévia com dados fictícios: aqui eu não converso. No site publicado eu respondo e atualizo o painel."); return; }
    setOcupado(true);
    try {
      const j = await postar<{ texto: string; acoes: Acao[] & { competencia?: string }[] }>("/api/chat", { mensagem: texto });
      bot(j.texto, j.acoes);
      if (j.acoes.length) {
        const c = (j.acoes as { competencia?: string }[]).find((a) => a.competencia)?.competencia;
        irPara(c);
        atualizar();
      }
    } catch (e) {
      bot(e instanceof Error ? e.message : "Não consegui responder agora.");
    } finally { setOcupado(false); }
  };

  const marcarDesfeita = (id: string) => setMsgs((m) => m.map((x) => ({ ...x, acoes: x.acoes?.map((a) => (a.operacaoId === id ? { ...a, desfeita: true } : a)) })));
  const desfazer = async (a: Acao) => {
    try {
      const j = await postar<{ resumo: string }>("/api/acoes", { acao: "desfazer", operacaoId: a.operacaoId });
      marcarDesfeita(a.operacaoId);
      setAviso({ texto: j.resumo });
      atualizar();
    } catch (e) { setAviso({ texto: e instanceof Error ? e.message : "Não consegui desfazer.", erro: true }); }
  };

  /** Ações dos botões do painel: mostram o resultado com "Desfazer". */
  const agir = async (corpo: Record<string, unknown>) => {
    if (previa) { setAviso({ texto: "Prévia com dados fictícios: nada é gravado.", erro: true }); return; }
    try {
      const j = await postar<Acao & { competencia?: string }>("/api/acoes", corpo);
      setAviso({ texto: j.resumo, acao: j });
      atualizar();
      return j;
    } catch (e) { setAviso({ texto: e instanceof Error ? e.message : "Não deu certo.", erro: true }); return null; }
  };

  const anexar = async (f: File) => {
    abrirChat();
    setMsgs((m) => [...m, { id: novoId(), papel: "usuario", texto: `📎 ${f.name}` }]);
    if (previa) { bot("Prévia com dados fictícios: o arquivo não foi enviado."); return; }
    setOcupado(true);
    try {
      const fd = new FormData(); fd.append("arquivo", f);
      const resp = await fetch("/api/importar", { method: "POST", body: fd });
      const j = await resp.json();
      if (!resp.ok) throw new Error(j.erro ?? "Não consegui ler o arquivo.");
      const mesesTxt = (j.meses as string[]).map((c) => `${MESES[+c.slice(5, 7) - 1]}/${c.slice(0, 4)}`).join(", ");
      bot(`${j.resumo}${mesesTxt ? ` Meses: ${mesesTxt}.` : ""}${j.conferido ? " Conferi os totais com o documento: bateu certinho. ♡" : ""}${j.aviso ? ` ${j.aviso}` : ""}`, j.novos ? [{ operacaoId: j.operacaoId, resumo: `${j.novos} lançamento${j.novos === 1 ? "" : "s"} incluído${j.novos === 1 ? "" : "s"}` }] : undefined);
      irPara(j.competencia); setAba("lanc");
      atualizar();
    } catch (e) {
      bot(e instanceof Error ? e.message : "Não consegui ler o arquivo.");
    } finally { setOcupado(false); }
  };

  useEffect(() => {
    // no celular a fileira de meses rola de lado: deixa o mês escolhido à vista
    document.querySelector(".months [aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [mes, ano]);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 9000); return () => clearTimeout(t); }, [aviso]);

  const conversarSobreDica = () => {
    abrirChat();
    bot(`${dica} Se quiser, me peça para ajustar um limite ou para ver onde o dinheiro foi.`);
  };

  /* ---------- tela ---------- */
  const periodoTxt = mes === ANUAL ? String(ano) : `${MESES_LONGOS[(mes as number) - 1]} de ${ano}`;
  const kpis = [
    { t: "Entradas", v: r.receita, bg: "var(--matcha)", ic: ICONES.entradas, extra: r.entradasPessoas > 0 ? `+ ${brl(r.entradasPessoas)} de pessoas (não é renda)` : null },
    { t: "Despesas", v: r.consumo, bg: "var(--rose)", ic: ICONES.despesas, extra: null },
    { t: "Saldo livre", v: r.saldoLivre, bg: "var(--butter)", ic: ICONES.saldo, extra: null },
    { t: "Guardado", v: r.guardado, bg: "var(--lav)", ic: ICONES.guardado, extra: "nas metas" },
  ];

  return (
    <div className="wrap">
      {previa && <div className="demo" style={{ borderRadius: 12, marginBottom: 12 }}>PRÉVIA LOCAL · todos os valores desta página são FICTÍCIOS</div>}
      <div className="hero">
        <div>
          <div className="brand">Little Fortune ♡</div>
          <h1>Oi, Lívia!</h1>
          <p className="sub">Um cantinho para cuidar do seu futuro.</p>
        </div>
        <button className="avatar" onClick={() => setAba("ajustes")} title="Trocar a imagem da mascote" aria-label="Trocar a imagem da mascote">
          <Mascote src={mascote} /><span className="pen">✎</span>
        </button>
      </div>

      <div className="years" role="tablist" aria-label="Ano">
        {anos.map((a) => <button key={a} role="tab" aria-selected={a === ano} onClick={() => setAno(a)}>{a}</button>)}
      </div>
      <div className="months" role="tablist" aria-label="Mês">
        {MESES.map((m, i) => <button key={m} role="tab" aria-selected={mes === i + 1} onClick={() => setMes(i + 1)}>{m}</button>)}
        <button role="tab" aria-selected={mes === ANUAL} onClick={() => setMes(ANUAL)}>Anual</button>
      </div>

      <div className="kpis">
        {kpis.map((k) => (
          <div key={k.t} className="kpi" style={{ background: k.bg }}>
            {k.ic}<span>{k.t}</span><b>{brl(k.v)}</b>{k.extra && <small>{k.extra}</small>}
          </div>
        ))}
      </div>

      {reserva ? <MetaCard meta={reserva} variante="reserva" estado={estado} ate={ate} anoTela={ano} hoje={hoje} agir={agir} />
        : <CriarMetaDoAno key={`r${ano}`} tipo="reserva" ano={ano} agir={agir} />}
      {intermediaria ? <MetaCard meta={intermediaria} variante="intermediaria" estado={estado} ate={ate} anoTela={ano} hoje={hoje} agir={agir} />
        : <CriarMetaDoAno key={`i${ano}`} tipo="intermediaria" ano={ano} agir={agir} />}
      {outrasMetas.map((m) => <MetaCard key={m.id} meta={m} variante="outra" estado={estado} ate={ate} anoTela={ano} hoje={hoje} agir={agir} />)}
      <NovaMeta key={`n${ano}`} ano={ano} agir={agir} />

      <div className="tabs" role="tablist" aria-label="Seções">
        {([["geral", "Visão geral"], ["lanc", "Lançamentos"], ["fixos", "Gastos fixos"], ["orc", "Orçamento"], ["ajustes", "Ajustes"]] as [Aba, string][]).map(([id, nome]) => (
          <button key={id} role="tab" aria-selected={aba === id} onClick={() => setAba(id)}>{nome}</button>
        ))}
      </div>

      {aba === "geral" && (
        <section className="panel on">
          <div className="card">
            <h2>Para onde foi meu dinheiro?</h2>
            {r.porCategoria.length === 0 ? <p className="vazio">Nenhuma despesa em {periodoTxt}.</p> : (
              <div className="dgrid">
                <div>
                  <Donut fatias={fatias} total={r.consumo} />
                  {descontos < 0 && <p className="sub" style={{ fontSize: 13, textAlign: "center" }}>Já descontados {brl(-descontos)} de reembolsos e estornos.</p>}
                </div>
                <div>
                  {r.porCategoria.map((c) => {
                    const info = infoCat(c.categoria);
                    const itens = r.lancamentosDoPeriodo.filter((l) => consumo(l) && (l.categoria ?? "Outros") === c.categoria).sort((a, b) => gasto(b) - gasto(a));
                    const on = aberta === c.categoria;
                    return (
                      <div key={c.categoria} className={`cat${on ? " open" : ""}`}>
                        <button aria-expanded={on} onClick={() => setAberta(on ? null : c.categoria)}>
                          <i className="dot" style={{ background: info.cor ?? CINZA }} />
                          <span>{info.emoji} {curto(c.categoria)}</span>
                          <span className={`v${c.valor < 0 ? " neg" : ""}`}>{brl(c.valor)}</span>
                          <svg className="chev" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" /></svg>
                        </button>
                        <div className="items">
                          {itens.slice(0, 40).map((l) => (
                            <div key={l.id}><span>{dm(l.data)} · {l.descricao}{l.subcategoria ? <small> · {l.subcategoria}</small> : null}</span><span>{brl(gasto(l))}</span></div>
                          ))}
                          {itens.length > 40 && <small>+ {itens.length - 40} lançamentos (veja na aba Lançamentos)</small>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          <div className="tip">
            <div className="ava" aria-hidden="true"><Mascote src={mascote} /></div>
            <div><h4>Um lembrete da sua assistente ♡</h4><p>{dica}</p><button className="ask" onClick={conversarSobreDica}>Conversar com ela</button></div>
          </div>
        </section>
      )}

      {aba === "lanc" && (
        <section className="panel on">
          <div className={`card${arrastando ? " drop" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setArrastando(true); }} onDragLeave={() => setArrastando(false)}
            onDrop={(e) => { e.preventDefault(); setArrastando(false); const f = e.dataTransfer.files[0]; if (f) void anexar(f); }}>
            <div className="upl">
              <h2 style={{ margin: 0 }}>Lançamentos de {periodoTxt}</h2>
              <div className="topo-acoes">
                <button className="upbtn" onClick={() => setLancando((x) => !x)}>✏️ Lançar item</button>
                <button className="upbtn" onClick={() => arquivoRef.current?.click()}>📎 Enviar extrato ou fatura</button>
              </div>
              <input ref={arquivoRef} type="file" accept=".pdf,.csv,.ofx,application/pdf,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void anexar(f); e.target.value = ""; }} />
            </div>
            {lancando && <FormLancamento hoje={hoje} competenciaTela={mes === ANUAL ? null : meses[0]} agir={agir} irPara={irPara} fechar={() => setLancando(false)} />}
            <p className="sub" style={{ fontSize: 13, margin: "0 0 8px" }}>Use “Lançar item” para anotar um gasto ou uma entrada, um de cada vez. Ou arraste o arquivo para cá ou toque no botão: PDF do Nubank (extrato e fatura) e do Inter (fatura), ou CSV/OFX. Cada lançamento entra no mês certo e os repetidos são ignorados.</p>
            <input className="sel" style={{ width: "100%", margin: "4px 0 8px" }} placeholder="Procurar (descrição ou categoria)" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Procurar lançamentos" />
            {lancamentos.length === 0 ? <p className="vazio">Nenhum lançamento aqui.</p> : (
              <div className="scroll">
                <table className="tabela-lanc">
                  <thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Origem</th><th className="n">Valor</th></tr></thead>
                  <tbody>
                    {lancamentos.slice(0, limite).map((l) => <Linha key={l.id} l={l} agir={agir} />)}
                  </tbody>
                </table>
                {lancamentos.length > limite && <button className="ask lnk" style={{ marginTop: 10 }} onClick={() => setLimite((x) => x + 300)}>Mostrar mais ({lancamentos.length - limite})</button>}
              </div>
            )}
          </div>
        </section>
      )}

      {aba === "fixos" && (
        <section className="panel on">
          <div className="card">
            <h2>Gastos fixos de {periodoTxt}</h2>
            {mes === ANUAL ? <p className="sub">Escolha um mês para marcar os pagamentos.</p>
              : fixos.length === 0 ? <p className="vazio">Nenhuma conta fixa cadastrada para este mês.</p>
                : fixos.map((f) => <Fixa key={f.conta.id} f={f} competencia={meses[0]} agir={agir} />)}
            {mes !== ANUAL && <FormFixa agir={agir} />}
            <p className="sub" style={{ marginTop: 10, fontSize: 13 }}>Marque quando pagar, ou diga à Cerejinha: “paguei o apartamento”. Quando o pagamento aparece no extrato, ele é marcado sozinho.</p>
          </div>
        </section>
      )}

      {aba === "orc" && (
        <section className="panel on">
          <div className="card">
            <h2>Orçamento × gasto · {periodoTxt}</h2>
            {orc.length === 0 && <p className="vazio">Nenhum limite definido ainda. Toque em “definir limite” numa categoria abaixo, ou peça à Cerejinha.</p>}
            {orc.map((o) => <Orc key={o.categoria} categoria={o.categoria} gasto={o.gasto} limite={o.limite} anual={mes === ANUAL} agir={agir} />)}
            {r.porCategoria.filter((c) => c.valor > 0 && !orc.some((o) => o.categoria === c.categoria)).map((c) => (
              <Orc key={c.categoria} categoria={c.categoria} gasto={c.valor} limite={null} anual={mes === ANUAL} agir={agir} />
            ))}
          </div>
        </section>
      )}

      {aba === "ajustes" && (
        <section className="panel on">
          <Ajustes previa={previa} vapid={vapid} modoDiscreto={estado.perfil.modoDiscreto} mascote={mascote} setMascote={setMascote} agir={agir} atualizar={atualizar} avisar={(t, erro) => setAviso({ texto: t, erro })} />
        </section>
      )}

      {aviso && (
        <div className={`aviso${aviso.erro ? " erro-aviso" : ""}`} role="status">
          {aviso.erro ? "" : "✓ "}{aviso.texto}
          {aviso.acao?.operacaoId && <> · <button className="undo" onClick={() => { void desfazer(aviso.acao!); setAviso(null); }}>Desfazer</button></>}
          <button className="fechar-aviso" aria-label="Fechar aviso" onClick={() => setAviso(null)}>×</button>
        </div>
      )}

      <Chat aberto={chatAberto} abrir={abrirChat} fechar={() => setChatAberto(false)} mascote={mascote} msgs={msgs} ocupado={ocupado}
        enviar={(t) => void enviar(t)} desfazer={(a) => void desfazer(a)} anexar={(f) => void anexar(f)} />
    </div>
  );
}

function Linha({ l, agir }: { l: Lancamento; agir: (c: Record<string, unknown>) => void }) {
  const ehConsumo = consumo(l);
  const ehEntrada = ["receita", "entrada_pessoas", "emprestimo_recebido", "resgate"].includes(l.tipo);
  const valor = ehConsumo ? gasto(l) : ehEntrada ? entrada(l) : null;
  const nota: Record<string, string> = {
    receita: "entrada", entrada_pessoas: "entrada de pessoas", transferencia_interna: "entre suas contas", pagamento_fatura: "pagamento de fatura",
    pagamento_recebido_cartao: "pagamento de fatura", contabil: "ajuste do banco", pix_no_credito: "Pix no crédito", aporte: "aplicação", resgate: "resgate",
    emprestimo_pagamento: "empréstimo", emprestimo_recebido: "empréstimo", investimento_negocio: "investimento no negócio", credito_cartao_para_conta: "crédito do cartão",
  };
  const cats = l.categoria && !NOMES_CATEGORIAS.includes(l.categoria) ? [...NOMES_CATEGORIAS, l.categoria] : NOMES_CATEGORIAS;
  return (
    <tr style={ehConsumo || ehEntrada ? undefined : { color: "var(--muted)" }}>
      <td>{dm(l.data)}</td>
      <td>{l.descricao}{l.parcela ? <small className="sub"> · {l.parcela}</small> : null}{l.subcategoria ? <><br /><small className="sub">{l.subcategoria}</small></> : null}</td>
      <td>
        {ehConsumo ? (
          <select className="sel" value={l.categoria ?? "Outros"} aria-label={`Categoria de ${l.descricao}`}
            onChange={(e) => agir({ acao: "recategorizar", ids: [l.id], categoria: e.target.value, subcategoria: null })}>
            {cats.map((c) => <option key={c} value={c}>{infoCat(c).emoji} {curto(c)}</option>)}
          </select>
        ) : <span className="pill">{nota[l.tipo] ?? l.tipo}</span>}
      </td>
      <td><span className="pill">{l.origem.length > 28 ? l.origem.slice(0, 26) + "…" : l.origem}</span></td>
      <td className={`n${valor != null && (valor < 0 || ehEntrada) ? " neg" : ""}`}>
        {valor == null ? brl(Math.abs(l.valorCentavos)) : ehEntrada ? `+${brl(valor)}` : brl(valor)}
        {" "}<button className="lnk" aria-label={`Excluir ${l.descricao}`} title="Excluir" onClick={() => { if (confirm(`Excluir “${l.descricao}”? (dá para desfazer)`)) agir({ acao: "excluir", ids: [l.id] }); }}>×</button>
      </td>
    </tr>
  );
}

const reais = (t: string) => { const n = Number(t.replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null; };

function MetaCard({ meta, variante, estado, ate, anoTela, hoje, agir }: {
  meta: Estado["metas"][number]; variante: "reserva" | "intermediaria" | "outra"; estado: Estado; ate: string; anoTela: number; hoje: string;
  agir: (c: Record<string, unknown>) => Promise<unknown>;
}) {
  const [modo, setModo] = useState<null | "guardar" | "editar">(null);
  const p = progressoMeta(meta, estado.movimentos, ate);
  const prazo = meta.prazo ? `vence em ${MESES[+meta.prazo.slice(5, 7) - 1].toLowerCase()}/${meta.prazo.slice(0, 4)}` : "";
  const acoes = (
    <div className="meta-acoes">
      <button className="lnk" onClick={() => setModo(modo === "guardar" ? null : "guardar")}>＋ Guardar</button>
      <button className="lnk" onClick={() => setModo(modo === "editar" ? null : "editar")}>editar</button>
    </div>
  );
  return (
    <div className="card goal-wrap">
      <div className="goal">
        <div style={{ flex: 1, minWidth: 0 }}>
          {variante === "reserva" ? (<>
            <h3>{/^Reserva( \d{4})?$/.test(meta.nome) ? `Minha meta de ${meta.prazo ? meta.prazo.slice(0, 4) : anoTela} ♡` : `${meta.nome} ♡`}</h3>
            <div className="big">{brl(p.acumulado)}</div>
            <div className="of">de {brl(meta.alvoCentavos)}</div>
            <div className="track"><div className="fill" style={{ width: `${p.pct100 / 100}%` }} /></div>
            <div className="prow"><span>{pct(p.pct100)}% conquistado</span><b>Faltam {brl(p.falta)}</b></div>
          </>) : (<>
            <h3>{variante === "intermediaria" && /^Intermediária( \d{4})?$/.test(meta.nome) ? `Minha intermediária${meta.prazo ? ` de ${meta.prazo.slice(0, 4)}` : ""}` : meta.nome}</h3>
            <div className="big" style={{ fontSize: 24 }}>{brl(p.acumulado)} / {brl(meta.alvoCentavos)}</div>
            <div className="track"><div className="fill" style={{ width: `${p.pct100 / 100}%`, background: variante === "intermediaria" ? "var(--bar2)" : undefined }} /></div>
            <div className="prow"><b style={{ fontSize: 14 }}>Faltam {brl(p.falta)}</b><span style={{ fontSize: 14 }}>{prazo}</span></div>
          </>)}
          {acoes}
        </div>
        {variante !== "outra" && <div className="gimg" aria-hidden="true">{variante === "reserva" ? <Porquinho /> : <Casinha />}</div>}
      </div>
      {modo === "guardar" && <FormGuardar meta={meta} hoje={hoje} agir={agir} fechar={() => setModo(null)} />}
      {modo === "editar" && <FormMeta meta={meta} agir={agir} fechar={() => setModo(null)} />}
    </div>
  );
}

function FormGuardar({ meta, hoje, agir, fechar }: { meta: Estado["metas"][number]; hoje: string; agir: (c: Record<string, unknown>) => Promise<unknown>; fechar: () => void }) {
  const [valor, setValor] = useState("");
  const [data, setData] = useState(hoje);
  const [retirar, setRetirar] = useState(false);
  const salvar = async () => {
    const v = reais(valor); if (!v) return;
    await agir({ acao: "guardarNaMeta", metaId: meta.id, valorCentavos: v, data, retirar });
    fechar();
  };
  return (
    <form className="form-fixa" onSubmit={(e) => { e.preventDefault(); void salvar(); }}>
      <label>{retirar ? "Quanto você tirou (R$)" : "Quanto você guardou (R$)"}<input className="sel" inputMode="decimal" autoFocus value={valor} onChange={(e) => setValor(e.target.value)} required style={{ width: 120 }} /></label>
      <label>Dia<input className="sel" type="date" value={data} onChange={(e) => setData(e.target.value)} required /></label>
      <label className="check"><input type="checkbox" checked={retirar} onChange={(e) => setRetirar(e.target.checked)} /> foi uma retirada</label>
      <div className="topo-acoes"><button className="btn" style={{ padding: "6px 14px" }}>Salvar</button><button type="button" className="lnk" onClick={fechar}>cancelar</button></div>
    </form>
  );
}

function FormMeta({ meta, novo, agir, fechar }: {
  meta?: Estado["metas"][number]; novo?: { tipo: "reserva" | "intermediaria" | "outra"; nome: string; prazo: string };
  agir: (c: Record<string, unknown>) => Promise<unknown>; fechar: () => void;
}) {
  const [nome, setNome] = useState(meta?.nome ?? novo?.nome ?? "");
  const [valor, setValor] = useState(meta ? (meta.alvoCentavos / 100).toLocaleString("pt-BR") : "");
  const [prazo, setPrazo] = useState(meta?.prazo ?? novo?.prazo ?? "");
  const salvar = async () => {
    const v = reais(valor); if (!v || !nome.trim()) return;
    await agir({ acao: "salvarMeta", id: meta?.id ?? null, nome, alvoCentavos: v, prazo: prazo || null, tipo: meta ? null : (novo?.tipo ?? "outra") });
    fechar();
  };
  return (
    <form className="form-fixa" onSubmit={(e) => { e.preventDefault(); void salvar(); }}>
      <label>Nome da meta<input className="sel" value={nome} onChange={(e) => setNome(e.target.value)} required autoFocus={!meta} /></label>
      <label>Quero juntar (R$)<input className="sel" inputMode="decimal" autoFocus={!!novo && !meta} value={valor} onChange={(e) => setValor(e.target.value)} required style={{ width: 120 }} /></label>
      <label>Até {meta || novo ? "(o ano define onde ela aparece)" : "(opcional)"}<input className="sel" type="date" value={prazo} onChange={(e) => setPrazo(e.target.value)} /></label>
      <div className="topo-acoes"><button className="btn" style={{ padding: "6px 14px" }}>Salvar</button><button type="button" className="lnk" onClick={fechar}>cancelar</button></div>
    </form>
  );
}

type TipoLanc = "despesa" | "receita" | "entrada_pessoas" | "reembolso";
const CATS_GASTO = NOMES_CATEGORIAS.filter((c) => c !== "Reembolsos de terceiros");

/** Lançar à mão, item por item. Depois de salvar, o formulário continua aberto para o próximo item. */
function FormLancamento({ hoje, competenciaTela, agir, irPara, fechar }: {
  hoje: string; competenciaTela: string | null;
  agir: (c: Record<string, unknown>) => Promise<{ competencia?: string } | null | undefined>;
  irPara: (c?: string) => void; fechar: () => void;
}) {
  // se ela está olhando outro mês, a data já começa nele
  const dataInicial = competenciaTela && competenciaTela !== hoje.slice(0, 7) ? `${competenciaTela}-01` : hoje;
  const [tipo, setTipo] = useState<TipoLanc>("despesa");
  const [data, setData] = useState(dataInicial);
  const [descricao, setDescricao] = useState("");
  const [valor, setValor] = useState("");
  const [categoria, setCategoria] = useState("Alimentação");
  const [outroMes, setOutroMes] = useState(false);
  const [competencia, setCompetencia] = useState(dataInicial.slice(0, 7));
  const [parcelas, setParcelas] = useState("1");
  const [salvando, setSalvando] = useState(false);
  const descRef = useRef<HTMLInputElement>(null);
  const gasto = tipo === "despesa";
  const n = gasto ? Math.max(1, Math.min(48, parseInt(parcelas, 10) || 1)) : 1;
  const v = reais(valor);

  const salvar = async () => {
    if (!v || !descricao.trim() || salvando) return;
    setSalvando(true);
    const j = await agir({
      acao: "lancar", data, descricao: descricao.trim(), valorCentavos: v, tipo,
      categoria: gasto ? categoria : null, competencia: outroMes ? competencia : null, parcelas: n > 1 ? n : null,
    });
    setSalvando(false);
    if (!j) return;
    irPara(j.competencia);
    setDescricao(""); setValor(""); setParcelas("1");
    descRef.current?.focus();
  };

  return (
    <form className="form-fixa form-lanc" onSubmit={(e) => { e.preventDefault(); void salvar(); }}>
      <label>Tipo<select className="sel" value={tipo} onChange={(e) => setTipo(e.target.value as TipoLanc)}>
        <option value="despesa">Gasto</option>
        <option value="receita">Entrada (cliente, auxílio)</option>
        <option value="entrada_pessoas">Ajuda de alguém (família, amigos)</option>
        <option value="reembolso">Reembolso que recebi</option>
      </select></label>
      <label>Dia<input className="sel" type="date" value={data} required onChange={(e) => { setData(e.target.value); if (!outroMes && e.target.value) setCompetencia(e.target.value.slice(0, 7)); }} /></label>
      <label>Descrição<input ref={descRef} className="sel" value={descricao} onChange={(e) => setDescricao(e.target.value)} required autoFocus maxLength={120} placeholder={gasto ? "ex.: Restaurante" : "ex.: Cliente Verê"} /></label>
      <label>Valor (R$){n > 1 ? " total" : ""}<input className="sel" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} required style={{ width: 120 }} placeholder="0,00" /></label>
      {gasto && <label>Categoria<select className="sel" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
        {CATS_GASTO.map((c) => <option key={c} value={c}>{infoCat(c).emoji} {curto(c)}</option>)}
      </select></label>}
      {gasto && <label>Parcelas<input className="sel" type="number" min={1} max={48} value={parcelas} onChange={(e) => setParcelas(e.target.value)} style={{ width: 70 }} /></label>}
      <label className="check"><input type="checkbox" checked={outroMes} onChange={(e) => setOutroMes(e.target.checked)} /> {gasto ? "vem na fatura de outro mês" : "conta em outro mês"}</label>
      {outroMes && <label>{gasto ? "Mês da fatura" : "Mês"}<input className="sel" type="month" value={competencia} required onChange={(e) => setCompetencia(e.target.value)} /></label>}
      {n > 1 && v && <small className="sub" style={{ width: "100%" }}>{n}x de {brl(Math.floor(v / n))}, uma em cada mês a partir de {MESES_LONGOS[+competencia.slice(5, 7) - 1].toLowerCase()}/{competencia.slice(0, 4)}.</small>}
      <div className="topo-acoes"><button className="btn" style={{ padding: "6px 14px" }} disabled={salvando}>{salvando ? "Salvando…" : "Salvar"}</button><button type="button" className="lnk" onClick={fechar}>fechar</button></div>
    </form>
  );
}

function CriarMetaDoAno({ tipo, ano, agir }: { tipo: "reserva" | "intermediaria"; ano: number; agir: (c: Record<string, unknown>) => Promise<unknown> }) {
  const [aberto, setAberto] = useState(false);
  const titulo = tipo === "reserva" ? `Minha meta de ${ano} ♡` : `Minha intermediária de ${ano}`;
  const novo = tipo === "reserva"
    ? { tipo, nome: `Reserva ${ano}`, prazo: `${ano}-12-31` }
    : { tipo, nome: `Intermediária ${ano}`, prazo: `${ano}-06-30` };
  return (
    <div className="card goal-wrap">
      <div className="goal">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h3>{titulo}</h3>
          {aberto ? <FormMeta novo={novo} agir={agir} fechar={() => setAberto(false)} />
            : <div className="meta-acoes"><button className="lnk" onClick={() => setAberto(true)}>＋ Definir valor para {ano}</button></div>}
        </div>
        <div className="gimg" aria-hidden="true" style={{ opacity: 0.45 }}>{tipo === "reserva" ? <Porquinho /> : <Casinha />}</div>
      </div>
    </div>
  );
}

function NovaMeta({ ano, agir }: { ano: number; agir: (c: Record<string, unknown>) => Promise<unknown> }) {
  const [aberto, setAberto] = useState(false);
  return (
    <div className="nova-meta">
      {aberto ? <div className="card"><FormMeta novo={{ tipo: "outra", nome: "", prazo: `${ano}-12-31` }} agir={agir} fechar={() => setAberto(false)} /></div>
        : <button className="lnk" onClick={() => setAberto(true)}>＋ Nova meta</button>}
    </div>
  );
}

function Fixa({ f, competencia, agir }: { f: ReturnType<typeof statusFixos>[number]; competencia: string; agir: (c: Record<string, unknown>) => Promise<unknown> }) {
  const [editando, setEditando] = useState(false);
  return (
    <div className="fx-bloco">
      <div className="fx">
        <input type="checkbox" id={`fx-${f.conta.id}`} checked={f.pago} onChange={(e) => agir({ acao: "marcarFixo", contaId: f.conta.id, competencia, pago: e.target.checked })} />
        <label htmlFor={`fx-${f.conta.id}`}>{infoCat(f.conta.categoria).emoji} {f.conta.nome}<br /><small className="sub">vence dia {f.conta.diaVencimento}</small></label>
        <span className="v">{brl(f.conta.valorCentavos)} <span className={`pill ${f.pago ? "ok" : "no"}`}>{f.pago ? (f.origem === "extrato" ? "pago · visto no extrato" : "pago") : "a pagar"}</span>
          {" "}<button className="lnk" onClick={() => setEditando((x) => !x)}>editar</button></span>
      </div>
      {editando && <FormFixa agir={agir} conta={f.conta} fechar={() => setEditando(false)} />}
    </div>
  );
}

function FormFixa({ agir, conta, fechar }: { agir: (c: Record<string, unknown>) => Promise<unknown>; conta?: ReturnType<typeof statusFixos>[number]["conta"]; fechar?: () => void }) {
  const [aberto, setAberto] = useState(Boolean(conta));
  const [nome, setNome] = useState(conta?.nome ?? "");
  const [categoria, setCategoria] = useState(conta?.categoria ?? "Moradia");
  const [valor, setValor] = useState(conta ? (conta.valorCentavos / 100).toLocaleString("pt-BR") : "");
  const [dia, setDia] = useState(String(conta?.diaVencimento ?? ""));
  const [padrao, setPadrao] = useState(conta?.padrao ?? "");
  if (!aberto) return <button className="lnk" style={{ marginTop: 12 }} onClick={() => setAberto(true)}>＋ Nova conta fixa</button>;
  const salvar = async () => {
    const v = Number(valor.replace(/\./g, "").replace(",", "."));
    if (!nome.trim() || !Number.isFinite(v) || v < 0 || !(+dia >= 1 && +dia <= 31)) return;
    await agir({ acao: "salvarFixa", id: conta?.id ?? null, nome, categoria, valorCentavos: Math.round(v * 100), diaVencimento: +dia, padrao: padrao || null });
    if (fechar) fechar(); else { setAberto(false); setNome(""); setValor(""); setDia(""); setPadrao(""); }
  };
  return (
    <form className="form-fixa" onSubmit={(e) => { e.preventDefault(); void salvar(); }}>
      <label>Nome<input className="sel" value={nome} onChange={(e) => setNome(e.target.value)} required /></label>
      <label>Categoria<select className="sel" value={categoria} onChange={(e) => setCategoria(e.target.value)}>{NOMES_CATEGORIAS.map((c) => <option key={c} value={c}>{curto(c)}</option>)}</select></label>
      <label>Valor (R$)<input className="sel" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} required style={{ width: 100 }} /></label>
      <label>Vence dia<input className="sel" inputMode="numeric" value={dia} onChange={(e) => setDia(e.target.value)} required style={{ width: 60 }} /></label>
      <label title="Um trecho do nome que aparece no extrato quando você paga (ex.: o nome de quem recebe o Pix). Assim ela é marcada sozinha.">Reconhecer no extrato (opcional)<input className="sel" value={padrao} onChange={(e) => setPadrao(e.target.value)} /></label>
      <div className="topo-acoes">
        <button className="btn" style={{ padding: "6px 14px" }}>Salvar</button>
        <button type="button" className="lnk" onClick={() => (fechar ? fechar() : setAberto(false))}>cancelar</button>
        {conta && <button type="button" className="lnk" onClick={() => { if (confirm(`Tirar “${conta.nome}” dos gastos fixos? (dá para desfazer)`)) void agir({ acao: "arquivarFixa", id: conta.id }); }}>tirar dos fixos</button>}
      </div>
    </form>
  );
}

function Orc({ categoria, gasto: g, limite, anual, agir }: { categoria: string; gasto: number; limite: number | null; anual: boolean; agir: (c: Record<string, unknown>) => void }) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState("");
  const info = infoCat(categoria);
  const salvar = () => {
    const n = Number(valor.replace(/\./g, "").replace(",", "."));
    if (!Number.isFinite(n) || n < 0) return;
    agir({ acao: "definirOrcamento", categoria, limiteCentavos: Math.round(n * 100), competencia: null });
    setEditando(false);
  };
  const p = limite ? Math.min(100, (g * 100) / limite) : 0;
  return (
    <div className={`bud${limite != null && g > limite ? " over" : ""}`}>
      <div className="top">
        <span>{info.emoji} {curto(categoria)}</span>
        <span>{brl(g)} {limite != null ? <span className="lim">de {brl(limite)}</span> : null}
          {" "}<button className="lnk" onClick={() => { setValor(""); setEditando((x) => !x); }}>{limite != null ? "editar" : "definir limite"}</button></span>
      </div>
      {limite != null && <div className="track"><div className="fill" style={{ width: `${p}%` }} /></div>}
      {editando && (
        <form className="topo-acoes" onSubmit={(e) => { e.preventDefault(); salvar(); }}>
          <label className="sub" style={{ fontSize: 13 }}>Limite por mês (R$){anual ? " · vale para todos os meses" : ""}</label>
          <input className="sel" inputMode="decimal" autoFocus value={valor} onChange={(e) => setValor(e.target.value)} placeholder="ex.: 350" style={{ width: 110 }} />
          <button className="btn" style={{ padding: "6px 14px" }}>Salvar</button>
        </form>
      )}
    </div>
  );
}

