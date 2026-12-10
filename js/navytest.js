// navytest.js — Aba Navy Test (PRT) do Casal Navy — web app.
// Depende de: NavyCore (js/navy-core.js), NAVY_VIDEOS (js/navy-videos.js),
// SB/Store (sb.js/store.js) e helpers de app.js ($, $$, esc, toast, todayISO).
// Dados: local-first (localStorage) + sync best-effort no Supabase
// (navy_cycles / navy_tests / navy_sessions — ver supabase/navy_test.sql).
// Timers: SEMPRE Date.now() - início salvo (nunca contar ticks).
'use strict';

const NT = {
  view: 'dash',          // dash | ciclo | ciclo-dia | prt | session | evo | tec
  cycleDay: null,        // dataISO do dia aberto em Meu ciclo
  cycle: null, tests: [], sessions: [],
  active: null,          // runtime do PRT ou da sessão (persistido)
  loaded: false,
};

function ntUid() {
  return (crypto.randomUUID ? crypto.randomUUID() :
    'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    }));
}
function ntKey() { return 'navytest_v1_' + (Store.user ? Store.user.id : 'anon'); }
function ntSaveLocal() {
  try {
    localStorage.setItem(ntKey(), JSON.stringify({
      cycle: NT.cycle, tests: NT.tests, sessions: NT.sessions, active: NT.active,
    }));
  } catch (e) {}
}
function ntLoadLocal() {
  try {
    const raw = localStorage.getItem(ntKey());
    if (!raw) return;
    const d = JSON.parse(raw);
    NT.cycle = d.cycle || null; NT.tests = d.tests || [];
    NT.sessions = d.sessions || []; NT.active = d.active || null;
  } catch (e) {}
}
async function ntSyncUp(table, row) {
  if (!SB.ready || !SB.token || !Store.user) return;
  try { await SB.upsert(table, Object.assign({ user_id: Store.user.id }, row), 'id'); } catch (e) {}
}
async function ntLoadRemote() {
  if (!SB.ready || !SB.token || !Store.user) return;
  try {
    const [cy, te, se] = await Promise.all([
      SB.sel('navy_cycles', '?user_id=eq.' + Store.user.id + '&closed_at=is.null&order=created_at.desc&limit=1'),
      SB.sel('navy_tests', '?user_id=eq.' + Store.user.id + '&order=taken_on.desc&limit=50'),
      SB.sel('navy_sessions', '?user_id=eq.' + Store.user.id + '&order=planned_on.desc&limit=100'),
    ]);
    const byId = (arr) => { const m = {}; arr.forEach(r => { m[r.id] = r; }); return m; };
    const merge = (local, remote) => { const m = byId(local); remote.forEach(r => { m[r.id] = r; }); return Object.values(m); };
    if (cy && cy.length) NT.cycle = cy[0];
    if (te) NT.tests = merge(NT.tests, te).sort((a, b) => (a.taken_on < b.taken_on ? 1 : -1));
    if (se) NT.sessions = merge(NT.sessions, se);
    ntSaveLocal();
  } catch (e) { /* offline: fica com o local */ }
}

function ntBaseTest() {
  return NT.tests.find(t => t.is_valid !== false && t.pushups != null) || null;
}
function ntWeek() {
  if (!NT.cycle) return 1;
  const start = NT.cycle.created_at ? new Date(NT.cycle.created_at) : new Date();
  const days = Math.floor((Date.now() - start.getTime()) / 86400000);
  return Math.min(5, Math.max(1, Math.floor(days / 7) + 1));
}
function ntTodayKind() {
  const dow = (new Date().getDay() + 6) % 7; // Seg = 0
  return NavyCore.WEEK_LAYOUT[ntWeek()][dow];
}
function ntAsPrt(t) { return { pushups: t.pushups, plankSec: t.plank_s, runSec: t.run_s }; }

/* ================= DASHBOARD ================= */
function ntRing(pts, label, value, miss) {
  const p = pts == null ? 0 : pts;
  const color = pts == null ? '#e05260' : (pts >= 60 ? '#22c55e' : (pts >= 50 ? '#f2b632' : '#e05260'));
  return '<div class="nt-ev"><div class="nt-ring" style="background:conic-gradient(' + color + ' ' + (Math.min(360, p / 60 * 360)) + 'deg,#1f5c9e 0deg)">' +
    '<div class="nt-ring-in"><b>' + (pts == null ? '—' : pts) + '</b><small>PTS</small></div></div>' +
    '<div class="nt-evname">' + label + '</div><div class="nt-evval">' + value + '</div>' +
    (miss ? '<div class="nt-evmiss">' + miss + '</div>' : '') + '</div>';
}

/* Hero do ciclo (redesign 10/12/2026): contagem regressiva pra prova,
   progresso das 5 semanas, semanas em pílulas e marcos — emoção sem
   carregar. Só leitura dos dados que já existem (ciclo/testes/sessões). */
function ntHeroHtml() {
  if (!NT.cycle) return '';
  const week = ntWeek();
  const start = NT.cycle.created_at ? new Date(NT.cycle.created_at) : new Date();
  const elapsed = Math.max(0, Math.min(35, Math.floor((Date.now() - start.getTime()) / 86400000) + 1));
  const pct = Math.round(elapsed / 35 * 100);
  let ringNum, ringLbl, headline, sub;
  if (NT.cycle.test_date) {
    const days = Math.ceil((new Date(NT.cycle.test_date + 'T12:00:00') - new Date(todayISO() + 'T12:00:00')) / 86400000);
    ringNum = days < 0 ? '🏁' : days;
    ringLbl = days === 1 ? 'dia p/ prova' : 'dias p/ prova';
    headline = days < 0 ? 'Dia de prova chegou ⚓' : days === 0 ? 'É hoje! Boa prova ⚓' :
      'Faltam ' + days + (days === 1 ? ' dia' : ' dias') + ' pra prova ⚓';
    sub = 'Prova em ' + NT.cycle.test_date.split('-').reverse().join('/') + ' · Semana ' + week + ' de 5';
  } else {
    ringNum = week + '/5'; ringLbl = 'semana';
    headline = 'Semana ' + week + ' de 5 ⚓';
    sub = 'Curso de 5 semanas rumo ao PRT';
  }
  const ringPct = NT.cycle.test_date ? pct : Math.round(week / 5 * 100);
  const dots = [1,2,3,4,5].map(w =>
    '<span class="nt-week-dot' + (w < week ? ' done' : w === week ? ' now' : '') + '">SEM ' + w + '</span>').join('');
  const doneSessions = NT.sessions.filter(x => x && x.status === 'done').length;
  const base = ntBaseTest();
  const miles = [
    ['Diagnóstico feito', !!base],
    ['1º treino do curso', doneSessions >= 1],
    ['5 treinos', doneSessions >= 5],
    ['Metade do curso', week >= 3],
    ['Semana da prova', week >= 5],
  ].map(([label, hit]) => '<span class="nt-mile' + (hit ? ' hit' : '') + '">' + (hit ? '★ ' : '☆ ') + label + '</span>').join('');
  return '<div class="nt-hero"><div class="nt-hero-top">' +
    '<div class="nt-count-ring" style="background:conic-gradient(#f2b632 ' + (ringPct * 3.6) + 'deg,#1f5c9e 0deg)">' +
    '<div class="nt-count-in"><b>' + ringNum + '</b><small>' + ringLbl + '</small></div></div>' +
    '<div class="nt-hero-main"><h3>' + headline + '</h3><p>' + sub + '</p>' +
    '<p>' + doneSessions + (doneSessions === 1 ? ' treino concluído' : ' treinos concluídos') + ' no curso</p></div></div>' +
    '<div class="nt-week-dots">' + dots + '</div>' +
    '<div class="nt-progress"><div style="width:' + pct + '%"></div></div>' +
    '<p class="nt-muted" style="margin:0">Dia ' + elapsed + ' de 35 do curso · ' + pct + '% do caminho</p>' +
    '<div class="nt-miles">' + miles + '</div></div>';
}

function renderNavyDash() {
  const el = $('#navy-content');
  const head = '<img class="nt-header" src="img/navy-header.jpg" alt="Navy Test — Casal Navy">';
  if (!NT.cycle) {
    el.innerHTML = head + '<div class="nt-body"><div class="nt-card"><h3>Começar</h3>' +
      '<p class="nt-muted">A aba Navy Test monta um ciclo de 5 semanas pro PRT dela: diagnóstico, treino por % do máximo e simulados — flexão, prancha de antebraço e corrida de 1,5 milha (feminino 30–34, meta de 60 pontos em cada prova).</p>' +
      '<label class="nt-muted">Data da prova (se já tiver)</label>' +
      '<input type="date" id="nt-test-date" class="nt-input">' +
      '<button class="nt-btn gold" id="nt-create-cycle">Criar ciclo de 5 semanas</button>' +
      '<button class="nt-btn ghost" id="nt-go-ciclo">🗓️ Ver o curso — Meu ciclo</button></div></div>';
    $('#nt-create-cycle').addEventListener('click', async () => {
      const d = $('#nt-test-date').value || null;
      NT.cycle = { id: ntUid(), test_date: d, context: 'fleet', goal_points: 60, standards_version: NavyCore.STANDARDS_VERSION, created_at: new Date().toISOString(), closed_at: null };
      ntSaveLocal(); ntSyncUp('navy_cycles', NT.cycle);
      renderNavy();
      toast('Ciclo criado ⚓ Agora faça o diagnóstico PRT.');
    });
    $('#nt-go-ciclo').addEventListener('click', () => { NT.view = 'ciclo'; renderNavy(); });
    return;
  }
  const base = ntBaseTest();
  const week = ntWeek();
  let html = head + '<div class="nt-body">';
  html += ntHeroHtml();
  if (!base) {
    html += '<div class="nt-card"><h3>Diagnóstico PRT</h3>' +
      '<p class="nt-muted">Antes de montar o treino, ela faz o PRT completo uma vez: flexões em 2 min, prancha e 1,5 milha, na ordem oficial com os descansos cronometrados. É desse resultado que saem todas as cargas.</p>' +
      '<button class="nt-btn gold" id="nt-start-prt">Fazer o diagnóstico agora</button></div>';
  } else {
    const prt = ntAsPrt(base);
    const sc = NavyCore.scoreTest(prt);
    const miss = NavyCore.missingTo(prt, 60);
    html += '<div class="nt-status"><div class="nt-verdict ' + (sc.pass ? 'pass' : 'fail') + '">' +
      (sc.pass ? 'Hoje ela passaria ✅' : 'Hoje ela reprovaria') + '</div>' +
      '<p class="nt-muted">Média ' + (sc.average == null ? '—' : String(sc.average).replace('.', ',')) + ' · prova mais fraca: ' +
      ({ pushups: 'flexão', plank: 'prancha', run: 'corrida' })[sc.weakest] + '</p></div>';
    html += '<div class="nt-events">' +
      ntRing(sc.pushups, 'FLEXÃO', base.pushups + ' reps', miss.pushupsReps ? 'faltam ' + miss.pushupsReps + ' p/ 60' : 'meta 60 ✓') +
      ntRing(sc.plank, 'PRANCHA', NavyCore.fmtTime(base.plank_s), miss.plankSec ? 'faltam ' + miss.plankSec + 's p/ 60' : 'meta 60 ✓') +
      ntRing(sc.run, 'CORRIDA', NavyCore.fmtTime(base.run_s), miss.runSec ? 'faltam ' + miss.runSec + 's p/ 60' : 'meta 60 ✓') +
      '</div>';
    const kind = ntTodayKind();
    const presc = NavyCore.prescribeWeek(prt, week);
    const doneToday = NT.sessions.some(s2 => s2.planned_on === todayISO() && s2.status === 'done');
    html += '<div class="nt-card nt-today" style="margin-top:12px"><h3>⭐ Treino de hoje' + (doneToday ? ' ✓ feito' : '') + '</h3>' + ntTodaySummary(kind, presc) +
      (doneToday ? '<p class="nt-muted">Treino de hoje concluído e salvo ⚓</p>' : '') +
      (kind !== 'rest' && kind !== 'prt' ? '<button class="nt-btn gold" id="nt-start-session">' + (doneToday ? 'Treinar de novo' : 'Começar treino') + '</button>' : '') +
      (kind === 'prt' ? '<button class="nt-btn gold" id="nt-start-prt">Fazer o PRT simulado</button>' : '') +
      '</div>';
    html += '<button class="nt-btn" id="nt-start-prt2">PRT Simulado</button>';
  }
  html += '<button class="nt-btn gold" id="nt-go-ciclo">🗓️ Meu ciclo — curso de 5 semanas</button>';
  html += '<div class="nt-row"><button class="nt-btn ghost" id="nt-go-evo">📊 Evolução</button>' +
    '<button class="nt-btn ghost" id="nt-go-tec">🎬 Técnica e vídeos</button></div>';
  html += '</div>';
  el.innerHTML = html;
  const sp = $('#nt-start-prt'); if (sp) sp.addEventListener('click', () => ntStartPrt(base ? 'simulated' : 'diagnostic'));
  const sp2 = $('#nt-start-prt2'); if (sp2) sp2.addEventListener('click', () => ntStartPrt('simulated'));
  const ss = $('#nt-start-session'); if (ss) ss.addEventListener('click', ntStartTodaySession);
  $('#nt-go-ciclo').addEventListener('click', () => { NT.view = 'ciclo'; renderNavy(); });
  $('#nt-go-evo').addEventListener('click', () => { NT.view = 'evo'; renderNavy(); });
  $('#nt-go-tec').addEventListener('click', () => { NT.view = 'tec'; renderNavy(); });
}
function ntTodaySummary(kind, p) {
  const m = {
    prt: 'Dia de PRT simulado — as 3 provas na ordem oficial.',
    push_strong: 'Flexão forte ' + (p.pushElevated ? '(mãos elevadas — regressão)' : p.pushStrong.rounds + ' × ' + p.pushStrong.reps + ' a cada 90s') + ' + prancha ' + p.plank.rounds + ' × ' + p.plank.sec + 's.',
    push_technique: 'Flexão técnica ' + p.technique.rounds + ' × ' + p.technique.reps + ' (descida em 3s) + prancha ' + p.plank.rounds + ' × ' + p.plank.sec + 's.',
    push_two_min: 'Blocos de 2 min: 2 × ~' + p.twoMin.targetRepsPerBlock + ' reps descansando em cima + prancha ' + p.plank.rounds + ' × ' + p.plank.sec + 's.',
    run_800: 'Tiros de 800 m: ' + p.run800.count + ' × ' + NavyCore.fmtTime(p.run800.targetSec) + ' (descanso ' + Math.round(p.run800.restSec / 60) + ' min).',
    long_run: 'Corrida leve longa: ' + p.longRunMin + ' min em ritmo confortável.',
    recovery: 'Recovery leve: 15–20 min bem fácil.',
    light: 'Dia leve: ' + p.plank.rounds + ' rounds curtos de flexão e prancha, sem pressa.',
    rest: 'Descanso. 😴',
  };
  return '<p style="margin:0">' + (m[kind] || '') + '</p>';
}

/* ================= MEU CICLO (CURSO-02) =================
   Tela do curso preparatório: as 5 semanas do ciclo, dia a dia,
   mescladas com a academia. O teste (PRT) é o final do curso — aqui
   ela vê o caminho inteiro até lá.

   CONTRATO com o núcleo (CURSO-01): NavyCore.buildCyclePlan(entrada)
   devolve { weeks: [ { week, days: [ { dateISO, type, title,
   gymPlan, gymReplaced, exercises: [ { name, sets, target, restSec,
   videoKey } ] } ] } ] } — 5 semanas × 7 dias (Seg→Dom).
   >>> ADAPTADOR MÍNIMO LOCAL (trocar na integração): enquanto
   buildCyclePlan não existe no núcleo, ntCyclePlan() monta a mesma
   forma a partir de WEEK_LAYOUT + prescribeWeek, com a mescla da
   academia por substituição (dia Navy forte troca o plano do dia;
   a fila A–F só anda nos dias em que a academia fica). Quando o
   CURSO-01 pousar, apagar ntCyclePlanFallback e conferir a forma
   em ntNormalizeCyclePlan (que já aceita variantes de campo). */
const NT_KIND_TITLE = {
  prt: 'PRT — as 3 provas',
  push_strong: 'Flexão forte + prancha',
  push_technique: 'Flexão técnica + prancha',
  push_two_min: 'Blocos de 2 min + prancha',
  run_800: 'Tiros de 800 m',
  long_run: 'Corrida leve longa',
  recovery: 'Recovery leve',
  light: 'Dia leve',
  rest: 'Descanso',
};
const NT_WEEKDAY = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
function ntKindTitle(kind) { return NT_KIND_TITLE[kind] || kind || 'Treino Navy'; }
function ntCycleMonday() {
  const base = NT.cycle && NT.cycle.created_at ? new Date(NT.cycle.created_at) : new Date();
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // segunda da semana do ciclo
  return d;
}
function ntAddDaysISO(monday, n) {
  const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + n);
  return todayISO(d);
}
function ntGymLabels() {
  if (typeof S !== 'undefined' && S.plan && S.plan.days && S.plan.days.length) {
    return S.plan.days.map(d => dayLabel(d));
  }
  return ['Plano A', 'Plano B', 'Plano C', 'Plano D', 'Plano E', 'Plano F'];
}
function ntFallbackExercises(kind, p, hasBase) {
  const diag = 'meta sai do diagnóstico';
  const push = (sets, target, restSec, name, videoKey) =>
    ({ name: name || 'Flexão PRT', sets, target, restSec, videoKey: videoKey || 'Flexão PRT — forma válida' });
  const plank = (sets, target) =>
    ({ name: 'Prancha de antebraço', sets, target, restSec: 30, videoKey: 'Prancha de antebraço — forma válida' });
  switch (kind) {
    case 'prt': return [
      push(1, 'máximo em 2 min (meta 60 pts = 17 reps)', 300),
      plank(1, 'tempo máximo (meta 60 pts = 1:26)'),
      { name: 'Corrida 1,5 milha', sets: 1, target: 'meta 60 pts = 15:30', restSec: 600, videoKey: 'Corrida — ritmo e intervalados' },
    ];
    case 'push_strong': return hasBase ? [
      push(p.pushElevated ? 6 : p.pushStrong.rounds,
        p.pushElevated ? '10 reps (mãos elevadas)' : p.pushStrong.reps + ' reps', 90,
        p.pushElevated ? 'Flexão com mãos elevadas' : 'Flexão PRT',
        p.pushElevated ? 'Flexão com mãos elevadas' : 'Flexão PRT — forma válida'),
      plank(p.plank.rounds, p.plank.sec + 's'),
    ] : [push('—', diag, 90), plank('—', diag)];
    case 'push_technique': return hasBase ? [
      push(p.technique.rounds, p.technique.reps + ' reps (descida em 3s)', 90,
        'Flexão — descida lenta', 'Flexão — descida lenta'),
      plank(p.plank.rounds, p.plank.sec + 's'),
    ] : [push('—', diag, 90, 'Flexão — descida lenta', 'Flexão — descida lenta'), plank('—', diag)];
    case 'push_two_min': return hasBase ? [
      push(p.twoMin.blocks, '~' + p.twoMin.targetRepsPerBlock + ' reps em 2 min', 180),
      plank(p.plank.rounds, p.plank.sec + 's'),
    ] : [push(2, diag, 180), plank('—', diag)];
    case 'run_800': return [{
      name: 'Tiro de 800 m', sets: hasBase ? p.run800.count : '—',
      target: hasBase ? NavyCore.fmtTime(p.run800.targetSec) + ' por tiro' : diag,
      restSec: hasBase ? p.run800.restSec : 240, videoKey: 'Corrida — ritmo e intervalados',
    }];
    case 'long_run': return [{
      name: 'Corrida leve longa', sets: 1,
      target: hasBase && p.longRunMin ? p.longRunMin + ' min em ritmo confortável' : diag,
      restSec: null, videoKey: 'Corrida — ritmo e intervalados',
    }];
    case 'recovery': return [{
      name: 'Corrida/caminhada leve', sets: 1, target: '15–20 min bem fácil',
      restSec: null, videoKey: 'Corrida — ritmo e intervalados',
    }];
    case 'light': return hasBase ? [
      push(3, 'reps curtas, sem pressa', 90),
      plank(p.plank.rounds, p.plank.sec + 's'),
    ] : [push(3, diag, 90), plank(3, diag)];
    default: return [];
  }
}
function ntCyclePlanFallback() {
  const monday = ntCycleMonday();
  const base = ntBaseTest();
  const gym = ntGymLabels();
  let gymIdx = (typeof S !== 'undefined' && S.todayIdx) || 0;
  // Dia Navy forte substitui a academia; a fila A–F só anda quando ela fica.
  const replaces = { prt: 1, push_strong: 1, push_two_min: 1, run_800: 1, long_run: 1 };
  const weeks = [];
  for (let w = 1; w <= 5; w++) {
    const p = base ? NavyCore.prescribeWeek(ntAsPrt(base), w) : null;
    const days = NavyCore.WEEK_LAYOUT[w].map((kind, dow) => {
      const gymReplaced = !!replaces[kind];
      const gymPlan = gymReplaced ? null : gym[gymIdx++ % gym.length];
      return {
        dateISO: ntAddDaysISO(monday, (w - 1) * 7 + dow),
        type: kind, title: ntKindTitle(kind),
        gymPlan, gymReplaced,
        exercises: ntFallbackExercises(kind, p, !!base),
      };
    });
    weeks.push({ week: w, days });
  }
  return { weeks };
}
function ntNormalizeCyclePlan(plan) {
  const monday = ntCycleMonday();
  const rawWeeks = Array.isArray(plan) ? plan : (plan && plan.weeks) || [];
  return {
    weeks: rawWeeks.map((w, wi) => ({
      week: w.week || wi + 1,
      days: (w.days || w || []).map((d, di) => {
        const gym = d.gymPlan != null ? d.gymPlan : (d.gym != null ? d.gym : d.gymLabel);
        const gymPlan = gym == null ? null
          : (typeof gym === 'string' ? gym : (gym.label || gym.name || gym.day || null));
        return {
          dateISO: d.dateISO || d.date || d.planned_on || ntAddDaysISO(monday, wi * 7 + di),
          type: d.type || d.kind || 'rest',
          title: d.title || ntKindTitle(d.type || d.kind),
          gymPlan,
          gymReplaced: d.gymReplaced != null ? !!d.gymReplaced
            : (d.replaced != null ? !!d.replaced : gymPlan == null),
          exercises: (d.exercises || []).map(e => ({
            name: e.name || e.title || 'Exercício',
            sets: Array.isArray(e.sets) ? e.sets.length : (e.sets != null ? e.sets : (e.rounds != null ? e.rounds : '—')),
            target: e.targetLabel != null ? e.targetLabel : (e.target != null ? e.target
              : (e.reps != null ? e.reps + ' reps'
                : (e.sec != null ? e.sec + 's' : (e.targetText || '')))),
            restSec: e.restSec != null ? e.restSec : (e.rest != null ? e.rest : null),
            videoKey: e.videoKey || e.video || e.url || null,
          })),
        };
      }),
    })),
  };
}
function ntCyclePlan() {
  if (typeof NavyCore.buildCyclePlan === 'function') {
    const base = ntBaseTest();
    try {
      return ntNormalizeCyclePlan(NavyCore.buildCyclePlan(
        base ? ntAsPrt(base) : null, todayISO(ntCycleMonday()), ntGymLabels()));
    }
    catch (e) { /* forma inesperada: cai pro adaptador local */ }
  }
  return ntCyclePlanFallback();
}
function ntCycleCurrentWeek(plan) {
  const today = todayISO();
  for (const w of plan.weeks) if (w.days.some(d => d.dateISO === today)) return w.week;
  return today < plan.weeks[0].days[0].dateISO ? 1 : 5;
}
function ntCycleDayState(day) {
  const today = todayISO();
  const done = NT.sessions.some(s => s.planned_on === day.dateISO && s.status === 'done') ||
    NT.tests.some(t => t.taken_on === day.dateISO);
  if (done) return 'done';
  if (day.dateISO === today) return 'today';
  if (day.type === 'rest') return 'rest';
  return day.dateISO < today ? 'missed' : 'future';
}
const NT_STATE_LABEL = { done: '✓ feito', today: '● hoje', future: 'futuro', rest: 'descanso', missed: 'não registrado' };
function ntFmtDateBR(iso) { return iso.split('-').reverse().slice(0, 2).join('/'); }
function ntGymLine(day) {
  if (day.gymReplaced) return '🏋️ Academia: substituído pelo Navy';
  return '🏋️ Academia: ' + esc(day.gymPlan || '—');
}
function renderNavyCiclo() {
  const el = $('#navy-content');
  const head = '<img class="nt-header" src="img/navy-header.jpg" alt="Navy Test — Casal Navy">';
  const plan = ntCyclePlan();
  const currentWeek = ntCycleCurrentWeek(plan);
  const base = ntBaseTest();
  let html = head + '<div class="nt-body"><button class="nt-btn ghost" id="nt-back">← Voltar</button>' +
    '<h3 class="nt-cycle-title">🗓️ Meu ciclo — curso de 5 semanas</h3>' +
    '<p class="nt-muted">O PRT é a prova final do curso. Antes dele: treino Navy dia a dia, mesclado com a academia — dia Navy forte substitui o plano do dia, a fila A–F roda nos outros.</p>';
  html += ntHeroHtml();
  if (!base) {
    html += '<div class="nt-card"><h3>Falta o diagnóstico</h3>' +
      '<p class="nt-muted">A estrutura do ciclo já está montada aqui embaixo. As cargas de cada dia (reps, segundos, ritmo) saem do diagnóstico PRT — faz ele uma vez e o curso inteiro se preenche.</p>' +
      '<button class="nt-btn gold" id="nt-cycle-diag">Fazer o diagnóstico agora</button></div>';
  }
  html += plan.weeks.map(w => {
    const range = ntFmtDateBR(w.days[0].dateISO) + ' a ' + ntFmtDateBR(w.days[6].dateISO);
    const rows = w.days.map((day, dow) => {
      const state = ntCycleDayState(day);
      return '<button type="button" class="nt-cycle-day state-' + state + '" data-date="' + day.dateISO + '">' +
        '<span class="nt-cycle-date"><b>' + ntFmtDateBR(day.dateISO) + '</b><small>' + NT_WEEKDAY[dow] + '</small></span>' +
        '<span class="nt-cycle-main"><b>' + esc(day.title) + '</b><small>' + ntGymLine(day) + '</small></span>' +
        '<span class="nt-cycle-state">' + NT_STATE_LABEL[state] + '</span></button>';
    }).join('');
    return '<details class="nt-cycle-week' + (w.week === currentWeek ? ' current' : '') + '"' +
      (w.week === currentWeek ? ' open' : '') + '>' +
      '<summary>Semana ' + w.week + ' de 5 <small>' + range +
      (w.week === currentWeek ? ' · semana atual' : '') + '</small></summary>' + rows + '</details>';
  }).join('');
  html += '</div>';
  el.innerHTML = html;
  $('#nt-back').addEventListener('click', () => { NT.view = 'dash'; renderNavy(); });
  const diag = $('#nt-cycle-diag');
  if (diag) diag.addEventListener('click', () => {
    if (!NT.cycle) { NT.view = 'dash'; renderNavy(); return; }
    ntStartPrt('diagnostic');
  });
  $$('.nt-cycle-day').forEach(b => b.addEventListener('click', () => {
    NT.cycleDay = b.dataset.date; NT.view = 'ciclo-dia'; renderNavy();
  }));
}
function renderNavyCicloDia() {
  const el = $('#navy-content');
  const head = '<img class="nt-header" src="img/navy-header.jpg" alt="Navy Test — Casal Navy">';
  const plan = ntCyclePlan();
  let found = null;
  plan.weeks.forEach(w => w.days.forEach((d, dow) => {
    if (d.dateISO === NT.cycleDay) found = { day: d, week: w.week, dow };
  }));
  if (!found) { NT.view = 'ciclo'; renderNavy(); return; }
  const { day, week, dow } = found;
  const state = ntCycleDayState(day);
  const isToday = day.dateISO === todayISO();
  const base = ntBaseTest();
  const exRows = day.exercises.length ? day.exercises.map(e => {
    const video = e.videoKey && (NAVY_VIDEOS[e.videoKey] || (/^https?:/.test(e.videoKey) ? e.videoKey : null));
    return '<div class="nt-cycle-ex"><div class="nt-cycle-ex-main"><b>' + esc(e.name) + '</b>' +
      '<small>' + esc(e.sets) + ' × ' + esc(e.target) +
      (e.restSec ? ' · descanso ' + (e.restSec >= 60 ? Math.round(e.restSec / 60) + ' min' : e.restSec + 's') : '') +
      '</small></div>' +
      (video ? '<a class="nt-cycle-video" href="' + video + '" target="_blank" rel="noopener">▶ Vídeo</a>' : '') +
      '</div>';
  }).join('') : '<p class="nt-muted">Descanso de verdade: sem Navy, sem pressa. 😴</p>';
  let startBtn = '';
  if (isToday && day.type === 'prt') {
    startBtn = '<button class="nt-btn gold" id="nt-cycle-start">' +
      (base ? 'Começar o PRT simulado' : 'Começar o diagnóstico PRT') + '</button>';
  } else if (isToday && day.type !== 'rest') {
    startBtn = base
      ? '<button class="nt-btn gold" id="nt-cycle-start">Começar o treino de hoje</button>'
      : '<button class="nt-btn gold" id="nt-cycle-start">Fazer o diagnóstico primeiro</button>';
  }
  el.innerHTML = head + '<div class="nt-body"><button class="nt-btn ghost" id="nt-back">← Meu ciclo</button>' +
    '<div class="nt-card"><h3>Semana ' + week + ' · ' + NT_WEEKDAY[dow] + ' ' + ntFmtDateBR(day.dateISO) +
    ' — ' + esc(day.title) + '</h3>' +
    '<p class="nt-muted">' + ntGymLine(day) + ' · ' + NT_STATE_LABEL[state] + '</p>' +
    exRows + startBtn + '</div></div>';
  $('#nt-back').addEventListener('click', () => { NT.view = 'ciclo'; renderNavy(); });
  const start = $('#nt-cycle-start');
  if (start) start.addEventListener('click', () => {
    if (day.type === 'prt' || !base) ntStartPrt(base ? 'simulated' : 'diagnostic');
    else ntStartTodaySession();
  });
}

