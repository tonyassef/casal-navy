// Recados conversa (v97): marcador lacrado/conquista, gatilhos de abertura,
// fallback da noite, agrupamento por dia, parceiro treinando, miniatura.
const test = require('node:test');
const assert = require('node:assert/strict');
const RC = require('../js/recados-core.js');

const NOW = new Date('2026-12-10T10:00:00'); // quinta, 10h local

test('lacrado: texto não aparece na mensagem gravada e volta no parse', () => {
  const msg = RC.encodeSealed('Te amo, força no treino! 💪❤️', 'checkin', { now: NOW });
  assert.ok(!msg.includes('Te amo'), 'texto puro não pode vazar');
  const p = RC.parseNote({ message: msg });
  assert.equal(p.kind, 'sealed');
  assert.equal(p.text, 'Te amo, força no treino! 💪❤️');
  assert.equal(p.meta.trig, 'checkin');
});

test('recado comum e legado continuam texto puro', () => {
  assert.deepEqual(RC.parseNote({ message: 'Bom treino! 💪' }),
    { kind: 'plain', text: 'Bom treino! 💪', meta: null });
  assert.equal(RC.parseNote({ message: '[[CN2:quebrado]] oi' }).kind, 'plain');
});

test('fallback: abre às 21h do dia; escrito à noite, 21h do dia seguinte', () => {
  const fb = new Date(RC.fallbackFor('checkin', NOW));
  assert.equal(fb.getHours(), 21);
  assert.equal(fb.getDate(), 10);
  const late = new Date(RC.fallbackFor('conclude', new Date('2026-12-10T22:30:00')));
  assert.equal(late.getDate(), 11);
  assert.equal(late.getHours(), 21);
});

test('gatilhos de evento: só contam depois da escrita', () => {
  const meta = { k: 'sealed', trig: 'checkin', fb: '2026-12-10T21:00:00' };
  const base = { now: new Date('2026-12-10T12:00:00'), createdAt: '2026-12-10T10:00:00' };
  assert.equal(RC.sealedState(meta, base).open, false);
  assert.equal(RC.sealedState(meta, { ...base, partnerCheckinAt: ['2026-12-10T09:00:00'] }).open, false,
    'check-in anterior à escrita não abre');
  const opened = RC.sealedState(meta, { ...base, partnerCheckinAt: ['2026-12-10T11:00:00'] });
  assert.deepEqual(opened, { open: true, reason: 'checkin' });
  // fallback da noite
  assert.deepEqual(
    RC.sealedState(meta, { ...base, now: new Date('2026-12-10T21:05:00') }),
    { open: true, reason: 'fallback' });
});

test('última série abre no check-out ou na conclusão; concluir só na conclusão', () => {
  const base = { now: new Date('2026-12-10T12:00:00'), createdAt: '2026-12-10T10:00:00',
    partnerCheckoutAt: ['2026-12-10T11:30:00'], partnerSummaryAt: [] };
  assert.equal(RC.sealedState({ k: 'sealed', trig: 'lastset', fb: '2026-12-10T21:00:00' }, base).open, true);
  assert.equal(RC.sealedState({ k: 'sealed', trig: 'conclude', fb: '2026-12-10T21:00:00' }, base).open, false);
  const done = { ...base, partnerSummaryAt: ['2026-12-10T11:45:00'] };
  assert.equal(RC.sealedState({ k: 'sealed', trig: 'conclude', fb: '2026-12-10T21:00:00' }, done).reason, 'conclude');
});

test('manhã da prova: não abre na noite da escrita, abre às 6h da prova', () => {
  const meta = { k: 'sealed', trig: 'prova', td: '2026-12-20', fb: '2026-12-20T21:00:00' };
  const base = { createdAt: '2026-12-10T10:00:00' };
  assert.equal(RC.sealedState(meta, { ...base, now: new Date('2026-12-10T22:00:00') }).open, false);
  assert.equal(RC.sealedState(meta, { ...base, now: new Date('2026-12-20T05:59:00') }).open, false);
  assert.deepEqual(RC.sealedState(meta, { ...base, now: new Date('2026-12-20T06:01:00') }),
    { open: true, reason: 'prova' });
  // data da prova conhecida só por quem recebe (ciclo dela)
  const semData = { k: 'sealed', trig: 'prova', fb: '2026-12-12T21:00:00' };
  assert.equal(RC.sealedState(semData,
    { ...base, now: new Date('2026-12-12T22:00:00'), testDate: '2026-12-20' }).open, false,
    'com data conhecida no aparelho, fallback da escrita não abre antes');
});

