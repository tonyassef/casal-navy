// Regressão v112 (frente D): overflow horizontal — dimensões vêm
// da tela do aparelho (390px iPhone / 344px Fold fechado), nunca
// de medida fixa que estoure. Print da Eliza: "Data do treino"
// vazando pra direita do cartão + pílulas fora do enquadramento.
const fs = require('fs'), assert = require('node:assert/strict');
const css = fs.readFileSync(__dirname + '/../css/style.css', 'utf8');
const nt = fs.readFileSync(__dirname + '/../css/navytest.css', 'utf8');
const app = fs.readFileSync(__dirname + '/../js/app.js', 'utf8');
const navy = fs.readFileSync(__dirname + '/../js/navytest.js', 'utf8');

// 1) data/hora do iOS Safari: sem appearance:none o campo ignora
//    width:100% e nasce mais largo que o cartão (o print).
assert.match(css, /input\[type="date"\][^{]*\{[^}]*-webkit-appearance:none;appearance:none;display:block;min-height:48px;\}/);
assert.match(css, /input\[type="datetime-local"\]/);
assert.match(nt, /input\.nt-input\[type="date"\]\{-webkit-appearance:none/);
// todos os campos de data do app caem na regra global
for (const id of ['hoje-logdate', 'pe-d', 'bm-d', 'sealed-at'])
  assert.ok(app.includes(`id="${id}"`), 'campo de data sumiu: ' + id);
assert.ok(navy.includes('id="nt-test-date"'));

// 2) teto global: nenhum campo/mídia passa do cartão
assert.match(css, /input,select,textarea\{max-width:100%;min-width:0;\}/);
assert.match(css, /img,video,canvas,svg\{max-width:100%;\}/);
// cinto de segurança (não é a correção, é o cinto)
assert.match(css, /html,body\{overflow-x:clip;\}/);

// 3) filhos flex encolhem (select/input não empurram a linha):
//    Finalização (row2 de selects), editor, Coach, abas do login
assert.match(css, /\.row2>\*[^}]*min-width:0;\}/);
assert.match(nt, /\.nt-row>\*[^}]*min-width:0;\}/);

// 4) grades encolhem abaixo do min-content do input
assert.match(css, /\.setrow\{grid-template-columns:30px minmax\(0,1fr\) minmax\(0,1fr\) 34px 34px 44px;\}/);
assert.match(css, /\.setrow\.cols5\{grid-template-columns:26px( minmax\(0,1fr\))+ 32px 32px 40px;\}/);
assert.match(css, /\.cal-grid\{grid-template-columns:repeat\(7,minmax\(0,1fr\)\);/);
assert.match(nt, /\.nt-setrow\{grid-template-columns:30px minmax\(0,1fr\) minmax\(0,1fr\) 44px;\}/);

// 5) pílulas de descanso fluidas: padding/número vêm da tela.
//    Aritmética do pior caso (344px, modal do editor):
//    modal útil 344-32=312; padding clamp(12,6vw,30)=20,6/lado;
//    linha = botão ~54 + número min(118,32vw)=110 + botão ~54
//    + gaps 28 = 246 <= 312-41=271 ✓ (antes: 274 > 252, vazava)
assert.match(css, /\.rest-korpus\{padding:14px clamp\(12px,6vw,30px\) 8px;\}/);
assert.match(css, /#rest-time,\.rest-num\{min-width:min\(118px,32vw\);/);
assert.match(nt, /\.nt-pill\{padding:16px clamp\(14px,7vw,34px\) 20px;\}/);
assert.match(nt, /\.nt-pill-num\{min-width:min\(118px,32vw\);/);
for (const W of [344, 390]) {
  const modal = W - 32, pad = Math.min(30, Math.max(12, 0.06 * W));
  const num = Math.min(118, 0.32 * W);
  const step = 2 * Math.min(18, Math.max(10, 0.045 * W)) + 30; // "−10" ~30px
  assert.ok(2 * step + num + 28 <= modal - 2 * pad,
    `pílula do editor não cabe em ${W}px`);
  // tabbar: 9 abas, disco ativo 32*1.15 cabe em 1/9 da tela
  assert.ok(32 * 1.15 <= W / 9, `tabbar não cabe em ${W}px`);
  // balão do chat: piso do conteúdo <= 79% da linha útil
  assert.ok(Math.min(240, 0.62 * W) + 24 <= 0.79 * (W - 28),
    `balão de conquista não cabe em ${W}px`);
}

// 6) nenhuma largura fixa maior que a menor tela (344px):
//    fixo só ícone/botão pequeno; resto é %, vw, clamp ou max-width
for (const [nome, bruto] of [['style.css', css], ['navytest.css', nt]]) {
  const texto = bruto.replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@media[^{]+\{/g, '{'); // breakpoint não é largura de elemento
  for (const m of texto.matchAll(/(?<![-\w])width:\s*(\d+)px/g))
    assert.ok(+m[1] <= 112, `${nome}: width fixa ${m[1]}px estoura tela estreita`);
  for (const m of texto.matchAll(/min-width:\s*(\d+)px/g))
    assert.ok(+m[1] <= 92, `${nome}: min-width fixa ${m[1]}px sem teto de tela`);
}

// 7) texto longo sem espaço quebra em vez de vazar (e-mail/link)
assert.match(css, /body\{overflow-wrap:break-word;\}/);
assert.match(css, /\.kv>\*\{min-width:0;overflow-wrap:anywhere;\}/);
assert.match(css, /\.badge\{white-space:nowrap;\}/);

console.log('overflow-v112 ok');
