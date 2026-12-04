-- Kør dette i Supabase: SQL Editor -> New query -> Run.

create table if not exists highscores (
  id bigserial primary key,
  name text not null check (char_length(name) between 1 and 30),
  score integer not null check (score >= 0 and score <= 10000),
  created_at timestamptz not null default now()
);

create index if not exists highscores_score_desc on highscores (score desc);

alter table highscores enable row level security;

-- Alle må læse og indsætte scores. Ingen må opdatere eller slette.
create policy "highscore kan læses" on highscores
  for select to anon using (true);

create policy "highscore kan indsættes" on highscores
  for insert to anon with check (true);
