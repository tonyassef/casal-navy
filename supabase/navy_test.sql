-- navy_test.sql — Aba Navy Test (PRT) do Casal Navy.
-- MESMO arquivo nos dois apps (web e iOS) — banco único, sem variação.
-- Tabelas próprias: NÃO reusar workout_logs (1 registro/pessoa/dia + gatilhos
-- do KORPUS), plans (1 plano ativo) nem profiles.meta (escrito por vários apps).
-- Pontos NUNCA são salvos: calculados dos valores brutos + versão da tabela.

create table if not exists public.navy_cycles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  test_date date,
  context text not null default 'fleet' check (context in ('boot_camp','fleet')),
  goal_points int not null default 60,
  standards_version text not null default 'guide5a-2025-12',
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

create table if not exists public.navy_tests (
  id uuid primary key, -- gerado no aparelho (offline-first)
  cycle_id uuid not null references public.navy_cycles on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('diagnostic','simulated','official')),
  taken_on date not null, -- data local de quem fez o teste
  pushups int,
  pushups_invalid int,
  pushup_seconds jsonb,
  plank_s int,
  run_s int,
  run_splits jsonb,
  run_surface text,
  rests_s jsonb,
  end_reasons jsonb,
  is_valid boolean not null default true, -- false = não recalibra o motor
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.navy_sessions (
  id uuid primary key, -- gerado no aparelho
  cycle_id uuid not null references public.navy_cycles on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  base_test_id uuid references public.navy_tests,
  week int not null,
  planned_on date not null,
  kind text not null check (kind in ('push_strong','push_technique','push_two_min','run_800','run_long','run_recovery')),
  prescribed jsonb not null,          -- cópia do que foi pedido (navy-core)
  done jsonb not null default '[]',   -- gravado round a round
  effort int check (effort between 1 and 10),
  pain jsonb,
  status text not null default 'planned' check (status in ('planned','in_progress','done','skipped')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists navy_tests_user_cycle on public.navy_tests (user_id, cycle_id, taken_on);
create index if not exists navy_sessions_user_cycle on public.navy_sessions (user_id, cycle_id, planned_on);

alter table public.navy_cycles enable row level security;
alter table public.navy_tests enable row level security;
alter table public.navy_sessions enable row level security;

-- Dono: tudo. Parceiro(a) do casal: só LEITURA dos testes (modo parceiro).
drop policy if exists navy_cycles_owner on public.navy_cycles;
create policy navy_cycles_owner on public.navy_cycles for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists navy_tests_owner on public.navy_tests;
create policy navy_tests_owner on public.navy_tests for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists navy_tests_partner_read on public.navy_tests;
create policy navy_tests_partner_read on public.navy_tests for select
  using (exists (select 1 from public.couple_pairs p
    where p.user_id = navy_tests.user_id and p.partner_id = auth.uid()));

drop policy if exists navy_sessions_owner on public.navy_sessions;
create policy navy_sessions_owner on public.navy_sessions for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists navy_sessions_partner_read on public.navy_sessions;
create policy navy_sessions_partner_read on public.navy_sessions for select
  using (exists (select 1 from public.couple_pairs p
    where p.user_id = navy_sessions.user_id and p.partner_id = auth.uid()));
