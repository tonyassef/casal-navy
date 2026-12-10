// coach-core.js — Lógica pura do Chief Coach (v105; nome do dono 10/12/2026).
// Sem DOM e sem rede: window.CoachCore (web) e module.exports (testes).
// O nome do coach mora SÓ aqui; o resto do app lê COACH_NAME daqui.
// A ação que o coach pode sugerir é estreita de propósito: só reduz o
// fechamento PRT de HOJE ou troca um exercício do fechamento de hoje por
// equivalente da lista. Nunca altera o plano de peso A–F.
(function (global) {
  'use strict';

  var COACH_NAME = 'Chief Coach';

  function norm(s) {
    return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim()
      .replace(/[àáâã]/g, 'a').replace(/[éê]/g, 'e').replace(/í/g, 'i')
      .replace(/[óôõ]/g, 'o').replace(/ú/g, 'u').replace(/ç/g, 'c');
  }

  // Trocas equivalentes permitidas dentro do fechamento de hoje.
  var EQUIV_GROUPS = [
    ['flexao', 'flexao com maos elevadas', 'flexao inclinada'],
    ['corrida continua', 'bike ou caminhada', 'caminhada', 'bike', 'trote leve'],
    ['prancha de antebraco', 'prancha com joelhos no chao'],
    ['tiro de 400 m', 'corrida leve continua'],
    ['mobilidade', 'alongamento leve'],
  ];
  function equivalentSwap(fromName, toName) {
    var f = norm(fromName), t = norm(toName);
    if (!f || !t || f === t) return false;
    return EQUIV_GROUPS.some(function (g) {
      return g.indexOf(f) >= 0 && g.indexOf(t) >= 0;
    });
  }

  function targetMinutes(ex) {
    var m = /^(\d+)\s*min/.exec(String((ex && ex.targetLabel) || ''));
    return m ? parseInt(m[1], 10) : null;
  }

  // Valida a ação sugerida contra o fechamento REAL de hoje.
  // Devolve a ação normalizada ou null (sugestão inválida = só conversa,
  // nenhum botão Aplicar aparece).
  function validateAction(action, exercises) {
    if (!action || action.type !== 'fechamento_adjust') return null;
    var exs = exercises || [];
    var idx = -1;
    if (typeof action.exerciseIndex === 'number') idx = action.exerciseIndex;
    else if (action.exercise) {
      var want = norm(action.exercise);
      idx = exs.findIndex(function (e) { return norm(e.name) === want; });
    }
    if (idx < 0 || idx >= exs.length) return null;
    var ex = exs[idx];
    if (action.mode === 'reduce_sets') {
      var sets = parseInt(action.sets, 10);
      if (!isFinite(sets) || sets < 1 || sets >= (ex.sets || 1)) return null;
      return { type: 'fechamento_adjust', mode: 'reduce_sets', exerciseIndex: idx,
        exercise: ex.name, sets: sets,
        label: 'Reduzir ' + ex.name + ' pra ' + sets + (sets === 1 ? ' série' : ' séries') + ' hoje' };
    }
    if (action.mode === 'reduce_minutes') {
      var mins = parseInt(action.minutes, 10);
      var cur = targetMinutes(ex);
      if (!isFinite(mins) || mins < 1 || cur == null || mins >= cur) return null;
      return { type: 'fechamento_adjust', mode: 'reduce_minutes', exerciseIndex: idx,
        exercise: ex.name, minutes: mins,
        label: 'Reduzir ' + ex.name + ' pra ' + mins + ' min hoje' };
    }
    if (action.mode === 'swap') {
      var to = String(action.to || '').trim();
      if (!equivalentSwap(ex.name, to)) return null;
      return { type: 'fechamento_adjust', mode: 'swap', exerciseIndex: idx,
        exercise: ex.name, to: to,
        label: 'Trocar ' + ex.name + ' por ' + to + ' hoje' };
    }
    return null;
  }

  // Aplica a ação validada numa cópia da prescrição de hoje.
  // O plano A–F não passa por aqui — só a lista do fechamento.
  function applyAction(exercises, action) {
    var valid = validateAction(action, exercises);
    if (!valid) return null;
    var out = (exercises || []).map(function (e) {
      return { name: e.name, sets: e.sets, targetLabel: e.targetLabel,
        restSec: e.restSec, notes: e.notes || '' };
    });
    var ex = out[valid.exerciseIndex];
    if (valid.mode === 'reduce_sets') ex.sets = valid.sets;
    else if (valid.mode === 'reduce_minutes') ex.targetLabel = valid.minutes + ' min';
    else if (valid.mode === 'swap') ex.name = valid.to;
    return out;
  }

  var CoachCore = {
    COACH_NAME: COACH_NAME,
    norm: norm, equivalentSwap: equivalentSwap,
    validateAction: validateAction, applyAction: applyAction,
    targetMinutes: targetMinutes,
  };
  global.CoachCore = CoachCore;
  if (typeof module !== 'undefined' && module.exports) module.exports = CoachCore;
})(typeof window !== 'undefined' ? window : globalThis);
