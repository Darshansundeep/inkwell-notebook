-- Real textbook diagrams found on Wikimedia Commons and converted to Inkwell ink.
-- One row per topic, shared by all learners. Only the Inkwell API reads or writes it.

create table if not exists public.diagrams (
  key           text primary key,          -- normalised topic, e.g. "human-heart"
  query         text not null,             -- what was searched
  status        text not null default 'auto' check (status in ('auto', 'pinned', 'blocked', 'none')),
  source_title  text,                      -- Wikimedia Commons file name
  source_page   text,
  license       text,
  license_url   text,
  author        text,
  data          jsonb,                     -- converted ink drawing (strokes, shading, label points)
  size_bytes    integer not null default 0,
  uses          integer not null default 0,
  excluded      text[] not null default '{}',  -- files the admin rejected for this topic
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists diagrams_updated on public.diagrams (updated_at desc);

alter table public.diagrams enable row level security;

create or replace function public.diagram_used(p_key text) returns void
language sql security definer set search_path = public as $$
  update public.diagrams set uses = uses + 1 where key = p_key;
$$;
revoke all on function public.diagram_used(text) from public, anon, authenticated;
grant execute on function public.diagram_used(text) to service_role;
