-- ============================================================
-- Casal Navy — Recados conversa (v97): MIGRAÇÃO PROPOSTA
-- ⚠️ NÃO APLICADA. O app v97 funciona SEM este arquivo:
--   - lacrado/conquista: marcador [[CN2:{...}]] na própria mensagem
--     (texto do lacrado codificado; push não revela conteúdo);
--   - guardados/fixado/abertos: profiles.meta.recados (já existe);
--   - áudio: media_type='audio' no bucket recado-media (já existe);
--   - miniatura: arquivo uid/abc.thumb.jpg ao lado da foto.
-- Este SQL é só a evolução limpa, pra quando o Antonio autorizar.
-- Tudo aditivo: nenhuma coluna removida, nenhum dado tocado.
-- ============================================================

-- metadados estruturados do recado (substitui o marcador na mensagem)
alter table couple_notes
  add column if not exists payload jsonb not null default '{}'::jsonb;
-- ex.: {"k":"sealed","trig":"checkin","fb":"2026-12-10T21:00:00-08:00"}
--      {"k":"win","key":"gym-2026-12-10","vol":12340,"dur":52,"ex":6}

-- miniatura leve explícita (hoje é convenção de caminho .thumb.jpg)
alter table couple_notes
  add column if not exists thumb_path text not null default '';

-- guardados/fixado por usuário (hoje ficam em profiles.meta.recados)
create table if not exists note_saves (
  user_id uuid not null references profiles(id) on delete cascade,
  note_id uuid not null references couple_notes(id) on delete cascade,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, note_id)
);
alter table note_saves enable row level security;
drop policy if exists "note saves owner" on note_saves;
create policy "note saves owner" on note_saves
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Lacrado de verdade (servidor segurando o texto até abrir) exigiria
-- mais: coluna sealed_until/sealed_trigger + policy que esconde
-- message do destinatário até o gatilho + job/edge pra liberar e
-- disparar o push na abertura. Fica pra uma frente própria, com
-- autorização — o lacre v97 é de experiência, não criptografia.
