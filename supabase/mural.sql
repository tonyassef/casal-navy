-- ============================================================
-- Casal Navy — Mural de post-its (v105)
-- Tabela PRÓPRIA do Mural: post-it nunca mora na tabela do chat
-- (couple_notes). Os dois do casal postam; cada um edita/apaga
-- só o seu; o par lê e reage com emoji. Não expira: o app mostra
-- os 12 mais recentes e o resto vai pra seção Arquivo recolhida.
--
-- Reações em coluna jsonb ({ "<user_id>": "<emoji>" }, um emoji
-- por pessoa, toque de novo remove): são só 2 pessoas, então uma
-- tabela filha só adicionaria join e policy a mais sem ganho.
-- Como o par precisa ATUALIZAR a linha do outro pra reagir, a
-- policy de update libera autor+par e um trigger garante que quem
-- não é autor só consegue mexer na coluna reactions — texto, foto
-- e autoria ficam intocáveis pra ele mesmo chamando a API direto.
--
-- Vínculo do par: couple_pairs (supabase/pairs.sql), o mesmo
-- padrão de leitura de workout_summaries/gym_checkins/mídia.
-- Foto: media_path aponta pro bucket privado recado-media que já
-- existe (upload e leitura já restritos ao par).
-- Sem push e sem comentário, por desenho.
-- ============================================================

create table if not exists mural_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references profiles(id) on delete cascade,
  author_name text not null default '',
  text text not null default '' check (char_length(text) <= 120),
  media_path text not null default '',
  kind text not null default 'postit' check (kind in ('postit', 'win')),
  win_key text not null default '',
  reactions jsonb not null default '{}'::jsonb
    check (jsonb_typeof(reactions) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (text <> '' or media_path <> '')
);
create index if not exists mural_posts_created_idx
  on mural_posts (created_at desc);
-- conquista não duplica: uma por autor+evento
create unique index if not exists mural_posts_win_key_idx
  on mural_posts (author_id, win_key) where win_key <> '';

alter table mural_posts enable row level security;

drop policy if exists "mural select pair" on mural_posts;
create policy "mural select pair" on mural_posts
  for select using (
    auth.uid() = author_id
    or exists (
      select 1 from couple_pairs p
      where p.user_id = auth.uid() and p.partner_id = mural_posts.author_id
    )
  );

drop policy if exists "mural insert own" on mural_posts;
create policy "mural insert own" on mural_posts
  for insert with check (auth.uid() = author_id);

-- update: autor edita o seu; par só reage (trigger abaixo trava o resto)
drop policy if exists "mural update pair" on mural_posts;
create policy "mural update pair" on mural_posts
  for update using (
    auth.uid() = author_id
    or exists (
      select 1 from couple_pairs p
      where p.user_id = auth.uid() and p.partner_id = mural_posts.author_id
    )
  ) with check (
    auth.uid() = author_id
    or exists (
      select 1 from couple_pairs p
      where p.user_id = auth.uid() and p.partner_id = mural_posts.author_id
    )
  );

drop policy if exists "mural delete own" on mural_posts;
create policy "mural delete own" on mural_posts
  for delete using (auth.uid() = author_id);

create or replace function mural_posts_guard()
returns trigger
language plpgsql
as $$
begin
  -- identidade do post-it nunca muda, nem pelo autor
  if new.author_id <> old.author_id
     or new.created_at <> old.created_at
     or new.kind <> old.kind
     or new.win_key <> old.win_key then
    raise exception 'mural_posts: autoria/identidade imutável';
  end if;
  -- quem não é o autor (o par reagindo) só toca em reactions
  if auth.uid() is not null and auth.uid() <> old.author_id then
    if new.text <> old.text
       or new.media_path <> old.media_path
       or new.author_name <> old.author_name then
      raise exception 'mural_posts: só o autor edita o post-it';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists mural_posts_guard_trg on mural_posts;
create trigger mural_posts_guard_trg
  before update on mural_posts
  for each row execute function mural_posts_guard();
