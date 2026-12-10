// Regressão v102: as 9 abas cabem no iPhone (~390px) e no Fold
// fechado (~344px) — a Conta ficava fora da tela no vídeo da Eliza
// porque o botão flex não encolhia abaixo do min-content.
const fs = require('fs'), assert = require('node:assert/strict');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const css = fs.readFileSync(__dirname + '/../css/style.css', 'utf8');

const nav = html.match(/<nav id="tabbar"[\s\S]*?<\/nav>/)[0];
const buttons = [...nav.matchAll(/data-screen="(\w+)"/g)].map(m => m[1]);
assert.deepEqual(buttons, ['hoje','desafios','calendario','historico','album','recados','plano','navy','conta']);
const labels = [...nav.matchAll(/<span class="tab-lb">([^<]+)<\/span>/g)].map(m => m[1]);
assert.equal(labels.length, 9, '9 rótulos com classe tab-lb');
assert.ok(labels.every(l => l.length <= 8), 'rótulo longo demais: ' + labels.join(','));
assert.ok(nav.includes('aria-label="Calendário"') && nav.includes('aria-label="Navy Test"'));

// cada aba = 1/9 da largura, sem piso de min-content
assert.match(css, /#tabbar button\{flex:1 1 0;min-width:0;/);
assert.match(css, /#tabbar \.tab-ic\{[^}]*width:32px;height:32px/);
// 344/9 ≈ 38px por aba: disco ativo 32*1.15 ≈ 37 cabe; alvo de
// toque = largura da aba × altura cheia da barra (64px)
assert.ok(32 * 1.15 <= 344 / 9);
console.log('tabbar-9-abas ok');

// Regressão v110: o badge de não-lidos é o último span da aba Recados;
// com span:last-child o rótulo herdava 18px e ficava gigante por cima
// das vizinhas (print da Eliza). Rótulo é por classe, ativo = mesmo tamanho.
assert.ok(!/#tabbar button span:last-child/.test(css), 'sem span:last-child no tabbar');
assert.match(css, /#tabbar \.tab-lb\{font-size:9px;[^}]*max-width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis;\}/);
assert.ok(!/#tabbar button\.active \.tab-lb/.test(css), 'rótulo ativo sem tamanho próprio');
console.log('tabbar-rotulo-v110 ok');