/* ================= EVOLUÇÃO ================= */
function renderNavyEvo() {
  const el = $('#navy-content');
  let html = '<div class="nt-body"><button class="nt-btn ghost" id="nt-back">← Voltar</button>';
  if (!NT.tests.length) {
    html += '<div class="nt-card"><p class="nt-muted">Nenhum teste ainda. O primeiro é o diagnóstico, na tela inicial da aba.</p></div>';
  } else {
    html += NT.tests.map(t => {
      const sc = NavyCore.scoreTest(ntAsPrt(t));
      const bar = (pts) => '<div class="nt-bar"><div style="width:' + (pts == null ? 0 : pts) + '%"></div></div>';
      return '<div class="nt-card"><h3>' + ({ diagnostic: 'Diagnóstico', simulated: 'PRT Simulado', official: 'PRT Oficial' })[t.kind] +
        ' · ' + t.taken_on.split('-').reverse().join('/') + '</h3>' +
        '<table class="nt-table"><tr><th>Prova</th><th>Marca</th><th>Pontos</th></tr>' +
        '<tr><td>Flexão</td><td>' + t.pushups + ' reps</td><td>' + (sc.pushups == null ? 'abaixo de 45' : sc.pushups) + '</td></tr>' +
        '<tr><td>Prancha</td><td>' + NavyCore.fmtTime(t.plank_s) + '</td><td>' + (sc.plank == null ? 'abaixo de 45' : sc.plank) + '</td></tr>' +
        '<tr><td>Corrida</td><td>' + NavyCore.fmtTime(t.run_s) + '</td><td>' + (sc.run == null ? 'abaixo de 45' : sc.run) + '</td></tr></table>' +
        '<p class="nt-muted" style="margin:8px 0 2px">Média: <b style="color:#fff">' + (sc.average == null ? '—' : String(sc.average).replace('.', ',')) + '</b> · ' +
        (sc.pass ? '<span style="color:#7ee2a8">PASSA</span>' : '<span style="color:#ff8f9a">REPROVA</span>') + ' (mínimo 45 em cada prova; meta 60)</p>' +
        bar(sc.average) + '</div>';
    }).join('');
  }
  html += '</div>';
  el.innerHTML = html;
  $('#nt-back').addEventListener('click', () => { NT.view = 'dash'; renderNavy(); });
}

