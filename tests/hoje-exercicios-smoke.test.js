// Smoke da lista de exercícios da Hoje (v101): igual à do KORPUS —
// topo X de Y + %, mini boneco com músculo, pílula do músculo,
// pílulas coloridas de técnica, PRÓXIMO/Iniciar, play circular e
// barrinha de segmentos por série com estado real do rascunho.
const fs = require('fs'), vm = require('vm'), assert = require('node:assert/strict');
const test = require('node:test');
const R = require('path').join(__dirname, '..') + '/';

test('lista de exercícios da Hoje no padrão KORPUS/Navy', () => {
  function makeEl() {
    return {
      innerHTML: '', textContent: '', value: '', dataset: {}, style: {},
      classList: { add() {}, remove() {}, toggle() {}, contains: () => true },
      addEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
      setAttribute() {}, getAttribute: () => null, appendChild() {}, remove() {},
      closest: () => null, focus() {}, click() {}, scrollIntoView() {},
    };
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
                   'js/navy-core.js', 'js/app.js']) {
    vm.runInContext(fs.readFileSync(R + f, 'utf8'), ctx, { filename: f });
  }
  const run = code => vm.runInContext(code, ctx);

  // Plano E (Peito/Ombro/Tríceps), 1º exercício com 2 de 4 séries feitas
  run(`Store.user = { id: 'tony', name: 'Tony Assef' }; Store.mode = 'local';
       S.plan = { name: 'Rotação A–F', days: PLAN_6DAY }; S.meta = {}; S.logs = [];
       S.todayIdx = 4; S.todayDate = todayISO(); S.screen = 'hoje';
       S.checkins = []; S.notes = []; S.summaries = []; S.reactions = [];
       S.draft = { dayIdx: 4, logDate: S.todayDate, entries: {
         0: { variant: 'A', weight: '80', doneSets: [true, true, false, false], sets: '4' },
       }, cardio: {}, abs: {} };
       renderHoje();`);
  const html = els['#hoje-content'].innerHTML;

  assert.match(html, /0 de 6 exercícios/, 'topo X de Y');
  assert.match(html, /ex-list-bar/, 'barra de progresso do treino');
  assert.match(html, /PRÓXIMO/, 'selo do exercício da vez');
  assert.match(html, /Iniciar ›/, 'Iniciar no da vez');
  assert.match(html, /ex-muscle">PEITO</, 'pílula do músculo peito');
  assert.match(html, /ex-muscle">OMBROS</, 'pílula do músculo ombros');
  assert.match(html, /ex-muscle">TRÍCEPS</, 'pílula do músculo tríceps');
  assert.match(html, /ex-tech rest"[^>]*>REST-PAUSE</, 'pílula âmbar rest-pause');
  assert.match(html, /ex-tech drop"[^>]*>DROPSET</, 'pílula roxa dropset');
  assert.match(html, /ex-tech super"[^>]*>SUPERSET</, 'pílula azul superset');
  assert.match(html, /data-bodyfig="front" data-lit="Peito"/, 'mini boneco frente, peito vermelho');
  assert.match(html, /data-bodyfig="back" data-lit="Tríceps"/, 'mini boneco costas, tríceps vermelho');
  assert.equal((html.match(/class="ex-seg on"/g) || []).length, 2, '2 segmentos preenchidos (estado real)');
  /* régua do KORPUS: 2 de 4 séries = laranja → amarelo, verde só no fim */
  const segColors = [...html.matchAll(/class="ex-seg on" style="background:(rgb\([\d,]+\))/g)].map(m => m[1]);
  assert.equal(segColors.length, 2, 'segmentos com cor da régua');
  assert.notEqual(segColors[0], segColors[1], 'cor avança a cada série');
  assert.ok(!segColors.includes('rgb(34,197,94)'), 'verde só quando o exercício termina');
  assert.match(html, /aria-label="2 de 4 séries feitas"/, 'segmentos acessíveis');
  assert.match(html, /class="yt-btn" data-yt="0"/, 'play circular abre vídeo como antes');
  assert.match(html, /data-ex="0"/, 'toque no cartão continua abrindo o exercício');
});
