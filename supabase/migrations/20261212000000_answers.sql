-- Every question a learner asks and the answer Inkwell gave, with the learner's 👍/👎 and whether they had
-- to ask the same thing again (a sign the first answer didn't work). Shown to admins under Answers.
create table if not exists public.answer_log (
  id            bigserial primary key,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  at            timestamptz not null default now(),
  notebook_id   text,
  kind          text not null default 'lesson',   -- lesson | answer (to a Your turn question) | hint | drawing | review
  question      text,                              -- what the learner asked (typed, or "handwritten question")
  topic         text,
  subject       text,
  response      text,                              -- the answer as plain text
  pictures      jsonb not null default '[]',       -- how it was explained visually (scene, textbook picture, AI drawing, chart…)
  rating        smallint check (rating in (-1, 1)),
  rating_note   text,
  repeat_of     bigint references public.answer_log(id) on delete set null,
  repeats       integer not null default 0         -- how many times the learner asked this again soon after
);
create index if not exists answer_log_at on public.answer_log (at desc);
create index if not exists answer_log_user on public.answer_log (user_id, at desc);
alter table public.answer_log enable row level security;

-- Shared drawings wait for an admin before other learners see them under "Popular to draw".
alter table public.drawings drop constraint if exists drawings_status_check;
alter table public.drawings add constraint drawings_status_check check (status in ('ok', 'blocked', 'pending'));
alter table public.drawings alter column status set default 'pending';
