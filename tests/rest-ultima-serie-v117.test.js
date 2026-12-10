// Regressão v117 (ordens do dono 10/12):
// 1) Botão "Flutuar"/Timer REMOVIDO de vez da barra do cronômetro
//    (botão, handler, PiP e timer via Atalhos — nada morto atrás).
// 2) Regra igual KORPUS: marcar série abre o descanso, EXCETO na
//    última série do exercício; só volta a abrir se adicionar uma
//    série a mais (+ série) — a marcada deixa de ser a última.
const fs = require('fs'), assert = require('node:assert/strict');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const app = fs.readFileSync(__dirname + '/../js/app.js', 'utf8');
const css = fs.readFileSync(__dirname + '/../css/style.css', 'utf8');
const sw = fs.readFileSync(__dirname + '/../sw.js', 'utf8');

// 1) botão e maquinaria fora
for (const dead of ['rest-float', 'floatTimer', 'unfloatTimer', 'pipWarmup',
  'drawPip', 'pipOn', 'iphoneNativeTimer', 'DescansoCasalNavy',
  'requestPictureInPicture']) {
  assert.ok(!app.includes(dead), 'maquinaria do Flutuar sobrou no app.js: ' + dead);
  assert.ok(!html.includes(dead), 'maquinaria do Flutuar sobrou no index: ' + dead);
}
assert.ok(!css.includes('.rest-float-btn'), 'CSS do botão Flutuar sobrou');
// título da barra segue centrado sem o botão à esquerda
assert.match(css, /\.restbar:not\(\.mini\) \.rest-head::before\{content:'';width:72px;/);
// tela de bloqueio/notificação automáticas NÃO saíram junto
assert.match(app, /function lockTimerStart/);
assert.match(app, /mediaSession/);

// 2) comportamento da regra (extrai a função pura do app.js e roda)
const m = app.match(/function shouldRestAfterSet\(rows\) \{[\s\S]*?\n\}/);
assert.ok(m, 'shouldRestAfterSet não encontrada no app.js');
const shouldRestAfterSet = eval('(' + m[0].replace('function shouldRestAfterSet', 'function') + ')');
const row = (done, warm) => ({ done: !!done, warm: !!warm });

// primeiras séries abrem; a última não
assert.equal(shouldRestAfterSet([row(1), row(0), row(0)]), true, '1ª de 3 tem que abrir');
assert.equal(shouldRestAfterSet([row(1), row(1), row(0)]), true, '2ª de 3 tem que abrir');
assert.equal(shouldRestAfterSet([row(1), row(1), row(1)]), false, 'última de 3 NÃO abre');
// + série: a que era última deixa de ser — volta a abrir; a nova última não
assert.equal(shouldRestAfterSet([row(1), row(1), row(1), row(0)]), true,
  'com + série adicionada, marcar a antiga última abre de novo');
assert.equal(shouldRestAfterSet([row(1), row(1), row(1), row(1)]), false,
  'a série adicionada, sendo a nova última, NÃO abre');
// série única não abre; aquecimento por fazer não segura o descanso
assert.equal(shouldRestAfterSet([row(1)]), false, 'exercício de 1 série não abre');
assert.equal(shouldRestAfterSet([row(1), row(0, 1)]), false,
  'só aquecimento restando não abre (remainingWorkSets do nativo)');
assert.equal(shouldRestAfterSet([row(1, 1), row(0)]), true,
  'aquecimento feito com trabalho por fazer abre');
// fora de ordem: marcar a última linha com série por fazer abre
assert.equal(shouldRestAfterSet([row(0), row(1), row(1)]), true);
// editor usa a regra (não dispara incondicional)
assert.match(app, /if \(rw\.done && shouldRestAfterSet\(st\.setRows\)\) startRestTimer/);
assert.ok(!app.includes('if (rw.done) startRestTimer'), 'disparo incondicional voltou');
// botão manual "Descanso" segue existindo (toque explícito do dono)
assert.match(app, /#m-timer[\s\S]*?startRestTimer\(restToSec\(st\.rest\), name\)/);

// 3) versão amarrada (v118)
assert.match(sw, /const CACHE = 'casal-navy-v119';/);
assert.match(app, /APP_VERSION = 'v119'/);
assert.ok(html.includes('css/style.css?v=119') && html.includes('js/app.js?v=100'));
console.log('rest-ultima-serie-v117 ok');
