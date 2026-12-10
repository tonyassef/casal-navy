// Cartão Fechamento PRT (aba Hoje): classificação, estado das séries,
// ação do botão dourado, preenchimento da Finalização e trava anti-perda.
const test = require('node:test');
const assert = require('node:assert/strict');
const NavyCore = require('../js/navy-core.js');
const FC = require('../js/fechamento-core.js');

const BASE = { pushups: 8, plankSec: 55, runSec: 17 * 60 + 40 };
const DATE = '2026-12-10';

test('classificação: tiros/flexão/prancha = séries; corrida/bike/mobilidade = fases', () => {
  assert.equal(FC.kindOf(NavyCore.fechamentoFor('B', 2, BASE).exercises[0]), 'tiros');
  assert.equal(FC.kindOf(NavyCore.fechamentoFor('A', 2, BASE).exercises[0]), 'flexao');
  assert.equal(FC.kindOf(NavyCore.fechamentoFor('C', 2, BASE).exercises[0]), 'prancha');
  assert.equal(FC.kindOf(NavyCore.fechamentoFor('E', 2, BASE).exercises[0]), 'continuo');
  assert.equal(FC.kindOf(NavyCore.fechamentoFor('F', 2, BASE).exercises[0]), 'continuo');
  assert.equal(FC.kindOf(NavyCore.fechamentoFor('C', 2, BASE).exercises[1]), 'tempo');
});

test('linha de apoio e fases da corrida contínua (leve + firme)', () => {
  const a = NavyCore.fechamentoFor('A', 2, BASE).exercises[0];
  assert.equal(FC.supportLine(a), '7 séries · descanso 1:30');
  const e4 = NavyCore.fechamentoFor('E', 4, BASE).exercises[0]; // 25 min, 10 firmes
  assert.deepEqual(FC.phasesOf(e4), [{ label: 'leve', min: 15 }, { label: 'firme', min: 10 }]);
  assert.equal(FC.supportLine(e4), '25 min · 15 leve + 10 firme');
  const e2 = NavyCore.fechamentoFor('E', 2, BASE).exercises[0]; // 22 min, 5 firmes
  assert.deepEqual(FC.phasesOf(e2), [{ label: 'leve', min: 17 }, { label: 'firme', min: 5 }]);
});

test('sem diagnóstico: pendente só onde falta número (A–D), nunca em E/F/domingo', () => {
  for (const L of ['A', 'B', 'C', 'D']) {
    assert.ok(NavyCore.fechamentoFor(L, 2, null).exercises.some(e => FC.isPending(e)), L);
  }
  for (const L of ['E', 'F', null]) {
    assert.ok(!NavyCore.fechamentoFor(L, 2, null).exercises.some(e => FC.isPending(e)), String(L));
  }
  // mobilidade do C tem dose fixa mesmo sem diagnóstico
  assert.equal(FC.isPending(NavyCore.fechamentoFor('C', 2, null).exercises[1]), false);
});

test('estado: normaliza só mesmo dia/letra/semana e preserva marcações', () => {
  const f = NavyCore.fechamentoFor('C', 2, BASE);
  const st = FC.newState(DATE, 'C', 2, f);
  st.ex[0].done[0] = true; st.ex[0].vals[0] = '25'; st.updatedAt = 123;
  const back = FC.normalizeState(JSON.parse(JSON.stringify(st)), DATE, 'C', 2, f);
  assert.equal(back.ex[0].done[0], true);
  assert.equal(back.ex[0].vals[0], '25');
  assert.equal(FC.normalizeState(st, '2026-12-11', 'C', 2, f), null);
  assert.equal(FC.normalizeState(st, DATE, 'A', 2, f), null);
  assert.equal(FC.normalizeState(st, DATE, 'C', 3, f), null);
  assert.equal(FC.normalizeState(null, DATE, 'C', 2, f), null);
});

test('ação do botão dourado segue o exercício da vez', () => {
  const f = NavyCore.fechamentoFor('C', 2, BASE); // prancha 6× + mobilidade
  const st = FC.newState(DATE, 'C', 2, f);
  assert.equal(FC.actionFor(f, st).label, 'Fazer série 1');
  st.ex[0].done.fill(true);
  assert.equal(FC.actionFor(f, st).label, 'Começar mobilidade');
  st.ex[1].startedAt = Date.now();
  assert.equal(FC.actionFor(f, st).label, 'Concluir mobilidade');
  st.ex[1].done[0] = true;
  assert.equal(FC.actionFor(f, st).type, 'done');
  assert.ok(FC.allDone(st));

  const fb = NavyCore.fechamentoFor('B', 2, BASE);
  const stb = FC.newState(DATE, 'B', 2, fb);
  assert.equal(FC.actionFor(fb, stb).label, 'Fazer tiro 1');
  const fe = NavyCore.fechamentoFor('E', 2, BASE);
  const ste = FC.newState(DATE, 'E', 2, fe);
  assert.equal(FC.actionFor(fe, ste).label, 'Começar corrida');
});

