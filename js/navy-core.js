// navy-core.js — Espelho 1:1 de src/lib/navy/navy-core.ts (app iOS).
// Núcleo ÚNICO da aba Navy Test: pontuação PRT (Guide-5A dez/2025, feminino
// 30–34), motor de progressão (MTI adaptado) e regras de sessão.
// Paridade garantida por testes com os mesmos vetores nos dois arquivos.
// Sem DOM: lógica pura. Expõe window.NavyCore (web) e module.exports (testes).
(function (global) {
  'use strict';

  var F30_34 = {
    pts:     [45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100],
    pushups: [11, 13, 15, 17, 24, 28, 35, 37, 39, 41, 43, 44],
    plank:   [58, 67, 77, 86, 106, 125, 144, 154, 163, 173, 178, 182],
    run:     [1005, 975, 945, 930, 915, 870, 810, 795, 765, 720, 705, 646],
  };
  var STANDARDS_VERSION = 'guide5a-2025-12';
  var GOAL_POINTS = 60;
  var PASS_POINTS = 45;

  function scoreMin(value, thresholds) {
    var pts = null;
    for (var i = 0; i < thresholds.length; i++) if (value >= thresholds[i]) pts = F30_34.pts[i];
    return pts;
  }
  function scoreMax(value, thresholds) {
    var pts = null;
    for (var i = 0; i < thresholds.length; i++) if (value <= thresholds[i]) pts = F30_34.pts[i];
    return pts;
  }
  function scorePushups(n) { return scoreMin(n, F30_34.pushups); }
  function scorePlank(sec) { return scoreMin(sec, F30_34.plank); }
  function scoreRun(sec) { return scoreMax(sec, F30_34.run); }

  function scoreTest(t) {
    var pushups = scorePushups(t.pushups);
    var plank = scorePlank(t.plankSec);
    var run = scoreRun(t.runSec);
    var vals = [pushups, plank, run];
    var pass = vals.every(function (v) { return v !== null && v >= PASS_POINTS; });
    var average = vals.every(function (v) { return v !== null; })
      ? Math.round(((pushups + plank + run) / 3) * 10) / 10 : null;
    var raw = [['pushups', pushups], ['plank', plank], ['run', run]];
    var weakest = raw.reduce(function (a, b) { return ((a[1] == null ? -1 : a[1]) <= (b[1] == null ? -1 : b[1])) ? a : b; })[0];
    return { pushups: pushups, plank: plank, run: run, average: average, pass: pass, weakest: weakest };
  }

  function missingTo(t, targetPts) {
    var i = F30_34.pts.indexOf(targetPts);
    if (i < 0) throw new Error('targetPts fora da tabela');
    var runDiff = Math.max(0, t.runSec - F30_34.run[i]);
    return {
      pushupsReps: Math.max(0, F30_34.pushups[i] - t.pushups),
      plankSec: Math.max(0, F30_34.plank[i] - t.plankSec),
      runSec: runDiff,
      runSecPerLap: Math.ceil(runDiff / 6),
    };
  }

  var PCT = { 1: 0.30, 2: 0.35, 3: 0.35, 4: 0.40, 5: 0.30 };
  var PCT_P = { 1: 0.40, 2: 0.45, 3: 0.45, 4: 0.50, 5: 0.40 };
  var RITMO = { 1: 1.00, 2: 0.98, 3: 0.98, 4: 0.97, 5: 1.00 };
  var LONG_MIN = { 1: 25, 2: 28, 3: 25, 4: 31, 5: 0 };
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function prescribeWeek(t, s) {
    if (s < 1 || s > 5) throw new Error('semana fora do ciclo (1..5)');
    var M = t.pushups, P = t.plankSec, T = t.runSec;
    var elevated = M < 5;
    var reps = Math.max(2, Math.round(PCT[s] * M));
    var rounds = s === 5 ? 3 : clamp(Math.ceil((6 * PCT[s] * M) / reps - 1e-6), 5, 8);
    var plankPct = (P < 90 ? PCT_P : PCT)[s];
    var plankSec = Math.max(20, 5 * Math.round((plankPct * P) / 5));
    var tiroSec = Math.round(((T * 800) / 2414) * RITMO[s]);
    return {
      week: s,
      pushStrong: elevated ? null : { reps: reps, rounds: rounds, restSec: 90 },
      pushElevated: elevated,
      plank: { sec: plankSec, rounds: s === 5 ? 3 : 6, restSec: 30 },
      run800: { count: s === 1 ? 2 : 3, targetSec: tiroSec, restSec: s === 4 ? 180 : 240 },
      longRunMin: LONG_MIN[s],
      technique: { rounds: 5, reps: Math.max(2, Math.round(0.25 * M)) },
      twoMin: { blocks: 2, targetRepsPerBlock: Math.round(0.70 * M) },
    };
  }

  function adjustSession(fb, consecutiveEasy) {
    if (fb.pain >= 4) return { kind: 'suspend', reason: 'pain' };
    if (fb.failedRounds >= 2 || fb.effort >= 9) return { kind: 'reduce_reps', by: 1 };
    if (fb.effort <= 5 && consecutiveEasy >= 1) return { kind: 'add_round' };
    return { kind: 'none' };
  }

  var WEEK_LAYOUT = {
    1: ['prt', 'rest', 'push_technique', 'run_800', 'push_strong', 'long_run', 'rest'],
    2: ['push_strong', 'run_800', 'push_technique', 'recovery', 'push_two_min', 'long_run', 'rest'],
    3: ['prt', 'rest', 'push_technique', 'run_800', 'push_strong', 'long_run', 'rest'],
    4: ['push_strong', 'run_800', 'push_technique', 'recovery', 'push_two_min', 'long_run', 'rest'],
    5: ['light', 'run_800', 'push_technique', 'rest', 'rest', 'prt', 'rest'],
  };

  function elapsedSec(startTs, nowTs) { return Math.max(0, Math.floor((nowTs - startTs) / 1000)); }
  function remainingSec(startTs, nowTs, totalSec) { return Math.max(0, totalSec - elapsedSec(startTs, nowTs)); }
  var PLANK_VOICE_MARKS = F30_34.plank.map(function (sec, i) { return { sec: sec, pts: F30_34.pts[i] }; })
    .filter(function (m) { return m.pts <= 60; });
  function runLapTargets() {
    var mph = { 45: 5.4, 50: 5.6, 60: 5.9 };
    return [45, 50, 60].map(function (pts) {
      var i = F30_34.pts.indexOf(pts);
      return { pts: pts, lapSec: Math.round(F30_34.run[i] / 6), treadmillMph: mph[pts] };
    });
  }
  function fmtTime(sec) {
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + String(s).padStart(2, '0');
  }

  var NavyCore = {
    F30_34: F30_34, STANDARDS_VERSION: STANDARDS_VERSION, GOAL_POINTS: GOAL_POINTS, PASS_POINTS: PASS_POINTS,
    scorePushups: scorePushups, scorePlank: scorePlank, scoreRun: scoreRun, scoreTest: scoreTest,
    missingTo: missingTo, prescribeWeek: prescribeWeek, adjustSession: adjustSession,
    WEEK_LAYOUT: WEEK_LAYOUT, elapsedSec: elapsedSec, remainingSec: remainingSec,
    PLANK_VOICE_MARKS: PLANK_VOICE_MARKS, runLapTargets: runLapTargets, fmtTime: fmtTime,
  };
  global.NavyCore = NavyCore;
  if (typeof module !== 'undefined' && module.exports) module.exports = NavyCore;
})(typeof window !== 'undefined' ? window : globalThis);
