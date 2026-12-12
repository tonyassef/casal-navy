// v129 (ordem do dono 11/12): execução inteira (lista + Finalização)
// no painel marinho KORPUS/Navy, igual à folha v128 e ao Expo —
// não a tela simples azul-claro atrás da folha completa.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');

const css = fs.readFileSync('css/style.css', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');
const app = fs.readFileSync('js/app.js', 'utf8');

test('lista de exercícios dentro do painel marinho', () => {
  assert.match(app, /<div class="exec-panel"><div class="ex-list-head">/);
  assert.match(css, /\.exec-panel\{background:#061c33;border:1\.5px solid var\(--gold-l\)/);
  assert.match(css, /\.exec-panel \.ex\{background:#0b2a4a;border:1px solid rgba\(122,167,199,\.45\)/);
  assert.match(css, /\.exec-panel \.ex\.done\{background:rgba\(31,157,99,\.22\);border:1\.5px solid var\(--gold-l\)/);
  assert.match(css, /\.exec-panel \.ex \.info b\{color:#fff;\}/);
});

test('Finalização no mesmo painel/tema', () => {
  assert.match(app, /<div class="card fin-card"><h3>Finalização/);
  assert.match(css, /\.exec-panel \.fin-card\{background:#0b2a4a/);
  assert.match(css, /\.exec-panel \.fin-card select,\.exec-panel \.fin-card input\{background:#123a63;color:#fff;/);
});

test('versão v130 no SW e na Conta', () => {
  assert.match(sw, /const CACHE = 'casal-navy-v130';/);
  assert.match(app, /APP_VERSION = 'v130'/);
});
