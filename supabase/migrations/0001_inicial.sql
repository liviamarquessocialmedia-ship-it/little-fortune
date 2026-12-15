-- Little Fortune · esquema inicial
-- Regra de ouro: toda linha pertence a um usuário, e só é visível para ele
-- quando a sessão passou pela verificação em duas etapas (aal2).

create extension if not exists pgcrypto;

-- usuário da sessão, apenas se autenticado com 2 fatores
create or replace function public.eu() returns uuid
language sql stable security invoker set search_path = '' as $$
  select case when coalesce(auth.jwt() ->> 'aal', '') = 'aal2' then auth.uid() else null end
$$;

create table public.perfil (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  titular text,                       -- nome como aparece no extrato (para reconhecer transferências entre contas próprias)
  modo_discreto boolean not null default true,
  hora_lembrete smallint not null default 9 check (hora_lembrete between 0 and 23),
  mascote_path text,
  criado_em timestamptz not null default now()
);

create table public.operacoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  origem text not null check (origem in ('chat', 'upload', 'manual', 'sistema')),
  resumo text not null,
  desfazer jsonb not null default '[]',
  desfeita boolean not null default false,
  criado_em timestamptz not null default now()
);

create table public.regras (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  ordem integer not null default 100,
  padrao text not null check (length(padrao) between 1 and 2000),
  direcao text check (direcao in ('entrada', 'saida', 'qualquer')),
  fonte text check (fonte in ('conta', 'cartao', 'manual')),
  tipo text,
  categoria text not null,
  subcategoria text,
  natureza text check (natureza in ('fixo', 'variavel')),
  essencial boolean,
  a_partir_de date,
  ate date,
  criado_em timestamptz not null default now()
);

create table public.documentos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  nome text not null,
  storage_path text,
  sha256 text not null,
  fonte text,
  linhas integer not null default 0,
  valido boolean not null default false,
  detalhes jsonb,
  enviado_em timestamptz not null default now(),
  unique (user_id, sha256)
);

create table public.lancamentos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  data date not null,
  competencia text not null check (competencia ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  fonte text not null check (fonte in ('conta', 'cartao', 'manual')),
  conta text,
  descricao text not null check (length(descricao) <= 500),
  valor_centavos bigint not null,
  tipo text not null check (tipo in ('despesa','estorno','reembolso','encargo','receita','entrada_pessoas','emprestimo_recebido','resgate','aporte','emprestimo_pagamento','investimento_negocio','transferencia_interna','pagamento_fatura','pagamento_recebido_cartao','contabil','pix_no_credito','credito_cartao_para_conta')),
  categoria text,
  subcategoria text,
  natureza text check (natureza in ('fixo', 'variavel')),
  essencial boolean,
  parcela text,
  origem text not null,
  documento_id uuid references public.documentos on delete set null,
  operacao_id uuid references public.operacoes on delete set null,
  chave text not null,
  criado_em timestamptz not null default now(),
  unique (user_id, chave)
);
create index on public.lancamentos (user_id, competencia);

create table public.metas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  nome text not null,
  tipo text not null default 'outra' check (tipo in ('intermediaria', 'reserva', 'outra')),
  alvo_centavos bigint not null check (alvo_centavos > 0),
  prazo date,
  ordem integer not null default 0
);

create table public.movimentos_meta (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  meta_id uuid not null references public.metas on delete cascade,
  data date not null,
  valor_centavos bigint not null,
  origem text not null default 'manual',
  operacao_id uuid references public.operacoes on delete set null
);

create table public.orcamento (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  categoria text not null,
  limite_centavos bigint not null check (limite_centavos >= 0),
  competencia text check (competencia ~ '^\d{4}-(0[1-9]|1[0-2])$'), -- nulo = vale para todo mês
  unique nulls not distinct (user_id, categoria, competencia)
);

create table public.contas_fixas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  nome text not null,
  categoria text not null,
  valor_centavos bigint not null check (valor_centavos >= 0),
  dia_vencimento smallint not null check (dia_vencimento between 1 and 31),
  padrao text,           -- reconhece o pagamento no extrato (ex.: nome de quem recebe o Pix)
  ativa boolean not null default true,
  inicio date,
  fim date,
  ordem integer not null default 0
);

create table public.pagamentos_fixos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  conta_id uuid not null references public.contas_fixas on delete cascade,
  competencia text not null check (competencia ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  pago boolean not null,
  pago_em date,
  operacao_id uuid references public.operacoes on delete set null,
  unique (conta_id, competencia)
);

create table public.chat_mensagens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  papel text not null check (papel in ('usuario', 'assistente')),
  texto text not null check (length(texto) <= 4000),
  operacao_id uuid references public.operacoes on delete set null,
  criado_em timestamptz not null default now()
);

create table public.push_inscricoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  criado_em timestamptz not null default now()
);

create table public.lembretes_enviados (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  chave text not null,
  enviado_em timestamptz not null default now(),
  primary key (user_id, chave)
);

create table public.uso_ia (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  modelo text not null,
  tokens_entrada integer not null,
  tokens_saida integer not null,
  criado_em timestamptz not null default now()
);

-- RLS em todas as tabelas: dona + 2 fatores. Nada para usuários anônimos.
do $$
declare t text;
begin
  foreach t in array array['perfil','operacoes','regras','documentos','lancamentos','metas','movimentos_meta','orcamento','contas_fixas','pagamentos_fixos','chat_mensagens','push_inscricoes','lembretes_enviados','uso_ia'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon, public', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy dona on public.%I for all to authenticated using (user_id = (select public.eu())) with check (user_id = (select public.eu()))', t);
  end loop;
end $$;

-- a referência entre tabelas também precisa ser da mesma dona
create or replace function public.checa_dona_meta() returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (select 1 from public.metas m where m.id = new.meta_id and m.user_id = new.user_id) then
    raise exception 'meta inválida';
  end if;
  return new;
end $$;
create trigger movimentos_meta_dona before insert or update on public.movimentos_meta for each row execute function public.checa_dona_meta();

create or replace function public.checa_dona_conta() returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (select 1 from public.contas_fixas c where c.id = new.conta_id and c.user_id = new.user_id) then
    raise exception 'conta fixa inválida';
  end if;
  return new;
end $$;
create trigger pagamentos_fixos_dona before insert or update on public.pagamentos_fixos for each row execute function public.checa_dona_conta();