/* ================= TÉCNICA / VÍDEOS ================= */
function renderNavyTec() {
  const el = $('#navy-content');
  const items = Object.keys(NAVY_VIDEOS).map(k =>
    '<div class="nt-video"><span class="nt-vname">' + esc(k) + '</span>' +
    '<a href="' + NAVY_VIDEOS[k] + '" target="_blank" rel="noopener">▶ Ver vídeo</a></div>').join('');
  el.innerHTML = '<div class="nt-body"><button class="nt-btn ghost" id="nt-back">← Voltar</button>' +
    '<div class="nt-card"><h3>Técnica das provas</h3>' + items +
    '<p class="nt-muted" style="margin-top:10px">Na prova: flexão só descansa EM CIMA, corpo reto — joelho no chão encerra o teste. Prancha: antebraços no chão, mãos NÃO entrelaçadas.</p></div></div>';
  $('#nt-back').addEventListener('click', () => { NT.view = 'dash'; renderNavy(); });
}

/* ================= ÁUDIO / VOZ ================= */
let ntAC = null;
function ntBeep(freq, ms) {
  try {
    ntAC = ntAC || new (window.AudioContext || window.webkitAudioContext)();
    const o = ntAC.createOscillator(), g = ntAC.createGain();
    o.frequency.value = freq || 880; g.gain.value = 0.12;
    o.connect(g); g.connect(ntAC.destination);
    o.start(); o.stop(ntAC.currentTime + (ms || 150) / 1000);
  } catch (e) {}
}
function ntSpeak(text) {
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'pt-BR'; u.rate = 1.05;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch (e) {}
}

