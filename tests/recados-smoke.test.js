// Smoke da conversa de Recados (v97): carrega o app real num vm com stubs
// mínimos e exercita render da conversa, lacrado fechado, defeito 3
// (abrir o app não marca lido), compositor dinâmico, guardados e
// conquista. Mídia: só miniatura no HTML, arquivo cheio nunca embutido.
const fs = require('fs'), vm = require('vm'), assert = require('node:assert/strict');
const test = require('node:test');
const R = require('path').join(__dirname, '..') + '/';
const RC = require('../js/recados-core.js');

test('conversa de Recados: balões, lacrado, lido só ao abrir, guardados', () => {
function makeEl() {
  const el = {
    innerHTML: '', textContent: '', value: '', dataset: {}, style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => true },
    addEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
    setAttribute() {}, getAttribute: () => null, appendChild() {}, remove() {},
    closest: () => null, focus() {}, click() {}, scrollIntoView() {},
  };
  return el;
}
const els = {};
const storage = new Map();
const ctx = {
  console, clearTimeout, clearInterval,
  setTimeout: (...a) => { const t = setTimeout(...a); t.unref(); return t; },
  setInterval: (...a) => { const t = setInterval(...a); t.unref(); return t; },
  Date, Math, JSON, Promise, URL, encodeURIComponent, decodeURIComponent,
  btoa, atob, escape, unescape,
  navigator: { onLine: true, userAgent: 'smoke' },
  location: { hash: '', pathname: '/casal-navy/', search: '', origin: 'http://x' },
  history: { replaceState() {} },
  localStorage: {
    getItem: k => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: k => storage.delete(k),
  },
  document: {
    querySelector: s => (els[s] = els[s] || makeEl()),
    querySelectorAll: () => [],
    getElementById: id => (els['#' + id] = els['#' + id] || makeEl()),
    addEventListener() {}, createElement: () => makeEl(),
    body: makeEl(), documentElement: { scrollHeight: 2000 }, hidden: false,
    activeElement: null,
  },
  crypto: require('crypto').webcrypto,
  fetch: () => Promise.reject(new Error('offline smoke')),
  alert() {}, prompt: () => '', confirm: () => true,
  AudioContext: undefined, Notification: undefined,
};
ctx.addEventListener = () => {}; ctx.removeEventListener = () => {};
ctx.innerWidth = 360; ctx.innerHeight = 740; ctx.devicePixelRatio = 2; ctx.scrollY = 0;
ctx.scrollTo = () => {};
ctx.matchMedia = () => ({ matches: false, addEventListener() {} });
ctx.requestAnimationFrame = fn => setTimeout(fn, 0);
ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
vm.createContext(ctx);
for (const f of ['js/plans.js', 'js/history_seed.js', 'js/captcha.js', 'js/sb.js',
                 'js/store.js', 'js/fechamento-core.js', 'js/recados-core.js',
                 'js/mural-core.js', 'js/coach-core.js',
                 'js/navy-core.js', 'js/app.js']) {
  vm.runInContext(fs.readFileSync(R + f, 'utf8'), ctx, { filename: f });
}
Object.defineProperty(ctx.localStorage, 'length', { get: () => storage.size });
const run = code => vm.runInContext(code, ctx);

const sealedMsg = RC.encodeSealed('segredo do lacrado 💌', 'checkin', { now: new Date() });
const winMsg = RC.encodeWin({ key: 'gym-2026-12-10', d: '2026-12-10', title: 'Treino concluído',
  label: 'Plano C', vol: 12340, dur: 52, ex: 6 });
run(`Store.user = { id: 'tony', name: 'Tony Assef' }; Store.mode = 'local';
     S.plan = { name: 'Rotação A–F', days: PLAN_6DAY }; S.meta = {}; S.logs = [];
     S.draft = null; S.todayDate = todayISO(); S.screen = 'hoje'; S.recMode = 'chat'; S.mural = []; S.muralState = 'ok';
     S.checkins = []; S.summaries = []; S.reactions = [
       { id: 'r1', note_id: 'n1', user_id: 'eliza', user_name: 'Elizama', emoji: '❤️' }];
     S.notes = [
       { id: 'n3', from_user_id: 'eliza', from_name: 'Elizama Aguilar', to_name: 'Antonio',
         message: ${JSON.stringify(sealedMsg)}, created_at: new Date().toISOString() },
       { id: 'n2', from_user_id: 'tony', from_name: 'Tony Assef', to_name: 'Eliza',
         message: ${JSON.stringify(winMsg)}, created_at: new Date(Date.now() - 60000).toISOString() },
       { id: 'n1', from_user_id: 'eliza', from_name: 'Elizama Aguilar', to_name: 'Antonio',
         message: 'Bom treino, amor! 💪', media_path: 'eliza/foto1.jpg', media_type: 'photo',
         created_at: new Date(Date.now() - 120000).toISOString() },
     ];`);

// render em segundo plano (abrir o app): NÃO marca lido (defeito 3)
run(`renderRecados()`);
let html = els['#recados-content'].innerHTML;
assert.equal(storage.get('cn_notes_seen'), undefined, 'render de fundo não marca lido');
assert.match(html, /bubble theirs/, 'balão dela à esquerda');
assert.match(html, /bubble mine win/, 'cartão de conquista dele à direita');
assert.match(html, /12\.340 lbs/, 'número real da conquista');
assert.match(html, /Recado lacrado de Eliza/, 'envelope do lacrado');
assert.doesNotMatch(html, /segredo do lacrado/, 'texto lacrado não aparece antes de abrir');
assert.match(html, /Escreva para a Eliza/, 'compositor com nome dinâmico do parceiro');
assert.doesNotMatch(html, /Para quem/, 'campo Para quem sumiu');
assert.match(html, /data-thumb="eliza\/foto1\.thumb\.jpg"/, 'só a miniatura leve no render (defeito 5)');
assert.doesNotMatch(html, /src="eliza\/foto1\.jpg"/, 'foto cheia nunca embutida');
assert.match(html, /chat-react[^>]*>❤️</, 'reação só o emoji no canto do balão');
assert.match(html, /data-idea=/, 'frases prontas com data-idea (defeito 1)');
assert.match(html, /composer-plus/, 'botão + do compositor');
assert.match(html, /data-rm="chat"[^>]*>💌 Chat</, 'pílula Chat');
assert.match(html, /data-rm="mural"[^>]*>📌 Mural</, 'pílula Mural');
assert.match(html, /data-rm="coach"[^>]*>⚓ Chief Coach</, 'pílula Coach');
assert.doesNotMatch(html, /data-rm="guardados"/, 'Guardados não é pílula');
assert.match(html, /Silenciar/, 'toggle de silenciar no Chat');

// abrir a conversa de verdade: marca lido o visível, lacrado continua não-lido
run(`S.screen = 'recados'; _recadosOpened = true; renderRecados({ scrollBottom: true })`);
const seen = JSON.parse(storage.get('cn_notes_seen') || '[]');
assert.ok(seen.includes('n1'), 'recado visto marcado como lido');
assert.ok(!seen.includes('n3'), 'lacrado fechado não conta como lido');

// rascunho do compositor sobrevive a re-render (defeito 2)
run(`_composer.text = 'rascunho importante'; renderRecados()`);
html = els['#recados-content'].innerHTML;
assert.match(html, /rascunho importante/, 'rascunho preservado no re-render');
assert.match(html, /chat-phrases hidden/, 'frases somem com texto escrito');
run(`_composer.text = ''`);

// guardados: salvo + grade de fotos com miniatura
run(`S.meta.recados = { saved: ['n1'], pinned: 'n1', opened: [], pushOpened: [] };
     S.recMode = 'guardados'; renderRecados()`);
html = els['#recados-content'].innerHTML;
assert.match(html, /Bom treino, amor/, 'recado guardado listado');
assert.match(html, /saved-grid/, 'grade de fotos nos Guardados');
assert.match(html, /data-thumb="eliza\/foto1\.thumb\.jpg"/, 'grade só com miniatura');

// incentivo rápido quando ela está treinando
run(`S.recMode = 'chat';
     S.checkins = [{ user_id: 'eliza', user_name: 'Elizama', type: 'in',
       created_at: new Date().toISOString() }];
     renderRecados()`);
html = els['#recados-content'].innerHTML;
assert.match(html, /está treinando agora/, 'atalho de incentivo visível');
assert.match(html, /💪 Força, amor!/, 'incentivo de um toque');
assert.match(html, /❤️ Orgulho de você/);
assert.match(html, /🔥 Arrasa!/);

// mural: post-its, arquivo, guardados no fim, rodapé novo post-it
run(`S.recMode = 'mural'; S.muralState = 'ok';
     S.mural = Array.from({ length: 14 }, (_, i) => ({
       id: 'mp' + i, author_id: i % 2 ? 'eliza' : 'tony',
       author_name: i % 2 ? 'Elizama Aguilar' : 'Tony Assef',
       text: 'post-it numero ' + i, media_path: '', kind: 'postit',
       reactions: i === 0 ? { eliza: '❤️' } : {},
       created_at: new Date(Date.now() - i * 864e5).toISOString(),
     }));
     renderRecados()`);
html = els['#recados-content'].innerHTML;
assert.match(html, /post-it numero 0/, 'post-it mais novo visível');
assert.match(html, /Arquivo \(2 post-its/, 'mais antigos vão pro Arquivo recolhido');
assert.match(html, /\+ Novo post-it/, 'rodapé do Mural');
assert.match(html, /id="goto-guardados"/, 'Guardados é link no topo do Mural (v123)');
assert.match(html, /data-mural-react="mp0"/, 'reação só emoji no post-it');
assert.ok(html.indexOf('goto-guardados') < html.indexOf('post-it numero 0'), 'link antes dos post-its (v123: dono não achava no fim)');

// mural aguardando ativação: erro honesto, sem fingir
run(`S.muralState = 'unavailable'; S.mural = []; renderRecados()`);
html = els['#recados-content'].innerHTML;
assert.match(html, /Mural aguardando ativação/);
assert.doesNotMatch(html, /post-it numero/);

// coach: Chief Coach, campo + microfone (sem voz neste stub: aviso honesto)
run(`S.recMode = 'coach'; renderRecados()`);
html = els['#recados-content'].innerHTML;
assert.match(html, /Chief Coach/);
assert.doesNotMatch(html, /Coach Jarvis|coach-chat|paywall/i);
assert.match(html, /id="coach-in"/, 'campo de pergunta no rodapé');
assert.match(html, /id="coach-mic" disabled/, 'microfone desabilitado sem Web Speech');
assert.match(html, /Voz não disponível neste navegador/, 'aviso honesto de voz');

// linha discreta de conquista no Chat (cartão mora no Mural)
const winLineMsg = RC.encodeWinLine({ key: 'gym-x', title: 'Treino concluído', label: 'Plano C' });
run(`S.notes = [{ id: 'nw', from_user_id: 'eliza', from_name: 'Elizama Aguilar', to_name: 'Antonio',
       message: ${JSON.stringify(winLineMsg)}, created_at: new Date().toISOString() }];
     S.recMode = 'chat'; renderRecados()`);
html = els['#recados-content'].innerHTML;
assert.match(html, /chat-winline/, 'linha discreta, não balão');
assert.match(html, /foi pro Mural/);

// silenciado: sem banner no Hoje
run(`S.meta.recados.muted = true; S.checkins = [];`);
assert.equal(run(`noteBanner()`), '', 'silenciado não mostra banner');
run(`S.meta.recados.muted = false;`);

// banner do Hoje não revela lacrado
run(`S.checkins = [];
     S.notes = [{ id: 'n3', from_user_id: 'eliza', from_name: 'Elizama Aguilar', to_name: 'Antonio',
       message: ${JSON.stringify(sealedMsg)}, created_at: new Date().toISOString() }];`);
const banner = run(`noteBanner()`);
assert.match(banner, /Recado lacrado/, 'banner mostra envelope, não o texto');
assert.doesNotMatch(banner, /segredo/);
});
