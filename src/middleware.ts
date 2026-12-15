import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Toda página passa por aqui. Sem sessão → /login. Sem 2 fatores → /mfa.
// (Esconder do Google não protege nada: quem protege é isto + as políticas do banco.)
export async function middleware(req: NextRequest) {
  // prévia local com dados fictícios: só existe rodando em desenvolvimento (npm run previa)
  if (process.env.NODE_ENV === "development" && process.env.LF_PREVIA === "1" && req.nextUrl.pathname === "/") return NextResponse.next();
  let res = NextResponse.next({ request: req });
  const sb = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (lista) => {
        lista.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        lista.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });
  const { data: { user } } = await sb.auth.getUser();
  const p = req.nextUrl.pathname;
  const publica = p === "/login";
  const ir = (dest: string) => { const u = req.nextUrl.clone(); u.pathname = dest; u.search = ""; return NextResponse.redirect(u); };

  if (!user) return publica ? res : p.startsWith("/api/") ? NextResponse.json({ erro: "Faça login." }, { status: 401 }) : ir("/login");
  const permitido = (process.env.ALLOWED_EMAIL ?? "").toLowerCase().trim();
  if (!permitido || user.email?.toLowerCase() !== permitido) {
    await sb.auth.signOut();
    return ir("/login");
  }
  const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel !== "aal2") {
    if (p === "/mfa") return res;
    return p.startsWith("/api/") ? NextResponse.json({ erro: "Confirme o código do autenticador." }, { status: 403 }) : ir("/mfa");
  }
  if (publica || p === "/mfa") return ir("/");
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}

export const config = {
  // tudo, menos arquivos estáticos, o manifesto, o service worker e o cron (que tem senha própria)
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|manifest.webmanifest|sw.js|api/cron/).*)"],
};
