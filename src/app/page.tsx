import { redirect } from "next/navigation";
import { exigirSessao, RespostaErro } from "@/lib/supabase/servidor";
import { carregarEstado } from "@/lib/servidor/dados";
import { hojeBrasil } from "@/lib/dominio";
import { Painel } from "@/components/Painel";
import { estadoFicticio, previaAtiva } from "@/lib/previa";

export const dynamic = "force-dynamic";

export default async function Inicio() {
  const hoje = hojeBrasil();
  if (previaAtiva()) return <Painel estado={estadoFicticio(hoje)} mascoteUrl={null} hoje={hoje} vapid={null} previa />;

  let sessao;
  try { sessao = await exigirSessao(); } catch (e) {
    if (e instanceof RespostaErro) redirect(e.status === 401 ? "/login" : "/mfa");
    throw e;
  }
  const { sb } = sessao;
  const estado = await carregarEstado(sb);
  const mascoteUrl = estado.perfil.mascotePath ? (await sb.storage.from("privado").createSignedUrl(estado.perfil.mascotePath, 60 * 60 * 12)).data?.signedUrl ?? null : null;
  return <Painel estado={estado} mascoteUrl={mascoteUrl} hoje={hoje} vapid={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null} />;
}
