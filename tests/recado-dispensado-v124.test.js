// Recado dispensado não volta (v124): o "visto" morava só no
// aparelho (cn_notes_seen) e ressuscitava ao reinstalar/trocar de
// app — print do dono 10/12 ("Foca que o shape vem!" de volta na
// Hoje). Agora mora na meta do perfil (profiles.meta.recados.seen,
// servidor, por usuário), com o local como espelho/legado.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');

test('seen na meta do perfil: dispensar grava no servidor', () => {
  const app = fs.readFileSync('js/app.js', 'utf8');
  // recMeta normaliza seen (meta antiga sem o campo não quebra)
  assert.match(app, /r\.seen = Array\.isArray\(r\.seen\)/);
  // seenNotes une servidor + espelho local
  const seenFn = app.slice(app.indexOf('function seenNotes()'),
    app.indexOf('function firstUnseenNote()'));
  assert.match(seenFn, /new Set\(recMeta\(\)\.seen\)/);
  assert.match(seenFn, /SEEN_KEY/);
  // markNoteSeen grava na meta e persiste (servidor)
  assert.match(seenFn, /r\.seen = r\.seen\.concat\(sid\)\.slice\(-200\)/);
  assert.match(seenFn, /persistRecMeta\(\)/);
  // banner continua saindo do primeiro não-visto: recado novo aparece
  assert.match(app, /function firstUnseenNote\(\) \{\n  const seen = seenNotes\(\);/);
});

test('SW v124', () => {
  assert.match(fs.readFileSync('sw.js', 'utf8'), /casal-navy-v127/);
});
