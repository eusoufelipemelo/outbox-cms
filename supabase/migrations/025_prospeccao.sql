-- 025: prospecção da OutBox pelo WhatsApp.
-- Todo dia o CMS busca no Google Maps empresas dos nichos e cidades da OutBox com o Perfil fraco,
-- monta um Raio-X para cada uma e manda ao Felipe, espaçado ao longo do dia, um cartão no Telegram
-- com a mensagem pronta. O envio é um toque dele no WhatsApp (nada é disparado sozinho).

create table if not exists public.prospects (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                 -- código curto do Raio-X (/raio-x/<code>)
  place_id text not null unique,             -- id do lugar no Google Maps (evita repetir empresa)
  niche text not null,                       -- odontologia | medicos | nutricionistas | planejados
  city text not null,
  query text not null,                       -- a busca que trouxe a empresa ("dentista em Ourinhos")
  name text not null,
  whatsapp text,                             -- celular com DDI, só dígitos (5514999999999)
  phone text,                                -- como o Google mostra
  website text,
  maps_url text,
  address text,
  rating numeric(2,1),
  reviews int not null default 0,
  photos int not null default 0,
  has_hours boolean not null default false,
  score int not null default 0,              -- nota de presença 0–100
  findings jsonb not null default '[]'::jsonb,
  competitors jsonb not null default '[]'::jsonb,
  results jsonb not null default '[]'::jsonb, -- a lista da busca, para o Raio-X mostrar
  site_checks jsonb,
  status text not null default 'new'
    check (status in ('new','queued','sent','opened','replied','client','skipped','optout')),
  stage int not null default 0,              -- 0 = primeira mensagem, 1 = segunda, 2 = última
  queued_for timestamptz,                    -- quando o cartão deve chegar no Telegram
  carded_at timestamptz,                     -- quando o cartão chegou
  sent_at timestamptz,
  opened_at timestamptz,
  replied_at timestamptz,
  next_followup_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists prospects_queue_idx on public.prospects (status, queued_for);
create index if not exists prospects_followup_idx on public.prospects (next_followup_at) where next_followup_at is not null;
alter table public.prospects enable row level security;

-- linha do tempo de cada empresa (cartão, envio, abertura do Raio-X, clique, resposta, saída)
create table if not exists public.prospect_events (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.prospects(id) on delete cascade,
  kind text not null,
  detail text,
  at timestamptz not null default now()
);
create index if not exists prospect_events_idx on public.prospect_events (prospect_id, at desc);
create index if not exists prospect_events_day_idx on public.prospect_events (at desc);
alter table public.prospect_events enable row level security;

-- buscas feitas no Google Maps: trava de uso gratuito e rodízio de nicho x cidade
create table if not exists public.prospect_searches (
  id uuid primary key default gen_random_uuid(),
  niche text not null,
  city text not null,
  query text not null,
  found int not null default 0,
  added int not null default 0,
  error text,
  at timestamptz not null default now()
);
create index if not exists prospect_searches_at_idx on public.prospect_searches (at desc);
alter table public.prospect_searches enable row level security;
