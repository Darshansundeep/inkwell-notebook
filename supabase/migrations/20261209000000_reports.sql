-- "Something's wrong" reports from learners and parents, with what was on the page.
create table if not exists public.reports (
  id              bigserial primary key,
  user_id         uuid references public.profiles(id) on delete set null,
  kind            text not null check (kind in ('picture', 'label', 'explanation', 'age', 'other')),
  note            text,
  question        text,
  answer          text,
  topic           text,
  diagram_key     text,
  diagram_source  text,
  status          text not null default 'open' check (status in ('open', 'resolved')),
  created_at      timestamptz not null default now()
);
create index if not exists reports_open on public.reports (status, created_at desc);
alter table public.reports enable row level security;
