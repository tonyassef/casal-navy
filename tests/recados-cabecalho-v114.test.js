// Regressão v114: cabeçalho Chat|Mural|Coach OPACO marinho,
// letras douradas — conversa não vaza por trás (print 10/12).
const fs = require('fs'), assert = require('node:assert/strict');
const css = fs.readFileSync(__dirname + '/../css/style.css', 'utf8');
const pills = css.match(/\.rec-pills\{[^}]*\}/)[0];
assert.ok(!/rgba\(234,245,253/.test(pills), 'fundo translúcido voltou');
assert.match(pills, /background:linear-gradient\(180deg,var\(--navy\),#081f3d\)/);
assert.match(pills, /border-bottom:1\.5px solid #061c33/);
assert.match(pills, /top:calc\(68px \+ env\(safe-area-inset-top\)\)/, 'pílulas coladas no cabeçalho v125, sem fresta');
const pill = css.match(/\.rec-pill\{[^}]*\}/)[0];
assert.match(pill, /color:var\(--gold-l\)/);
const active = css.match(/\.rec-pill\.active\{[^}]*\}/)[0];
assert.match(active, /#ffd97a/); assert.match(active, /color:var\(--navy\)/);
assert.doesNotMatch(css, /#screen-recados \.topbar\{background:none/, 'v125: cabeçalho marinho opaco também nos Recados');
console.log('recados-cabecalho-v114 ok');
// ícones da barra: emoji antigos de volta (ordem do dono 10/12, v115)
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const bar = html.slice(html.indexOf('id="tabbar"'), html.indexOf('</nav>', html.indexOf('id="tabbar"')));
assert.equal((bar.match(/class="tab-ic">/g) || []).length, 9);
for (const e of ['🏋️','⚔️','🗓️','📊','📸','💌','📋','⚓','👤'])
  assert.ok(bar.includes(e), 'emoji antigo sumiu da barra: ' + e);
assert.ok(!/<svg /.test(bar), 'SVG voltou pra barra');
// scrollbar do compositor escondida
assert.match(css, /#chat-input::-webkit-scrollbar\{display:none/);
console.log('tabbar-emoji-v115 ok');