/* ================= PÍLULA KORPUS DOS TIMERS (COD-05) =================
   Mesma anatomia da pílula de descanso (COD-03): rótulo em cima,
   ação / número grande / ação no meio, botão largo embaixo e trilho
   de progresso na borda inferior — nas cores marinho/dourado da Navy.
   Textos e estados: navy-design-spec.json. A matemática continua no
   NavyCore (Date.now() contra o instante salvo). */
function ntFmtClock(sec) {
  sec = Math.max(0, Math.round(sec));
  return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
}
function ntSideBtn(id, text, opts) {
  opts = opts || {};
  return '<button type="button" class="nt-pill-side' + (opts.cls ? ' ' + opts.cls : '') + '"' +
    (id ? ' id="' + id + '"' : '') + (opts.delta ? ' data-delta="' + opts.delta + '"' : '') +
    (opts.title ? ' title="' + esc(opts.title) + '"' : '') +
    (opts.disabled ? ' disabled' : '') + '>' + text + '</button>';
}
function ntSideTag(text, cls) {
  return '<span class="nt-pill-side nt-pill-tag' + (cls ? ' ' + cls : '') + '">' + text + '</span>';
}
function ntWideBtn(id, text, opts) {
  opts = opts || {};
  return '<button type="button" class="nt-pill-wide' + (opts.cls ? ' ' + opts.cls : '') + '"' +
    (id ? ' id="' + id + '"' : '') + (opts.disabled ? ' disabled' : '') + '>' + text + '</button>';
}
function ntStepBtns() {
  return {
    left: ntSideBtn(null, '−10', { cls: 'nt-pill-step', delta: -10, title: 'Tirar 10 segundos' }),
    right: ntSideBtn(null, '+10', { cls: 'nt-pill-step', delta: 10, title: 'Adicionar 10 segundos' }),
  };
}
function ntPill(o) {
  const frac = o.progress == null ? null : Math.min(1, Math.max(0, o.progress));
  return '<div class="nt-pill' + (o.locked ? ' locked' : '') + '" role="timer" aria-label="' + esc(o.label) + '">' +
    '<div class="nt-pill-caps">⏱ ' + esc(o.label) + '</div>' +
    (o.sub ? '<div class="nt-pill-sub">' + o.sub + '</div>' : '') +
    '<div class="nt-pill-row">' + (o.left || ntSideTag('')) +
    '<span class="nt-pill-num" id="nt-timer-num">' + o.time + '</span>' +
    (o.right || ntSideTag('')) + '</div>' +
    (o.wide || '') +
    (frac == null ? '' : '<div class="nt-pill-track"><div id="nt-pill-fg" style="width:' + (frac * 100) + '%"></div></div>') +
    '</div>';
}
function ntSetPillProgress(frac) {
  const fg = document.getElementById('nt-pill-fg');
  if (fg) fg.style.width = (Math.min(1, Math.max(0, frac)) * 100) + '%';
}

