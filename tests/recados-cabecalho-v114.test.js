// Regressão v114: cabeçalho Chat|Mural|Coach OPACO marinho,
// letras douradas — conversa não vaza por trás (print 10/12).
const fs = require('fs'), assert = require('node:assert/strict');
const css = fs.readFileSync(__dirname + '/../css/style.css', 'utf8');
const pills = css.match(/\.rec-pills\{[^}]*\}/)[0];
assert.ok(!/rgba\(234,245,253/.test(pills), 'fundo translúcido voltou');
assert.match(pills, /background:linear-gradient\(180deg,var\(--navy\),#081f3d\)/);
assert.match(pills, /border-bottom:1\.5px solid #061c33/);
assert.match(pills, /top:51px/, 'fresta entre topbar e pílulas');
const pill = css.match(/\.rec-pill\{[^}]*\}/)[0];
assert.match(pill, /color:var\(--gold-l\)/);
const active = css.match(/\.rec-pill\.active\{[^}]*\}/)[0];
assert.match(active, /#ffd97a/); assert.match(active, /color:var\(--navy\)/);
assert.match(css, /#screen-recados \.topbar\{[^}]*backdrop-filter:none/);
console.log('recados-cabecalho-v114 ok');
// ícones da barra: SVG próprio, sem emoji (Android ≠ iPhone)
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const bar = html.slice(html.indexOf('id="tabbar"'), html.indexOf('</nav>', html.indexOf('id="tabbar"')));
assert.equal((bar.match(/<svg /g) || []).length, 9);
assert.ok(!/🏋️|⚔️|🗓️|📊|📸|💌|📋|⚓|👤/.test(bar), 'emoji voltou pra barra');
// scrollbar do compositor escondida
assert.match(css, /#chat-input::-webkit-scrollbar\{display:none/);
console.log('tabbar-svg-v114 ok');