test('resumo do feito: alvo × fez, e sem alvo quando pendente', () => {
  const f = NavyCore.fechamentoFor('A', 2, BASE);
  const st = FC.newState(DATE, 'A', 2, f);
  st.ex[0].done = st.ex[0].done.map(() => true);
  st.ex[0].vals = ['3', '3', '2', '', '', '', ''];
  assert.equal(FC.doneSummary(f.exercises[0], st.ex[0]), 'alvo 3 reps · fez 3·3·2');
  const fp = NavyCore.fechamentoFor('A', 2, null);
  const stp = FC.newState(DATE, 'A', 2, fp);
  stp.ex[0].vals[0] = '5';
  assert.equal(FC.doneSummary(fp.exercises[0], stp.ex[0]), 'sem alvo · fez 5');
});

test('corrida concluída preenche o Cardio; prancha preenche o Abs', () => {
  const fe = NavyCore.fechamentoFor('E', 2, BASE); // 22 min
  const ste = FC.newState(DATE, 'E', 2, fe);
  assert.equal(FC.cardioFill(fe, ste), null); // ainda não fez
  ste.ex[0].done[0] = true;
  assert.deepEqual(FC.cardioFill(fe, ste), { machine: 'Esteira', minutes: 22 });
  ste.ex[0].vals[0] = '18'; // anotou o que fez de verdade
  assert.deepEqual(FC.cardioFill(fe, ste), { machine: 'Esteira', minutes: 18 });

  const fc = NavyCore.fechamentoFor('C', 2, BASE);
  const stc = FC.newState(DATE, 'C', 2, fc);
  assert.equal(FC.absFill(fc, stc), null);
  stc.ex[0].done[0] = stc.ex[0].done[1] = true;
  assert.deepEqual(FC.absFill(fc, stc), { exercise: 'Prancha', sets: 2 });
  assert.equal(FC.cardioFill(fc, stc), null); // mobilidade não vira cardio
});

test('tiros concluídos viram cardio estimado; sem diagnóstico não inventa minuto', () => {
  const fb = NavyCore.fechamentoFor('B', 2, BASE); // 5 × 2:52, descanso 90s
  const stb = FC.newState(DATE, 'B', 2, fb);
  stb.ex[0].done.fill(true);
  // ceil(5 × (172 + 90) / 60) = 22
  assert.deepEqual(FC.cardioFill(fb, stb), { machine: 'Esteira', minutes: 22 });
  const fp = NavyCore.fechamentoFor('B', 2, null);
  const stp = FC.newState(DATE, 'B', 2, fp);
  stp.ex[0].done.fill(true);
  assert.equal(FC.cardioFill(fp, stp), null);
});

test('bike/caminhada preenchem a máquina certa', () => {
  const ff = NavyCore.fechamentoFor('F', 2, BASE);
  const stf = FC.newState(DATE, 'F', 2, ff);
  stf.ex[0].done[0] = true; stf.ex[1].done[0] = true;
  assert.deepEqual(FC.cardioFill(ff, stf), { machine: 'Bike', minutes: 8 });
  const fd = NavyCore.fechamentoFor(null, 2, BASE);
  const std = FC.newState(DATE, null, 2, fd);
  std.ex[0].done[0] = true;
  assert.deepEqual(FC.cardioFill(fd, std), { machine: 'Caminhada', minutes: 10 });
});

test('mergeEntries: salvamento só com cardio/abs nunca apaga o peso do dia', () => {
  const prev = [
    { name: 'Supino', doneSets: 4 },
    { kind: 'cardio', name: 'Cardio', machine: 'Bike', minutes: 10 },
  ];
  const onlyCardio = [{ kind: 'cardio', name: 'Cardio', machine: 'Esteira', minutes: 22 }];
  assert.deepEqual(FC.mergeEntries(prev, onlyCardio), [
    { name: 'Supino', doneSets: 4 },
    { kind: 'cardio', name: 'Cardio', machine: 'Esteira', minutes: 22 },
  ]);
  // salvamento com peso manda inteiro (concluir normal)
  const withWeight = [{ name: 'Agachamento', doneSets: 3 }];
  assert.deepEqual(FC.mergeEntries(prev, withWeight), withWeight);
  assert.deepEqual(FC.mergeEntries([], onlyCardio), onlyCardio);
  assert.deepEqual(FC.mergeEntries(prev, []), prev);
});