/* ================= PRT (diagnóstico / simulado) ================= */
function ntStartPrt(kind) {
  ntBeep(660, 80); // destrava o áudio no gesto
  NT.active = { mode: 'prt', kind, step: 'pushups', startTs: Date.now(), valid: 0, invalid: 0, repSecs: [], countActions: [], corrections: 0, restSkipped: false, lastMark: -1, laps: [] };
  NT.view = 'prt'; ntSaveLocal(); renderNavy();
}
function ntPrtSteps(activeStep) {
  const steps = [['pushups', 'Flexão'], ['rest5', 'Descanso'], ['plank', 'Prancha'], ['rest10', 'Descanso'], ['run', 'Corrida']];
  const found = steps.findIndex(s => s[0] === activeStep);
  const idx = found === -1 ? steps.length : found; // resultado: tudo feito
  return '<div class="nt-steps">' + steps.map((s, i) =>
    '<div class="nt-step' + (i === idx ? ' now' : (i < idx ? ' done' : ' locked')) + '">' +
    (i > idx ? '🔒 ' : '') + s[1] + '</div>').join('') + '</div>';
}
function renderNavyPrt() {
  const el = $('#navy-content');
  const a = NT.active;
  if (!a) { NT.view = 'dash'; renderNavy(); return; }
  let html = '<div class="nt-body">' + ntPrtSteps(a.step) +
    '<p class="nt-muted">' + (a.kind === 'diagnostic' ? 'Diagnóstico PRT' : 'PRT Simulado') + ' — ordem oficial, sem pausar o relógio.</p>';
  if (a.step === 'pushups') {
    const left120 = NavyCore.remainingSec(a.startTs, Date.now(), 120);
    const puMarks = [[11, 45], [13, 50], [17, 60]].map(m =>
      '<span class="nt-chip' + (a.valid >= m[0] ? ' done' : '') + '">' + m[0] + ' = ' + m[1] + ' pts</span>').join('');
    html += '<div class="nt-card"><h3>Prova 1 de 3 • Flexões</h3>' +
      ntPill({
        label: 'Flexões — 2 min', sub: 'Só as válidas contam',
        time: ntFmtClock(left120), progress: left120 / 120,
        left: ntSideBtn('nt-pu-bad', 'Não valeu (' + a.invalid + ')'),
        right: ntSideBtn('nt-pu-ok', '+1 válida', { cls: 'gold' }),
        wide: ntWideBtn('nt-pu-end', 'Encerrar prova', { cls: 'ghost' }),
      }) +
      '<div class="nt-count">Válidas: ' + a.valid + '</div>' +
      '<div class="nt-chips" style="justify-content:center">' + puMarks + '</div>' +
      '<p class="nt-muted" style="text-align:center">' +
      (a.valid >= 17 ? 'Meta atingida' : 'Faltam ' + (17 - a.valid) + ' reps para 60 pts') + '</p>' +
      '<button class="nt-btn ghost" id="nt-pu-undo"' + ((a.countActions || []).length ? '' : ' disabled') + '>Desfazer</button>' +
      '<p class="nt-muted">Descanso só em cima, corpo reto. Joelho no chão, mão fora do chão ou descida curta = não vale.</p></div>';
  } else if (a.step === 'rest5' || a.step === 'rest10') {
    const total = a.step === 'rest5' ? 300 : 600;
    const nextName = a.step === 'rest5' ? 'Prancha' : 'Corrida';
    const leftRest = NavyCore.remainingSec(a.startTs, Date.now(), total);
    html += '<div class="nt-card"><h3>Descanso oficial — ' + Math.round(total / 60) + ' min</h3>' +
      ntPill({
        label: 'Descanso ' + Math.round(total / 60) + ' min', sub: 'Descanso 5–15 min',
        time: ntFmtClock(leftRest), progress: leftRest / total, locked: leftRest > 0,
        left: ntSideTag('🔒'),
        right: ntSideTag(nextName),
        wide: ntWideBtn('nt-rest-go',
          leftRest > 0 ? '🔒 ' + nextName + ' libera em ' + NavyCore.fmtTime(leftRest)
                       : 'Começar ' + (a.step === 'rest5' ? 'a prancha' : 'a corrida') + ' agora',
          { cls: leftRest > 0 ? 'locked' : '' }),
      }) +
      '<p class="nt-muted">A próxima prova fica travada até o descanso cumprir — o descanso mínimo oficial é de 5 min.</p></div>';
  } else if (a.step === 'plank') {
    const marks = NavyCore.PLANK_VOICE_MARKS.map(m =>
      '<div class="nt-mark" data-mark="' + m.sec + '"><span>' + NavyCore.fmtTime(m.sec) + '</span><span>' + m.pts + ' pts</span></div>').join('');
    const corr = a.corrections || 0;
    const elapsedPlank = NavyCore.elapsedSec(a.startTs, Date.now());
    html += '<div class="nt-card"><h3>Prova 2 de 3 • Prancha</h3>' +
      ntPill({
        label: 'Prancha de antebraço', sub: 'Sustente a posição',
        time: ntFmtClock(elapsedPlank), progress: elapsedPlank / 86,
        left: ntSideTag('Correções<br>' + corr + '/3', corr >= 2 ? 'warn' : ''),
        right: ntSideTag('Meta<br>1:26 · 60 pts'),
        wide: ntWideBtn('nt-plank-correction', 'Registrar correção'),
      }) +
      '<div class="nt-corrections' + (corr >= 2 ? ' warn' : '') + '">Correções de postura: <b>' + corr + '/3</b>' +
      (corr === 2 ? '<br>Última correção. Na próxima a prova acaba.' : '') + '</div>' +
      '<div class="nt-marks">' + marks + '</div>' +
      '<button class="nt-btn ghost" id="nt-plank-stop">Encerrar prova</button>' +
      '<p class="nt-muted">A voz avisa cada marco — ela não olha a tela. Para quando o joelho tocar, o quadril sair da linha ou os antebraços saírem do chão.</p></div>';
  } else if (a.step === 'run') {
    const lapNow = Math.min(6, a.laps.length + 1);
    const elapsedRun = NavyCore.elapsedSec(a.startTs, Date.now());
    html += '<div class="nt-card"><h3>Prova 3 de 3 • Corrida</h3>' +
      ntPill({
        label: 'Corrida 1,5 milha', sub: 'Volta ' + lapNow + ' de 6',
        time: ntFmtClock(elapsedRun), progress: elapsedRun / 930,
        left: ntSideBtn('nt-run-undo', 'Desfazer volta', { disabled: a.laps.length === 0 }),
        right: ntSideBtn('nt-run-lap',
          a.laps.length >= 6 ? '6 voltas ✓' : 'Completei a ' + lapNow + 'ª volta',
          { disabled: a.laps.length >= 6 }),
        wide: ntWideBtn('nt-run-finish', 'Cheguei'),
      }) +
      '<p class="nt-muted" style="text-align:center">6 voltas de 400 m + 14 m</p>' +
      '<div class="nt-chips">' + a.laps.map((s, i) => '<span class="nt-chip done">Volta ' + (i + 1) + ' · ' + NavyCore.fmtTime(s) + '</span>').join('') + '</div>' +
      '<div class="nt-row"><input type="number" id="nt-run-min" class="nt-input" placeholder="min" min="0">' +
      '<input type="number" id="nt-run-sec" class="nt-input" placeholder="seg" min="0" max="59"></div>' +
      '<button class="nt-btn ghost" id="nt-run-manual">Usar tempo manual</button></div>';
  } else if (a.step === 'result') {
    const t = { pushups: a.valid, plank_s: a.plankSec, run_s: a.runSec };
    const sc = NavyCore.scoreTest(ntAsPrt(t));
    const miss = NavyCore.missingTo(ntAsPrt(t), 60);
    html += '<div class="nt-card"><div class="nt-status"><div class="nt-verdict ' + (sc.pass ? 'pass' : 'fail') + '">' +
      (sc.pass ? 'PASSA ✅' : 'REPROVA') + '</div><p class="nt-muted">Média ' + (sc.average == null ? '—' : String(sc.average).replace('.', ',')) + '</p></div>' +
      '<table class="nt-table"><tr><th>Prova</th><th>Marca</th><th>Pontos</th><th>Falta p/ 60</th></tr>' +
      '<tr><td>Flexão</td><td>' + t.pushups + ' reps</td><td>' + (sc.pushups == null ? '<45' : sc.pushups) + '</td><td>' + (miss.pushupsReps ? miss.pushupsReps + ' reps' : '✓') + '</td></tr>' +
      '<tr><td>Prancha</td><td>' + NavyCore.fmtTime(t.plank_s) + '</td><td>' + (sc.plank == null ? '<45' : sc.plank) + '</td><td>' + (miss.plankSec ? miss.plankSec + 's' : '✓') + '</td></tr>' +
      '<tr><td>Corrida</td><td>' + NavyCore.fmtTime(t.run_s) + '</td><td>' + (sc.run == null ? '<45' : sc.run) + '</td><td>' + (miss.runSec ? miss.runSec + 's (' + miss.runSecPerLap + 's/volta)' : '✓') + '</td></tr></table>' +
      (a.restSkipped ? '<p class="nt-muted">⚠️ Descanso pulado: salvo como treino, não recalibra o ciclo.</p>' : '') +
      '<button class="nt-btn gold" id="nt-prt-save">Salvar e montar o treino</button>' +
      '<button class="nt-btn ghost" id="nt-prt-discard">Descartar</button></div>';
  }
  html += '<button class="nt-btn ghost" id="nt-prt-cancel">Cancelar o teste</button></div>';
  el.innerHTML = html;
  const q = (id) => document.getElementById(id);
  if (q('nt-pu-ok')) q('nt-pu-ok').addEventListener('click', () => {
    a.valid++; a.repSecs.push(NavyCore.elapsedSec(a.startTs, Date.now()));
    (a.countActions = a.countActions || []).push('valid'); ntSaveLocal(); renderNavy();
  });
  if (q('nt-pu-bad')) q('nt-pu-bad').addEventListener('click', () => {
    a.invalid++; (a.countActions = a.countActions || []).push('invalid'); ntSaveLocal(); renderNavy();
  });
  if (q('nt-pu-undo')) q('nt-pu-undo').addEventListener('click', () => {
    const last = (a.countActions || []).pop();
    if (last === 'valid' && a.valid > 0) { a.valid--; a.repSecs.pop(); }
    if (last === 'invalid' && a.invalid > 0) a.invalid--;
    ntSaveLocal(); renderNavy();
  });
  if (q('nt-pu-end')) q('nt-pu-end').addEventListener('click', () => {
    a.step = 'rest5'; a.startTs = Date.now(); ntSaveLocal(); renderNavy();
  });
  if (q('nt-rest-go')) q('nt-rest-go').addEventListener('click', () => {
    const total = a.step === 'rest5' ? 300 : 600;
    const left = NavyCore.remainingSec(a.startTs, Date.now(), total);
    if (left > 0) { // travada pelo descanso: tocar não é mudo
      toast('Libera em ' + NavyCore.fmtTime(left) + '. O descanso mínimo oficial é de 5 min.');
      return;
    }
    a.step = a.step === 'rest5' ? 'plank' : 'run'; a.startTs = Date.now(); a.lastMark = -1;
    ntSaveLocal(); renderNavy();
  });
  const stopPlank = () => {
    a.plankSec = NavyCore.elapsedSec(a.startTs, Date.now());
    a.step = 'rest10'; a.startTs = Date.now(); ntSaveLocal(); renderNavy();
  };
  if (q('nt-plank-stop')) q('nt-plank-stop').addEventListener('click', stopPlank);
  if (q('nt-plank-correction')) q('nt-plank-correction').addEventListener('click', () => {
    a.corrections = (a.corrections || 0) + 1;
    if (a.corrections >= 3) { // 3ª correção: a prova acaba e esse tempo é o oficial
      ntBeep(1320, 300);
      toast('Terceira correção: a prova acaba no mesmo instante e esse tempo é o oficial.');
      stopPlank();
      return;
    }
    ntSaveLocal();
    if (a.corrections === 2) ntSpeak('Última correção. Na próxima a prova acaba.');
    renderNavy();
  });
  if (q('nt-run-lap')) q('nt-run-lap').addEventListener('click', () => {
    if (a.laps.length < 6) { a.laps.push(NavyCore.elapsedSec(a.startTs, Date.now())); ntSaveLocal(); renderNavy(); }
  });
  if (q('nt-run-undo')) q('nt-run-undo').addEventListener('click', () => {
    if (a.laps.length) { a.laps.pop(); ntSaveLocal(); renderNavy(); }
  });
  const finishRun = (sec) => { a.runSec = sec; a.step = 'result'; ntSaveLocal(); renderNavy(); };
  if (q('nt-run-finish')) q('nt-run-finish').addEventListener('click', () =>
    finishRun(Math.ceil((Date.now() - a.startTs) / 1000)));
  if (q('nt-run-manual')) q('nt-run-manual').addEventListener('click', () => {
    const m = parseInt(q('nt-run-min').value || '0', 10), s = parseInt(q('nt-run-sec').value || '0', 10);
    if (m > 0 || s > 0) finishRun(m * 60 + s);
  });
  if (q('nt-prt-save')) q('nt-prt-save').addEventListener('click', async () => {
    const row = {
      id: ntUid(), cycle_id: NT.cycle.id, kind: a.kind, taken_on: todayISO(),
      pushups: a.valid, pushups_invalid: a.invalid, pushup_seconds: a.repSecs,
      plank_s: a.plankSec, run_s: a.runSec, run_splits: a.laps,
      rests_s: null, end_reasons: null, is_valid: !a.restSkipped,
    };
    NT.tests.unshift(row); NT.active = null; NT.view = 'dash';
    ntSaveLocal(); ntSyncUp('navy_tests', row); renderNavy();
    // cartão de conquista nos Recados (só os números reais do teste)
    if (typeof postWinCard === 'function') {
      const sc = NavyCore.scoreTest({ pushups: row.pushups, plankSec: row.plank_s, runSec: row.run_s });
      const fmtRun = s => s ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') : null;
      const parts = [
        row.pushups != null ? row.pushups + ' flexões' : null,
        row.plank_s != null ? 'prancha ' + row.plank_s + 's' : null,
        fmtRun(row.run_s) ? 'corrida ' + fmtRun(row.run_s) : null,
        sc.average != null ? sc.average + ' pts' : null,
      ].filter(Boolean);
      postWinCard({
        key: 'navy-prt-' + row.id, d: row.taken_on,
        title: row.kind === 'diagnostic' ? 'PRT diagnóstico' : 'PRT simulado',
        label: 'Navy Test ⚓', extra: parts.join(' · ') || null,
      });
    }
    toast('Teste salvo ⚓ Treino montado a partir dele.');
  });
  if (q('nt-prt-discard')) q('nt-prt-discard').addEventListener('click', () => { NT.active = null; NT.view = 'dash'; ntSaveLocal(); renderNavy(); });
  if (q('nt-prt-cancel')) q('nt-prt-cancel').addEventListener('click', () => { NT.active = null; NT.view = 'dash'; ntSaveLocal(); renderNavy(); });
}

