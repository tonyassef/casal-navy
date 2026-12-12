// v130 (vídeo do dono 11/12): toque no exercício abre DIRETO a
// folha (web já era assim — trava), voltar fecha pra Hoje e o
// boneco anatômico é pré-carregado na abertura.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const app = fs.readFileSync('js/app.js', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');

test('toque no exercício da Hoje abre a folha direto', () => {
  assert.match(app, /#hoje-content \.ex'\)\.forEach\(el => el\.addEventListener\('click', \(\) => openExercise\(\+el\.dataset\.ex\)\)\)/);
});
test('boneco pré-carregado (idle + preload no HTML)', () => {
  assert.match(app, /preloadBodyAssets/);
  assert.match(app, /loadBodySide\('front'\)/);
  assert.match(html, /rel="preload" as="image" href="img\/body\/body2_frente_base\.png"/);
});
test('versão v130 no SW e na Conta', () => {
  assert.match(sw, /const CACHE = 'casal-navy-v130';/);
  assert.match(app, /APP_VERSION = 'v130'/);
});
