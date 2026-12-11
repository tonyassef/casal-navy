// v127 (print do dono 11/12, Mesa Flexora): folha do exercício
// no tema Navy — contorno marinho, pílulas marinho/dourado,
// campos brancos legíveis. Espelho do ExerciseSheet do Expo.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');

const css = fs.readFileSync('css/style.css', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');
const app = fs.readFileSync('js/app.js', 'utf8');

test('modal da folha: fundo claro, título marinho, campos brancos com foco marinho', () => {
  assert.match(css, /\.modal-card\{background:var\(--bg\);border-top:3px solid var\(--gold-l\)/);
  assert.match(css, /\.modal-card h3\{color:var\(--navy\)/);
  assert.match(css, /\.modal-card input,\.modal-card textarea\{background:#fff;color:var\(--navy\)/);
  assert.match(css, /\.modal-card input:focus[^{]*\{border-color:var\(--navy\)/);
});

test('séries: linha-cartão marinho, flags marinho/dourado, feito verde', () => {
  assert.match(css, /\.setrow\{background:#fff;border:1\.5px solid var\(--navy\)/);
  assert.match(css, /\.set-flag\.on\{background:linear-gradient\(180deg,#1d4e7e/);
  assert.match(css, /\.set-flag\.on\{[^}]*color:var\(--gold-l\)/);
  assert.match(css, /\.set-done\.on\{background:var\(--ok\)/);
});

test('botões e Plano A/B com contorno marinho', () => {
  assert.match(css, /\.modal-card \.btn\{background:#fff;color:var\(--navy\);border:1\.5px solid var\(--navy\)/);
  assert.match(css, /\.ab-toggle button\{background:#fff;border:1\.5px solid var\(--navy\)/);
  assert.match(css, /\.plates-bar\{background:#fff;color:var\(--navy\);border:1\.5px solid var\(--navy\)/);
});

test('versão v127 no SW e na Conta', () => {
  assert.match(sw, /const CACHE = 'casal-navy-v127';/);
  assert.match(app, /APP_VERSION = 'v127'/);
});
