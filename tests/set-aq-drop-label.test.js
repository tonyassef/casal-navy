// Regressão: AQ/DROP ao lado do número da série só aparecem com a
// caixinha 🔥/D selecionada (ordem do dono 10/12/2026). O bug era o
// CSS `.setnum small{display:block}` vencendo o atributo hidden.
const fs = require('fs'), assert = require('node:assert/strict');
const css = fs.readFileSync(__dirname + '/../css/style.css', 'utf8');
const app = fs.readFileSync(__dirname + '/../js/app.js', 'utf8');

assert.match(css, /\.setnum small\[hidden\]\{display:none;\}/, 'hidden do AQ/DROP sem display:none');
// render: rótulo nasce hidden sem flag, visível com flag
assert.match(app, /class="set-aq"\$\{rw\.warm \? '' : ' hidden'\}>AQ</);
assert.match(app, /class="set-drop"\$\{rw\.drop \? '' : ' hidden'\}>DROP</);
// toggle 🔥/D liga/desliga o rótulo junto
assert.match(app, /lab\.hidden = !rw\[f\]/);
console.log('set-aq-drop-label ok');
