-- Each learner's profile, memories and learning record, kept on the server so they follow the learner
-- to any device and the admin (and parents) can see them. Only the Inkwell API reads or writes these.

create table if not exists public.learner_state (
  user_id     uuid primary key references public.profiles(id) on delete cascade,
  profile     jsonb,                          -- age, level, interests, preferred styles…
  profile_at  bigint not null default 0,      -- when the profile was last changed (ms)
  memories    jsonb not null default '[]',    -- [{id, note, source, at}]
  deleted     jsonb not null default '[]',    -- ids of removed memories, so other devices drop them too
  times       jsonb not null default '{}',    -- {"YYYY-MM-DD": seconds learned}
  stars       integer not null default 0,
  updated_at  timestamptz not null default now()
);

create table if not exists public.learn_log (
  user_id  uuid not null references public.profiles(id) on delete cascade,
  id       text not null,
  at       bigint not null,                   -- ms since 1970
  kind     text not null,                     -- lesson | answer | handwriting | feedback
  data     jsonb not null default '{}',
  primary key (user_id, id)
);
create index if not exists learn_log_user_at on public.learn_log (user_id, at desc);

alter table public.learner_state enable row level security;
alter table public.learn_log enable row level security;

-- Background helper requests (backup diagrams, memory tidy-ups) are metered but do not use up answers.
alter table public.usage add column if not exists kind text not null default 'answer';

-- Per-user totals: "answers" counts real answers only; tokens and cost include helper requests.
create or replace function public.usage_by_user(p_since timestamptz) returns table (
  user_id uuid, email text, answers bigint, input_tokens bigint, output_tokens bigint, cost_usd numeric
) language sql security definer set search_path = public as $$
  select p.id, p.email, count(u.id) filter (where u.kind = 'answer'), coalesce(sum(u.input_tokens), 0), coalesce(sum(u.output_tokens), 0), coalesce(sum(u.cost_usd), 0)
    from public.profiles p left join public.usage u on u.user_id = p.id and u.at >= p_since and u.ok
   group by p.id, p.email order by 6 desc, 3 desc;
$$;
revoke all on function public.usage_by_user(timestamptz) from public, anon, authenticated;
grant execute on function public.usage_by_user(timestamptz) to service_role;
