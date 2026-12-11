// Regressão v118 (ordem do dono 10/12): push com frases
// motivacionais Navy (marinha/PRT, Hooyah, Bravo Zulu, SEALs/Sailors/Warriors;
// Marines fora por ordem do dono 10/12 — Eliza será Sailor),
// tom de casal, português, rotação sem repetir seguida — mesmo
// banco web (js/push-core.js) × Expo (notifications.ts) × edge
// send-push, 1:1.
const fs = require('fs'), assert = require('node:assert/strict');
const P = require('../js/push-core.js');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const sw = fs.readFileSync(__dirname + '/../sw.js', 'utf8');
const edge = fs.readFileSync(__dirname + '/../supabase/functions/send-push/index.ts', 'utf8');

// banco da manhã: 16 gerais + especiais seg/sex, tudo em tom Navy
assert.equal(P.MORNING_MESSAGES_PT.length, 16);
assert.equal(P.MORNING_SPECIALS_PT[1].length, 2);
assert.equal(P.MORNING_SPECIALS_PT[5].length, 2);
const all = [...P.MORNING_MESSAGES_PT, ...P.MORNING_SPECIALS_PT[1], ...P.MORNING_SPECIALS_PT[5]];
for (const m of all) {
  assert.ok(m.t.length <= 45 && m.b.length <= 95, 'frase curta: ' + m.t);
}
const joined = all.map(m => m.t + ' ' + m.b).join(' ');
for (const word of ['Hooyah', 'Bravo Zulu', 'Navy SEALs', 'Sailors', 'Warriors', 'Anchors Aweigh', 'Semper Fortis', 'PRT', 'missão', 'tripulação']) {
  assert.ok(joined.includes(word), 'banco sem a palavra Navy: ' + word);
}
// nada do banco genérico antigo do KORPUS
for (const dead of ['shipmate', 'Marine', 'Marines', 'guerreiro(a)', 'Modo fera', 'shape', 'sofá pode esperar']) {
  assert.ok(!joined.includes(dead), 'frase genérica antiga sobrou: ' + dead);
}

assert.equal(P.MORNING_MESSAGES_PT[0].t, '⚓ Bom dia, Sailors!');
assert.ok(P.MORNING_MESSAGES_PT[0].b.startsWith('Temos uma nova missão a bordo pra hoje'));
assert.ok(!edge.toLowerCase().includes('shipmate'), 'edge ainda tem shipmate');
assert.ok(!/\bMarines?\b/.test(edge), 'edge ainda tem Marine');
assert.ok(!/\bMarines?\b/.test(sw), 'sw ainda tem Marine');
const appJs = fs.readFileSync(__dirname + '/../js/app.js', 'utf8');
assert.ok(!/\bMarines?\b/.test(appJs), 'app.js ainda tem Marine');
assert.ok(appJs.includes('Hooyah, Sailor!'), 'saudação Chief Coach sem Sailor');

// rotação: 60 dias seguidos sem repetir (Eliza e Antonio)
for (const uid of ['eliza', 'antonio']) {
  let prev = '';
  for (let i = 0; i < 60; i++) {
    const d = new Date(Date.UTC(2026, 11, 11 + i));
    const m = P.pickMorningMessage(
      { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }, uid);
    assert.notEqual(m.t, prev, 'repetiu seguida: ' + m.t);
    prev = m.t;
  }
}
// segunda usa especial, sexta usa especial (2026-12-14 seg, 2026-12-18 sex)
assert.ok(P.MORNING_SPECIALS_PT[1].includes(
  P.pickMorningMessage({ y: 2026, m: 12, d: 14 }, 'eliza')));
assert.ok(P.MORNING_SPECIALS_PT[5].includes(
  P.pickMorningMessage({ y: 2026, m: 12, d: 18 }, 'eliza')));

// check-in/out rotativos com nome do par
assert.match(P.pickCrewPhrase(false, 'Eliza', { y: 2026, m: 12, d: 11 }, 'x'), /^Eliza /);
assert.match(P.pickCrewPhrase(true, 'Antonio', { y: 2026, m: 12, d: 11 }, 'x'), /^Antonio /);
assert.notEqual(
  P.pickCrewPhrase(false, 'Eliza', { y: 2026, m: 12, d: 11 }, 'x'),
  P.pickCrewPhrase(false, 'Eliza', { y: 2026, m: 12, d: 12 }, 'x'));

// edge send-push com o mesmo banco e títulos Navy
for (const phrase of [...P.CHECKIN_PHRASES, ...P.CHECKOUT_PHRASES]) {
  assert.ok(edge.includes(phrase), 'edge sem a frase: ' + phrase);
}
assert.ok(edge.includes('"⚓ Check-in a bordo"'));
assert.ok(edge.includes('"🏁 Missão cumprida"'));
assert.ok(edge.includes('Bravo Zulu, ${fromName}!'));
// recado comum continua mostrando a mensagem (não vira frase pronta)
assert.ok(edge.includes('`💌 Recado de ${fromName}`'));

// paridade 1:1 com o Expo, se o repo irmão estiver na máquina
const expoPath = __dirname + '/../../casal-navy-ios/src/lib/core/notifications.ts';
if (fs.existsSync(expoPath)) {
  const expo = fs.readFileSync(expoPath, 'utf8');
  for (const m of all) {
    assert.ok(expo.includes(m.t), 'Expo sem o título: ' + m.t);
    assert.ok(expo.includes(m.b), 'Expo sem o corpo: ' + m.b);
  }
  assert.ok(!/\bMarines?\b/.test(expo), 'Expo ainda tem Marine');
}

// fiação web + versão v118 amarrada
assert.ok(html.includes('js/push-core.js?v=1'));
assert.ok(sw.includes("'js/push-core.js?v=1'"));
assert.match(sw, /const CACHE = 'casal-navy-v128';/);
assert.ok(html.includes('css/style.css?v=128'));
console.log('push-navy-v118 ok');
