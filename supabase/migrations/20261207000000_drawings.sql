-- Drawing lessons designed by the AI for any subject ("Draw anything"), checked, and shared by all learners.
create table if not exists public.drawings (
  key         text primary key,              -- normalised subject, e.g. "giraffe"
  name        text not null,
  steps       jsonb not null,                -- [{say, shapes:[...]}] in a 200 x 200 box
  score       integer not null default 0,    -- the AI check's score (1-10)
  uses        integer not null default 0,
  status      text not null default 'ok' check (status in ('ok', 'blocked')),
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists drawings_uses on public.drawings (uses desc);
alter table public.drawings enable row level security;
