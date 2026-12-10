// Frente 3 (v98): smoke de render da jornada Navy Test — carrega o
// navytest.js real num vm com stubs e confere painel/Meu ciclo/Evolução/
// Técnica/comemoração nos cenários dos defeitos (ciclo no meio da semana,
// diagnóstico marcando o dia 0, barra parada sem treino).
const fs = require('fs'), vm = require('vm'), assert = require('node:assert/strict');
const test = require('node:test');
const R = require('path').join(__dirname, '..') + '/';

function makeCtx() {
  const els = {};
  const storage = new Map();
  const makeEl = () => ({
    innerHTML: '', textContent: '', value: '', dataset: {}, style: {},
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      toggle(c, on) { on ? this._s.add(c) : this._s.delete(c); },
      contains(c) { return this._s.has(c); },
    },
    addEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
    setAttribute() {}, appendChild() {}, click() {}, offsetWidth: 100,
  });
  const ctx = {
    console, clearTimeout, clearInterval,
    setTimeout: (...a) => { const t = setTimeout(...a); t.unref(); return t; },
    setInterval: (...a) => { const t = setInterval(...a); t.unref(); return t; },
    Date, Math, JSON, Promise, URL, encodeURIComponent, decodeURIComponent,
    navigator: { onLine: true, userAgent: 'smoke', vibrate: () => { ctx._vibrated = true; } },
    location: { hash: '', pathname: '/', search: '', origin: 'http://x' },
    localStorage: {
      getItem: k => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: k => storage.delete(k),
      key: i => [...storage.keys()][i] || null,
      get length() { return storage.size; },
    },
    document: {
      querySelector: s => (els[s] = els[s] || makeEl()),
      querySelectorAll: () => [],
      getElementById: id => els['#' + id] || null,
      createElement: () => makeEl(),
      body: { appendChild: el => { els['#' + el.id] = el; } },
      addEventListener() {},
    },
    crypto: require('crypto').webcrypto,
    // helpers do app.js (stubs fiéis ao contrato)
    $: s => (els[s] = els[s] || makeEl()),
    $$: () => [],
    esc: v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;'),
    toast: () => {},
    todayISO: d => {
      if (!d) return '2026-12-14'; // segunda-feira fixa do cenário
      const p = n => String(n).padStart(2, '0');
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    },
    Store: { user: { id: 'u1', name: 'Eliza' } },
    SB: { ready: false, token: null },
    S: { screen: 'navy', todayIdx: 2, plan: { days: ['A', 'B', 'C', 'D', 'E', 'F'].map(l => ({ day: 'Plano ' + l })) } },
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  for (const f of ['js/navy-core.js', 'js/navy-videos.js', 'js/navytest.js']) {
    vm.runInContext(fs.readFileSync(R + f, 'utf8'), ctx, { filename: f });
  }
  ctx._els = els;
  ctx._run = code => vm.runInContext(code, ctx);
  return ctx;
}

