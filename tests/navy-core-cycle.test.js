// CURSO-01: plano completo do curso Navy (mesmos vetores do teste iOS).
const test = require('node:test');
const assert = require('node:assert/strict');
const NavyCore = require('../js/navy-core.js');

const BASE = { pushups: 8, plankSec: 65, runSec: 17 * 60 + 10 }; // 8 / 1:05 / 17:10
const QUEUE = ['A', 'B', 'C', 'D', 'E', 'F'];

test('buildCyclePlan: 5 semanas × 7 dias a partir de uma segunda', () => {
  const plan = NavyCore.buildCyclePlan(BASE, '2026-12-14', QUEUE);
  assert.equal(plan.startDate, '2026-12-14');
  assert.equal(plan.endDate, '2027-01-17');
  assert.equal(plan.weeks.length, 5);
  assert.equal(plan.days.length, 35);
  assert.deepEqual(plan.summary, {
    totalDays: 35, gymDays: 12, replacedDays: 14, restDays: 9, prtDays: 3,
  });
  assert.equal(plan.days[0].kind, 'prt');
  assert.equal(plan.days[0].title, 'Diagnóstico PRT');
  assert.equal(plan.days[0].weekday, 0);
});

test('buildCyclePlan: mescla não elimina plano da fila', () => {
  const plan = NavyCore.buildCyclePlan(BASE, '2026-12-14', QUEUE);
  // Dia forte substitui sem consumir: a fila só anda nos dias de academia,
  // então A–F aparecem todos, em ordem, duas vezes no ciclo.
  assert.deepEqual(
    plan.days.filter(d => d.gymPlan !== null).map(d => d.gymPlan),
    ['A', 'B', 'C', 'D', 'E', 'F', 'A', 'B', 'C', 'D', 'E', 'F'],
  );
  assert.equal(plan.nextGymPlan, 'A');
  for (const d of plan.days) {
    if (['prt', 'push_strong', 'push_two_min', 'run_800'].includes(d.kind)) {
      assert.equal(d.gymPlan, null, d.date);
      assert.equal(d.gymReplaced, true, d.date);
    }
    if (d.kind === 'rest') {
      assert.equal(d.gymPlan, null, d.date);
      assert.equal(d.gymReplaced, false, d.date);
      assert.deepEqual(d.exercises, []);
    }
  }
});

test('buildCyclePlan: exercícios com séries/alvos/descansos do prescribeWeek', () => {
  const plan = NavyCore.buildCyclePlan(BASE, '2026-12-14', QUEUE);
  const strong = plan.days.find(d => d.kind === 'push_strong');
  assert.equal(strong.exercises[0].targetLabel, '8 × 2 reps');
  assert.equal(strong.exercises[0].sets.length, 8);
  assert.equal(strong.exercises[0].sets[0].targetReps, 2);
  assert.equal(strong.exercises[0].restSec, 90);
  assert.equal(strong.exercises[1].type, 'plank');
  assert.equal(strong.exercises[1].targetLabel, '6 × 25s');
  const run = plan.days.find(d => d.kind === 'run_800');
  assert.equal(run.exercises[0].sets.length, 2);
  assert.equal(run.exercises[0].sets[0].distanceM, 800);
  assert.equal(run.exercises[0].sets[0].targetSec, 341);
  assert.equal(run.exercises[0].restSec, 240);
});

test('buildCyclePlan: semana 5 é a reta final com PRT', () => {
  const plan = NavyCore.buildCyclePlan(BASE, '2026-12-14', QUEUE);
  const w5 = plan.weeks[4];
  assert.equal(w5.title, 'Semana 5 — Reta final');
  assert.deepEqual(w5.days.map(d => d.kind),
    ['light', 'run_800', 'push_technique', 'rest', 'rest', 'prt', 'rest']);
  const prt = w5.days[5];
  assert.equal(prt.title, 'PRT simulado — reta final');
  assert.deepEqual(prt.exercises.map(e => e.type), ['prt_pushups', 'prt_plank', 'prt_run']);
  assert.equal(prt.exercises[0].restSec, 300);
  assert.equal(prt.exercises[1].restSec, 600);
  assert.equal(prt.exercises[2].sets[0].distanceM, 2414);
});

test('buildCyclePlan: sem diagnóstico devolve estrutura com placeholders', () => {
  const plan = NavyCore.buildCyclePlan(null, '2026-12-14', QUEUE);
  assert.equal(plan.hasBaseTest, false);
  assert.equal(plan.needsDiagnostic, true);
  assert.equal(plan.days.length, 35);
  assert.equal(plan.weeks[0].prescription, null);
  const strong = plan.days.find(d => d.kind === 'push_strong');
  assert.equal(strong.hasTargets, false);
  assert.equal(strong.exercises[0].placeholder, true);
  assert.equal(strong.exercises[0].targetLabel, 'Alvo após o diagnóstico');
  const run = plan.days.find(d => d.kind === 'run_800');
  assert.equal(run.exercises[0].sets[0].targetSec, null);
  assert.equal(run.exercises[0].sets[0].distanceM, 800);
  // A mescla com a academia funciona mesmo sem diagnóstico.
  assert.deepEqual(
    plan.days.filter(d => d.gymPlan !== null).map(d => d.gymPlan),
    ['A', 'B', 'C', 'D', 'E', 'F', 'A', 'B', 'C', 'D', 'E', 'F'],
  );
});
