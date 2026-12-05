-- Notebooks and pages, kept on the server so they follow the learner to every device.
-- data is the notebook or page as the app stores it, compressed by the app (gzip, base64).
create table if not exists public.notebook_items (
  user_id      uuid not null references public.profiles(id) on delete cascade,
  id           text not null,
  kind         text not null check (kind in ('notebook', 'page')),
  notebook_id  text,
  updated      bigint not null default 0,          -- when the learner last changed it (ms, from their device)
  deleted      boolean not null default false,     -- removed: other devices remove it too
  enc          text not null default 'gzip',
  data         text,
  size         integer not null default 0,
  changed_at   timestamptz not null default now(), -- when the server got it (devices ask for "what's new since")
  primary key (user_id, id)
);
create index if not exists notebook_items_changed on public.notebook_items (user_id, changed_at);
alter table public.notebook_items enable row level security;