/* ================= SESSÃO DE TREINO (CURSO-03) =================
   O dia do curso é um TREINO DE VERDADE, igual ao da academia:
   lista de exercícios, séries marcáveis, editor por exercício
   (alvo/feito por série, ✓, anotações, vídeo da técnica, cronômetro
   da série), pílula de descanso flutuante do app (startRestTimer,
   pele marinho/dourado via .nt-rest) e cronômetro do treino.
   O que salva continua o mesmo navy_sessions de sempre:
   prescribed/done/effort/pain/status — sync intacto. Os timers
   oficiais do PRT (diagnóstico/simulado) não mudam. */

// ADAPTADOR CURSO-01: quando o núcleo expuser buildCyclePlan
// (dia -> exercícios com séries/alvos/descanso), ele manda; até lá
// (ou se vier vazio), o plano do dia nasce aqui do prescribeWeek.
function ntNormalizeWorkoutExercises(plan) {
  const list = Array.isArray(plan) ? plan : (plan && (plan.exercises || plan.items));
  if (!Array.isArray(list) || !list.length) return null;
  return list.map((ex, i) => {
    const unit = ex.unit || (ex.sec != null || ex.seconds != null ? 'sec' : 'reps');
    const target = ex.target != null ? ex.target
      : (unit === 'sec' ? (ex.sec != null ? ex.sec : ex.seconds) : ex.reps);
    const rawSets = Array.isArray(ex.sets) ? ex.sets
      : Array.from({ length: ex.sets || ex.rounds || 1 }, () => ({}));
    return {
      id: ex.id || ex.key || ('ex' + i), type: ex.type || ex.id || ('ex' + i),
      name: ex.name || ex.title || ('Exercício ' + (i + 1)),
      sub: ex.sub || ex.detail || '', unit,
      video: ex.video || ex.videoKey || null,
      timerSec: ex.timerSec || null,
      restSec: ex.restSec != null ? ex.restSec : (ex.rest != null ? ex.rest : 60),
      notes: '',
      sets: rawSets.map(st => ({
        target: (st && st.target != null) ? st.target : target,
        done: false, value: '',
      })),
    };
  }).filter(ex => ex.sets.length && ex.sets[0].target != null);
}
function ntLocalDayExercises(kind, p) {
  const mk = (o) => Object.assign({ notes: '' }, o, {
    sets: Array.from({ length: o.rounds }, () => ({ target: o.target, done: false, value: '' })),
  });
  const plank = () => mk({
    id: 'plank', type: 'plank', name: 'Prancha de antebraço',
    sub: 'Antebraços no chão, corpo reto — segure o alvo',
    unit: 'sec', video: 'Prancha de antebraço — forma válida',
    rounds: p.plank.rounds, target: p.plank.sec, restSec: p.plank.restSec || 30,
  });
  if (kind === 'push_strong' || kind === 'light') {
    const rounds = kind === 'light' ? 3 : (p.pushElevated ? 6 : p.pushStrong.rounds);
    return [mk({
      id: 'push', type: 'push',
      name: p.pushElevated ? 'Flexão com mãos elevadas' : 'Flexão',
      sub: p.pushElevated ? 'Regressão: mãos elevadas, corpo reto' : 'Só as válidas contam — descanso só em cima',
      unit: 'reps', video: p.pushElevated ? 'Flexão com mãos elevadas' : 'Flexão PRT — forma válida',
      rounds, target: p.pushElevated ? 10 : p.pushStrong.reps, restSec: 90,
    }), plank()];
  }
  if (kind === 'push_technique') {
    return [mk({
      id: 'push', type: 'push', name: 'Flexão técnica',
      sub: 'Descida lenta em 3s, forma perfeita',
      unit: 'reps', video: 'Flexão — descida lenta',
      rounds: p.technique.rounds, target: p.technique.reps, restSec: 90,
    }), plank()];
  }
  if (kind === 'push_two_min') {
    return [mk({
      id: 'twomin', type: 'twomin', name: 'Flexão — bloco de 2 min',
      sub: 'Some o alvo em séries de 2–4, descansando em cima',
      unit: 'reps', video: 'Flexão PRT — forma válida', timerSec: 120,
      rounds: p.twoMin.blocks || 2, target: p.twoMin.targetRepsPerBlock, restSec: 180,
    }), plank()];
  }
  if (kind === 'run_800') {
    return [mk({
      id: 'tiro', type: 'tiro', name: 'Tiro de 800 m',
      sub: 'Ritmo de prova — cronometre cada tiro',
      unit: 'sec', video: 'Corrida — ritmo e intervalados',
      rounds: p.run800.count, target: p.run800.targetSec, restSec: p.run800.restSec,
    })];
  }
  // long_run / recovery
  return [mk({
    id: 'longrun', type: 'longrun',
    name: kind === 'recovery' ? 'Recovery leve' : 'Corrida leve longa',
    sub: 'Dá para conversar? O ritmo está certo.',
    unit: 'sec', video: 'Corrida — ritmo e intervalados',
    rounds: 1, target: (kind === 'recovery' ? 18 : p.longRunMin) * 60, restSec: 0,
  })];
}
function ntDayExercises(kind, p, week) {
  return ntLocalDayExercises(kind, p);
}
function ntKindLabel(kind) {
  return {
    push_strong: 'Flexão forte + prancha', push_technique: 'Flexão técnica + prancha',
    push_two_min: 'Blocos de 2 min + prancha', run_800: 'Tiros de 800 m',
    long_run: 'Corrida leve longa', recovery: 'Recovery leve', light: 'Dia leve',
  }[kind] || 'Treino Navy';
}
function ntStartTodaySession() {
  const base = ntBaseTest(); if (!base) return;
  const week = ntWeek(), kind = ntTodayKind();
  const p = NavyCore.prescribeWeek(ntAsPrt(base), week);
  ntBeep(660, 80); // destrava o áudio no gesto
  NT.active = {
    mode: 'session', kind, week, startedAt: Date.now(),
    exercises: ntDayExercises(kind, p, week),
    timer: null, baseTestId: base.id, presc: p,
  };
  NT.view = 'session'; ntSaveLocal(); renderNavy();
}
// Sessão antiga (fases em pílula) persistida: vira lista de exercícios
// preservando o que já foi feito — ninguém perde o treino no meio.
function ntMigrateLegacySession(a) {
  if (a.exercises) return a;
  a.exercises = ntDayExercises(a.kind, a.presc, a.week);
  a.startedAt = a.startedAt || Date.now();
  const doneRecs = (a.done || []).filter(d => d.type !== 'rest');
  const byType = {};
  doneRecs.forEach(d => { (byType[d.type] = byType[d.type] || []).push(d); });
  a.exercises.forEach(ex => {
    const recs = byType[ex.type] || [];
    ex.sets.forEach((st, k) => {
      if (recs[k]) { st.done = true; st.value = recs[k].done; }
    });
  });
  delete a.phases; delete a.idx; delete a.phaseStartTs;
  delete a.phaseAdjustSec; delete a.running; delete a.twoCount;
  return a;
}
function ntSetLabel(ex, st) {
  return ex.unit === 'sec' ? NavyCore.fmtTime(st.target) : st.target + ' reps';
}
function ntExSummary(ex) {
  const n = ex.sets.length;
  const alvo = ex.unit === 'sec' ? NavyCore.fmtTime(ex.sets[0].target) : ex.sets[0].target + ' reps';
  return n + (n === 1 ? ' série' : ' séries') + ' × ' + alvo +
    (ex.restSec ? ' · descanso ' + ex.restSec + 's' : '');
}
function ntSessionProgress(a) {
  let total = 0, done = 0;
  a.exercises.forEach(ex => ex.sets.forEach(st => { total++; if (st.done) done++; }));
  return { total, done };
}
// Pílula de descanso do app normal, na pele marinho/dourado da Navy.
let ntRestWatch = null;
function ntStartRest(sec, label) {
  if (!sec || typeof startRestTimer !== 'function') return;
  startRestTimer(sec, label);
  const bar = document.getElementById('restbar');
  if (bar) bar.classList.add('nt-rest');
  if (ntRestWatch) clearInterval(ntRestWatch);
  ntRestWatch = setInterval(() => {
    if (typeof restTimer === 'undefined' || !restTimer) {
      const b = document.getElementById('restbar');
      if (b) b.classList.remove('nt-rest');
      clearInterval(ntRestWatch); ntRestWatch = null;
    }
  }, 500);
}
function ntStopRest() {
  if (typeof stopRestTimer === 'function') stopRestTimer();
  const bar = document.getElementById('restbar');
  if (bar) bar.classList.remove('nt-rest');
  if (ntRestWatch) { clearInterval(ntRestWatch); ntRestWatch = null; }
}
function ntToggleSet(exIdx, setIdx, fromEditor) {
  const a = NT.active, ex = a.exercises[exIdx], st = ex.sets[setIdx];
  st.done = !st.done;
  if (st.done && (st.value === '' || st.value == null)) st.value = st.target;
  ntSaveLocal();
  // série feita -> pílula de descanso, igual ao treino da academia
  // (menos na última série do treino: acabou, não descansa)
  const prog = ntSessionProgress(a);
  if (st.done && ex.restSec && prog.done < prog.total) {
    ntStartRest(ex.restSec, ex.name);
  }
  if (!fromEditor) renderNavy();
  return st.done;
}
function renderNavySession() {
  const el = $('#navy-content');
  const a = NT.active;
  if (!a || a.mode !== 'session') { NT.view = 'dash'; renderNavy(); return; }
  ntMigrateLegacySession(a);
  if (a.feedback) { renderNavyFeedback(el, a); return; }
  const prog = ntSessionProgress(a);
  const elapsed = NavyCore.elapsedSec(a.startedAt, Date.now());
  let html = '<div class="nt-body">' +
    '<div class="nt-card nt-workout-head"><div><h3 style="margin:0">' + esc(ntKindLabel(a.kind)) + '</h3>' +
    '<p class="nt-muted" style="margin:2px 0 0">Semana ' + a.week + ' de 5 · ' + prog.done + ' de ' + prog.total + ' séries</p></div>' +
    '<div class="nt-workout-clock">⏱ <span id="nt-workout-clock">' + ntFmtClock(elapsed) + '</span></div></div>' +
    '<div class="nt-bar"><div style="width:' + (prog.total ? Math.round(prog.done / prog.total * 100) : 0) + '%"></div></div>';
  html += a.exercises.map((ex, i) => {
    const doneN = ex.sets.filter(st => st.done).length;
    const allDone = doneN === ex.sets.length;
    return '<div class="nt-ex' + (allDone ? ' done' : '') + '" data-ex="' + i + '" role="button" tabindex="0">' +
      '<div class="nt-ex-num">' + (allDone ? '✓' : (i + 1)) + '</div>' +
      '<div class="nt-ex-info"><b>' + esc(ex.name) + '</b>' +
      '<small>' + esc(ntExSummary(ex)) + (ex.sub ? ' · ' + esc(ex.sub) : '') + '</small>' +
      '<div class="nt-setchips">' + ex.sets.map((st, k) =>
        '<button type="button" class="nt-setchip' + (st.done ? ' done' : '') + '" data-ex="' + i + '" data-set="' + k + '"' +
        ' title="Série ' + (k + 1) + ': alvo ' + esc(ntSetLabel(ex, st)) + '">' +
        (st.done ? '✓' : (k + 1)) + '</button>').join('') + '</div></div>' +
      '<div class="nt-ex-side"><span class="nt-ex-count">' + doneN + '/' + ex.sets.length + '</span>' +
      '<span class="nt-ex-chev">›</span></div></div>';
  }).join('');
  html += '<button class="nt-btn gold" id="nt-s-finish">Concluir treino ✓</button>' +
    '<button class="nt-btn ghost" id="nt-s-cancel">Cancelar a sessão</button></div>';
  el.innerHTML = html;
  const q = (id) => document.getElementById(id);
  $$('.nt-ex').forEach(card => {
    const open = () => ntOpenExercise(+card.dataset.ex);
    card.addEventListener('click', open);
    card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  });
  $$('.nt-setchip').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    ntToggleSet(+b.dataset.ex, +b.dataset.set, false);
  }));
  if (q('nt-s-finish')) q('nt-s-finish').addEventListener('click', () => {
    a.feedback = true; ntSaveLocal(); renderNavy();
  });
  if (q('nt-s-cancel')) q('nt-s-cancel').addEventListener('click', () => {
    ntStopRest(); NT.active = null; NT.view = 'dash'; ntSaveLocal(); renderNavy();
  });
}
function renderNavyFeedback(el, a) {
  const prog = ntSessionProgress(a);
  el.innerHTML = '<div class="nt-body"><div class="nt-card"><h3>Como foi?</h3>' +
    '<p class="nt-muted">' + prog.done + ' de ' + prog.total + ' séries · ' +
    ntFmtClock(NavyCore.elapsedSec(a.startedAt, Date.now())) + ' de treino</p>' +
    '<p class="nt-muted">Esforço (1–10)</p><div class="nt-chips" id="nt-effort">' +
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => '<button class="nt-chip" data-v="' + n + '">' + n + '</button>').join('') + '</div>' +
    '<p class="nt-muted">Dor (0–10)</p><div class="nt-chips" id="nt-pain">' +
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => '<button class="nt-chip" data-v="' + n + '">' + n + '</button>').join('') + '</div>' +
    '<button class="nt-btn gold" id="nt-s-save" disabled>Salvar sessão</button>' +
    '<button class="nt-btn ghost" id="nt-s-back">← Voltar pro treino</button></div></div>';
  const q = (id) => document.getElementById(id);
  let effort = null, pain = null;
  const wire = (id, set) => $$(id + ' .nt-chip').forEach(b => b.addEventListener('click', () => {
    $$(id + ' .nt-chip').forEach(x => x.classList.remove('done')); b.classList.add('done');
    set(+b.dataset.v); q('nt-s-save').disabled = (effort === null || pain === null);
  }));
  wire('#nt-effort', v => { effort = v; });
  wire('#nt-pain', v => { pain = v; });
  q('nt-s-save').addEventListener('click', () => { a.effort = effort; a.pain = pain; ntFinishSession(); });
  q('nt-s-back').addEventListener('click', () => { a.feedback = false; ntSaveLocal(); renderNavy(); });
}

