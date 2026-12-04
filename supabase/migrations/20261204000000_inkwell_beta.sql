-- Inkwell hosted beta: accounts, invites, model providers, quotas and usage.
-- Only the Inkwell API (service role) reads or writes these tables: row level security is on and no
-- policies are granted to browser roles, so the anon key cannot touch them.

create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  email        text not null,
  role         text not null default 'user' check (role in ('user', 'admin')),
  status       text not null default 'active' check (status in ('active', 'blocked')),
  daily_quota  integer,                 -- null = use the default from settings
  invite_code  text,
  created_at   timestamptz not null default now()
);

create table if not exists public.invites (
  code        text primary key,
  note        text,
  max_uses    integer not null default 1,
  uses        integer not null default 0,
  expires_at  timestamptz,
  created_at  timestamptz not null default now()
);

create table if not exists public.providers (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  type          text not null check (type in ('openai', 'anthropic')),
  base_url      text not null,
  model         text not null,
  api_key_enc   text,                   -- AES-GCM encrypted with the server's ENCRYPTION_KEY
  vision        boolean not null default true,
  active        boolean not null default true,
  priority      integer not null default 100,   -- lower is tried first
  price_in      numeric not null default 0,     -- USD per million input tokens
  price_out     numeric not null default 0,     -- USD per million output tokens
  extra         jsonb,
  created_at    timestamptz not null default now()
);

create table if not exists public.settings (
  key    text primary key,
  value  jsonb not null
);
insert into public.settings (key, value) values
  ('default_daily_quota', '15'::jsonb),
  ('signup_open', 'false'::jsonb)
on conflict (key) do nothing;

create table if not exists public.usage (
  id             bigserial primary key,
  user_id        uuid not null references public.profiles(id) on delete cascade,
  at             timestamptz not null default now(),
  provider_id    uuid references public.providers(id) on delete set null,
  model          text,
  input_tokens   integer not null default 0,
  output_tokens  integer not null default 0,
  cost_usd       numeric not null default 0,
  ok             boolean not null default true
);
create index if not exists usage_user_at on public.usage (user_id, at desc);
create index if not exists usage_at on public.usage (at desc);

-- Use an invite atomically (returns true if it was valid and is now counted).
create or replace function public.use_invite(p_code text) returns boolean
language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  update public.invites set uses = uses + 1
   where code = p_code and uses < max_uses and (expires_at is null or expires_at > now())
  returning true into ok;
  return coalesce(ok, false);
end $$;

-- Usage totals per user for the admin panel.
create or replace function public.usage_by_user(p_since timestamptz) returns table (
  user_id uuid, email text, answers bigint, input_tokens bigint, output_tokens bigint, cost_usd numeric
) language sql security definer set search_path = public as $$
  select p.id, p.email, count(u.id), coalesce(sum(u.input_tokens), 0), coalesce(sum(u.output_tokens), 0), coalesce(sum(u.cost_usd), 0)
    from public.profiles p left join public.usage u on u.user_id = p.id and u.at >= p_since and u.ok
   group by p.id, p.email order by 6 desc, 3 desc;
$$;

alter table public.profiles  enable row level security;
alter table public.invites   enable row level security;
alter table public.providers enable row level security;
alter table public.settings  enable row level security;
alter table public.usage     enable row level security;
revoke all on function public.use_invite(text) from public, anon, authenticated;
revoke all on function public.usage_by_user(timestamptz) from public, anon, authenticated;
grant execute on function public.use_invite(text) to service_role;
grant execute on function public.usage_by_user(timestamptz) to service_role;
