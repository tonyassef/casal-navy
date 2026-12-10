// Regressão v106: botões + série / − série de volta no editor de
// exercício, junto do "Marcar todas as séries" (ordem do dono).
const fs = require('fs'), assert = require('node:assert/strict');
const app = fs.readFileSync(__dirname + '/../js/app.js', 'utf8');
const css = fs.readFileSync(__dirname + '/../css/style.css', 'utf8');

assert.match(app, /id="m-markall">✓✓ Marcar todas as séries<\/button><button[^>]*id="m-set-minus"[^>]*>− série<\/button><button[^>]*id="m-set-plus"[^>]*>\+ série<\/button>/);
assert.match(app, /st\.setRows\.length <= 1 \? ' disabled'/); // mínimo 1
assert.match(app, /const stepSets = d => \{/);
assert.match(app, /Math\.max\(1, st\.setRows\.length \+ d\)/);
assert.match(app, /\$\('#m-set-plus'\)\.addEventListener\('click', \(\) => stepSets\(1\)\)/);
assert.match(app, /\$\('#m-set-minus'\)\.addEventListener\('click', \(\) => stepSets\(-1\)\)/);
assert.match(css, /\.set-tools\{display:flex;flex-wrap:wrap/);
console.log('set-count-buttons ok');
