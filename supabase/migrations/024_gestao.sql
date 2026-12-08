-- 024: recursos de gestão (só para clientes com contrato de gestão).
-- 1. clients.whatsapp: número do WhatsApp para o convite no fim de cada artigo.
--    Vazio = sem convite. O link leva a mensagem "Li o artigo X no site" e o placar conta o clique.
-- 2. title_refreshes: títulos e descrições de busca reescritos automaticamente quando o artigo aparece
--    bastante no Google mas quase ninguém clica. Guarda o antes e o depois (para medir o efeito).

alter table public.clients add column if not exists whatsapp text;
-- última revisão semanal dos títulos do cliente
alter table public.clients add column if not exists title_check_at timestamptz;

create table if not exists public.title_refreshes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  site_id uuid references public.sites(id) on delete set null,
  page text not null,
  old_title text,
  old_description text,
  new_title text not null,
  new_description text not null,
  impressions int not null default 0,
  clicks int not null default 0,
  position numeric(5,1),
  queries jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists title_refreshes_post_idx on public.title_refreshes (post_id, created_at desc);
create index if not exists title_refreshes_client_idx on public.title_refreshes (client_id, created_at desc);
alter table public.title_refreshes enable row level security;
