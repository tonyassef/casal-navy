// Regressão v103: pílula do cronômetro/descanso igual à do KORPUS
// nas cores do app da Eliza — azul-marinho escuro 3D, letrinhas
// douradas em tudo (+10/−10 incluídos). Ordem do dono 10/12/2026.
const fs = require('fs'), assert = require('node:assert/strict');
const css = fs.readFileSync(__dirname + '/../css/style.css', 'utf8');
const nt = fs.readFileSync(__dirname + '/../css/navytest.css', 'utf8');

const NAVY_3D = /linear-gradient\(180deg,#1d4e7e,#0b2a4a 55%,#081f3d\)/;
const INSET_3D = /inset 0 1px 0 rgba\(255,255,255,\.28\),inset 0 -[34]px [68]px rgba\(0,0,0,\.4[05]?\)/;

// flutuante (lá embaixo) e editor de exercício: marinho 3D + dourado
for (const sel of ['.restbar{', '.rest-korpus{']) {
  const block = css.slice(css.indexOf(sel), css.indexOf('}', css.indexOf(sel)));
  assert.match(block, NAVY_3D, sel + ' sem degradê marinho');
  assert.match(block, INSET_3D, sel + ' sem relevo 3D');
  assert.match(block, /color:#f2b632/, sel + ' sem letra dourada');
}
// rótulo, número grande e +10/−10 dourados
assert.match(css, /\.rest-caps\{[^}]*color:#f2b632/);
assert.match(css, /#rest-time,\.rest-num\{[^}]*color:#f2b632/);
assert.match(css, /\.rest-btn\{[^}]*color:#f2b632/);
assert.match(css, /\.rest-btn\{[^}]*linear-gradient\(180deg,#1d4e7e,#0b2a4a 55%,#081f3d\)/);
// botão largo: dourado 3D (ação em destaque), trilho dourado
assert.match(css, /\.rest-wide\{[^}]*linear-gradient\(180deg,#f8d981,#e3b655 55%,#cc9a37\)/);
assert.match(css, /#rest-fg\{[^}]*linear-gradient\(90deg,#c9a227,#f2b632\)/);
// timers da Navy Test na mesma pele
assert.match(nt, /\.nt-pill \{ background: linear-gradient\(180deg,#1d4e7e,#0b2a4a 55%,#081f3d\)/);
assert.match(nt, /\.nt-pill-num \{[^}]*color: #f2b632/);
assert.match(nt, /\.nt-pill-side \{[^}]*color: #f2b632/);
assert.match(nt, /\.nt-restkorpus \{ background: linear-gradient\(180deg,#1d4e7e,#0b2a4a 55%,#081f3d\)/);
console.log('rest-pill-style ok');

// v104: barra RETANGULAR inferior (cápsula oval rejeitada pelo dono):
// largura total, colada acima da navegação, sem raio 999, sem arrastar.
const barBlock = css.slice(css.indexOf('.restbar{'), css.indexOf('}', css.indexOf('.restbar{')));
assert.match(barBlock, /position:fixed/);
assert.match(barBlock, /width:100%;max-width:560px/);
assert.match(barBlock, /bottom:calc\(var\(--tabbar-h\) \+ env\(safe-area-inset-bottom\)\)/);
assert.match(barBlock, /border-radius:18px 18px 0 0/);
assert.doesNotMatch(barBlock, /border-radius:999px/);
assert.match(css, /body\.rest-on \.screen\{padding-bottom:calc\(var\(--tabbar-h\) \+ var\(--restbar-h\) \+ 24px\);}/);
const appJs = fs.readFileSync(__dirname + '/../js/app.js', 'utf8');
assert.doesNotMatch(appJs, /initRestDrag|clampRestPos/);
assert.match(appJs, /function setRestBarVisible/);
console.log('rest-bar v104 ok');

// v111 (frente A): barra minimizada igual à do Expo + fluido por
// viewport (dimensões vêm da tela — Fold fechado primeiro).
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
assert.match(html, /id="rest-min"/);
assert.match(html, /id="rest-toggle-mini"/);
assert.match(appJs, /restTimer\.min = !restTimer\.min/);
assert.match(appJs, /classList\.toggle\('rest-mini'/);
assert.match(css, /\.restbar\.mini \.rest-wide\{display:none;\}/);
assert.match(css, /body\.rest-on\.rest-mini \.screen\{padding-bottom:calc\(var\(--tabbar-h\) \+ var\(--restbar-mini-h\) \+ 24px\);}/);
assert.match(css, /#rest-time,\.rest-num\{font-size:clamp\(34px,12vw,44px\)/);
assert.match(css, /min-width:min\(118px,34vw\)/);
assert.match(css, /\.setrow\{display:grid;grid-template-columns:30px minmax\(0,1fr\)/);
console.log('rest-bar mini + fluido v111 ok');
