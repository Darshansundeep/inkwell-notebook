-- Topics whose lesson picture came from a weaker source (the AI's own drawing, a replacement chart, the
-- lesson's own points, or none), counted so the admin can see which topics most need a textbook scene.
create table if not exists public.visual_gaps (
  key       text primary key,                     -- normalised topic
  topic     text not null,
  count     integer not null default 0,
  sources   jsonb not null default '{}',          -- {"ai drawing": 3, "replaced by chart": 1, ...}
  last_note text,                                 -- e.g. the checker's reason for replacing a drawing
  status    text not null default 'open' check (status in ('open', 'done')),
  last_at   timestamptz not null default now()
);
create index if not exists visual_gaps_open on public.visual_gaps (status, count desc);
alter table public.visual_gaps enable row level security;
