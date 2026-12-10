// Smoke do cartão Fechamento: carrega o app real num vm com stubs mínimos de DOM e exercita
// o cartão Fechamento (render, marcar série, descanso, persistência,
// preenchimento da Finalização, sem diagnóstico, tudo feito).
const fs = require('fs'), vm = require('vm'), assert = require('node:assert/strict');
const test = require('node:test');
const R = require('path').join(__dirname, '..') + '/';

test('cartão Fechamento: render, séries, descanso, persistência e Finalização', () => {
function makeEl() {
  const el = {
    innerHTML: '', textContent: '', value: '', dataset: {}, style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
    setAttribute() {}, getAttribute: () => null, appendChild() {}, remove() {},
    closest: () => null, focus() {}, click() {},
  };
  return el;
}
const els = {};
const storage = new Map();
const ctx = {
  console, clearTimeout, clearInterval,
  // timers do app (descanso/tick) não podem segurar o processo do teste
  setTimeout: (...a) => { const t = setTimeout(...a); t.unref(); return t; },
  setInterval: (...a) => { const t = setInterval(...a); t.unref(); return t; },
  Date, Math, JSON, Promise, URL, encodeURIComponent, decodeURIComponent,
  navigator: { onLine: true, userAgent: 'smoke' },
  location: { hash: '', pathname: '/', search: '', origin: 'http://x' },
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
    body: makeEl(), documentElement: makeEl(), hidden: false,
  },
  crypto: require('crypto').webcrypto,
  fetch: () => Promise.reject(new Error('offline smoke')),
  alert() {}, prompt: () => '', confirm: () => true,
  AudioContext: undefined, Notification: undefined,
};
ctx.addEventListener = () => {}; ctx.removeEventListener = () => {};
ctx.innerWidth = 360; ctx.innerHeight = 740; ctx.devicePixelRatio = 2;
ctx.matchMedia = () => ({ matches: false, addEventListener() {} });
ctx.requestAnimationFrame = fn => setTimeout(fn, 0);
ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
vm.createContext(ctx);
for (const f of ['js/plans.js', 'js/history_seed.js', 'js/captcha.js', 'js/sb.js',
                 'js/store.js', 'js/fechamento-core.js', 'js/navy-core.js', 'js/app.js']) {
  vm.runInContext(fs.readFileSync(R + f, 'utf8'), ctx, { filename: f });
}
// Object.keys(localStorage) no fechPersist precisa enxergar as chaves:
Object.defineProperty(ctx.localStorage, 'length', { get: () => storage.size });

const run = code => vm.runInContext(code, ctx);

// estado mínimo: usuária logada, meta vazia, sem rascunho, sem log
run(`Store.user = { id: 'u1', name: 'Eliza' }; Store.mode = 'local';
     S.plan = { name: 'Rotação A–F', days: PLAN_6DAY }; S.meta = {}; S.logs = []; S.draft = null; S.todayDate = '2026-12-10';`);

// --- sem diagnóstico, Plano C semana 2: prancha pendente + mobilidade fixa
let html = run(`navyFechamentoCard({ week: 2, done: false }, { day: 'Plano C' })`);
assert.match(html, /Fechamento PRT · Semana 2 de 5/);
assert.match(html, /Prancha de antebraço/);
assert.match(html, /fech-semalvo">sem alvo</);
assert.match(html, /6 séries · descanso 30s/);
assert.match(html, /O alvo sai do diagnóstico PRT · Ver ›/);
assert.match(html, /id="fech-action">Fazer série 1</);
assert.equal((html.match(/data-fech-sq/g) || []).length, 6, '6 quadradinhos da prancha');
assert.doesNotMatch(html, /aba Navy ⚓<\/button>/, 'não manda pra aba Navy');
// ok render sem diagnóstico (C)');

// marcar série 1: persiste local, preenche Abs no rascunho, inicia descanso
run(`fechSetDone(0, 0, true)`);
const saved = JSON.parse(storage.get('cn_fechamento_u1_2026-12-10_C'));
assert.equal(saved.ex[0].done[0], true, 'persistiu no aparelho');
assert.equal(run(`S.draft.abs.done`), true);
assert.equal(run(`S.draft.abs.exercise`), 'Prancha');
assert.equal(run(`S.draft.abs.sets`), '1');
assert.equal(run(`restTimer && restTimer.total`), 30, 'descanso de 30s iniciado');
assert.match(run(`restTimer.label`), /Fechamento · próxima: Prancha/);
html = run(`fechCardHtml()`);
assert.match(html, /fech-sq done/);
assert.match(html, /faltam <b id="fech-rest-left">/);
assert.match(html, /id="fech-action">Fazer série 2</);
// ok marcar série + descanso + Abs + persistência');

// desmarcar limpa o Abs que o fechamento preencheu
run(`stopRestTimer(); fechSetDone(0, 0, false)`);
assert.equal(run(`S.draft.abs.done`), false);
// ok desmarcar limpa preenchimento');

// --- com diagnóstico (ciclo + teste no localStorage do Navy), Plano E: fases
storage.set('navytest_v1_u1', JSON.stringify({
  cycle: { created_at: '2026-12-01T12:00:00Z' },
  tests: [{ is_valid: true, pushups: 8, plank_s: 55, run_s: 1060 }],
  sessions: [],
}));
run(`S.draft = null; _navyStateCache = { raw: null, state: null };`);
html = run(`navyFechamentoCard({ week: 2, done: false }, { day: 'Plano E' })`);
assert.match(html, /22 min · 17 leve \+ 5 firme/);
assert.match(html, /fech-phase firm" style="flex:5">5 min firme</);
assert.match(html, /id="fech-action">Começar corrida</);
assert.doesNotMatch(html, /sem alvo|diagnóstico PRT · Ver/);
run(`fechAction()`); // começa
assert.match(run(`fechCardHtml()`), /id="fech-action">Concluir corrida</);
run(`fechAction()`); // conclui (toque rápido: vale o alvo)
html = run(`fechCardHtml()`);
assert.match(html, /fechamento feito/);
assert.match(html, /Corrida contínua ✓/);
assert.equal(run(`S.draft.cardio.done`), true);
assert.equal(run(`S.draft.cardio.machine`), 'Esteira');
assert.equal(run(`S.draft.cardio.minutes`), '22');
// ok corrida contínua: fases, começar/concluir, Cardio preenchido, resumo');

// --- peso já concluído + fechamento depois: mescla no log, sem apagar peso
run(`S.draft = null;
     S.logs = [{ id: 'log1', log_date: '2026-12-10', day_label: 'Plano B',
       entries: [{ name: 'Supino', doneSets: 4 }], notes: '' }];
     Store.saveLog = async (log) => { globalThis.__savedLog = log; return log.id; };`);
html = run(`navyFechamentoCard({ week: 2, done: false }, { day: 'Plano B' })`);
assert.match(html, /5 tiros · descanso 1:30/);
assert.match(html, /2:52 por tiro/);
assert.match(html, /id="fech-action">Fazer tiro 1</);
for (let n = 0; n < 5; n++) run(`fechSetDone(0, ${n}, true); stopRestTimer();`);
const savedLog = run(`__savedLog`);
assert.ok(savedLog, 'salvou no registro do dia');
assert.equal(savedLog.entries[0].name, 'Supino', 'peso preservado');
const cardio = savedLog.entries.find(e => e.kind === 'cardio');
assert.deepEqual({ machine: cardio.machine, minutes: cardio.minutes }, { machine: 'Esteira', minutes: 22 });
assert.equal(run(`S.draft`), null, 'não criou rascunho por cima do treino concluído');
// ok tiros pós-concluir: mescla no log sem apagar o peso');

// --- reabrir o app: estado volta do localStorage
run(`_fech = null; S.meta = {}; S.draft = null;`);
html = run(`navyFechamentoCard({ week: 2, done: false }, { day: 'Plano B' })`);
assert.match(html, /fechamento feito/, 'progresso sobreviveu a fechar/abrir');
// ok persistência ao reabrir');


});
