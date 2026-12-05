-- Several models with smart routing: limits, weights and roles per model, a rest period after rate
-- limits, live load across all server copies, and first-reply times for the health view.
alter table public.providers add column if not exists max_concurrent integer;           -- null = no limit
alter table public.providers add column if not exists rpm integer;                      -- requests per minute, null = no limit
alter table public.providers add column if not exists weight integer not null default 1; -- share of traffic among equals
alter table public.providers add column if not exists roles text[] not null default '{lesson,vision,helper,check}';
alter table public.providers add column if not exists cooldown_until timestamptz;       -- resting after a rate limit

create table if not exists public.provider_load (
  id           uuid primary key default gen_random_uuid(),
  provider_id  uuid not null references public.providers(id) on delete cascade,
  started_at   timestamptz not null default now()
);
create index if not exists provider_load_provider on public.provider_load (provider_id, started_at);
alter table public.provider_load enable row level security;

alter table public.usage add column if not exists first_ms integer;   -- time to the first words of the reply
create index if not exists usage_provider_at on public.usage (provider_id, at desc);
