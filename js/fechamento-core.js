// fechamento-core.js — Lógica pura do cartão Fechamento PRT (aba Hoje).
// A prescrição vem de NavyCore.fechamentoFor (não duplicar regra aqui);
// este arquivo só classifica o exercício, monta fases/resumos e cuida do
// estado das séries marcadas. Sem DOM: window.FechamentoCore (web) e
// module.exports (testes em tests/fechamento-core.test.js).
(function (global) {
  'use strict';

  var PENDING = 'alvo após o diagnóstico';

  function isPending(ex) { return !!ex && ex.targetLabel === PENDING; }

  // Tipo de execução a partir do nome prescrito pelo núcleo Navy.
  // tiros/flexao/prancha = quadradinhos por série; continuo/tempo =
  // barra de fases (corrida contínua, trote, caminhada, bike, mobilidade).
  function kindOf(ex) {
    var n = String((ex && ex.name) || '').toLowerCase();
    if (/tiro/.test(n)) return 'tiros';
    if (/prancha/.test(n)) return 'prancha';
    if (/flex/.test(n)) return 'flexao';
    if (/mobilidade/.test(n)) return 'tempo';
    return 'continuo'; // corrida contínua, trote, caminhada, bike
  }
  function isSeriesKind(kind) { return kind === 'tiros' || kind === 'flexao' || kind === 'prancha'; }
  function isCardioKind(ex) {
    var k = kindOf(ex);
    return k === 'tiros' || (k === 'continuo');
  }

  function fmtRest(sec) {
    sec = Math.max(0, parseInt(sec, 10) || 0);
    if (sec < 60) return sec + 's';
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  }
  // "20 min" -> 20 · "2:52 por tiro" -> null · "25s" -> null
  function targetMinutes(ex) {
    var m = /^(\d+)\s*min/.exec(String((ex && ex.targetLabel) || ''));
    return m ? parseInt(m[1], 10) : null;
  }
  // "2:52 por tiro" -> 172
  function targetSecPerSet(ex) {
    var m = /^(\d+):(\d{2})/.exec(String((ex && ex.targetLabel) || ''));
    return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null;
  }

  // Fases da barra do exercício contínuo: corrida contínua quebra em
  // leve + firme (a nota da prescrição diz quantos min firmes no fim);
  // os demais são uma fase só.
  function phasesOf(ex) {
    var total = targetMinutes(ex) || 0;
    var firm = /(\d+)\s*min firmes/.exec(String((ex && ex.notes) || ''));
    if (total > 0 && firm) {
      var f = Math.min(total, parseInt(firm[1], 10));
      if (f > 0 && f < total) return [{ label: 'leve', min: total - f }, { label: 'firme', min: f }];
    }
    var n = String((ex && ex.name) || '').toLowerCase();
    var label = /mobilidade/.test(n) ? 'mobilidade' : /bike/.test(n) ? 'bem leve' : 'leve';
    return [{ label: label, min: total }];
  }

  // Linha de apoio curta do cartão interno ("6 séries · descanso 1:30").
  function supportLine(ex) {
    var kind = kindOf(ex);
    if (kind === 'tiros') {
      return ex.sets + ' tiros' + (ex.restSec ? ' · descanso ' + fmtRest(ex.restSec) : '');
    }
    if (isSeriesKind(kind)) {
      return ex.sets + (ex.sets === 1 ? ' série' : ' séries') +
        (ex.restSec ? ' · descanso ' + fmtRest(ex.restSec) : '');
    }
    var ph = phasesOf(ex);
    var total = targetMinutes(ex);
    if (ph.length > 1) return total + ' min · ' + ph.map(function (p) { return p.min + ' ' + p.label; }).join(' + ');
    return total ? total + ' min' : '';
  }

  // ---------- estado das séries ----------
  function blankEx(sets) {
    var done = [], vals = [];
    for (var i = 0; i < Math.max(1, sets || 1); i++) { done.push(false); vals.push(''); }
    return { done: done, vals: vals, startedAt: null, finishedAt: null };
  }
  function newState(date, letter, week, f) {
    return {
      v: 1, date: date, letter: letter || null, week: week, updatedAt: 0,
      ex: (f.exercises || []).map(function (e) { return blankEx(e.sets); }),
      filled: {}, // o que o fechamento preencheu na Finalização (p/ não atropelar edição manual)
    };
  }
  // Aceita um estado salvo só se for do mesmo dia/letra/semana; ajusta o
  // tamanho das séries à prescrição atual (alvo pode nascer depois do
  // diagnóstico sem apagar o que já foi marcado).
  function normalizeState(raw, date, letter, week, f) {
    if (!raw || raw.date !== date || (raw.letter || null) !== (letter || null) || raw.week !== week) return null;
    var st = newState(date, letter, week, f);
    st.updatedAt = raw.updatedAt || 0;
    st.filled = (raw.filled && typeof raw.filled === 'object') ? raw.filled : {};
    (f.exercises || []).forEach(function (e, i) {
      var r = (raw.ex || [])[i];
      if (!r) return;
      for (var k = 0; k < st.ex[i].done.length; k++) {
        st.ex[i].done[k] = !!((r.done || [])[k]);
        st.ex[i].vals[k] = String((r.vals || [])[k] || '');
      }
      st.ex[i].startedAt = r.startedAt || null;
      st.ex[i].finishedAt = r.finishedAt || null;
    });
    return st;
  }
  function exDoneCount(st, i) { return (st.ex[i].done || []).filter(Boolean).length; }
  function exDone(st, i) { return st.ex[i].done.length > 0 && st.ex[i].done.every(Boolean); }
  function allDone(st) { return st.ex.length > 0 && st.ex.every(function (_, i) { return exDone(st, i); }); }
  function anyProgress(st) {
    return st.ex.some(function (e) { return e.startedAt || e.done.some(Boolean); });
  }
  function currentIdx(st) {
    for (var i = 0; i < st.ex.length; i++) if (!exDone(st, i)) return i;
    return -1;
  }
  function nextSetIdx(st, i) {
    var d = st.ex[i].done;
    for (var k = 0; k < d.length; k++) if (!d[k]) return k;
    return -1;
  }
  function totalSets(st) { return st.ex.reduce(function (a, e) { return a + e.done.length; }, 0); }
  function doneSets(st) { return st.ex.reduce(function (a, _, i) { return a + exDoneCount(st, i); }, 0); }

  // Nome curto pra ação do botão dourado ("Começar corrida").
  function shortName(ex) {
    var n = String((ex && ex.name) || '').toLowerCase();
    if (/corrida/.test(n)) return 'corrida';
    if (/trote/.test(n)) return 'trote';
    if (/caminhada/.test(n)) return 'caminhada';
    if (/bike/.test(n)) return 'bike';
    if (/mobilidade/.test(n)) return 'mobilidade';
    return String((ex && ex.name) || '').toLowerCase();
  }
  // A única ação do botão dourado, conforme o exercício da vez.
  function actionFor(f, st) {
    var i = currentIdx(st);
    if (i < 0) return { type: 'done', exIdx: -1, setIdx: -1, label: 'Fechamento feito ✓' };
    var ex = f.exercises[i], kind = kindOf(ex);
    if (isSeriesKind(kind)) {
      var n = nextSetIdx(st, i);
      return {
        type: 'serie', exIdx: i, setIdx: n,
        label: (kind === 'tiros' ? 'Fazer tiro ' : 'Fazer série ') + (n + 1),
      };
    }
    if (st.ex[i].startedAt) {
      return { type: 'finish-continuo', exIdx: i, setIdx: 0, label: 'Concluir ' + shortName(ex) };
    }
    return { type: 'start-continuo', exIdx: i, setIdx: 0, label: 'Começar ' + shortName(ex) };
  }

  // "alvo 3 reps · fez 3·3·2" / "sem alvo · fez 5·4" / "alvo 20 min · fez 18 min"
  function doneSummary(ex, exState) {
    var vals = (exState.vals || []).filter(function (v) { return String(v).trim() !== ''; });
    var fez = vals.length ? 'fez ' + vals.join('·') : 'feito';
    if (isPending(ex)) return 'sem alvo · ' + fez;
    return 'alvo ' + ex.targetLabel + ' · ' + fez;
  }

  // ---------- preenchimento da Finalização ----------
  // Corrida/trote/tiros/bike/caminhada concluídos viram o Cardio da
  // Finalização (um registro só nas estatísticas). Sem alvo e sem tempo
  // anotado, não inventa minuto: devolve null e ela preenche na mão.
  function cardioFill(f, st) {
    var minutes = 0, machine = 'Esteira', any = false;
    (f.exercises || []).forEach(function (ex, i) {
      if (!isCardioKind(ex) || !exDone(st, i)) return;
      var kind = kindOf(ex), val = parseFloat(String(st.ex[i].vals[0] || '').replace(',', '.'));
      if (kind === 'continuo') {
        var min = (isFinite(val) && val > 0) ? Math.round(val) : targetMinutes(ex);
        if (!min) return;
        minutes += min; any = true;
        if (/bike/i.test(ex.name)) machine = 'Bike';
        else if (/caminhada/i.test(ex.name)) machine = 'Caminhada';
      } else { // tiros
        var per = targetSecPerSet(ex);
        if (!per) return; // sem diagnóstico: sem minuto inventado
        minutes += Math.ceil(ex.sets * (per + (ex.restSec || 0)) / 60);
        any = true;
      }
    });
    return any && minutes > 0 ? { machine: machine, minutes: minutes } : null;
  }
  // Prancha marcada vira o Abs da Finalização (séries feitas até agora).
  function absFill(f, st) {
    var sets = 0;
    (f.exercises || []).forEach(function (ex, i) {
      if (kindOf(ex) === 'prancha') sets += exDoneCount(st, i);
    });
    return sets > 0 ? { exercise: 'Prancha', sets: sets } : null;
  }

  // Trava anti-perda de dados: um salvamento que só traz cardio/abs
  // (ex.: fechamento feito depois de concluir o peso) nunca apaga as
  // entradas de peso já registradas no dia. Salvamento com peso manda.
  function mergeEntries(prev, next) {
    prev = prev || []; next = next || [];
    if (!prev.length) return next;
    if (next.some(function (e) { return e && !e.kind; })) return next;
    var kinds = {};
    next.forEach(function (e) { if (e && e.kind) kinds[e.kind] = true; });
    return prev.filter(function (e) { return e && (!e.kind || !kinds[e.kind]); }).concat(next);
  }

  var FechamentoCore = {
    PENDING: PENDING, isPending: isPending, kindOf: kindOf, isSeriesKind: isSeriesKind,
    fmtRest: fmtRest, targetMinutes: targetMinutes, targetSecPerSet: targetSecPerSet,
    phasesOf: phasesOf, supportLine: supportLine,
    newState: newState, normalizeState: normalizeState,
    exDoneCount: exDoneCount, exDone: exDone, allDone: allDone, anyProgress: anyProgress,
    currentIdx: currentIdx, nextSetIdx: nextSetIdx, totalSets: totalSets, doneSets: doneSets,
    actionFor: actionFor, doneSummary: doneSummary,
    cardioFill: cardioFill, absFill: absFill, mergeEntries: mergeEntries,
  };
  global.FechamentoCore = FechamentoCore;
  if (typeof module !== 'undefined' && module.exports) module.exports = FechamentoCore;
})(typeof window !== 'undefined' ? window : globalThis);
