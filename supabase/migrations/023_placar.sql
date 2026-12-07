-- 023 — Placar de Presença no Google (etapa 1: medir).
-- Idempotente: pode rodar mais de uma vez.
--
-- 1. site_visits: visitas aos sites dos clientes por dia e por origem (Google, Perfil da Empresa, IAs…).
--    Total por dia, sem guardar quem visitou.
-- 2. contact_events: cada clique em WhatsApp, telefone, e-mail, rota ou envio de formulário no site.
--    Guarda só um identificador anônimo do visitante (hash), nunca IP.
-- 3. clients: as 3 perguntas do negócio (ticket médio, margem e quantos contatos viram venda).
-- 4. presence_snapshots: o "antes" e as fotos mensais do placar de cada cliente.

create table if not exists public.site_visits (
  site_id uuid not null references public.sites(id) on delete cascade,
  day date not null default ((now() at time zone 'America/Sao_Paulo')::date),
  source text not null check (source in ('google','perfil','ia','busca','social','direto','outros')),
  visits int not null default 0,
  primary key (site_id, day, source)
);
create index if not exists site_visits_day_idx on public.site_visits (day desc);
alter table public.site_visits enable row level security;

create or replace function public.increment_site_visit(p_site uuid, p_source text)
returns void language sql security definer set search_path = public as $$
  insert into public.site_visits (site_id, day, source, visits)
  values (p_site, (now() at time zone 'America/Sao_Paulo')::date, p_source, 1)
  on conflict (site_id, day, source) do update set visits = public.site_visits.visits + 1;
$$;
revoke all on function public.increment_site_visit(uuid, text) from public, anon, authenticated;
grant execute on function public.increment_site_visit(uuid, text) to service_role;

create table if not exists public.contact_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  site_id uuid not null references public.sites(id) on delete cascade,
  kind text not null check (kind in ('whatsapp','telefone','email','rota','formulario')),
  source text not null check (source in ('google','perfil','ia','busca','social','direto','outros')),
  page text,
  landing text,
  visitor text not null
);
create index if not exists contact_events_site_at_idx on public.contact_events (site_id, at desc);
alter table public.contact_events enable row level security;

alter table public.clients add column if not exists avg_ticket numeric(12,2);
alter table public.clients add column if not exists margin_pct numeric(5,2);
alter table public.clients add column if not exists close_rate numeric(5,2);

create table if not exists public.presence_snapshots (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  kind text not null default 'mes' check (kind in ('antes','mes')),
  taken_at timestamptz not null default now(),
  diagnostic_id uuid references public.diagnostics(id) on delete set null,
  score int check (score between 0 and 100),
  metrics jsonb not null default '{}'::jsonb,
  notes text,
  created_by uuid references auth.users(id) on delete set null
);
create index if not exists presence_snapshots_client_idx on public.presence_snapshots (client_id, taken_at desc);
create unique index if not exists presence_snapshots_one_before on public.presence_snapshots (client_id) where kind = 'antes';
alter table public.presence_snapshots enable row level security;
