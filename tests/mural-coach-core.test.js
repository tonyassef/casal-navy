// Mural + Chief Coach (v108): lógica pura dos cores novos.
const assert = require('node:assert/strict');
const test = require('node:test');
const M = require('../js/mural-core.js');
const C = require('../js/coach-core.js');
const RC = require('../js/recados-core.js');

const post = (id, daysAgo, extra) => Object.assign({
  id, author_id: 'tony', author_name: 'Tony', text: 'post ' + id,
  media_path: '', kind: 'postit', reactions: {},
  created_at: new Date(Date.now() - daysAgo * 864e5).toISOString(),
}, extra || {});

test('mural: 120 letras no máximo, vazio só com foto', () => {
  assert.equal(M.validatePost('x'.repeat(120), false).ok, true);
  assert.equal(M.validatePost('x'.repeat(121), false).ok, false);
  assert.equal(M.validatePost('', false).ok, false);
  assert.equal(M.validatePost('', true).ok, true);
  assert.match(M.validatePost('x'.repeat(121), false).error, /120/);
});

test('mural: colar texto do chat corta em 120 sem estourar', () => {
  const t = M.toPostItText('palavra '.repeat(40));
  assert.ok(t.length <= 120, t.length);
  assert.match(t, /…$/);
  assert.equal(M.toPostItText('curto 💌'), 'curto 💌');
});

test('mural: 12 visíveis, resto no Arquivo, nada expira', () => {
  const posts = Array.from({ length: 15 }, (_, i) => post('p' + i, i));
  const { visible, archive } = M.split(posts, []);
  assert.equal(visible.length, 12);
  assert.equal(archive.length, 3);
  assert.equal(visible[0].id, 'p0', 'mais novo primeiro');
  assert.equal(archive[2].id, 'p14', 'mais antigo no fim do Arquivo');
});

test('mural: esconder é só pra si', () => {
  const posts = [post('a', 0), post('b', 1)];
  assert.deepEqual(M.visibleFor(posts, ['a']).map(p => p.id), ['b']);
  assert.deepEqual(M.visibleFor(posts, []).map(p => p.id), ['a', 'b']);
});

test('mural: reação um emoji por pessoa, toque de novo remove', () => {
  let r = M.toggleReaction({}, 'tony', '❤️');
  assert.deepEqual(r, { tony: '❤️' });
  r = M.toggleReaction(r, 'eliza', '🔥');
  assert.deepEqual(r, { tony: '❤️', eliza: '🔥' });
  r = M.toggleReaction(r, 'tony', '👏');
  assert.deepEqual(r, { tony: '👏', eliza: '🔥' }, 'troca o próprio');
  r = M.toggleReaction(r, 'tony', '👏');
  assert.deepEqual(r, { eliza: '🔥' }, 'mesmo emoji remove');
});

test('mural: post-it do dia é determinístico e respeita escondidos', () => {
  const posts = Array.from({ length: 6 }, (_, i) => post('p' + i, i));
  const a = M.dailyPick(posts, '2026-12-10', []);
  const b = M.dailyPick(posts, '2026-12-10', []);
  assert.equal(a.id, b.id, 'mesmo dia, mesmo post-it nos dois aparelhos');
  const hidden = M.dailyPick(posts, '2026-12-10', [a.id]);
  assert.notEqual(hidden.id, a.id);
  assert.equal(M.dailyPick([], '2026-12-10', []), null);
});

test('conquista: linha discreta do Chat aponta pro Mural', () => {
  const msg = RC.encodeWinLine({ key: 'gym-2026-12-10', title: 'Treino concluído', label: 'Plano C' });
  const p = RC.parseNote({ message: msg });
  assert.equal(p.kind, 'winline');
  assert.match(p.text, /foi pro Mural/);
  assert.equal(p.meta.key, 'gym-2026-12-10');
});

test('coach: nome num lugar só', () => {
  assert.equal(C.COACH_NAME, 'Chief Coach');
});

const FECH = [
  { name: 'Flexão', sets: 7, targetLabel: '3 reps', restSec: 90, notes: '' },
  { name: 'Trote leve', sets: 1, targetLabel: '10 min', restSec: 0, notes: '' },
];

test('coach: ação válida só reduz fechamento de hoje', () => {
  const a = C.validateAction(
    { type: 'fechamento_adjust', mode: 'reduce_sets', exercise: 'Flexão', sets: 4 }, FECH);
  assert.equal(a.sets, 4);
  const out = C.applyAction(FECH, a);
  assert.equal(out[0].sets, 4);
  assert.equal(FECH[0].sets, 7, 'prescrição original intocada');
  const m = C.validateAction(
    { type: 'fechamento_adjust', mode: 'reduce_minutes', exercise: 'Trote leve', minutes: 6 }, FECH);
  assert.equal(C.applyAction(FECH, m)[1].targetLabel, '6 min');
});

test('coach: nunca aumenta, nunca mexe fora do fechamento', () => {
  assert.equal(C.validateAction(
    { type: 'fechamento_adjust', mode: 'reduce_sets', exercise: 'Flexão', sets: 9 }, FECH), null);
  assert.equal(C.validateAction(
    { type: 'fechamento_adjust', mode: 'reduce_sets', exercise: 'Supino reto', sets: 2 }, FECH), null,
    'exercício do plano A–F não é alvo');
  assert.equal(C.validateAction(
    { type: 'swap_exercise', day: 'Plano A', from: 'Supino', to: 'Crucifixo' }, FECH), null,
    'troca de plano do coach antigo não vale mais');
  assert.equal(C.validateAction(
    { type: 'fechamento_adjust', mode: 'reduce_minutes', exercise: 'Trote leve', minutes: 20 }, FECH), null);
});

test('coach: troca só por equivalente da lista', () => {
  const ok = C.validateAction(
    { type: 'fechamento_adjust', mode: 'swap', exercise: 'Flexão', to: 'Flexão com mãos elevadas' }, FECH);
  assert.equal(C.applyAction(FECH, ok)[0].name, 'Flexão com mãos elevadas');
  assert.equal(C.validateAction(
    { type: 'fechamento_adjust', mode: 'swap', exercise: 'Flexão', to: 'Supino reto' }, FECH), null);
  assert.equal(C.equivalentSwap('Corrida contínua', 'Bike ou caminhada'), true);
  assert.equal(C.equivalentSwap('Flexão', 'Flexão'), false);
});
