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


  // ---------- Plano completo do curso (5 semanas × 7 dias) ----------
  // A tela consome esta estrutura pronta: cada dia já traz os exercícios Navy
  // com séries/alvos/descansos e a mescla com a academia. Regra do Antonio
  // (Frente 3): o peso A–F fica INTEIRO todo dia e o PRT soma como extra
  // depois — nenhum dia Navy substitui a academia, então a fila A–F anda
  // todo dia do ciclo, na ordem, sem pausa.
  var COURSE_DAY_TITLES = {
    prt: 'PRT simulado', push_strong: 'Flexão forte + prancha',
    push_technique: 'Flexão técnica + prancha', push_two_min: 'Blocos de 2 min + prancha',
    run_800: 'Tiros de 800 m', long_run: 'Corrida leve longa', recovery: 'Recovery leve',
    light: 'Dia leve', rest: 'Descanso',
  };
  var COURSE_WEEK_TITLES = {
    1: 'Diagnóstico e base', 2: 'Construção', 3: 'Simulado e ajuste',
    4: 'Pico de carga', 5: 'Reta final',
  };

  function courseDateISO(startISO, addDays) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(startISO || ''));
    if (!m) throw new Error('cycleStartISO inválido (esperado AAAA-MM-DD)');
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + addDays));
    if (addDays === 0 && (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3])) {
      throw new Error('cycleStartISO inválido (data inexistente)');
    }
    return d.toISOString().slice(0, 10);
  }
  function courseWeekday(dateISO) {
    var p = dateISO.split('-');
    return (new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay() + 6) % 7; // Seg = 0
  }
  function courseSets(count, targetReps, targetSec, distanceM, restSec) {
    var sets = [];
    for (var i = 0; i < count; i++) {
      sets.push({
        index: i + 1, targetReps: targetReps, targetSec: targetSec,
        distanceM: distanceM, restSec: restSec,
      });
    }
    return sets;
  }
  function courseExercise(type, name, sets, restSec, placeholder, targetLabel, notes) {
    return {
      type: type, name: name, sets: sets, restSec: restSec,
      placeholder: placeholder, targetLabel: targetLabel, notes: notes,
    };
  }
  function coursePlank(p, week) {
    if (!p) {
      return courseExercise('plank', 'Prancha de antebraço',
        courseSets(week === 5 ? 3 : 6, null, null, null, 30), 30, true,
        (week === 5 ? 3 : 6) + ' × alvo após o diagnóstico',
        'Antebraço no chão, corpo reto.');
    }
    return courseExercise('plank', 'Prancha de antebraço',
      courseSets(p.plank.rounds, null, p.plank.sec, null, p.plank.restSec), p.plank.restSec, false,
      p.plank.rounds + ' × ' + p.plank.sec + 's', 'Antebraço no chão, corpo reto.');
  }
  function courseExercises(kind, week, p) {
    var ph = !p;
    if (kind === 'rest') return [];
    if (kind === 'prt') {
      return [
        courseExercise('prt_pushups', 'Flexões — máximo em 2 min',
          courseSets(1, null, 120, null, 300), 300, ph, 'Máximo em 2:00',
          'Só as válidas contam; descanso só em cima.'),
        courseExercise('prt_plank', 'Prancha de antebraço — tempo máximo',
          courseSets(1, null, null, null, 600), 600, ph, 'Tempo máximo',
          'Duas correções de postura; na terceira a prova para e o tempo vale.'),
        courseExercise('prt_run', 'Corrida de 1,5 milha',
          courseSets(1, null, null, 2414, 0), 0, ph, '1,5 milha no menor tempo',
          'Seis voltas de 400 m + 14 m.'),
      ];
    }
    if (kind === 'push_strong') {
      var strong = !p
        ? courseExercise('push_strong', 'Flexão forte', [], 90, true,
          'Alvo após o diagnóstico', 'Séries submáximas; pare antes da falha.')
        : p.pushElevated
          ? courseExercise('push_elevated', 'Flexão com mãos elevadas',
            courseSets(6, 10, null, null, 90), 90, false, '6 × 10 reps',
            'Apoio onde consiga 8–12 reps válidas; baixe o apoio ao passar de 12.')
          : courseExercise('push_strong', 'Flexão forte',
            courseSets(p.pushStrong.rounds, p.pushStrong.reps, null, null, p.pushStrong.restSec),
            p.pushStrong.restSec, false,
            p.pushStrong.rounds + ' × ' + p.pushStrong.reps + ' reps',
            'Séries submáximas; pare antes da falha.');
      return [strong, coursePlank(p, week)];
    }
    if (kind === 'push_technique') {
      return [
        courseExercise('push_technique', 'Flexão técnica',
          courseSets(5, p ? p.technique.reps : null, null, null, 90), 90, ph,
          p ? '5 × ' + p.technique.reps + ' reps' : '5 × alvo após o diagnóstico',
          'Descida em 3 segundos, corpo reto.'),
        coursePlank(p, week),
      ];
    }
    if (kind === 'push_two_min') {
      return [
        courseExercise('push_two_min', 'Blocos de flexão de 2 min',
          courseSets(2, p ? p.twoMin.targetRepsPerBlock : null, 120, null, 180), 180, ph,
          p ? '2 × ~' + p.twoMin.targetRepsPerBlock + ' reps em 2:00' : '2 × alvo após o diagnóstico',
          'Descanse em cima, sem tirar as mãos do chão.'),
        coursePlank(p, week),
      ];
    }
    if (kind === 'light') {
      var lightReps = p ? (p.pushElevated ? 10 : p.pushStrong.reps) : null;
      return [
        courseExercise(p && p.pushElevated ? 'push_elevated' : 'light_push',
          p && p.pushElevated ? 'Flexão leve com mãos elevadas' : 'Flexão leve',
          courseSets(3, lightReps, null, null, 90), 90, ph,
          p ? '3 × ' + lightReps + ' reps' : '3 × alvo após o diagnóstico',
          'Rounds curtos, sem pressa e longe da falha.'),
        coursePlank(p, week),
      ];
    }
    if (kind === 'run_800') {
      var count = week === 1 ? 2 : 3;
      var rest = week === 4 ? 180 : 240;
      return [courseExercise('run_800', 'Tiros de 800 m',
        courseSets(count, null, p ? p.run800.targetSec : null, 800, rest), rest, ph,
        p ? count + ' × 800 m em ' + fmtTime(p.run800.targetSec) : count + ' × 800 m — alvo após o diagnóstico',
        'Ritmo de prova; complete cada tiro no tempo alvo.')];
    }
    if (kind === 'long_run') {
      var longSec = LONG_MIN[week] * 60;
      return [courseExercise('long_run', 'Corrida leve longa',
        courseSets(1, null, longSec, null, 0), 0, false,
        LONG_MIN[week] + ' min', 'Ritmo confortável, conseguindo conversar.')];
    }
    // recovery
    return [courseExercise('recovery_run', 'Recovery leve',
      courseSets(1, null, 18 * 60, null, 0), 0, false,
      '18 min', 'Bem fácil, só para soltar as pernas.')];
  }

  function buildCyclePlan(baseTest, cycleStartISO, gymQueue) {
    var startDate = courseDateISO(cycleStartISO, 0);
    var queue = gymQueue == null ? [] : gymQueue.slice();
    if (!Array.isArray(queue) || queue.some(function (x) { return typeof x !== 'string' || x.trim() === ''; })) {
      throw new Error('gymQueue deve ser uma lista de rótulos de planos');
    }
    var hasBase = baseTest != null;
    if (hasBase && (!isFinite(baseTest.pushups) || !isFinite(baseTest.plankSec) || !isFinite(baseTest.runSec) ||
      baseTest.pushups < 0 || baseTest.plankSec < 0 || baseTest.runSec <= 0)) {
      throw new Error('baseTest inválido (pushups, plankSec e runSec)');
    }
    var base = hasBase
      ? { pushups: baseTest.pushups, plankSec: baseTest.plankSec, runSec: baseTest.runSec }
      : null;
    var gymCursor = 0;
    var weeks = [];
    var days = [];
    for (var week = 1; week <= 5; week++) {
      var prescription = hasBase ? prescribeWeek(base, week) : null;
      var weekDays = [];
      for (var offset = 0; offset < 7; offset++) {
        var dayIndex = (week - 1) * 7 + offset;
        var date = courseDateISO(startDate, dayIndex);
        var kind = WEEK_LAYOUT[week][offset];
        var replaced = false; // peso nunca é substituído (Frente 3)
        var gymPlan = null;
        if (queue.length) {
          gymPlan = queue[gymCursor % queue.length];
          gymCursor++;
        }
        var title = kind === 'prt' && week === 1 ? 'Diagnóstico PRT'
          : kind === 'prt' && week === 5 ? 'PRT simulado — reta final'
          : COURSE_DAY_TITLES[kind];
        var day = {
          dayIndex: dayIndex, week: week, date: date, weekday: courseWeekday(date),
          kind: kind, title: title, exercises: courseExercises(kind, week, prescription),
          gymPlan: gymPlan, gymReplaced: replaced,
          hasTargets: hasBase,
        };
        weekDays.push(day);
        days.push(day);
      }
      weeks.push({
        week: week, title: 'Semana ' + week + ' — ' + COURSE_WEEK_TITLES[week],
        startDate: weekDays[0].date, endDate: weekDays[6].date,
        prescription: prescription, days: weekDays,
      });
    }
    return {
      version: 1, standardsVersion: STANDARDS_VERSION, goalPoints: GOAL_POINTS,
      startDate: startDate, endDate: days[34].date,
      hasBaseTest: hasBase, needsDiagnostic: !hasBase, baseTest: base,
      gymQueue: queue,
      nextGymPlan: queue.length ? queue[gymCursor % queue.length] : null,
      summary: {
        totalDays: days.length,
        gymDays: days.filter(function (d) { return d.gymPlan !== null; }).length,
        replacedDays: days.filter(function (d) { return d.gymReplaced; }).length,
        restDays: days.filter(function (d) { return d.kind === 'rest'; }).length,
        prtDays: days.filter(function (d) { return d.kind === 'prt'; }).length,
      },
      weeks: weeks, days: days,
    };
  }


  // ---------- Jornada (Frente 3): âncora, fonte única do dia, progresso ----------
  // O ciclo começa no DIA DO DIAGNÓSTICO (defeito 4): antes dele, a âncora
  // provisória é o dia em que o ciclo foi criado (dia 0 = diagnóstico a
  // fazer). Painel, Meu ciclo e o fechamento da Hoje leem TODOS daqui
  // (defeito 2): mesmo dia/semana/tipo em qualquer tela, mesmo com o
  // ciclo criado no meio da semana — nada de ancorar na segunda anterior.
  function validISODate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (!m) return null;
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
    return m[1] + '-' + m[2] + '-' + m[3];
  }
  function daysBetweenISO(fromISO, toISO) {
    var a = validISODate(fromISO), b = validISODate(toISO);
    if (!a || !b) return null;
    var pa = a.split('-'), pb = b.split('-');
    return Math.round((Date.UTC(+pb[0], +pb[1] - 1, +pb[2]) -
      Date.UTC(+pa[0], +pa[1] - 1, +pa[2])) / 86400000);
  }
  function cycleAnchorISO(createdISO, diagnosticISO) {
    return validISODate(diagnosticISO) || validISODate(createdISO);
  }
  // Dia do ciclo pra uma data: { dayIndex, week, offset, kind, phase }.
  // phase: 'before' (antes da âncora) | 'in' (dentro das 5 semanas) |
  // 'after' (ciclo encerrado). week sempre 1..5 (clamp) pra prescrição.
  function cycleDayFor(anchorISO, dateISO) {
    var anchor = validISODate(anchorISO), date = validISODate(dateISO);
    if (!anchor || !date) return null;
    var dayIndex = daysBetweenISO(anchor, date);
    var phase = dayIndex < 0 ? 'before' : (dayIndex >= 35 ? 'after' : 'in');
    var week = Math.min(5, Math.max(1, Math.floor(dayIndex / 7) + 1));
    var offset = ((dayIndex % 7) + 7) % 7;
    return {
      anchor: anchor, date: date, dayIndex: dayIndex, week: week,
      offset: offset, phase: phase,
      kind: phase === 'in' ? WEEK_LAYOUT[week][offset] : null,
    };
  }
  // Progresso do curso (defeito 5): a barra SÓ anda com treino feito.
  // doneDates = datas ISO com sessão/teste registrado; contam uma vez só
  // e só em dia de treino planejado (descanso não conta, extra fora do
  // plano não infla). Sem treino feito, 0% pra sempre — o calendário
  // sozinho nunca chega a 100%.
  function trainingProgress(anchorISO, doneDates) {
    var anchor = validISODate(anchorISO);
    var weeks = [];
    var total = 0, done = 0;
    var doneSet = {};
    (doneDates || []).forEach(function (iso) {
      var d = validISODate(iso);
      if (d) doneSet[d] = true;
    });
    for (var week = 1; week <= 5; week++) {
      var wTotal = 0, wDone = 0;
      for (var offset = 0; offset < 7; offset++) {
        if (WEEK_LAYOUT[week][offset] === 'rest') continue;
        wTotal++;
        if (anchor && doneSet[courseDateISO(anchor, (week - 1) * 7 + offset)]) wDone++;
      }
      weeks.push({ week: week, done: wDone, total: wTotal, complete: wTotal > 0 && wDone >= wTotal });
      total += wTotal; done += wDone;
    }
    return {
      done: done, total: total,
      pct: total ? Math.round(done / total * 100) : 0,
      weeks: weeks,
      complete: total > 0 && done >= total,
    };
  }
  // Próximo degrau da tabela oficial acima da marca atual (null no topo).
  function nextStep(event, value) {
    var table = { pushups: F30_34.pushups, plank: F30_34.plank, run: F30_34.run }[event];
    if (!table || !isFinite(value)) return null;
    for (var i = 0; i < table.length; i++) {
      var reached = event === 'run' ? value <= table[i] : value >= table[i];
      if (!reached) {
        return {
          pts: F30_34.pts[i], target: table[i],
          missing: event === 'run' ? value - table[i] : table[i] - value,
        };
      }
    }
    return null;
  }
  function goalReached(t) {
    var sc = scoreTest(t);
    return [sc.pushups, sc.plank, sc.run].every(function (v) { return v !== null && v >= GOAL_POINTS; });
  }
  // "O que falta" falando com ela (você), nunca terceira pessoa/veredito.
  function missingGoalText(t) {
    var miss = missingTo(t, GOAL_POINTS);
    var parts = [];
    if (miss.pushupsReps) parts.push(miss.pushupsReps + (miss.pushupsReps === 1 ? ' flexão' : ' flexões'));
    if (miss.plankSec) parts.push(miss.plankSec + 's de prancha');
    if (miss.runSec) parts.push(miss.runSec + 's na corrida');
    if (!parts.length) return 'Você bateu a meta de 60 nas três provas ⚓';
    var list = parts.length === 1 ? parts[0]
      : parts.slice(0, -1).join(', ') + ' e ' + parts[parts.length - 1];
    return (parts.length === 1 && miss.pushupsReps === 1 ? 'Falta ' : 'Faltam ') +
      list + ' pra sua meta de 60.';
  }
  // Ganho vs diagnóstico (positivo = melhorou nas três).
  function gainVsDiagnostic(current, diagnostic) {
    if (!current || !diagnostic) return null;
    return {
      pushups: current.pushups - diagnostic.pushups,
      plankSec: current.plankSec - diagnostic.plankSec,
      runSec: diagnostic.runSec - current.runSec,
    };
  }
  function comparisonLines(current, diagnostic) {
    if (!current || !diagnostic) return [];
    return [
      current.pushups + (current.pushups === 1 ? ' flexão' : ' flexões') +
        ' — no diagnóstico ' + (diagnostic.pushups === 1 ? 'era 1' : 'eram ' + diagnostic.pushups),
      'prancha ' + fmtTime(current.plankSec) + ' — no diagnóstico era ' + fmtTime(diagnostic.plankSec),
      'corrida ' + fmtTime(current.runSec) + ' — no diagnóstico era ' + fmtTime(diagnostic.runSec),
    ];
  }

  // ---------- Fechamento PRT (extra/cardio DEPOIS do peso A–F) ----------
  // Regra do Antonio: o plano de peso nunca é substituído; o PRT soma
  // como fechamento do dia, 7 dias/semana. A letra do plano decide o
  // fechamento (usa o que o peso do dia não usou); a semana decide a dose.
  // Sem diagnóstico (base null): mesmos exercícios, alvo pendente — nada
  // de número inventado.
  function fechamentoFor(letter, week, base) {
    var w = Math.min(5, Math.max(1, week | 0 || 1)) - 1;
    var L = letter && 'ABCDEF'.indexOf(letter) >= 0 ? letter : null;
    var PEND = 'alvo após o diagnóstico';
    function ex(name, sets, targetLabel, restSec, notes) {
      return { name: name, sets: sets, targetLabel: targetLabel, restSec: restSec, notes: notes || '' };
    }
    var title, minutesLabel, exercises;
    if (L === 'A') {
      title = 'Flexão forte';
      var setsA = [6, 7, 6, 7, 3][w];
      var elevated = base && base.pushups < 6;
      var repsA = !base ? null : elevated ? 8
        : Math.max(1, Math.round(base.pushups * [0.35, 0.40, 0.40, 0.45, 0.35][w]));
      exercises = [ex(elevated ? 'Flexão com mãos elevadas' : 'Flexão', setsA,
        base ? repsA + ' reps' : PEND, 90, 'Só as válidas contam — descanso só em cima')];
      if (base && base.runSec > 1005) exercises.push(ex('Trote leve', 1, '10 min', 0, 'Ritmo de conversa'));
      minutesLabel = base && base.runSec > 1005 ? '11–23 min' : '11–13 min';
    } else if (L === 'B') {
      title = 'Tiros de 400 m';
      var tiros = [4, 5, 4, 5, 3][w];
      var alvoB = base ? fmtTime(Math.round(base.runSec / 6.035 * [1.0, 0.977, 0.955, 0.955, 1.0][w])) + ' por tiro' : PEND;
      exercises = [ex('Tiro de 400 m', tiros, alvoB, w === 4 ? 120 : 90, 'Descanso andando; nunca sprint máximo')];
      minutesLabel = '21–25 min';
    } else if (L === 'C') {
      title = 'Prancha + mobilidade';
      var secC = base ? Math.round(base.plankSec * [0.40, 0.45, 0.40, 0.50, 0.35][w]) + 's' : PEND;
      exercises = [
        ex('Prancha de antebraço', [6, 6, 6, 6, 3][w], secC, 30, 'Terminar antes da falha técnica'),
        ex('Mobilidade', 1, '5 min', 0, 'Quadril, tornozelo e ombros'),
      ];
      minutesLabel = '10–11 min';
    } else if (L === 'D') {
      title = 'Ensaio PRT';
      var rodadas = [2, 2, 2, 2, 1][w];
      var alvoFlex = base ? Math.round(base.pushups * [0.60, 0.70, 0.60, 0.80, 0.50][w]) + ' reps em 2 min' : PEND;
      var alvoPrancha = base ? Math.round(base.plankSec * [0.65, 0.75, 0.65, 0.85, 0.50][w]) + 's' : PEND;
      exercises = [
        ex('Flexão — bloco de 2 min', rodadas, alvoFlex, 180, 'Ensaio: some o alvo dentro dos 2 min'),
        ex('Prancha longa', rodadas, alvoPrancha, 180, 'Logo depois da flexão, como na prova'),
      ];
      minutesLabel = '16–17 min';
    } else if (L === 'E') {
      title = 'Corrida contínua';
      var minE = [20, 22, 20, 25, 15][w];
      exercises = [ex('Corrida contínua', 1, minE + ' min', 0,
        'Ritmo de conversa; últimos ' + (w === 3 ? 10 : 5) + ' min firmes')];
      minutesLabel = minE + ' min';
    } else if (L === 'F') {
      title = 'Leve';
      exercises = [
        ex('Bike ou caminhada', 1, '8 min', 0, 'Folga do PRT — bem leve'),
        ex('Mobilidade', 1, '4 min', 0, ''),
      ];
      minutesLabel = '12 min';
    } else {
      title = 'Regenerativo';
      exercises = [
        ex('Caminhada', 1, '10 min', 0, 'Confortável, opcional'),
        ex('Mobilidade', 1, '8 min', 0, 'Quadril, tornozelo, ombros e respiração'),
      ];
      minutesLabel = '18 min';
    }
    return { letter: L, week: w + 1, title: title, minutesLabel: minutesLabel, exercises: exercises };
  }

  var NavyCore = {
    F30_34: F30_34, STANDARDS_VERSION: STANDARDS_VERSION, GOAL_POINTS: GOAL_POINTS, PASS_POINTS: PASS_POINTS,
    scorePushups: scorePushups, scorePlank: scorePlank, scoreRun: scoreRun, scoreTest: scoreTest,
    missingTo: missingTo, prescribeWeek: prescribeWeek, adjustSession: adjustSession, buildCyclePlan: buildCyclePlan,
    WEEK_LAYOUT: WEEK_LAYOUT, elapsedSec: elapsedSec, remainingSec: remainingSec,
    validISODate: validISODate, daysBetweenISO: daysBetweenISO,
    cycleAnchorISO: cycleAnchorISO, cycleDayFor: cycleDayFor,
    trainingProgress: trainingProgress, nextStep: nextStep,
    goalReached: goalReached, missingGoalText: missingGoalText,
    gainVsDiagnostic: gainVsDiagnostic, comparisonLines: comparisonLines,
    PLANK_VOICE_MARKS: PLANK_VOICE_MARKS, runLapTargets: runLapTargets, fmtTime: fmtTime,
    fechamentoFor: fechamentoFor,
  };
  global.NavyCore = NavyCore;
  if (typeof module !== 'undefined' && module.exports) module.exports = NavyCore;
})(typeof window !== 'undefined' ? window : globalThis);
