// Regressão v119→v125: cabeçalho marinho de FORA A FORA com
// ⚓ Semper Fortis dourado no meio e título/dia embaixo na mesma
// barra (ordem do dono 10/12; pílula oval vetada), sem overflow.
const fs = require('fs'), assert = require('node:assert/strict');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const css = fs.readFileSync(__dirname + '/../css/style.css', 'utf8');
const bars = html.match(/<header class="topbar">.*?<\/header>/g) || [];
assert.equal(bars.length, 9, '9 barras superiores');
for (const b of bars) {
  assert.match(b, /semper-logo/, 'logo no meio: ' + b);
  assert.match(b, /⚓/, 'âncora');
  assert.match(b, /Semper Fortis/, 'escrita Semper Fortis');
  // v125: Semper Fortis em cima no cabeçalho, faixa título/dia abaixo
  assert.ok(b.indexOf('semper-logo') < b.indexOf('topbar-faixa'), 'logo acima da faixa');
  assert.ok(b.indexOf('topbar-faixa') < b.indexOf('</h2>'), 'título dentro da faixa abaixo');
}
const bar = css.match(/\.topbar\{[^}]*\}/)[0];
assert.match(bar, /position:sticky/);
assert.match(bar, /flex-direction:column/, 'logo em cima, faixa abaixo');
assert.match(bar, /align-items:stretch/, 'cabeçalho de fora a fora');
assert.match(bar, /margin:0/, 'sem margem — encosta nas bordas da tela');
assert.match(bar, /top:0/, 'colado no topo');
assert.match(bar, /linear-gradient\(180deg,#1d4e7e/, 'barra azul-marinho');
assert.match(bar, /border-bottom:1.5px solid rgba\(242,182,50/, 'filete dourado embaixo');
assert.doesNotMatch(bar, /border-radius/, 'sem pílula oval no cabeçalho');
const faixa = css.match(/\.topbar-faixa\{[^}]*\}/)[0];
assert.doesNotMatch(faixa, /border-radius|background/, 'faixa sem pílula própria — mesma barra');
assert.match(faixa, /grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/, 'título e dia nas pontas');
const logo = css.match(/\.semper-logo\{[^}]*\}/)[0];
assert.doesNotMatch(logo, /border-radius|background|border:/, 'logo sem pílula oval');
assert.match(logo, /justify-content:center/, 'Semper Fortis no meio');
const word = css.match(/\.semper-word\{[^}]*\}/)[0];
assert.match(word, /Georgia/, 'fonte diferente (serifada)');
assert.match(word, /color:#f2b632/, 'dourada');
assert.match(css, /\.topbar h2\{[^}]*min-width:0/, 'título encolhe, sem overflow');
assert.match(css, /\.topbar \.date\{[^}]*text-align:right/, 'dia do outro lado');
assert.match(html, /style\.css\?v=128/);
console.log('topbar-semper-fortis-v119 ok');
