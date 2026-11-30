-- Análise do tema que o cliente manda na área do cliente: o CMS cruza com a procura real
-- (sugestões do Google e Search Console) e propõe versões melhores para ele escolher.
-- Cada tema tem 2 análises incluídas; as extras custam R$ 53,20 (PIX) e a OutBox libera à mão.
create table if not exists public.topic_reviews (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  account_id uuid references auth.users(id) on delete set null,
  title text not null,                          -- tema como o cliente escreveu (o último analisado)
  notes text,
  analyses int not null default 0,              -- análises já feitas neste tema
  paid_credits int not null default 0,          -- análises extras liberadas pela OutBox depois do PIX
  payment_pending boolean not null default false, -- cliente avisou que pagou e espera a liberação
  payment_requested_at timestamptz,
  suggestions jsonb not null default '[]'::jsonb, -- última análise: [{title, keyword, reason, evidence}]
  history jsonb not null default '[]'::jsonb,     -- análises anteriores
  topic_id uuid references public.client_topics(id) on delete set null,
  status text not null default 'open' check (status in ('open', 'sent', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists topic_reviews_client_idx on public.topic_reviews (client_id, status, created_at desc);
create index if not exists topic_reviews_payment_idx on public.topic_reviews (payment_pending) where payment_pending;
alter table public.topic_reviews enable row level security;
