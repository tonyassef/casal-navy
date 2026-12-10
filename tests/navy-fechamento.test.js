// Fechamento PRT: peso A–F nunca substituído; PRT soma depois do treino.
// Mesmos vetores devem valer no espelho iOS (navy-core.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const NavyCore = require('../js/navy-core.js');

// Diagnóstico de exemplo: 8 flexões, prancha 0:55, corrida 17:40.
const BASE = { pushups: 8, plankSec: 55, runSec: 17 * 60 + 40 };

test('A semana 2: flexão forte 7×3 + trote (corrida acima de 16:45)', () => {
  const f = NavyCore.fechamentoFor('A', 2, BASE);
  assert.equal(f.title, 'Flexão forte');
  assert.equal(f.exercises[0].name, 'Flexão');
  assert.equal(f.exercises[0].sets, 7);
  assert.equal(f.exercises[0].targetLabel, '3 reps'); // round(8 × 0,40)
  assert.equal(f.exercises[0].restSec, 90);
  assert.equal(f.exercises[1].name, 'Trote leve');
});

test('A sem trote quando a corrida já está em 16:45 ou menos', () => {
  const f = NavyCore.fechamentoFor('A', 2, { pushups: 12, plankSec: 75, runSec: 1005 });
  assert.equal(f.exercises.length, 1);
  assert.equal(f.exercises[0].targetLabel, '5 reps'); // round(12 × 0,40)
});

test('A com menos de 6 flexões: mãos elevadas, 8 reps', () => {
  const f = NavyCore.fechamentoFor('A', 1, { pushups: 4, plankSec: 40, runSec: 1100 });
  assert.equal(f.exercises[0].name, 'Flexão com mãos elevadas');
  assert.equal(f.exercises[0].sets, 6);
  assert.equal(f.exercises[0].targetLabel, '8 reps');
});

test('B semana 2: 5 tiros de 400 m no ritmo do diagnóstico', () => {
  const f = NavyCore.fechamentoFor('B', 2, BASE);
  assert.equal(f.title, 'Tiros de 400 m');
  assert.equal(f.exercises[0].sets, 5);
  // round(1060 / 6,035 × 0,977) = 172s = 2:52
  assert.equal(f.exercises[0].targetLabel, '2:52 por tiro');
  assert.equal(f.exercises[0].restSec, 90);
});

test('C semana 2: prancha 6×25s + mobilidade', () => {
  const f = NavyCore.fechamentoFor('C', 2, BASE);
  assert.equal(f.exercises[0].sets, 6);
  assert.equal(f.exercises[0].targetLabel, '25s'); // round(55 × 0,45)
  assert.equal(f.exercises[0].restSec, 30);
  assert.equal(f.exercises[1].name, 'Mobilidade');
});

test('D semana 2: ensaio 2 rodadas de flexão 2 min + prancha longa', () => {
  const f = NavyCore.fechamentoFor('D', 2, BASE);
  assert.equal(f.title, 'Ensaio PRT');
  assert.equal(f.exercises[0].sets, 2);
  assert.equal(f.exercises[0].targetLabel, '6 reps em 2 min'); // round(8 × 0,70)
  assert.equal(f.exercises[1].targetLabel, '41s'); // round(55 × 0,75)
  assert.equal(f.exercises[0].restSec, 180);
});

test('E semana 4: corrida contínua 25 min, 10 firmes', () => {
  const f = NavyCore.fechamentoFor('E', 4, BASE);
  assert.equal(f.exercises[0].targetLabel, '25 min');
  assert.match(f.exercises[0].notes, /10 min firmes/);
});

test('F: leve, bike/caminhada + mobilidade, sem depender do diagnóstico', () => {
  const f = NavyCore.fechamentoFor('F', 3, BASE);
  assert.equal(f.title, 'Leve');
  assert.equal(f.exercises[0].targetLabel, '8 min');
  assert.equal(f.exercises[1].targetLabel, '4 min');
});

test('null (domingo): regenerativo', () => {
  const f = NavyCore.fechamentoFor(null, 2, BASE);
  assert.equal(f.letter, null);
  assert.equal(f.title, 'Regenerativo');
  assert.equal(f.exercises[0].name, 'Caminhada');
});

test('sem diagnóstico: alvo pendente, nenhum número inventado', () => {
  for (const L of ['A', 'B', 'C', 'D']) {
    const f = NavyCore.fechamentoFor(L, 2, null);
    for (const e of f.exercises) {
      if (e.name === 'Mobilidade') continue;
      assert.equal(e.targetLabel, 'alvo após o diagnóstico', L + ' ' + e.name);
    }
  }
  // E/F/regenerativo têm dose fixa de tempo mesmo sem diagnóstico.
  assert.equal(NavyCore.fechamentoFor('E', 2, null).exercises[0].targetLabel, '22 min');
});

test('semana 5 (polimento): doses caem e descanso do tiro sobe', () => {
  assert.equal(NavyCore.fechamentoFor('A', 5, BASE).exercises[0].sets, 3);
  const b = NavyCore.fechamentoFor('B', 5, BASE);
  assert.equal(b.exercises[0].sets, 3);
  assert.equal(b.exercises[0].restSec, 120);
  assert.equal(NavyCore.fechamentoFor('C', 5, BASE).exercises[0].sets, 3);
  assert.equal(NavyCore.fechamentoFor('D', 5, BASE).exercises[0].sets, 1);
  assert.equal(NavyCore.fechamentoFor('E', 5, BASE).exercises[0].targetLabel, '15 min');
});

test('semana fora de 1..5 é presa na borda; letra inválida vira regenerativo', () => {
  assert.equal(NavyCore.fechamentoFor('A', 9, BASE).week, 5);
  assert.equal(NavyCore.fechamentoFor('A', 0, BASE).week, 1);
  assert.equal(NavyCore.fechamentoFor('Z', 2, BASE).title, 'Regenerativo');
});
