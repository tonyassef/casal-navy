// Cache local fase 1 (v128): getLogs/getPlan abrem do guardado
// (localStorage) e atualizam atrás — SWR 1:1 com o Expo.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');

const store = fs.readFileSync('js/store.js', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');
const app = fs.readFileSync('js/app.js', 'utf8');

test('getLogs: guardado volta na hora, rebusca atrás depois de 60s', () => {
  assert.match(store, /async getLogs\(\) \{[\s\S]*?c0\.logs[\s\S]*?_getLogsRemote\(\)\.catch/);
  assert.match(store, /Date\.now\(\) - \(c0\.logsAt \|\| 0\) > 60 \* 1000/);
  assert.match(store, /logs: rows, logsAt: Date\.now\(\)/);
});

test('getPlan: guardado volta na hora, rebusca atrás depois de 5 min', () => {
  assert.match(store, /async getPlan\(\) \{[\s\S]*?c0\.plan[\s\S]*?_getPlanRemote\(\)\.catch/);
  assert.match(store, /Date\.now\(\) - \(c0\.planAt \|\| 0\) > 5 \* 60 \* 1000/);
  assert.match(store, /plan: pl, planAt: Date\.now\(\)/);
});

test('salvar treino/plano carimba o guardado (invalidação)', () => {
  assert.match(store, /c\.logs = logs; c\.logsAt = Date\.now\(\);/);
  assert.match(store, /c\.planAt = Date\.now\(\);/);
});

test('versão v129 no SW e na Conta', () => {
  assert.match(sw, /const CACHE = 'casal-navy-v130';/);
  assert.match(app, /APP_VERSION = 'v130'/);
});
