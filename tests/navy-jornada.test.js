// Frente 3 (v98): jornada Navy Test — âncora no diagnóstico, fonte única
// do dia/semana, progresso só com treino feito, degrau seguinte, "o que
// falta" em você e ganho vs diagnóstico. Vetores dos 5 defeitos.
const test = require('node:test');
const assert = require('node:assert/strict');
const NavyCore = require('../js/navy-core.js');

test('defeito 4: o ciclo começa no dia do diagnóstico, não na segunda anterior', () => {
  // Ciclo criado quarta 09/12, diagnóstico quinta 10/12: quinta é o dia 0
  // (PRT), sexta descanso, sábado flexão técnica — nada de dia anterior
  // "não registrado" nem tiros marcados como feitos pelo diagnóstico.
  const anchor = NavyCore.cycleAnchorISO('2026-12-09', '2026-12-10');
  assert.equal(anchor, '2026-12-10');
  assert.deepEqual(
    ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'].map(d => {
      const c = NavyCore.cycleDayFor(anchor, d);
      return [c.dayIndex, c.week, c.kind];
    }),
    [[0, 1, 'prt'], [1, 1, 'rest'], [2, 1, 'push_technique'], [3, 1, 'run_800']],
  );
  // Sem diagnóstico ainda: âncora provisória é a criação (dia 0 = diagnóstico).
  assert.equal(NavyCore.cycleAnchorISO('2026-12-09', null), '2026-12-09');
  assert.equal(NavyCore.cycleAnchorISO('2026-12-09', 'lixo'), '2026-12-09');
  assert.equal(NavyCore.cycleDayFor('2026-12-10', '2026-12-09').phase, 'before');
  assert.equal(NavyCore.cycleDayFor('2026-12-10', '2027-01-14').phase, 'after');
  assert.equal(NavyCore.cycleDayFor('2026-12-10', '2027-01-13').kind, 'rest'); // dia 34
});

test('defeito 2: fonte única — painel, Meu ciclo e Hoje leem o mesmo dia', () => {
  // Ciclo criado no meio da semana (quarta): na segunda seguinte ainda é
  // semana 1 (dia 5, corrida longa), não semana 2 como a âncora-segunda dizia.
  const anchor = '2026-12-09'; // quarta
  const mon = NavyCore.cycleDayFor(anchor, '2026-12-14');
  assert.equal(mon.week, 1);
  assert.equal(mon.kind, 'long_run');
  // O plano do Meu ciclo montado da mesma âncora concorda dia a dia.
  const plan = NavyCore.buildCyclePlan({ pushups: 14, plankSec: 75, runSec: 1010 }, anchor, ['A', 'B', 'C', 'D', 'E', 'F']);
  for (const d of plan.days) {
    const c = NavyCore.cycleDayFor(anchor, d.date);
    assert.equal(c.week, d.week, d.date);
    assert.equal(c.kind, d.kind, d.date);
    assert.equal(c.dayIndex, d.dayIndex, d.date);
  }
});

test('defeito 5: progresso só anda com treino feito, nunca com o calendário', () => {
  const anchor = '2026-12-10';
  const zero = NavyCore.trainingProgress(anchor, []);
  assert.equal(zero.done, 0);
  assert.equal(zero.pct, 0);
  assert.equal(zero.total, 26); // dias de treino das 5 semanas (9 descansos fora)
  // Duplicada no mesmo dia conta uma vez; descanso e fora do plano não inflam.
  const p = NavyCore.trainingProgress(anchor, [
    '2026-12-10', '2026-12-10', // diagnóstico (dia 0)
    '2026-12-11', // descanso: não conta
    '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', // resto da semana 1
    '2027-03-01', // fora do ciclo
  ]);
  assert.equal(p.done, 5);
  assert.equal(p.weeks[0].complete, true);
  assert.equal(p.weeks[1].complete, false);
  assert.equal(p.pct, Math.round(5 / 26 * 100));
  // Todos os dias de treino feitos = 100% (e só assim).
  const all = [];
  for (let i = 0; i < 35; i++) {
    const d = NavyCore.cycleDayFor(anchor, NavyCore.buildCyclePlan(null, anchor, []).days[i].date);
    if (d.kind !== 'rest') all.push(d.date);
  }
  const full = NavyCore.trainingProgress(anchor, all);
  assert.equal(full.pct, 100);
  assert.equal(full.complete, true);
  assert.ok(full.weeks.every(w => w.complete));
});

test('o que falta: falando "você", sem veredito em terceira pessoa', () => {
  assert.equal(
    NavyCore.missingGoalText({ pushups: 14, plankSec: 75, runSec: 1010 }),
    'Faltam 3 flexões, 11s de prancha e 80s na corrida pra sua meta de 60.');
  assert.equal(
    NavyCore.missingGoalText({ pushups: 16, plankSec: 86, runSec: 930 }),
    'Falta 1 flexão pra sua meta de 60.');
  assert.equal(
    NavyCore.missingGoalText({ pushups: 17, plankSec: 86, runSec: 930 }),
    'Você bateu a meta de 60 nas três provas ⚓');
  assert.equal(NavyCore.goalReached({ pushups: 17, plankSec: 86, runSec: 930 }), true);
  assert.equal(NavyCore.goalReached({ pushups: 17, plankSec: 86, runSec: 931 }), false);
});

test('degrau seguinte da tabela oficial', () => {
  assert.deepEqual(NavyCore.nextStep('pushups', 14), { pts: 55, target: 15, missing: 1 });
  assert.deepEqual(NavyCore.nextStep('plank', 75), { pts: 55, target: 77, missing: 2 });
  assert.deepEqual(NavyCore.nextStep('run', 1010), { pts: 45, target: 1005, missing: 5 });
  assert.deepEqual(NavyCore.nextStep('pushups', 17), { pts: 65, target: 24, missing: 7 });
  assert.equal(NavyCore.nextStep('pushups', 44), null); // topo da tabela
  assert.equal(NavyCore.nextStep('run', 600), null);
});

test('ganho vs diagnóstico e linhas de comparação da comemoração', () => {
  const diag = { pushups: 14, plankSec: 75, runSec: 1010 };
  const now = { pushups: 18, plankSec: 90, runSec: 925 };
  assert.deepEqual(NavyCore.gainVsDiagnostic(now, diag),
    { pushups: 4, plankSec: 15, runSec: 85 });
  assert.deepEqual(NavyCore.comparisonLines(now, diag), [
    '18 flexões — no diagnóstico eram 14',
    'prancha 1:30 — no diagnóstico era 1:15',
    'corrida 15:25 — no diagnóstico era 16:50',
  ]);
  assert.equal(NavyCore.gainVsDiagnostic(now, null), null);
});