test('horário marcado e já-aberto registrado', () => {
  const meta = { k: 'sealed', trig: 'datetime', at: '2026-12-11T07:00:00', fb: '2026-12-11T07:00:00' };
  assert.equal(RC.sealedState(meta, { now: new Date('2026-12-11T06:00:00'), createdAt: '2026-12-10T10:00:00' }).open, false);
  assert.equal(RC.sealedState(meta, { now: new Date('2026-12-11T07:00:00'), createdAt: '2026-12-10T10:00:00' }).open, true);
  assert.equal(RC.sealedState(meta, { now: NOW, opened: true }).reason, 'opened');
});

test('conquista: texto humano legível + metadados, só número real', () => {
  const msg = RC.encodeWin({ key: 'gym-2026-12-10', d: '2026-12-10', title: 'Treino concluído',
    label: 'Plano C — Pernas', vol: 12340, dur: 52, ex: 6, streak: 3 });
  assert.ok(msg.startsWith('🏆 Treino concluído: Plano C — Pernas'));
  assert.ok(msg.includes('12.340 lbs de volume'));
  const p = RC.parseNote({ message: msg });
  assert.equal(p.kind, 'win');
  assert.equal(p.meta.key, 'gym-2026-12-10');
  assert.equal(p.meta.vol, 12340);
  assert.ok(!p.text.includes('CN2'), 'texto exibido sem marcador');
  // sem número registrado, nenhum número inventado
  const bare = RC.encodeWin({ key: 'x', title: 'Sessão Navy concluída', label: 'Semana 2' });
  assert.ok(!/\d+\s*(lbs|min)/.test(RC.parseNote({ message: bare }).text));
});

test('agrupamento por dia e bloco do mesmo autor', () => {
  const notes = [
    { id: '1', from_user_id: 'a', created_at: '2026-12-09T18:00:00' },
    { id: '2', from_user_id: 'b', created_at: '2026-12-10T09:00:00' },
    { id: '3', from_user_id: 'b', created_at: '2026-12-10T09:03:00' },
    { id: '4', from_user_id: 'b', created_at: '2026-12-10T11:00:00' },
  ];
  const g = RC.groupByDay(notes, NOW);
  assert.deepEqual(g.map(x => x.label), ['Ontem', 'Hoje']);
  assert.equal(g[1].items.length, 3);
  assert.equal(RC.sameBlock(notes[1], notes[2]), true);
  assert.equal(RC.sameBlock(notes[2], notes[3]), false, 'mais de 5 min = bloco novo');
  assert.equal(RC.sameBlock(notes[0], notes[1]), false);
});

test('parceiro treinando: check-in de hoje sem check-out, janela de 5h', () => {
  const ck = [
    { user_id: 'ela', user_name: 'Elizama', type: 'in', created_at: '2026-12-10T09:30:00' },
    { user_id: 'eu', user_name: 'Tony', type: 'in', created_at: '2026-12-10T09:00:00' },
  ];
  const t = RC.partnerTraining(ck, 'eu', NOW);
  assert.equal(t.training, true);
  assert.equal(t.name, 'Elizama');
  const out = ck.concat([{ user_id: 'ela', type: 'out', created_at: '2026-12-10T09:50:00' }]);
  assert.equal(RC.partnerTraining(out, 'eu', NOW).training, false);
  assert.equal(RC.partnerTraining(ck, 'eu', new Date('2026-12-10T16:00:00')).training, false,
    'check-in esquecido não é treino eterno');
  assert.equal(RC.partnerTraining([], 'eu', NOW).training, false);
});

test('miniatura ao lado da foto e placeholder de mídia', () => {
  assert.equal(RC.thumbPath('uid/abc.jpg'), 'uid/abc.thumb.jpg');
  assert.equal(RC.thumbPath('uid/abc.png'), 'uid/abc.thumb.jpg');
  assert.equal(RC.thumbPath(''), '');
  assert.equal(RC.mediaPlaceholder('audio'), '🎙️ Áudio');
  assert.equal(RC.isMediaPlaceholder('📷 Foto', 'photo'), true);
  assert.equal(RC.isMediaPlaceholder('olha essa foto', 'photo'), false);
});

test('rótulos de gatilho em português', () => {
  assert.match(RC.triggerLabel({ trig: 'checkin' }, 'Eliza'), /check-in de Eliza/);
  assert.match(RC.triggerLabel({ trig: 'prova' }, 'Eliza'), /manhã da prova/);
  assert.match(RC.triggerLabel({ trig: 'datetime', at: '2026-12-11T07:00:00' }, 'Eliza'), /11\/12 às 07:00/);
});
