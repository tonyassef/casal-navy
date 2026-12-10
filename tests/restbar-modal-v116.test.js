// Regressão v116 (print do dono 10/12, 927x2048): no editor de
// exercício, a barra do cronômetro de descanso (00:54, Pausar)
// estava fundida/sobreposta ao botão "Voltar" — não dava pra voltar.
// Causa: o respiro inferior com timer ativo (v104/v111) só existia
// na .screen; o editor é modal (z50) e a barra (z60, acima da
// tabbar) caía por cima do Salvar/Voltar sem rolagem que alcançasse.
// Correção: mesmo respiro no .modal-card (cheia e minimizada) +
// separação visual embaixo da barra (borda dourada + sombra).
// Acréscimo do dono: o quadradinho 🪟 no canto da barra era o botão
// de flutuar/PiP sem explicação — agora rotulado "🪟 Flutuar"
// (no iPhone, "⏱ Timer" = timer nativo via Atalhos).
const fs = require('fs'), assert = require('node:assert/strict');
const css = fs.readFileSync(__dirname + '/../css/style.css', 'utf8');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const app = fs.readFileSync(__dirname + '/../js/app.js', 'utf8');
const navy = fs.readFileSync(__dirname + '/../js/navytest.js', 'utf8');
const sw = fs.readFileSync(__dirname + '/../sw.js', 'utf8');

const px = name => +css.match(new RegExp(name + ':(\\d+)px'))[1];
const tabbarH = px('--tabbar-h'), restH = px('--restbar-h'), miniH = px('--restbar-mini-h');

// 1) respiro no modal com timer ativo: cheia e minimizada
assert.match(css, /body\.rest-on \.modal-card\{padding-bottom:calc\(var\(--tabbar-h\) \+ var\(--restbar-h\) \+ 24px \+ env\(safe-area-inset-bottom\)\);}/,
  'modal sem respiro com a barra cheia — Voltar volta a ficar atrás dela');
assert.match(css, /body\.rest-on\.rest-mini \.modal-card\{padding-bottom:calc\(var\(--tabbar-h\) \+ var\(--restbar-mini-h\) \+ 24px \+ env\(safe-area-inset-bottom\)\);}/,
  'modal sem respiro com a barra minimizada');
assert.ok(miniH < restH, 'minimizada tem que pedir respiro menor que a cheia');
// respiro da .screen segue intacto (não confundir abas/telas)
assert.match(css, /body\.rest-on \.screen\{padding-bottom:calc\(var\(--tabbar-h\) \+ var\(--restbar-h\) \+ 24px\);}/);

// 2) aritmética nas larguras do aparelho (344 Fold fechado, 390
//    iPhone, ~412 do print): altura real estimada da barra cheia
//    = pill 10+12 + cabeça 32 + rótulo ~16 + linha (número clamp
//    34..44 por 12vw) + margens 4+8 + botão largo ~47 + trilho 3
//    + bordas 3. Rolando o modal até o fim, o Voltar tem que parar
//    ACIMA do topo da barra (bottom = tabbar) com folga.
for (const W of [344, 390, 412]) {
  const num = Math.min(44, Math.max(34, 0.12 * W));
  const barReal = 10 + 12 + 32 + 16 + 4 + num + 8 + 47 + 3 + 3;
  const respiro = tabbarH + restH + 24; // padding-bottom do modal
  assert.ok(respiro >= tabbarH + barReal + 12,
    `em ${W}px o Voltar não limpa a barra cheia (respiro ${respiro} < ${tabbarH + barReal + 12})`);
  // minimizada: pill 8+10 + cabeça 32 + linha ~31 + margem 6 + trilho/bordas 6
  const miniReal = 8 + 10 + 32 + 6 + 31 + 6;
  assert.ok(tabbarH + miniH + 24 >= tabbarH + miniReal + 12,
    `em ${W}px o Voltar não limpa a barra minimizada`);
}

// 3) barra continua ACIMA da tabbar e sobre o modal, com separação
//    visual clara embaixo (não funde com o botão que passa atrás)
const bar = css.slice(css.indexOf('.restbar{'), css.indexOf('}', css.indexOf('.restbar{')));
assert.match(bar, /bottom:calc\(var\(--tabbar-h\) \+ env\(safe-area-inset-bottom\)\)/);
assert.match(bar, /z-index:60/);
assert.match(bar, /border-bottom:1\.5px solid #c9a227/, 'sem borda inferior dourada de separação');
assert.match(bar, /box-shadow:0 -10px 28px[^;]*,0 12px 24px/, 'sem sombra pra baixo separando do conteúdo');
assert.match(css, /\.modal\{[^}]*z-index:50/);
assert.match(css, /#tabbar\{[^}]*z-index:10/);

// 4) os dois editores moram no mesmo modal e têm Salvar/Voltar no
//    fim do conteúdo — é esse fim que o respiro libera
for (const id of ['m-save', 'm-close']) assert.ok(app.includes(`id="${id}"`), 'editor sem ' + id);
for (const id of ['nt-ed-save', 'nt-ed-close']) assert.ok(navy.includes(`id="${id}"`), 'editor Navy sem ' + id);
assert.match(app, /function setRestBarVisible[\s\S]*?classList\.toggle\('rest-on'/);
assert.match(app, /classList\.toggle\('rest-mini'/);

// 5) botão de flutuar autoexplicativo (era só o emoji 🪟)
assert.match(html, /id="rest-float"[^>]*>🪟 Flutuar<\/button>/, 'flutuar sem rótulo escrito');
assert.match(html, /id="rest-float"[^>]*aria-label="Flutuar o cronômetro fora do app"/);
assert.match(css, /\.rest-float-btn\{[^}]*white-space:nowrap;/);
assert.match(css, /\.restbar\.mini #rest-float[^{]*\{display:none;/, 'minimizada segue sem o botão de flutuar');
// iPhone: mesmo botão vira o timer nativo, também rotulado, e a
// instrução da Conta aponta pro rótulo novo
assert.match(app, /fb\.textContent = '⏱ Timer'/);
assert.match(app, /botão <b>⏱ Timer<\/b> da barra do descanso/);

// 6) versão v116 amarrada (SW + app + CSS no index)
assert.match(sw, /const CACHE = 'casal-navy-v116';/);
assert.match(app, /APP_VERSION = 'v116'/);
assert.ok(html.includes('css/style.css?v=116'));
console.log('restbar-modal-v116 ok');
