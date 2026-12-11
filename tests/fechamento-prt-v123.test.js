// Regressão v123 (print do dono 10/12): cartão Fechamento PRT do dia
// mal feito — quadrado interno menor desalinhado, linhas cortando os
// números, preenchimento marinho sem chegar na borda dourada (faixa
// morta). Trava: fundo sólido até a borda, bloco interno em largura
// total, corpo sem recuo de 52px, número inteiro, fases sem corte.
const fs = require('fs'), assert = require('node:assert/strict');
const css = fs.readFileSync(__dirname + '/../css/style.css', 'utf8');

const card = css.match(/#hoje-navy-card\{[^}]*\}/)[0];
assert.match(card, /background:linear-gradient\(180deg,#12325c/, 'marinho sólido no cartão');
assert.match(card, /border:1\.5px solid var\(--gold\)/, 'borda dourada');
assert.match(card, /overflow:hidden/, 'preenchimento recortado no raio, até a borda');
assert.match(card, /width:100%/, 'largura da tela');

const ex = css.match(/\.fech-ex\{[^}]*\}/)[0];
assert.match(ex, /width:100%/, 'bloco interno em largura total');
assert.match(ex, /background:linear-gradient/, 'fundo sólido até a borda do bloco');
assert.doesNotMatch(ex, /rgba\(255,255,255,\.06\)/, 'sem fundo translúcido com faixa morta');

const body = css.match(/\.fech-body\{[^}]*\}/)[0];
assert.doesNotMatch(body, /52px/, 'sem recuo que encolhia o quadrado');
assert.match(body, /width:100%/, 'corpo em largura total');

const num = css.match(/\.fech-num\{[^}]*\}/)[0];
assert.match(num, /flex:0 0 32px/, 'número não encolhe nem corta');
assert.match(num, /box-sizing:border-box/, 'número inteiro dentro do bloco');

const phase = css.match(/\.fech-phase\{[^}]*\}/)[0];
assert.doesNotMatch(phase, /white-space:nowrap/, 'fase não corta o texto');
assert.doesNotMatch(phase, /overflow:hidden/, 'fase sem linha cortando número');
assert.match(phase, /justify-content:center/, 'texto no meio da barra');
assert.doesNotMatch(css, /\.fech-phase\{text-overflow:ellipsis\}/, 'sem reticências na fase');

const bar = css.match(/\.fech-bar\{[^}]*\}/)[0];
assert.match(bar, /width:100%/, 'barra de progresso em largura total');
console.log('fechamento-prt-v123 ok');