test('jornada: painel, Meu ciclo, Evolução, Técnica e comemoração', () => {
  const ctx = makeCtx();
  const run = ctx._run;
  // Ciclo criado quarta 09/12, diagnóstico quinta 10/12 (14 / 1:15 / 16:50),
  // simulado domingo 13/12 (16 / 1:22 / 15:50), sessão sábado 12/12.
  // Hoje = segunda 14/12: dia 4 do ciclo, semana 1, flexão forte.
  run(`NT.loaded = true;
    NT.cycle = { id: 'c1', test_date: '2027-04-01', created_at: '2026-12-09T10:00:00Z', goal_points: 60 };
    NT.tests = [
      { id: 't2', kind: 'simulated', taken_on: '2026-12-13', pushups: 16, plank_s: 82, run_s: 950, is_valid: true },
      { id: 't1', kind: 'diagnostic', taken_on: '2026-12-10', pushups: 14, plank_s: 75, run_s: 1010, is_valid: true },
    ];
    NT.sessions = [{ id: 's1', planned_on: '2026-12-12', status: 'done', kind: 'push_technique' }];
    NT.view = 'dash'; renderNavy();`);
  const dash = ctx._els['#navy-content'].innerHTML;
  assert.match(dash, /<b>108<\/b>/, 'contagem grande pra prova de 01/04/2027');
  assert.match(dash, /dias pra prova/);
  assert.equal((dash.match(/nt-port[ "]/g) || []).length, 5, '5 portos');
  assert.match(dash, /3 de 26 treinos feitos/, 'progresso só com treino feito');
  assert.match(dash, /Treino de hoje/);
  assert.match(dash, /Flexão forte \+ prancha/, 'painel e ciclo concordam: semana 1, flexão forte');
  assert.equal((dash.match(/nt-btn gold/g) || []).length, 1, 'um único botão dourado');
  assert.match(dash, /Faltam 1 flexão, 4s de prancha e 20s na corrida pra sua meta de 60/);
  assert.doesNotMatch(dash, /reprovaria|ela passaria|substituído/);
  assert.match(dash, /diagnóstico: 14 reps/);
  assert.match(dash, /\+2 reps desde o diagnóstico/);
  assert.match(dash, /falta 1 flexão pro próximo degrau \(60 pts\)/);
  assert.match(dash, /nt-pillnav[^>]*>🗓️ Meu ciclo/);
  assert.match(dash, /nt-pillnav[^>]*>⚓ Simulados/);
  assert.equal(run('ntWeek()'), 1);
  assert.equal(run('ntTodayKind()'), 'push_strong');
  assert.equal(run('ntAnchorISO()'), '2026-12-10');

  run(`NT.view = 'ciclo'; renderNavy();`);
  const ciclo = ctx._els['#navy-content'].innerHTML;
  assert.doesNotMatch(ciclo, /substituído pelo Navy/);
  assert.match(ciclo, /Peso Plano [A-F] inteiro \+ PRT extra depois/);
  assert.match(ciclo, /nt-cycle-day state-today is-today[^>]*data-date="2026-12-14"/);
  assert.match(ciclo, /data-date="2026-12-10"[\s\S]*?Diagnóstico PRT/, 'dia 0 é o diagnóstico');
  assert.equal((ciclo.match(/<details[^>]* open>/g) || []).length, 1, 'só a semana atual expandida');
  assert.match(ciclo, /⚓ feito/, 'dia feito com âncora dourada');

  run(`NT.view = 'evo'; renderNavy();`);
  const evo = ctx._els['#navy-content'].innerHTML;
  assert.equal((evo.match(/<svg class="nt-chart"/g) || []).length, 3, 'uma linha por prova');
  assert.match(evo, /meta 60 · 17 reps/);
  assert.match(evo, /Diagnóstico 14 reps → hoje 16 reps/);
  assert.doesNotMatch(evo, /REPROVA/);

  run(`NT.view = 'tec'; renderNavy();`);
  const tec = ctx._els['#navy-content'].innerHTML;
  assert.match(tec, /i\.ytimg\.com\/vi\/[\w-]+\/hqdefault\.jpg/, 'miniaturas do YouTube');
  assert.match(tec, /O que invalida na prova/);

  // comemoração: âncora + vibração, com número vs diagnóstico
  run(`ntCelebrateAfterSave({ title: 'Treino feito ⚓', detail: 'x',
    currentPrt: { pushups: 18, plankSec: 90, runSec: 925 }, currentId: 'novo',
    goalBefore: false, wasWeekComplete: false, week: 1 });`);
  const cel = ctx._els['#nt-celebrate'];
  assert.ok(cel && cel.classList.contains('show'), 'comemoração visível');
  assert.match(cel.innerHTML, /Meta de 60 atingida/);
  assert.match(cel.innerHTML, /18 flexões — no diagnóstico eram 14/);
  assert.equal(ctx._vibrated, true);
});

test('sem diagnóstico: estado honesto, nenhum número inventado, barra em 0', () => {
  const ctx = makeCtx();
  const run = ctx._run;
  run(`NT.loaded = true;
    NT.cycle = { id: 'c1', test_date: '2027-04-01', created_at: '2026-11-14T10:00:00Z', goal_points: 60 };
    NT.tests = []; NT.sessions = []; NT.view = 'dash'; renderNavy();`);
  const dash = ctx._els['#navy-content'].innerHTML;
  assert.match(dash, /Faça o diagnóstico/);
  assert.match(dash, /nenhum número seu é inventado/);
  assert.doesNotMatch(dash, /Faltam \d|diagnóstico: \d/);
  // 30 dias de calendário sem treino: a barra continua em 0 (defeito 5)
  assert.match(dash, /0 de 26 treinos feitos · 0% do caminho/);
});
