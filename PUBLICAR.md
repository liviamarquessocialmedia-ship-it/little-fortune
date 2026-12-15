# Como publicar o Little Fortune ♡

Tudo aqui é gratuito, menos a IA do chat (Claude API), que é cobrada à parte e só depois que você definir um limite.

## 1. Contas (uma vez)
1. **GitHub** (github.com): crie uma conta e um repositório **privado** chamado `little-fortune`.
2. **Supabase** (supabase.com), plano Free: crie um projeto (região São Paulo) e anote a senha do banco.
3. **Vercel** (vercel.com), plano Hobby: entre com a conta do GitHub.
4. **Anthropic Console** (console.anthropic.com): crie a conta, cadastre o cartão, crie uma API key e, em *Limits*, defina um **limite mensal de gastos** (sugestão: US$ 20).

## 2. Banco de dados (Supabase)
1. *SQL Editor* → cole e rode `supabase/migrations/0001_inicial.sql`; depois `0002_storage.sql`.
2. *Authentication → Sign In / Providers*: **desligue “Allow new users to sign up”** (cadastro público desabilitado).
3. *Authentication → Users → Add user*: crie **só o seu usuário** (seu e-mail e uma senha forte, com “Auto confirm”).
4. *Authentication → Multi-Factor*: confirme que **TOTP** está ativado.
5. *Project Settings → API*: copie `Project URL`, `anon key` e `service_role key`.

## 3. Site (Vercel)
1. *Add New → Project* → escolha o repositório `little-fortune`.
2. Em *Environment Variables*, cadastre tudo do `.env.example`:
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
   - `ALLOWED_EMAIL` (o seu e-mail; qualquer outro é barrado)
   - `ANTHROPIC_API_KEY`
   - `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (gere com `npx web-push generate-vapid-keys`)
   - `CRON_SECRET` (um texto longo e aleatório)
3. *Deploy*. O lembrete diário (9h de Brasília) é ligado sozinho pelo `vercel.json`.

## 4. Primeiro acesso
1. Abra o endereço da Vercel → entre com e-mail e senha.
2. Leia o QR code com um app autenticador (Google Authenticator, Microsoft Authenticator ou o app de senhas do iPhone) e digite o código.
3. *Ajustes → Restaurar / carga inicial*: envie o arquivo `little-fortune-carga-inicial.json` (o que veio separado, nunca vai para o GitHub).
4. *Ajustes → Mascote*: escolha a sua foto.
5. *Gastos fixos*: confira os dias de vencimento (vieram estimados pelo dia em que você costuma pagar) e ajuste em “editar”.

## 5. Site na tela inicial do celular e notificações
- **iPhone (Safari)**: abra o site → botão Compartilhar → **Adicionar à Tela de Início**. Abra pelo ícone novo → *Ajustes → Notificações → Ativar*. (Precisa de iOS 16.4 ou mais novo.)
- **Android (Chrome)**: abra o site → menu ⋮ → **Instalar app** (ou *Adicionar à tela inicial*) → *Ajustes → Notificações → Ativar*.
- Com o **modo discreto** ligado, a tela de bloqueio mostra só “A Cerejinha tem um lembrete para você ♡”.

## Segurança, em resumo
- Sem login + código do autenticador, nenhuma página nem dado abre (middleware + políticas RLS no banco, que também exigem os 2 fatores).
- “Esconder do Google” (noindex) **não** é proteção; a proteção é o login.
- Extratos e a mascote ficam no armazenamento **privado** do Supabase, na sua pasta.
- O plano gratuito do Supabase **não faz backup** e **pausa após 7 dias sem uso** (é só entrar no painel do Supabase e reativar). Use *Ajustes → Baixar backup* de vez em quando.

## Testes (para quem mexer no código)
- `npm test` (cálculos e leitores), `npm run lint`, `npm run build`
- `supabase/tests/rls.sql` (privacidade) e `scripts/teste-integracao.mts` (operações, desfazer, backup) num Postgres local com PostgREST
- `npm run previa`: abre o painel com dados **fictícios** em http://localhost:3100
