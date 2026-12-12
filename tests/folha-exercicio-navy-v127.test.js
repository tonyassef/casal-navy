// v128 (ordem do dono 11/12): folha do exercício com o design
// do KORPUS nas cores Navy — painel marinho profundo, primário
// dourado, mapa anatômico emoldurado. Espelho do Expo.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');

const css = fs.readFileSync('css/style.css', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');
const app = fs.readFileSync('js/app.js', 'utf8');

test('modal da folha: painel marinho profundo, título branco, campos elevados', () => {
  assert.match(css, /\.modal-card\{background:#061c33;border-top:3px solid var\(--gold-l\)/);
  assert.match(css, /\.modal-card h3\{color:#fff;\}/);
  assert.match(css, /\.modal-card input,\.modal-card textarea\{background:#123a63;color:#fff;/);
  assert.match(css, /\.modal-card \.btn\.primary\{background:linear-gradient\(180deg,#ffd35c,var\(--gold-l\)\)/);
});

test('mapa anatômico emoldurado em dourado no modal', () => {
  assert.match(app, /sheet-anatomy-fig/);
  assert.match(app, /hydrateBodyFigures\(\$\('#modal-card'\)\)/);
  assert.match(css, /\.sheet-anatomy-fig\{flex:0 0 62px;width:62px;height:86px;border:2px solid var\(--gold-l\)/);
});

test('séries separadas em cartão marinho, feito verde', () => {
  assert.match(css, /\.setrow\{background:#0b2a4a;border:1px solid rgba\(122,167,199,\.45\)/);
  assert.match(css, /\.set-flag\.on\{border:1\.5px solid var\(--gold-l\);color:#fff;\}/);
  assert.match(css, /\.set-done\.on\{background:var\(--ok\)/);
});

test('versão v129 no SW e na Conta', () => {
  assert.match(sw, /const CACHE = 'casal-navy-v130';/);
  assert.match(app, /APP_VERSION = 'v130'/);
});
