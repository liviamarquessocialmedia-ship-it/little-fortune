import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

export function env(nome: string): string {
  const v = process.env[nome];
  if (!v) throw new Error(`Variável de ambiente ausente: ${nome}`);
  return v;
}

/** Cliente com a sessão da usuária: o banco aplica as políticas (RLS) em tudo. */
export async function supabaseServidor() {
  const jar = await cookies();
  return createServerClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (lista) => {
        try { lista.forEach(({ name, value, options }) => jar.set(name, value, options)); } catch { /* chamado de um Server Component: o middleware renova a sessão */ }
      },
    },
  });
}

/** Sessão válida, e-mail autorizado e 2 fatores. Sem isso, nenhuma rota de dados responde. */
export async function exigirSessao() {
  const sb = await supabaseServidor();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new RespostaErro(401, "Faça login.");
  const permitido = (process.env.ALLOWED_EMAIL ?? "").toLowerCase().trim();
  if (!permitido || user.email?.toLowerCase() !== permitido) throw new RespostaErro(403, "Acesso não autorizado.");
  const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel !== "aal2") throw new RespostaErro(403, "Confirme o código do autenticador.");
  return { sb, user };
}

/** Só para o envio automático de lembretes (cron). Nunca usado em rotas abertas à usuária. */
export function supabaseServico() {
  return createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
}

export class RespostaErro extends Error {
  constructor(public status: number, msg: string) { super(msg); }
}

export function respostaDeErro(e: unknown) {
  if (e instanceof RespostaErro) return Response.json({ erro: e.message }, { status: e.status });
  console.error(e instanceof Error ? e.message : "erro");
  return Response.json({ erro: "Algo deu errado. Tente de novo." }, { status: 500 });
}
