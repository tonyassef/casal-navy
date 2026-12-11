// Fixar no Mural (v123): mensagem dela também vira post-it, com
// autoria; Guardados/Fixar no topo do Chat/Fixar no Mural são
// ações distintas e nomeadas — nada marca e some.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const M = require('../js/mural-core.js');

test('noteToPostIt: mensagem dela leva autoria, a minha não', () => {
  assert.equal(M.noteToPostIt('Foca que o shape vem! 😍', 'Eliza', false),
    'Eliza: “Foca que o shape vem! 😍”');
  assert.equal(M.noteToPostIt('Arrasa hoje!', 'Tony', true), 'Arrasa hoje!');
  assert.equal(M.noteToPostIt('', 'Eliza', false), '');
  const longo = M.noteToPostIt('palavra '.repeat(40), 'Eliza', false);
  assert.ok(longo.length <= 120, longo.length);
  assert.match(longo, /^Eliza: “/);
});

test('alreadyOnMural: não duplica o mesmo post-it', () => {
  const posts = [{ id: '1', text: 'Eliza: “Foca!”' }];
  assert.equal(M.alreadyOnMural(posts, 'Eliza: “Foca!”'), true);
  assert.equal(M.alreadyOnMural(posts, 'Outra'), false);
  assert.equal(M.alreadyOnMural([], 'x'), false);
});

test('ações do balão: nomes claros e Fixar no Mural sem exigir ser meu', () => {
  const app = fs.readFileSync('js/app.js', 'utf8');
  assert.match(app, /Guardar só pra mim/);
  assert.match(app, /Fixar no topo do Chat/);
  assert.match(app, /📌 Fixar no Mural/);
  assert.doesNotMatch(app, /Publicar no mural/);
  // a condição antiga (só mensagem própria) não pode voltar
  assert.doesNotMatch(app, /mine && v\.parsed\.kind !== 'sealed'[^)]*data-act="mural"/s);
  assert.match(app, /function fixarNoMural\(n\)/);
  assert.match(app, /data-saved-mural/);
  // Guardados visível no topo do Mural, com contagem
  assert.match(app, /Guardados só pra você/);
  const muralFn = app.slice(app.indexOf('function muralHTML()'));
  assert.ok(muralFn.indexOf('guardadosLink + grid') > -1, 'link antes da grade');
});
