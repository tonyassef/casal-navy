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
  // logo entre o título e o lado direito (dia/botão/espaçador)
  assert.ok(b.indexOf('</h2>') < b.indexOf('semper-logo'), 'logo depois do título');
}
const bar = css.match(/\.topbar\{[^}]*\}/)[0];
assert.match(bar, /border-radius:999px/, 'pílula');
assert.match(bar, /linear-gradient\(180deg,#1d4e7e/, 'marinho 3D');
assert.match(bar, /inset 0 1px 0/, 'brilho 3D');
assert.match(bar, /position:sticky/);
const word = css.match(/\.semper-word\{[^}]*\}/)[0];
assert.match(word, /Georgia/, 'fonte diferente (serifada)');
assert.match(word, /color:#f2b632/, 'dourada');
assert.match(css, /\.topbar h2\{[^}]*min-width:0/, 'título encolhe, sem overflow');
assert.match(css, /\.topbar \.date\{[^}]*text-align:right/, 'dia do outro lado');
assert.match(html, /style\.css\?v=119/);
console.log('topbar-semper-fortis-v119 ok');