/* Editor do exercício Navy — mesmo padrão do editor da academia
   (openExercise do app.js): modal, linhas de série com alvo/feito/✓,
   marcar todas, vídeo, pílula de descanso configurável, anotações,
   Salvar/Voltar persistindo igual (fundo do modal = Voltar). */
function ntOpenExercise(exIdx) {
  const a = NT.active, ex = a.exercises[exIdx];
  if (!ex) return;
  const videoUrl = ex.video && typeof NAVY_VIDEOS !== 'undefined' ? NAVY_VIDEOS[ex.video] : null;
  const unitLabel = ex.unit === 'sec' ? 'Feito (seg)' : 'Feito (reps)';
  const rowsHtml = ex.sets.map((st, k) =>
    '<div class="nt-setrow" data-k="' + k + '">' +
    '<span class="nt-setnum">' + (k + 1) + '</span>' +
    '<span class="nt-settarget">' + esc(ntSetLabel(ex, st)) + '</span>' +
    '<input class="nt-setval" inputmode="numeric" value="' + esc(st.value === '' || st.value == null ? '' : st.value) +
    '" placeholder="' + st.target + '" aria-label="Feito série ' + (k + 1) + '">' +
    '<button type="button" class="nt-setdone' + (st.done ? ' on' : '') + '" data-k="' + k + '" title="Marcar série concluída">✓</button>' +
    '</div>').join('');
  openModal(
    '<div class="nt-editor"><h3>' + esc(ex.name) + '</h3>' +
    '<div class="nt-muted">' + esc(ntExSummary(ex)) + (ex.sub ? ' · ' + esc(ex.sub) : '') + '</div>' +
    (videoUrl ? '<button class="nt-btn" id="nt-ed-video">▶️ Ver vídeo da técnica</button>' : '') +
    '<div class="nt-timerbox" id="nt-ed-timerbox"></div>' +
    '<div class="nt-settools"><button type="button" class="nt-btn small" id="nt-ed-markall">✓✓ Marcar todas as séries</button></div>' +
    '<div class="nt-settable"><div class="nt-setrow nt-sethead"><span>#</span><span>Alvo</span><span>' + unitLabel + '</span><span></span></div>' +
    rowsHtml + '</div>' +
    '<div class="nt-restkorpus"><div class="nt-pill-caps">⏱ Descanso (segundos)</div>' +
    '<div class="nt-pill-row">' +
    '<button type="button" class="nt-pill-side nt-pill-step" id="nt-ed-rest-minus" title="Tirar 10 segundos">−10</button>' +
    '<span class="nt-pill-num" id="nt-ed-rest-num">' + (ex.restSec || 60) + '</span>' +
    '<button type="button" class="nt-pill-side nt-pill-step" id="nt-ed-rest-plus" title="Adicionar 10 segundos">+10</button>' +
    '</div></div>' +
    '<button class="nt-btn" id="nt-ed-rest">⏱ Descanso</button>' +
    '<label class="nt-muted" for="nt-ed-notes">Anotações</label>' +
    '<textarea id="nt-ed-notes" class="nt-input" rows="2">' + esc(ex.notes || '') + '</textarea>' +
    '<button class="nt-btn gold" id="nt-ed-save">Salvar</button>' +
    '<button class="nt-btn ghost" id="nt-ed-close">Voltar</button></div>');
  const q = (id) => document.getElementById(id);
  const readFields = () => {
    $$('.nt-setrow[data-k]').forEach(row => {
      const st = ex.sets[+row.dataset.k];
      if (!st) return;
      const v = String(row.querySelector('.nt-setval').value).trim();
      st.value = v === '' ? '' : Math.max(0, parseInt(v, 10) || 0);
    });
    ex.notes = q('nt-ed-notes').value;
    ntSaveLocal();
  };
  const paintTimer = () => {
    const box = q('nt-ed-timerbox'); if (!box) return;
    const t = a.timer && a.timer.exIdx === exIdx ? a.timer : null;
    if (!t) {
      box.innerHTML = '<button type="button" class="nt-btn ghost" id="nt-ed-timer-start">⏱ Cronometrar série</button>';
      q('nt-ed-timer-start').addEventListener('click', () => {
        const setIdx = ex.sets.findIndex(st => !st.done);
        a.timer = {
          exIdx, setIdx: setIdx === -1 ? ex.sets.length - 1 : setIdx,
          startTs: Date.now(), reps: 0,
          totalSec: ex.timerSec || (ex.unit === 'sec' ? ex.sets[setIdx === -1 ? 0 : setIdx].target : null),
        };
        ntSaveLocal(); paintTimer();
      });
      return;
    }
    const elapsed = NavyCore.elapsedSec(t.startTs, Date.now());
    const shown = t.totalSec ? Math.max(0, t.totalSec - elapsed) : elapsed;
    box.innerHTML = ntPill({
      label: ex.name + ' · série ' + (t.setIdx + 1),
      sub: ex.timerSec ? 'Some reps até zerar' : (ex.unit === 'sec' ? 'Segure até zerar' : 'Cronômetro da série'),
      time: ntFmtClock(shown),
      progress: t.totalSec ? shown / t.totalSec : null,
      left: ex.timerSec
        ? ntSideBtn('nt-ed-rep', '+1 rep')
        : ntSideTag('Alvo<br>' + esc(ntSetLabel(ex, ex.sets[t.setIdx]))),
      right: ex.timerSec ? ntSideTag('<span id="nt-ed-reps">' + (t.reps || 0) + '</span> reps') : ntSideTag(''),
      wide: ntWideBtn('nt-ed-timer-stop', ex.timerSec ? 'Encerrar o bloco' : 'Terminei a série'),
    }).replace('id="nt-timer-num"', 'id="nt-ed-timer-num"');
    const repBtn = q('nt-ed-rep');
    if (repBtn) repBtn.addEventListener('click', () => {
      t.reps = (t.reps || 0) + 1; ntSaveLocal();
      const c = q('nt-ed-reps'); if (c) c.textContent = t.reps;
    });
    q('nt-ed-timer-stop').addEventListener('click', () => ntStopSetTimer(true));
  };
  paintTimer();
  if (q('nt-ed-video')) q('nt-ed-video').addEventListener('click', () => window.open(videoUrl, '_blank'));
  q('nt-ed-markall').addEventListener('click', () => {
    readFields();
    ex.sets.forEach(st => { st.done = true; if (st.value === '' || st.value == null) st.value = st.target; });
    ntSaveLocal(); ntOpenExercise(exIdx); // repinta o editor com tudo marcado
  });
  $$('.nt-setdone').forEach(b => b.addEventListener('click', () => {
    readFields();
    const done = ntToggleSet(exIdx, +b.dataset.k, true);
    b.classList.toggle('on', done);
    const input = b.closest('.nt-setrow').querySelector('.nt-setval');
    if (input && ex.sets[+b.dataset.k].value !== '') input.value = ex.sets[+b.dataset.k].value;
  }));
  $$('.nt-editor input, .nt-editor textarea').forEach(el =>
    el.addEventListener('input', readFields));
  const stepRest = d => {
    ex.restSec = Math.max(10, (ex.restSec || 60) + d);
    q('nt-ed-rest-num').textContent = ex.restSec;
    ntSaveLocal();
  };
  q('nt-ed-rest-minus').addEventListener('click', () => stepRest(-10));
  q('nt-ed-rest-plus').addEventListener('click', () => stepRest(10));
  q('nt-ed-rest').addEventListener('click', () => {
    readFields(); closeModal(); renderNavy();
    ntStartRest(ex.restSec || 60, ex.name);
    toast('Descansando… te aviso quando acabar ⏱');
  });
  const closeExercise = (saved) => {
    readFields(); closeModal(); renderNavy();
    if (saved) toast('Exercício salvo ✓');
  };
  q('nt-ed-save').addEventListener('click', () => closeExercise(true));
  q('nt-ed-close').addEventListener('click', () => closeExercise(false));
  modalBackdropClose = () => closeExercise(false);
}
// Para o cronômetro da série e grava o feito na linha (reps do bloco
// ou segundos segurados/cronometrados), marcando a série.
function ntStopSetTimer(manual) {
  const a = NT.active, t = a && a.timer;
  if (!t) return;
  const ex = a.exercises[t.exIdx], st = ex.sets[t.setIdx];
  const elapsed = NavyCore.elapsedSec(t.startTs, Date.now());
  st.value = ex.timerSec ? (t.reps || 0) : elapsed;
  st.done = true;
  a.timer = null;
  ntSaveLocal();
  ntBeep(1320, 250);
  const prog = ntSessionProgress(a);
  if (ex.restSec && prog.done < prog.total) ntStartRest(ex.restSec, ex.name);
  if (document.getElementById('nt-ed-timerbox')) ntOpenExercise(t.exIdx);
  else renderNavy();
}
function ntFinishSession() {
  const a = NT.active;
  ntMigrateLegacySession(a);
  const done = [];
  let failedRounds = 0;
  a.exercises.forEach(ex => {
    let noted = false;
    ex.sets.forEach((st, k) => {
      if (!st.done) return;
      const value = st.value === '' || st.value == null ? st.target : st.value;
      const failed = (ex.type === 'push' || ex.type === 'twomin' || ex.type === 'plank') && value < st.target;
      if (failed) failedRounds++;
      const rec = { type: ex.type, exercise: ex.name, set: k + 1, target: st.target, done: value };
      if (failed) rec.failed = true;
      if (ex.notes && !noted) { rec.notes = ex.notes; noted = true; }
      done.push(rec);
    });
    if (ex.notes && !noted) done.push({ type: ex.type, exercise: ex.name, done: 0, skipped: true, notes: ex.notes });
  });
  const durationSec = NavyCore.elapsedSec(a.startedAt, Date.now());
  done.push({ type: 'workout', durationSec });
  const adj = NavyCore.adjustSession({ failedRounds, effort: a.effort || 7, pain: a.pain || 0 }, 0);
  const kindMap = { push_strong: 'push_strong', push_technique: 'push_technique', push_two_min: 'push_two_min', run_800: 'run_800', long_run: 'run_long', recovery: 'run_recovery', light: 'push_strong' };
  const row = {
    id: ntUid(), cycle_id: NT.cycle.id, base_test_id: a.baseTestId, week: a.week,
    planned_on: todayISO(), kind: kindMap[a.kind] || 'push_strong',
    prescribed: a.presc, done, effort: a.effort || null,
    pain: a.pain != null ? { score: a.pain } : null, status: 'done',
  };
  NT.sessions.unshift(row); NT.active = null; NT.view = 'dash';
  ntStopRest();
  ntSaveLocal(); ntSyncUp('navy_sessions', row); renderNavy();
  // cartão de conquista nos Recados (duração real da sessão)
  if (typeof postWinCard === 'function') {
    postWinCard({
      key: 'navy-session-' + row.id, d: row.planned_on,
      title: 'Sessão Navy concluída', label: 'Semana ' + row.week + ' do ciclo ⚓',
      dur: durationSec >= 60 ? Math.round(durationSec / 60) : null,
    });
  }
  toast(adj.kind === 'suspend' ? 'Sessão salva. Dor alta: pare o movimento e avalie. ⚠️' :
    adj.kind === 'reduce_reps' ? 'Sessão salva ✓ Próxima: 1 rep a menos por round.' :
    'Sessão salva ✓');
}

