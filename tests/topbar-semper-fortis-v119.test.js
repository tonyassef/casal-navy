// Regressão v119: barra superior marinho/dourado pílula 3D com
// logo ⚓ Semper Fortis no meio (ordem do dono 10/12), sem overflow.
const fs = require('fs'), assert = require('node:assert/strict');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const css = fs.readFileSync(__dirname + '/../css/style.css', 'utf8');
const bars = html.match(/<header class="topbar">.*?<\/header>/g) || [];
assert.equal(bars.length, 9, '9 barras superiores');
for (const b of bars) {
  assert.match(b, /semper-logo/, 'logo no meio: ' + b);
  assert.match(b, /⚓/, 'âncora');
  assert.match(b, /Semper Fortis/, 'escrita Semper Fortis');
  // v123: logo em pílula separada EM CIMA, faixa título/dia abaixo
  assert.ok(b.indexOf('semper-logo') < b.indexOf('topbar-faixa'), 'logo acima da faixa');
  assert.ok(b.indexOf('topbar-faixa') < b.indexOf('</h2>'), 'título dentro da faixa abaixo');
}
const bar = css.match(/\.topbar\{[^}]*\}/)[0];
assert.match(bar, /position:sticky/);
assert.match(bar, /flex-direction:column/, 'logo em cima, faixa abaixo');
assert.match(bar, /align-items:center/, 'pílula da logo centralizada');
const faixa = css.match(/\.topbar-faixa\{[^}]*\}/)[0];
assert.match(faixa, /border-radius:999px/, 'faixa pílula');
assert.match(faixa, /linear-gradient\(180deg,#1d4e7e/, 'marinho 3D');
assert.match(faixa, /inset 0 1px 0/, 'brilho 3D');
assert.match(faixa, /grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/, 'título e dia nas pontas');
const logo = css.match(/\.semper-logo\{[^}]*\}/)[0];
assert.match(logo, /border-radius:999px/, 'logo pílula separada');
assert.match(logo, /justify-content:center/, 'logo centralizada');
const word = css.match(/\.semper-word\{[^}]*\}/)[0];
assert.match(word, /Georgia/, 'fonte diferente (serifada)');
assert.match(word, /color:#f2b632/, 'dourada');
assert.match(css, /\.topbar h2\{[^}]*min-width:0/, 'título encolhe, sem overflow');
assert.match(css, /\.topbar \.date\{[^}]*text-align:right/, 'dia do outro lado');
assert.match(html, /style\.css\?v=123/);
console.log('topbar-semper-fortis-v119 ok');