/* ================= DISPATCH + TICK ================= */
let ntTickId = null;
function renderNavy() {
  if (!NT.loaded) {
    NT.loaded = true; ntLoadLocal();
    ntLoadRemote().then(() => { if (S.screen === 'navy') renderNavy(); });
  }
  if (NT.active && NT.active.mode === 'prt') renderNavyPrt();
  else if (NT.active && NT.active.mode === 'session') renderNavySession();
  else if (NT.view === 'ciclo') renderNavyCiclo();
  else if (NT.view === 'ciclo-dia') renderNavyCicloDia();
  else if (NT.view === 'evo') renderNavyEvo();
  else if (NT.view === 'tec') renderNavyTec();
  else renderNavyDash();
  const needsTick = NT.active && (NT.view === 'prt' || NT.view === 'session');
  if (needsTick && !ntTickId) ntTickId = setInterval(ntTick, 250);
  if (!needsTick && ntTickId) { clearInterval(ntTickId); ntTickId = null; }
}
function ntTick() {
  const a = NT.active; if (!a) return;
  const num = document.getElementById('nt-timer-num');
  if (!num && a.mode !== 'session') return;
  const now = Date.now();
  if (a.mode === 'prt') {
    if (a.step === 'pushups') {
      const r = NavyCore.remainingSec(a.startTs, now, 120);
      num.textContent = ntFmtClock(r); ntSetPillProgress(r / 120);
      if (r <= 10 && r > 0 && a.lastBeep !== r) { a.lastBeep = r; ntBeep(990, 90); }
      if (r <= 0) { ntBeep(1320, 300); a.step = 'rest5'; a.startTs = now; ntSaveLocal(); renderNavy(); }
    } else if (a.step === 'rest5' || a.step === 'rest10') {
      const total = a.step === 'rest5' ? 300 : 600;
      const r = NavyCore.remainingSec(a.startTs, now, total);
      num.textContent = ntFmtClock(r); ntSetPillProgress(r / total);
      const go = document.getElementById('nt-rest-go');
      if (go && r > 0) {
        go.textContent = '🔒 ' + (a.step === 'rest5' ? 'Prancha' : 'Corrida') + ' libera em ' + NavyCore.fmtTime(r);
      }
      if (r <= 0) {
        ntBeep(1320, 300); ntSpeak(a.step === 'rest5' ? 'Prancha' : 'Corrida');
        if (go) { go.classList.remove('locked'); go.click(); }
      }
    } else if (a.step === 'plank') {
      const e = NavyCore.elapsedSec(a.startTs, now);
      num.textContent = ntFmtClock(e); ntSetPillProgress(e / 86);
      NavyCore.PLANK_VOICE_MARKS.forEach((m, i) => {
        const markEl = document.querySelector('[data-mark="' + m.sec + '"]');
        if (markEl && e >= m.sec) markEl.classList.add('hit');
        if (e >= m.sec && a.lastMark < i) { a.lastMark = i; ntSpeak(m.pts + ' pontos'); ntBeep(1180, 120); }
      });
    } else if (a.step === 'run') {
      const e = NavyCore.elapsedSec(a.startTs, now);
      num.textContent = ntFmtClock(e); ntSetPillProgress(e / 930);
    }
  } else if (a.mode === 'session') {
    const clock = document.getElementById('nt-workout-clock');
    if (clock && a.startedAt) clock.textContent = ntFmtClock(NavyCore.elapsedSec(a.startedAt, now));
    const t = a.timer;
    if (t) {
      const elapsed = NavyCore.elapsedSec(t.startTs, now);
      const edNum = document.getElementById('nt-ed-timer-num');
      if (edNum) edNum.textContent = ntFmtClock(t.totalSec ? Math.max(0, t.totalSec - elapsed) : elapsed);
      if (t.totalSec && elapsed >= t.totalSec) ntStopSetTimer(false);
    }
  }
}
