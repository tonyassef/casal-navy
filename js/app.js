/* Casal Navy — logica do app (vanilla JS, sem dependencias) */
'use strict';

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const DEFAULT_SPOTIFY = 'https://open.spotify.com/playlist/24d78VZmZtVvlZTVBs7vYA'; // playlist de treino do Tony
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
function todayISO(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate()); }
function fmtBR(iso) { if (!iso) return ''; const [y,m,dd] = iso.split('-'); return `${dd}/${m}/${y}`; }
function weekdayBR(iso) {
  const dias = ['Domingo','Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado'];
  const [y,m,d] = iso.split('-').map(Number);
  return dias[new Date(y, m-1, d).getDay()];
}
// descanso do plano pode vir "3 min", "90s", "1:30" ou numero (segundos)
function restToSec(v) {
  if (v == null || v === '') return 180;
  if (typeof v === 'number') return v > 0 ? v : 180;
  const t = String(v).trim().toLowerCase();
  const mm = t.match(/^(\d+)\s*:\s*(\d{1,2})$/);
  if (mm) return (+mm[1]) * 60 + (+mm[2]);
  const n = parseFloat(t.replace(',', '.'));
  if (!isFinite(n) || n <= 0) return 180;
  return /min/.test(t) ? Math.round(n * 60) : Math.round(n);
}
function parseLoads(str) {
  const nums = String(str || '').match(/\d+(?:[.,]\d+)?/g);
  return nums ? nums.map(x => parseFloat(x.replace(',', '.'))) : [];
}
function maxLoad(str) { const l = parseLoads(str); return l.length ? Math.max(...l) : null; }
function normName(name) {
  let n = String(name || '').toLowerCase().replace(/\s+/g, ' ');
  [['[àáâã]','a'],['[éê]','e'],['[í]','i'],['[óôõ]','o'],['[ú]','u'],['[ç]','c']]
    .forEach(([a,b]) => { n = n.replace(new RegExp(a,'g'), b); });
  return n.replace(/[^a-z0-9/ ]/g, '').trim();
}
let toastT = null;
function toast(msg, ms) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), ms || 2600);
}
// toast apos escrita: se foi offline, avisa que vai sincronizar depois
function savedToast(okMsg) {
  if (Store.offlineWrite) { Store.offlineWrite = false; toast('Salvo offline 📶 — sincroniza sozinho quando a internet voltar.'); }
  else if (okMsg) toast(okMsg);
}
// youtube: link do exercicio ou busca pelo nome
function ytUrlFor(ex, variant) {
  const raw = variant === 'B' ? ex.ytB : ex.ytA;
  const v = (raw || '').trim();
  if (v) return /^https?:\/\//i.test(v) ? v : 'https://' + v;
  const name = variant === 'B' && ex.nameB ? ex.nameB : ex.nameA;
  try { const mv = (typeof EXERCISE_VIDEOS !== 'undefined' && EXERCISE_VIDEOS[name]) || ''; if (mv) return mv; } catch (e) {}
  return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(name + ' exercício academia');
}
// super-set: "Super-set com <parceiro>" → nome do exercício parceiro ("" se não for super-set)
function ssPartner(technique) {
  const m = /^super-?set com (.+)$/i.exec(String(technique || '').trim());
  return m ? m[1].trim() : '';
}
// barra de perfis (Tony / Eliza)
function profileBar() {
  const profiles = Store._savedSessions();
  if (profiles.length < 2) return '';
  return `<div class="profbar">${profiles.map(p =>
    `<button class="profchip ${p.userId === Store.user.id ? 'active' : ''}" data-prof="${p.userId}">${esc((p.name || '?').split(' ')[0])}</button>`
  ).join('')}<button class="profchip add" id="prof-add" title="Adicionar perfil">＋</button></div>`;
}
function wireProfileBar() {
  $$('#hoje-content .profchip[data-prof]').forEach(b => b.addEventListener('click', async () => {
    if (b.dataset.prof === Store.user.id) return;
    toast('Trocando de perfil... ⏳');
    try { await Store.switchProfile(b.dataset.prof); await enterApp(); toast('Perfil: ' + Store.user.name + ' 👤'); }
    catch (e) { toast('Erro: ' + e.message); }
  }));
  const pa = $('#prof-add');
  if (pa) pa.addEventListener('click', startAddProfile);
}
function startAddProfile() {
  S.addingProfile = true;
  $('#auth-err').textContent = '';
  $('#auth-cancel').classList.remove('hidden');
  showScreen('auth');
}
let modalBackdropClose = null; // fechamento pelo fundo, quando o modal tem um (ex.: Voltar do editor)
function openModal(html) { modalBackdropClose = null; $('#modal-card').innerHTML = html; $('#modal').classList.remove('hidden'); }
function closeModal() { modalBackdropClose = null; $('#modal').classList.add('hidden'); }
$('#modal').addEventListener('click', e => {
  if (e.target.id !== 'modal') return;
  if (modalBackdropClose) modalBackdropClose(); else closeModal();
});

const APP_VERSION = 'v116'; // exibida na tela Conta
/* ---------- estado ---------- */
const S = {
  plan: null, logs: [], meta: { rotation_index: 0 },
  draft: null,           // treino em andamento
  todayIdx: 0, todayDate: todayISO(),
  editPlan: false,
  notes: [],             // recadinhos do casal
  checkins: [],          // check-ins na academia
  reactions: [],         // curtidas com emoji nos recados
  mural: [],             // post-its do Mural (tabela mural_posts)
  muralState: 'unknown', // unknown | ok | unavailable | error
};
function fmtDT(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return pad(d.getDate()) + '/' + pad(d.getMonth()+1) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
// quem recebe o recado por padrao (o outro do casal)
function partnerDefault() {
  const me = String(Store.user && Store.user.name || '').toLowerCase();
  if (/tony|antonio|assef/.test(me)) return 'Eliza';
  if (/eliz/.test(me)) return 'Antonio';
  return '';
}
const NOTE_IDEAS = [
  'Bom treino, meu amor! 💪❤️',
  'Foca que o shape vem! 😍',
  'Tô torcendo por você 💙',
  'Arrasa hoje! Depois tem recompensa 😏❤️',
  'Treina fofo que eu te amo forte 🥰',
];

/* rascunho com auto-save: salva no aparelho na hora e na nuvem logo em seguida.
   Nenhum valor digitado se perde, mesmo fechando o app no meio do treino. */
async function loadDraft() { S.draft = await Store.loadDraft(); }
function saveDraft() {
  if (!S.draft) return;
  S.draft.updatedAt = Date.now();
  Store.saveDraft(S.draft); // fire-and-forget: local imediato, nuvem com debounce
  scheduleProgressiveSave();
}

/* Salvamento progressivo do treino (v60): a cada mudança no rascunho, o treino
   do dia é gravado no servidor como registro (workout_logs), sem esperar o
   botão "Concluir". Antes, o treino só virava registro no concluir — se a
   pessoa fechasse o app, esquecesse de concluir ou a conexão caísse naquele
   instante, o treino inteiro se perdia (caso da Eliza: 09/11 e 10/11/2026,
   séries marcadas no rascunho da nuvem e nenhum registro salvo).
   O concluir continua igual: atualiza o MESMO registro do dia, gera o resumo
   do duelo e limpa o rascunho. */
let _progT = null, _progBusy = false, _progAgain = false;
function buildEntriesFromDraft(d) {
  const entries = Object.keys(S.draft.entries).map(k => {
    const i = +k, ex = d.exercises[i], st = S.draft.entries[k];
    if (!ex || !st) return null;
    return { name: st.variant==='B' && ex.nameB ? ex.nameB : ex.nameA, variant: st.variant,
      sets: st.sets, reps: st.reps, technique: st.technique, rest: st.rest,
      weight: st.weight, partnerName: st.partnerName || '', partnerWeight: st.partnerWeight || '', partnerReps: st.partnerReps || '',
      setRows: (st.setRows || []).map(rw => ({ w: rw.w || '', w2: rw.w2 || '', r: rw.r || '', done: !!rw.done, warm: !!rw.warm, drop: !!rw.drop })),
      doneSets: (st.doneSets || []).filter(Boolean).length, notes: st.notes };
  }).filter(e => e && (e.weight || e.doneSets > 0 || e.notes));
  const fc = S.draft.cardio || {}, fa = S.draft.abs || {};
  const cardioMin = Math.max(0, parseInt(fc.minutes, 10) || 0);
  const absSets = Math.max(0, parseInt(fa.sets, 10) || 0);
  if (fc.done && cardioMin > 0) entries.push({ kind: 'cardio', name: 'Cardio', machine: fc.machine || 'Outro', minutes: cardioMin });
  if (fa.done && (absSets > 0 || fa.exercise)) entries.push({ kind: 'abs', name: 'Abdominais', exercise: fa.exercise || 'Abs', sets: absSets });
  return { entries, cardioMin, absSets, cardioMachine: fc.machine || '' };
}
function scheduleProgressiveSave() {
  if (!S.draft || !Store.user || Store.mode !== 'cloud') return;
  clearTimeout(_progT);
  _progT = setTimeout(saveProgressiveLog, 2500);
}
async function saveProgressiveLog() {
  if (_progBusy) { _progAgain = true; return; }
  if (!S.draft || !S.plan || !Store.user) return;
  const d = S.plan.days[S.draft.dayIdx];
  if (!d) return;
  let built;
  try { built = buildEntriesFromDraft(d); } catch (e) { return; }
  if (!built.entries.length) return;
  // trava anti-perda: rascunho só com cardio/abs (fechamento depois de
  // concluir o peso) nunca apaga as entradas de peso já salvas no dia
  const prevLog = (S.logs || []).find(x => String(x.log_date) === String(S.draft.logDate));
  if (prevLog && typeof FechamentoCore !== 'undefined') {
    built.entries = FechamentoCore.mergeEntries(prevLog.entries, built.entries);
  }
  _progBusy = true;
  try {
    const id = await Store.saveLog({ log_date: S.draft.logDate, day_label: dayLabel(d), entries: built.entries,
      notes: S.draft.notes || '' });
    // v62: a lista em memória acompanha o salvamento. Sem isso, Histórico e
    // Calendário só viam o treino novo ao fechar e abrir o app — a lista é
    // carregada na abertura, antes de o registro do dia existir (foi o que a
    // Eliza viu em 10/11: treino salvo no servidor e Histórico vazio).
    if (id) {
      S.logs = S.logs || [];
      const full = { id, log_date: S.draft.logDate, day_label: dayLabel(d), entries: built.entries, notes: S.draft.notes || '' };
      const i = S.logs.findIndex(x => x.log_date === full.log_date);
      if (i >= 0) S.logs[i] = Object.assign({}, S.logs[i], full); else S.logs.unshift(full);
    }
  } catch (e) { /* fundo: sem toast; o Concluir mostra o erro se falhar de verdade */ }
  _progBusy = false;
  if (_progAgain) { _progAgain = false; scheduleProgressiveSave(); }
}
function clearDraft() { S.draft = null; Store.clearDraft(); }

/* ---------- boot ---------- */
async function boot() {
  // tocar na notificação leva ao recado (defeito 4): o SW manda o id por
  // mensagem (app aberto) ou pelo hash do link (app fechado).
  window.addEventListener('hashchange', () => { if (Store.user) handleDeepLink(); });
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', e => {
      const d = e.data || {};
      if (d.type === 'open-note' && Store.user) openRecados(d.noteId || null);
    });
  }
  const logged = await Store.boot().catch(() => false);
  initRestBar();
  resumeRestTimer(); // timer que estava rodando quando o app fechou/minimizou
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resumeRestTimer(); });
  if (logged) { await enterApp(); }
  else {
    showScreen('auth');
    const cfg = Store.cfg;
    $('#auth-mode-hint').textContent = (cfg.url && cfg.key)
      ? 'Modo nuvem: sua conta sincroniza entre aparelhos.'
      : 'Modo local: conta salva neste aparelho. Ative a nuvem em Conta → Banco de dados.';
  }
  // offline -> online: sincroniza a fila sozinho
  window.addEventListener('online', async () => {
    refreshActive();
    try {
      const r = await Store.syncNow();
      if (r.n > 0) {
        S.plan = await Store.getPlan(); S.logs = await Store.getLogs(); S.meta = await Store.getMeta();
        refreshActive();
        toast(r.pending > 0 ? `Sincronizado ☁️ (${r.pending} ainda pendentes)` : 'Tudo sincronizado com a nuvem! ☁️✓');
      }
    } catch (e) {}
  });
  window.addEventListener('offline', () => {
    toast('Sem internet 📶 — o app continua funcionando, tudo sincroniza depois.');
    refreshActive();
  });
  // tenta enviar pendencias ao abrir
  try {
    const r = await Store.syncNow();
    if (r.n > 0) { S.plan = await Store.getPlan(); S.logs = await Store.getLogs(); S.meta = await Store.getMeta(); refreshActive(); }
  } catch (e) {}
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      // achou versão nova instalando: avisa e recarrega sozinho pro código novo valer
      const watchNew = () => {
        const nw = reg.installing;
        if (!nw || nw.__watched) return;
        nw.__watched = true;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'activated' && navigator.serviceWorker.controller) {
            toast('Nova versão instalada — recarregando… 🔄');
            setTimeout(() => location.reload(), 900);
          }
        });
      };
      reg.addEventListener('updatefound', watchNew);
      watchNew();
      // força a checagem a cada abertura (o navegador às vezes pula sozinho)
      try { reg.update(); } catch (e) {}
      // e de meia em meia hora com o app aberto: atualização entra sozinha
      setInterval(() => { try { reg.update(); } catch (e) {} }, 30 * 60 * 1000);
      // ao voltar pro app (estava em segundo plano): checa atualização na hora
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) { try { reg.update(); } catch (e) {} }
      });
      // PWA do iPhone volta da memória sem "abrir" de novo:
      // pageshow cobre esse retorno e força a checagem também
      window.addEventListener('pageshow', () => { try { reg.update(); } catch (e) {} });
      S.swReg = reg;
    }).catch(()=>{});
    // quando uma versão nova do app assumir, recarrega sozinho pra já rodar o código novo
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (window.__swUpdated) return;
      window.__swUpdated = true;
      location.reload();
    });
  }
}

function refreshActive() {
  const s = S.screen || 'hoje';
  if (s === 'hoje') renderHoje();
  else if (s === 'historico') renderHistorico();
  else if (s === 'plano') renderPlano();
  else if (s === 'conta') renderConta();
  else if (s === 'recados') renderRecados();
  else if (s === 'calendario') renderCalendario();
  else if (s === 'desafios') renderDesafios();
  else if (s === 'album') renderAlbum();
  else if (s === 'navy') renderNavy();
}

function showScreen(name) {
  S.screen = name;
  $$('.screen').forEach(s => s.classList.add('hidden'));
  $('#screen-' + name).classList.remove('hidden');
  $$('#tabbar button').forEach(b => b.classList.toggle('active', b.dataset.screen === name));
  $('#tabbar').classList.toggle('hidden', name === 'auth');
  window.scrollTo(0, 0);
}

async function enterApp() {
  S.plan = await Store.getPlan();
  S.logs = await Store.getLogs();
  S.meta = await Store.getMeta();
  try { S.notes = await Store.getNotes(); } catch (e) { S.notes = []; }
  try { S.checkins = await Store.getCheckins(); } catch (e) { S.checkins = []; }
  try { S.reactions = await Store.getReactions(); } catch (e) { S.reactions = []; }
  try { S.summaries = await Store.getSummaries(); } catch (e) { S.summaries = []; }
  try { S.mural = await Store.getMural(); S.muralState = 'ok'; }
  catch (e) { S.mural = []; S.muralState = e.muralUnavailable ? 'unavailable' : 'error'; }
  await loadDraft();
  // pareamento: se alguém me emparelhou, retribuo (não bloqueia a entrada)
  try { Store.ensurePairBack(); } catch (e) {}
  S.todayDate = todayISO();
  const n = S.plan.days.length || 1;
  S.todayIdx = computeTodayIdx(); // fixo por dia; anda so no dia seguinte ao treino feito
  if (S.draft && S.draft.logDate !== S.todayDate) { /* mantem rascunho de outro dia */ }
  // abrir o app NÃO marca recado como lido (defeito 3): a conversa só
  // conta como aberta quando a pessoa entra nela nesta sessão.
  _recadosOpened = false;
  renderHoje(); renderHistorico(); renderPlano(); renderConta(); renderCalendario(); renderRecados(); renderDesafios(); renderAlbum(); renderNavy();
  showScreen('hoje');
  // conversa viva: nome do parceiro, polling leve e link da notificação
  try {
    Store.getPair().then(p => {
      if (p && p.partner_name) {
        S.partnerName = p.partner_name;
        if (S.screen === 'recados') renderRecados();
      }
    }).catch(() => {});
  } catch (e) {}
  evaluateSealedTransitions();
  startNotesPolling();
  handleDeepLink();
  // Sessão morta (refresh recusado no boot): o app abriu com o cache,
  // mas nada que escreve vai passar — avisa UMA vez, na entrada.
  if (Store.sessionDead) {
    Store.sessionDead = false;
    toast('Sua sessão expirou — entra de novo na aba Conta pra voltar a enviar recados. 💌');
  }
  // Se as notificacoes ja foram permitidas, garante a inscricao push atualizada
  if (Store.pushSupported() && Store.pushPermission() === 'granted') Store.ensurePushSubscription();
}

/* ================= HOJE ================= */
function dayLabel(d) { return d.day + (d.muscle ? ' — ' + d.muscle : ''); }

/*acha o índice do dia do plano a partir do rótulo salvo no histórico ("Plano C — Pernas/Glúteo")*/
function dayIdxFromLabel(lbl) {
  const days = S.plan.days;
  if (!lbl) return -1;
  let i = days.findIndex(d => dayLabel(d) === lbl);
  if (i < 0) {
    const key = String(lbl).split(' — ')[0].trim();
    i = days.findIndex(d => d.day === key);
  }
  return i;
}

/*Plano "atual": fixo por dia. A rotação só anda no dia seguinte a um dia
  treinado (treino concluído com rótulo reconhecido): concluir hoje não muda
  o plano de hoje; se faltar num dia, o plano não anda. Rascunho de hoje em
  andamento tem prioridade; sem histórico, usa a posição salva.*/
/* Rotação por DATA: cada dia do calendário tem um plano fixo.
   Base: 22/09/2026 = Plano D. 23/09=E, 24/09=F, 25/09=A, 26/09=B, ...
   Se concluir um treino na data em vista, mostra o plano treinado. */
function rotationBase() {
  const n = (S.plan.days || []).length || 1;
  const norm = x => ((x % n) + n) % n;
  if (!S.meta.rotation_base_date) {
    let bi = 3; // D no plano padrão A–F
    const tl22 = (S.logs || []).find(l => String(l.log_date) === '2026-09-22' && dayIdxFromLabel(l.day_label) >= 0);
    if (tl22) bi = norm(dayIdxFromLabel(tl22.day_label));
    else {
      const di = (S.plan.days || []).findIndex(d => /plano\s*d\b/i.test((d.day || d.name || '')));
      if (di >= 0) bi = di;
      else if (typeof S.meta.rotation_index === 'number') bi = norm(S.meta.rotation_index);
    }
    S.meta.rotation_base_date = '2026-09-22';
    S.meta.rotation_base_idx = bi;
    try { if (Store && Store.saveMeta) Store.saveMeta(S.meta).catch(() => {}); } catch (e) {}
  }
  return { date: String(S.meta.rotation_base_date), idx: norm(S.meta.rotation_base_idx || 0) };
}

/* ================= CURSO NAVY × ACADEMIA =================
   Regra do Antonio: o peso A–F fica INTEIRO todo dia e o PRT soma como
   extra depois (fechamento) — nenhum dia Navy substitui a academia.
   Fonte única do dia/semana (Frente 3): âncora = dia do diagnóstico
   (antes dele, dia em que o ciclo foi criado) e NavyCore.cycleDayFor —
   exatamente a mesma conta do painel e do Meu ciclo. Lê o estado Navy
   do localStorage direto (o NT só carrega ao abrir a aba Navy). */
const NAVY_KIND_LABEL = {
  prt: 'PRT simulado', push_strong: 'Flexão forte', push_two_min: 'Blocos de 2 min',
  run_800: 'Tiros de 800 m', push_technique: 'Flexão técnica', long_run: 'Corrida leve longa',
  recovery: 'Recovery leve', light: 'Dia leve', rest: 'Descanso',
};
let _navyStateCache = { raw: null, state: null };
function navyCourseState() {
  try {
    const key = 'navytest_v1_' + (Store.user ? Store.user.id : 'anon');
    const raw = localStorage.getItem(key);
    if (raw === _navyStateCache.raw) return _navyStateCache.state;
    const d = raw ? JSON.parse(raw) : null;
    const state = (d && d.cycle && !d.cycle.closed_at) ? d : null;
    _navyStateCache = { raw, state };
    return state;
  } catch (e) { return null; }
}
function navyAnchorISO(st) {
  const valid = (st.tests || []).filter(t => t && t.is_valid !== false && t.pushups != null && t.taken_on)
    .slice().sort((a, b) => (a.taken_on < b.taken_on ? -1 : 1));
  const diag = valid.find(t => t.kind === 'diagnostic') || valid[0] || null;
  return NavyCore.cycleAnchorISO(
    String(st.cycle.created_at || '').slice(0, 10), diag ? diag.taken_on : null);
}
function navyDayFor(dateISO) {
  const st = navyCourseState();
  if (!st || !dateISO || typeof NavyCore === 'undefined' || !NavyCore.cycleDayFor) return null;
  const anchor = navyAnchorISO(st);
  if (!anchor) return null;
  const c = NavyCore.cycleDayFor(anchor, dateISO);
  if (!c || c.phase !== 'in') return null; // antes do diagnóstico / ciclo encerrado
  return { week: c.week, kind: c.kind, dayIndex: c.dayIndex, done: navyDoneOn(st, dateISO) };
}
function navyDoneOn(st, dateISO) {
  return (st.sessions || []).some(s => s && s.planned_on === dateISO && s.status === 'done')
      || (st.tests || []).some(t => t && t.taken_on === dateISO);
}
function navyLetterOf(d) {
  const m = String((d && d.day) || '').match(/([A-F])\s*$/);
  return m ? m[1] : null;
}
/* Fechamento PRT do dia: o peso A–F fica inteiro e o PRT soma depois
   (extra/cardio), executado AQUI na aba Hoje — nunca manda pra aba Navy
   pra treinar. Sem ciclo ativo, Hoje intocado. Prescrição:
   NavyCore.fechamentoFor; classificação/estado: FechamentoCore.
   Persistência das séries (sem migração): localStorage do aparelho +
   rascunho do dia (sobe pra nuvem na meta, como o resto do rascunho) +
   slot profiles.meta.fechamento (chave nova em jsonb existente) — vale
   o mais recente. navy_sessions não serve: o kind tem check fechado e
   uma sessão "done" marcaria o treino Navy do dia como feito. */
let _fech = null;          // {navy, d, f, letter, state} do cartão em tela
let _fechKey = '';         // data|letra|semana — troca reseta abertura manual
let _fechOpen = null;      // null = automático (da vez); -1 = tudo fechado; n = exercício aberto
let _fechExpanded = false; // tudo feito: linha-resumo; toque expande pra rever
let _fechMetaT = null, _fechTickInt = null;

function fechLocalKey(letter) {
  return 'cn_fechamento_' + (Store.user ? Store.user.id : 'anon') + '_' + S.todayDate + '_' + (letter || 'dom');
}
function fechOverrideKey() {
  return 'cn_fech_override_' + (Store.user ? Store.user.id : 'anon');
}
function fechOverrideFor(date, letter, week) {
  let ov = (S.meta && S.meta.fechamentoOverride) || null;
  if (!ov || ov.date !== date) {
    try { ov = JSON.parse(localStorage.getItem(fechOverrideKey()) || 'null'); } catch (e) { ov = null; }
  }
  if (!ov || ov.date !== date || (ov.letter || null) !== (letter || null) || ov.week !== week) return null;
  return ov;
}
async function saveFechOverride(ov) {
  if (S.meta) S.meta.fechamentoOverride = ov;
  try { localStorage.setItem(fechOverrideKey(), JSON.stringify(ov)); } catch (e) {}
  try {
    const meta = (await Store.getMeta()) || {};
    meta.fechamentoOverride = ov;
    await Store.saveMeta(meta);
    if (S.meta) S.meta.fechamentoOverride = ov;
  } catch (e) { /* aparelho segura o ajuste de hoje */ }
}
function fechLoad(navy, d) {
  let base = null;
  try {
    const st = navyCourseState();
    const t = st && (st.tests || []).find(x => x && x.is_valid !== false && x.pushups != null);
    if (t) base = { pushups: t.pushups, plankSec: t.plank_s, runSec: t.run_s };
  } catch (e) {}
  const letter = navyLetterOf(d);
  let f = NavyCore.fechamentoFor(letter, navy.week, base);
  // Ajuste do Coach Navy (v105): só o fechamento de HOJE pode vir
  // reduzido/trocado por equivalente — o peso A–F nunca é tocado.
  const ov = fechOverrideFor(S.todayDate, letter, navy.week);
  let adjusted = false;
  if (ov && Array.isArray(ov.exercises) && ov.exercises.length === f.exercises.length) {
    f = Object.assign({}, f, { exercises: ov.exercises });
    adjusted = true;
  }
  const key = S.todayDate + '|' + (letter || 'dom') + '|' + navy.week;
  if (key !== _fechKey) { _fechKey = key; _fechOpen = null; _fechExpanded = false; }
  // candidatos: aparelho, meta do perfil (nuvem) e rascunho do dia
  let local = null;
  try { local = JSON.parse(localStorage.getItem(fechLocalKey(letter))); } catch (e) {}
  const cands = [local, S.meta && S.meta.fechamento,
    (S.draft && S.draft.logDate === S.todayDate) ? S.draft.fechamento : null]
    .map(r => FechamentoCore.normalizeState(r, S.todayDate, letter, navy.week, f))
    .filter(Boolean)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const state = cands[0] || FechamentoCore.newState(S.todayDate, letter, navy.week, f);
  _fech = { navy, d, f, letter, state, adjusted };
  return _fech;
}
function fechPersist() {
  if (!_fech) return;
  const st = _fech.state;
  st.updatedAt = Date.now();
  try {
    localStorage.setItem(fechLocalKey(_fech.letter), JSON.stringify(st));
    // limpa dias antigos deste perfil (só o dia em vista importa)
    const prefix = 'cn_fechamento_' + (Store.user ? Store.user.id : 'anon') + '_';
    Object.keys(localStorage).forEach(k => {
      if (k.indexOf(prefix) === 0 && k.indexOf(prefix + S.todayDate + '_') !== 0) localStorage.removeItem(k);
    });
  } catch (e) {}
  if (S.meta) S.meta.fechamento = st;
  if (S.draft && S.draft.logDate === S.todayDate) { S.draft.fechamento = st; saveDraft(); }
  // slot na nuvem (meta existente, sem DDL): busca fresca e troca só a
  // nossa chave, pra não atropelar rascunho/rotações salvos por fora
  clearTimeout(_fechMetaT);
  _fechMetaT = setTimeout(async () => {
    try {
      const meta = (await Store.getMeta()) || {};
      meta.fechamento = st;
      await Store.saveMeta(meta);
      if (S.meta) S.meta.fechamento = st;
    } catch (e) { /* local + rascunho seguram; tenta de novo na próxima marcação */ }
  }, 1500);
}

function fechExHtml(ex, i) {
  const FC = FechamentoCore, st = _fech.state, es = st.ex[i];
  const kind = FC.kindOf(ex), pending = FC.isPending(ex);
  const done = FC.exDone(st, i), cur = FC.currentIdx(st) === i;
  const open = _fechOpen === null ? cur : _fechOpen === i;
  const alvo = pending
    ? '<span class="fech-semalvo">sem alvo</span>'
    : `<span class="fech-alvo">${esc(ex.targetLabel)}</span>`;
  let body = '';
  if (open) {
    if (FC.isSeriesKind(kind)) {
      const next = FC.nextSetIdx(st, i);
      const squares = es.done.map((dn, n) =>
        `<button type="button" class="fech-sq ${dn ? 'done' : ''} ${n === next ? 'next' : ''}" data-fech-sq="${i}:${n}" title="Série ${n + 1}${dn ? ' feita — toque pra desmarcar' : ''}">${dn ? '✓' : (n + 1)}</button>`).join('');
      const unit = kind === 'flexao' ? 'reps feitas' : kind === 'prancha' ? 'segundos feitos' : 'tempo do tiro (m:ss)';
      const valInput = next >= 0
        ? `<div class="fech-valrow"><label>${kind === 'tiros' ? 'Tiro' : 'Série'} ${next + 1} — ${unit} (opcional)</label>
             <input id="fech-val" data-fech-val="${i}:${next}" inputmode="${kind === 'tiros' ? 'text' : 'numeric'}"
               placeholder="${pending ? 'anote o que conseguiu' : esc(ex.targetLabel)}" value="${esc(es.vals[next] || '')}"></div>`
        : '';
      const valsTxt = es.vals.some(v => String(v).trim())
        ? `<div class="fech-vals">${es.vals.map((v, n) => es.done[n] ? `<span>${n + 1}: ${esc(v || '✓')}</span>` : '').join('')}</div>` : '';
      body = `<div class="fech-squares">${squares}</div>${valInput}${valsTxt}`;
    } else {
      const phases = FC.phasesOf(ex);
      const totalMin = FC.targetMinutes(ex) || phases.reduce((a, p) => a + p.min, 0);
      const elapsed = es.startedAt && !done ? Math.max(0, Math.floor((Date.now() - es.startedAt) / 1000)) : (done ? totalMin * 60 : 0);
      const pct = totalMin ? Math.min(100, elapsed / (totalMin * 60) * 100) : 0;
      const segs = phases.map(p =>
        `<span class="fech-phase ${p.label === 'firme' ? 'firm' : ''}" style="flex:${p.min || 1}">${p.min} min ${esc(p.label)}</span>`).join('');
      const phaseNow = (() => {
        if (done) return 'concluído ✓';
        if (!es.startedAt) return 'toque em Começar quando sair';
        let acc = 0;
        for (const p of phases) { acc += p.min * 60; if (elapsed < acc) return 'fase ' + p.label; }
        return 'tempo alvo atingido — pode concluir';
      })();
      const valInput = !done
        ? `<div class="fech-valrow"><label>Minutos feitos (opcional)</label>
             <input id="fech-val" data-fech-val="${i}:0" inputmode="numeric" placeholder="${totalMin || ''}" value="${esc(es.vals[0] || '')}"></div>`
        : '';
      body = `<div class="fech-phases">${segs}</div>
        <div class="fech-bar"><div id="fech-bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
        <div class="fech-elapsed"><b id="fech-elapsed">${fmtT(elapsed)}</b> de ${fmtT(totalMin * 60)} · <span id="fech-phase-now">${esc(phaseNow)}</span></div>
        ${valInput}`;
    }
    if (ex.notes) body += `<div class="fech-notes">${esc(ex.notes)}</div>`;
  }
  const sub = done ? FC.doneSummary(ex, es) : FC.supportLine(ex);
  return `<div class="fech-ex ${cur && !done ? 'now' : ''} ${done ? 'done' : ''} ${open ? 'open' : ''}">
    <button type="button" class="fech-head" data-fech-head="${i}">
      <span class="fech-num">${done ? '✓' : (i + 1)}</span>
      <span class="fech-head-txt"><b>${esc(ex.name)}</b><small>${esc(sub)}</small></span>
      ${alvo}<span class="fech-chev">${open ? '▾' : '›'}</span>
    </button>
    ${open ? `<div class="fech-body">${body}</div>` : ''}
  </div>`;
}

function fechCardHtml() {
  const FC = FechamentoCore, { navy, f, state: st } = _fech;
  const allDone = FC.allDone(st);
  const navyDone = navy.done && !FC.anyProgress(st); // fez na aba Navy, sem marcar aqui
  const anyPending = f.exercises.some(e => FC.isPending(e));
  const head = `<h3>⚓ Fechamento PRT · Semana ${navy.week} de 5</h3>`
    + (_fech.adjusted ? `<p class="fech-sub">Ajustado pelo ${esc(COACH_NAME)} pra hoje — o peso A–F segue inteiro.</p>` : '');
  if ((allDone || navyDone) && !_fechExpanded) {
    const resumo = f.exercises.map((e, i) => esc(e.name) + ' ✓').join(' · ');
    return `<div class="nt-card" id="hoje-navy-card">${head}
      <button type="button" class="fech-summary" id="fech-summary">
        <span>✅ <b>${esc(f.title)}</b> — fechamento feito${navyDone ? ' (aba Navy)' : ''}</span>
        <small>${resumo} · toque pra rever</small>
      </button></div>`;
  }
  const action = FC.actionFor(f, st);
  const resting = (typeof restTimer !== 'undefined' && restTimer && /^Fechamento/.test(restTimer.label || ''));
  return `<div class="nt-card" id="hoje-navy-card">${head}
    <p class="fech-sub"><b>${esc(f.title)}</b> · ${esc(f.minutesLabel)} · depois do peso, como extra/cardio
      · ${FC.doneSets(st)} de ${FC.totalSets(st)} ${FC.totalSets(st) === 1 ? 'bloco' : 'blocos'}</p>
    ${f.exercises.map((e, i) => fechExHtml(e, i)).join('')}
    ${resting ? `<div class="fech-restline">⏱ Descanso — faltam <b id="fech-rest-left">${fmtT(restLeft())}</b> pra próxima</div>` : ''}
    ${allDone ? '' : `<button class="nt-btn gold" id="fech-action">${esc(action.label)}</button>`}
    ${anyPending ? '<button type="button" class="fech-diag" id="fech-diag">O alvo sai do diagnóstico PRT · Ver ›</button>' : ''}
  </div>`;
}
function navyFechamentoCard(navy, d) {
  if (!navy || typeof NavyCore === 'undefined' || !NavyCore.fechamentoFor ||
      typeof FechamentoCore === 'undefined') return '';
  fechLoad(navy, d);
  return fechCardHtml();
}
function fechRerender() {
  const el = document.getElementById('hoje-navy-card');
  if (!el || !_fech) return;
  el.outerHTML = fechCardHtml();
  wireFechamento();
}

/* Preenche Cardio/Abs da Finalização a partir do fechamento, sem
   duplicar registro: é o MESMO cardio/abs do dia. Edição manual na
   Finalização nunca é atropelada (só mexe no que o próprio fechamento
   preencheu, rastreado em state.filled). */
function fechFillFinalizacao() {
  if (!_fech) return;
  const FC = FechamentoCore, { f, state: st } = _fech;
  const cardio = FC.cardioFill(f, st), abs = FC.absFill(f, st);
  const draftActive = S.draft && S.draft.logDate === S.todayDate;
  const setDom = (kind, fill) => {
    if (kind === 'cardio') {
      const a = $('#f-cardio-done'), b = $('#f-cardio-machine'), c = $('#f-cardio-min');
      if (a) a.value = fill ? '1' : ''; if (b && fill) b.value = fill.machine; if (c) c.value = fill ? fill.minutes : '';
    } else {
      const a = $('#f-abs-done'), b = $('#f-abs-ex'), c = $('#f-abs-sets');
      if (a) a.value = fill ? '1' : ''; if (b && fill) b.value = fill.exercise; if (c) c.value = fill ? fill.sets : '';
    }
  };
  if (draftActive || !latestTodayLog()) {
    if (!cardio && !abs && !st.filled.cardio && !st.filled.abs) return;
    ensureDraft();
    const apply = (kind, fill, cur, set, same) => {
      const ours = st.filled[kind] && cur && cur.done && same(cur, st.filled[kind]);
      if (fill && (!cur || !cur.done || ours)) { set(fill); st.filled[kind] = fill; setDom(kind, fill); return true; }
      if (!fill && ours) { set(null); st.filled[kind] = null; setDom(kind, null); return true; }
      return false;
    };
    let changed = false;
    changed = apply('cardio', cardio, S.draft.cardio,
      v => { S.draft.cardio = v ? { done: true, machine: v.machine, minutes: String(v.minutes) } : { done: false, machine: '', minutes: '' }; },
      (cur, fill) => cur.machine === fill.machine && String(cur.minutes) === String(fill.minutes)) || changed;
    changed = apply('abs', abs, S.draft.abs,
      v => { S.draft.abs = v ? { done: true, exercise: v.exercise, sets: String(v.sets) } : { done: false, exercise: '', sets: '' }; },
      (cur, fill) => cur.exercise === fill.exercise && String(cur.sets) === String(fill.sets)) || changed;
    if (changed) { S.draft.fechamento = st; saveDraft(); }
    return;
  }
  // Peso já concluído (sem rascunho): mescla no registro do dia, sem
  // criar rascunho novo por cima do treino salvo.
  const log = latestTodayLog();
  let entries = (log.entries || []).slice(), changed = false;
  const applyLog = (kind, fill, make) => {
    const cur = entries.find(e => e.kind === kind);
    const ours = st.filled[kind] && cur && JSON.stringify(make(st.filled[kind])) === JSON.stringify(cur);
    if (fill && (!cur || ours)) {
      entries = entries.filter(e => e.kind !== kind).concat([make(fill)]);
      st.filled[kind] = fill; setDom(kind, fill); changed = true;
    } else if (!fill && ours) {
      entries = entries.filter(e => e.kind !== kind);
      st.filled[kind] = null; setDom(kind, null); changed = true;
    }
  };
  applyLog('cardio', cardio, v => ({ kind: 'cardio', name: 'Cardio', machine: v.machine, minutes: v.minutes }));
  applyLog('abs', abs, v => ({ kind: 'abs', name: 'Abdominais', exercise: v.exercise, sets: v.sets }));
  if (!changed) return;
  const full = Object.assign({}, log, { entries });
  const i = (S.logs || []).findIndex(x => String(x.log_date) === String(log.log_date));
  if (i >= 0) S.logs[i] = full;
  Store.saveLog({ id: log.id, log_date: log.log_date, day_label: log.day_label, entries, notes: log.notes || '' })
    .then(() => savedToast('Finalização atualizada pelo fechamento ✓'))
    .catch(e => toast('Erro ao salvar: ' + e.message));
}

function fechAfterChange(restSec, restLabel) {
  fechPersist();
  fechFillFinalizacao();
  fechPersist(); // state.filled pode ter mudado no preenchimento
  _fechOpen = null; // volta pro automático: abre o da vez
  fechRerender();
  if (FechamentoCore.allDone(_fech.state)) {
    _fechExpanded = false;
    fechRerender();
    toast('Fechamento PRT feito ⚓💪');
  } else if (restSec > 0) {
    startRestTimer(restSec, restLabel);
    fechRerender(); // mostra a linha "faltam X pra próxima"
  }
}
function fechSetDone(i, n, done) {
  const FC = FechamentoCore, { f, state: st } = _fech;
  const es = st.ex[i];
  const wasAllDone = FC.allDone(st);
  const wasWeekComplete = (!wasAllDone && typeof ntWeekWasComplete === 'function')
    ? ntWeekWasComplete(_fech.navy.week) : false;
  es.done[n] = done;
  es.finishedAt = FC.exDone(st, i) ? Date.now() : null;
  if (!done) { fechAfterChange(0); return; }
  const next = FC.actionFor(f, st);
  const restLabel = 'Fechamento · próxima: ' +
    (next.type === 'serie' ? f.exercises[next.exIdx].name + ' ' + (next.setIdx + 1) : next.label.replace(/^Começar /, ''));
  fechAfterChange(FC.allDone(st) ? 0 : (f.exercises[i].restSec || 0), restLabel);
  // comemoração (Frente 3): só na transição pra tudo feito — âncora
  // dourada + vibração, via navytest.js; semana completa vence sessão
  if (!wasAllDone && FC.allDone(st) && typeof ntCelebrateFechamento === 'function') {
    ntCelebrateFechamento(_fech.navy.week, wasWeekComplete,
      'Fechamento feito ⚓', f.title + ' · ' + f.minutesLabel + ' — extra depois do peso');
  }
}
function fechAction() {
  const FC = FechamentoCore, { f, state: st } = _fech;
  const a = FC.actionFor(f, st);
  if (a.type === 'serie') { fechSetDone(a.exIdx, a.setIdx, true); return; }
  if (a.type === 'start-continuo') {
    st.ex[a.exIdx].startedAt = Date.now();
    fechPersist();
    _fechOpen = a.exIdx;
    fechRerender();
    return;
  }
  if (a.type === 'finish-continuo') {
    const es = st.ex[a.exIdx];
    // anotação honesta: se o cronômetro rodou de verdade, os minutos
    // feitos são os decorridos; toque rápido = fez fora do app, vale o alvo
    if (es.startedAt && !String(es.vals[0] || '').trim()) {
      const elapsedMin = Math.floor((Date.now() - es.startedAt) / 60000);
      if (elapsedMin >= 1) es.vals[0] = String(elapsedMin);
    }
    fechSetDone(a.exIdx, 0, true);
  }
}
function fechEnsureTick() {
  if (_fechTickInt) return;
  _fechTickInt = setInterval(() => {
    const rl = document.getElementById('fech-rest-left');
    if (rl && typeof restTimer !== 'undefined' && restTimer) rl.textContent = fmtT(restLeft());
    const el = document.getElementById('fech-elapsed');
    if (el && _fech) {
      const i = FechamentoCore.currentIdx(_fech.state);
      const es = i >= 0 && _fech.state.ex[i];
      if (es && es.startedAt && !FechamentoCore.exDone(_fech.state, i)) {
        const elapsed = Math.max(0, Math.floor((Date.now() - es.startedAt) / 1000));
        el.textContent = fmtT(elapsed);
        const totalMin = FechamentoCore.targetMinutes(_fech.f.exercises[i]) || 0;
        const fill = document.getElementById('fech-bar-fill');
        if (fill && totalMin) fill.style.width = Math.min(100, elapsed / (totalMin * 60) * 100).toFixed(1) + '%';
      }
    }
    if (!rl && !el) { clearInterval(_fechTickInt); _fechTickInt = null; }
  }, 1000);
}
function wireFechamento() {
  const card = document.getElementById('hoje-navy-card');
  if (!card || !_fech) return;
  const summary = $('#fech-summary');
  if (summary) summary.addEventListener('click', () => { _fechExpanded = true; _fechOpen = -1; fechRerender(); });
  $$('#hoje-navy-card [data-fech-head]').forEach(b => b.addEventListener('click', () => {
    const i = +b.dataset.fechHead;
    const cur = FechamentoCore.currentIdx(_fech.state);
    const openNow = _fechOpen === null ? cur : _fechOpen;
    _fechOpen = openNow === i ? -1 : i;
    fechRerender();
  }));
  $$('#hoje-navy-card [data-fech-sq]').forEach(b => b.addEventListener('click', () => {
    const [i, n] = b.dataset.fechSq.split(':').map(Number);
    const st = _fech.state;
    if (st.ex[i].done[n]) fechSetDone(i, n, false);                    // desmarcar
    else if (n === FechamentoCore.nextSetIdx(st, i)) fechSetDone(i, n, true); // a da vez
  }));
  const val = $('#fech-val');
  if (val) val.addEventListener('input', () => {
    const [i, n] = val.dataset.fechVal.split(':').map(Number);
    _fech.state.ex[i].vals[n] = val.value;
    fechPersist(); // anota sem travar e sem re-render (não perde o foco)
  });
  const btn = $('#fech-action');
  if (btn) btn.addEventListener('click', fechAction);
  const diag = $('#fech-diag');
  if (diag) diag.addEventListener('click', () => { showScreen('navy'); renderNavy(); });
  fechEnsureTick();
}
function computeTodayIdx() {
  const days = S.plan.days, n = days.length || 1;
  const norm = x => ((x % n) + n) % n;
  const base = rotationBase();
  const b = new Date(base.date + 'T12:00:00');
  const c = new Date(S.todayDate + 'T12:00:00');
  const diff = Math.round((c - b) / 864e5);
  // Peso nunca é substituído: a fila A–F anda todo dia, sem pausa do Navy.
  let pos = norm(base.idx + diff);
  // se já concluiu um treino na data em vista, o plano dessa data é o treinado
  const tl = latestTodayLog();
  if (tl) {
    const ti = norm(dayIdxFromLabel(tl.day_label));
    if (ti >= 0) pos = ti;
  }
  // rascunho só vale se for do plano do dia; se destoar (ex.: resto de versão antiga), descarta
  if (S.draft && S.draft.logDate === S.todayDate && typeof S.draft.dayIdx === 'number') {
    if (norm(S.draft.dayIdx) !== pos) clearDraft();
    else return pos;
  }
  return pos;
}

/*último treino concluído hoje com rótulo reconhecido (ignora "Importado da planilha").*/
function latestTodayLog() {
  const logs = (S.logs || []).filter(l => l && String(l.log_date) === S.todayDate);
  logs.sort((a, b) => String(a.log_date) < String(b.log_date) ? 1 : String(a.log_date) > String(b.log_date) ? -1 : 0);
  for (const l of logs) if (dayIdxFromLabel(l.day_label) >= 0) return l;
  return null;
}

/* (legado v20–v26) rotação por conclusão foi substituída pela rotação por data;
   mantida como no-op para não quebrar chamadas antigas. */
function advanceRotation() {}


/* ===== MAPA ANATÔMICO — O MESMO BONECO DO KORPUS =====
   Assets body2_* copiados do KORPUS (assets/body do fonte-c38):
   figura-base + mapa de grupos por cor exata, frente/costas
   800×1422. O tingimento é o porte em canvas dos shaders do
   IronCardRenderer: FIGURE_TINTED_SKSL (recuperação — cor da
   régua progressRgbAt sombreada pela luminância da arte, calha
   escura entre músculos) e FIGURE_SKSL (músculo do dia aceso
   em vermelho sombreado). Grupo sem tint / fora de grupo =
   base com alfa = luminância×0,88 (o cinza da arte). */
const BODY2_GROUP_COLORS = [
  [255,0,0],[0,255,0],[0,0,255],[255,255,0],[255,0,255],[0,255,255],
  [255,128,0],[128,0,255],[0,128,255],[255,0,128],[128,255,0],
];
const BODY2_GROUP_NAMES = ['Peito','Ombros','Bíceps','Tríceps','Antebraço','Abdômen','Costas','Quadríceps','Posterior','Glúteos','Panturrilha'];
const BODY2_BY_RGB = {};
BODY2_GROUP_COLORS.forEach((c, i) => { BODY2_BY_RGB[(c[0] << 16) | (c[1] << 8) | c[2]] = i; });
/* grupos do Casal Navy -> nome na figura do KORPUS */
const FIG_NAME = { 'Ombro': 'Ombros', 'Glúteo': 'Glúteos' };
const figName = g => FIG_NAME[g] || g;
const MMAP_GROUPS = ['Costas','Bíceps','Tríceps','Quadríceps','Glúteo','Peito','Ombro','Abdômen','Posterior','Panturrilha'];
const MMAP_LABEL = { 'Ombro': 'Ombros', 'Glúteo': 'Glúteos' };
function mmapExpand(groups) {
  const out = new Set();
  (groups || []).forEach(g => {
    if (g === 'Pernas') ['Quadríceps','Posterior','Glúteo','Panturrilha'].forEach(x => out.add(x));
    else if (MMAP_GROUPS.includes(g)) out.add(g);
  });
  return [...out];
}
/* progressRgbAt do KORPUS (core/recovery): a régua 0% vermelho →
   33% laranja → 58% amarelo → 75–85% limão → 100% verde. */
const PROGRESS_ANCHORS = [
  [0,[255,45,65]],[0.33,[241,133,27]],[0.58,[234,179,8]],
  [0.75,[163,230,53]],[0.85,[163,230,53]],[1,[34,197,94]],
];
function progressRgbAt(fraction) {
  const f = Math.min(1, Math.max(0, fraction));
  for (let i = 1; i < PROGRESS_ANCHORS.length; i++) {
    const o1 = PROGRESS_ANCHORS[i][0], c1 = PROGRESS_ANCHORS[i][1];
    if (f <= o1) {
      const o0 = PROGRESS_ANCHORS[i-1][0], c0 = PROGRESS_ANCHORS[i-1][1];
      const t = (f - o0) / (o1 - o0);
      return [0,1,2].map(k => Math.round(c0[k] + (c1[k] - c0[k]) * t));
    }
  }
  return [34,197,94];
}
const rgbCss = c => `rgb(${c[0]},${c[1]},${c[2]})`;

/* Recuperação estimada: % linear sobre janela de 72h desde o
   último treino do grupo (âncora ao meio-dia do log_date, como
   o fallback do KORPUS). Níveis do KORPUS: 100% pronto,
   35–99% em recuperação, <35% fadigado. Sem registro = 100%. */
const RECOVERY_WINDOW_H = 72;
function recoveryByGroup() {
  const last = {};
  (S.logs || []).forEach(l => {
    if (!l || !l.log_date) return;
    mmapExpand(muscleGroupsOf(l.day_label)).forEach(g => {
      if (!last[g] || l.log_date > last[g]) last[g] = l.log_date;
    });
  });
  const now = Date.now();
  const out = {};
  MMAP_GROUPS.forEach(g => {
    if (!last[g]) { out[g] = { pct: 100, hours: null, state: 'rdy' }; return; }
    const hours = Math.max(0, (now - new Date(last[g] + 'T12:00:00').getTime()) / 36e5);
    const pct = Math.min(100, Math.round(100 * hours / RECOVERY_WINDOW_H));
    out[g] = { pct, hours, state: pct >= 100 ? 'rdy' : pct >= 35 ? 'rec' : 'fat' };
  });
  return out;
}

/* --- desenho da figura (porte dos shaders) --- */
const bodyImgCache = {};
function loadBodySide(side) {
  if (!bodyImgCache[side]) {
    const load = src => new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = src;
    });
    const base = side === 'front' ? 'img/body/body2_frente_base.png' : 'img/body/body2_costas_base.png';
    const grp = side === 'front' ? 'img/body/body2_frente_groups.png' : 'img/body/body2_costas_groups.png';
    bodyImgCache[side] = Promise.all([load(base), load(grp)]).then(([b, g]) => {
      const grab = im => {
        const cv = document.createElement('canvas');
        cv.width = im.naturalWidth; cv.height = im.naturalHeight;
        const cx = cv.getContext('2d', { willReadFrequently: true });
        cx.drawImage(im, 0, 0);
        return cx.getImageData(0, 0, cv.width, cv.height);
      };
      return { base: grab(b), grp: grab(g), w: b.naturalWidth, h: b.naturalHeight };
    });
  }
  return bodyImgCache[side];
}
const bodyRenderCache = {};
/* tintOf: nome-da-figura -> [r,g,b] (recuperação) OU Set de
   nomes acesos (músculo do dia, vermelho do FIGURE_SKSL). */
function renderBodyFigure(side, tintOf, litSet) {
  const key = 'v2|' + side + '|' + (litSet
    ? 'lit:' + [...litSet].sort().join(',')
    : 'tint:' + Object.keys(tintOf).sort().map(k => k + '=' + tintOf[k].join('.')).join(','));
  if (bodyRenderCache[key]) return Promise.resolve(bodyRenderCache[key]);
  return loadBodySide(side).then(({ base, grp, w, h }) => {
    const bd = base.data, gd = grp.data;
    const out = new ImageData(w, h);
    const od = out.data;
    for (let i = 0; i < bd.length; i += 4) {
      const alpha = bd[i+3];
      if (!alpha) continue; /* fora da silhueta: transparente */
      const lum = (0.35 * bd[i] + 0.5 * bd[i+1] + 0.15 * bd[i+2]) / 255;
      const gi = BODY2_BY_RGB[(gd[i] << 16) | (gd[i+1] << 8) | gd[i+2]];
      const name = gi === undefined ? null : BODY2_GROUP_NAMES[gi];
      /* Sombreamento pela luminância da arte: a linha escura entre
         músculos (lum baixa) vira tint escuro, o ventre (lum média)
         vira a cor cheia e o brilho clareia — o contorno do desenho
         sobrevive ao tingimento, igual ao KORPUS. */
      const f = Math.min(1.12, Math.max(0.16, 0.22 + 1.35 * lum));
      if (litSet && name && litSet.has(name)) {
        od[i]   = Math.min(255, 255 * f);
        od[i+1] = Math.min(255, 255 * 0.17647 * f);
        od[i+2] = Math.min(255, 255 * 0.25490 * f);
        od[i+3] = alpha;
      } else if (!litSet && name && tintOf[name]) {
        const t = tintOf[name];
        od[i] = Math.min(255, t[0] * f);
        od[i+1] = Math.min(255, t[1] * f);
        od[i+2] = Math.min(255, t[2] * f);
        od[i+3] = alpha;
      } else {
        /* sem tingir: o cinza detalhado da arte, com o alfa dela —
           é isso que mantém as linhas no fundo claro */
        od[i] = bd[i]; od[i+1] = bd[i+1]; od[i+2] = bd[i+2];
        od[i+3] = alpha;
      }
    }
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    cv.getContext('2d').putImageData(out, 0, 0);
    const url = cv.toDataURL('image/png');
    if (Object.keys(bodyRenderCache).length > 24) {
      Object.keys(bodyRenderCache).forEach(k => delete bodyRenderCache[k]);
    }
    bodyRenderCache[key] = url;
    return url;
  });
}
/* HTML das duas figuras; hydrateBodyFigures pinta os <img>. */
function bodyFiguresHTML(attrs, noCaption) {
  const fig = (side, label) =>
    `<figure class="bodyfig">${noCaption ? '' : `<figcaption>${label}</figcaption>`}` +
    `<img class="bodyfig-img" data-bodyfig="${side}" ${attrs} alt="Boneco anatômico — ${label.toLowerCase()}"></figure>`;
  return `<div class="bodyfigs">${fig('front', 'Frente')}${fig('back', 'Costas')}</div>`;
}
function hydrateBodyFigures(root) {
  (root || document).querySelectorAll('img[data-bodyfig]').forEach(img => {
    const side = img.dataset.bodyfig;
    let tintOf = null, litSet = null;
    if (img.dataset.lit != null) {
      litSet = new Set(img.dataset.lit ? img.dataset.lit.split(',') : []);
    } else {
      tintOf = {};
      (img.dataset.tints || '').split(',').forEach(pair => {
        if (!pair) return;
        const [name, pct] = pair.split(':');
        tintOf[name] = progressRgbAt((+pct) / 100);
      });
    }
    renderBodyFigure(side, tintOf, litSet)
      .then(url => { img.src = url; img.classList.add('on'); })
      .catch(() => { /* sem asset: fica o espaço reservado, sem quebrar a tela */ });
  });
}

function recoveryCard() {
  const rec = recoveryByGroup();
  const counts = { rdy: 0, rec: 0, fat: 0 };
  MMAP_GROUPS.forEach(g => counts[rec[g].state]++);
  const tints = MMAP_GROUPS.map(g => `${figName(g)}:${rec[g].pct}`).join(',');
  const ring = (pct) => {
    const r = 26, c = 2 * Math.PI * r;
    return `<svg class="rec-ring" viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="${r}" class="rec-ring-track"/>
      <circle cx="32" cy="32" r="${r}" class="rec-ring-fg" stroke="${rgbCss(progressRgbAt(pct / 100))}"
        stroke-dasharray="${(c * pct / 100).toFixed(1)} ${c.toFixed(1)}"/></svg>
      <span class="rec-pct">${pct}%</span>`;
  };
  const cards = [...MMAP_GROUPS]
    .sort((a, b) => rec[a].pct - rec[b].pct)
    .map(g => {
      const r = rec[g];
      const when = r.hours == null ? 'sem registro' : 'há ' + Math.round(r.hours) + 'h';
      return `<div class="rec-muscle ${r.state}"><div class="rec-ring-wrap">${ring(r.pct)}</div>
        <b>${MMAP_LABEL[g] || g}</b><small>${when}</small></div>`;
    }).join('');
  return `<div class="card rec-card">
    <div class="rec-head"><h3>🏋️ Recuperação muscular</h3><span class="sub">Últimos 7 dias</span></div>
    <div class="sub">Recuperação estimada pelos tempos de cada músculo (janela de ${RECOVERY_WINDOW_H}h = 100%).</div>
    ${bodyFiguresHTML(`data-tints="${tints}"`)}
    <div class="rec-counts">
      <span><i style="background:#22c55e"></i>${counts.rdy} prontos</span>
      <span><i style="background:#f5a524"></i>${counts.rec} em recuperação</span>
      <span><i style="background:#ff2d41"></i>${counts.fat} fadigados</span>
    </div>
    <div class="rec-grid">${cards}</div>
    <div class="mmap-legend" style="justify-content:center">
      <span><i style="background:#ff2d41"></i>fadiga</span>
      <span><i style="background:#f5a524"></i>recuperando</span>
      <span><i style="background:#22c55e"></i>pronto</span></div></div>`;
}

/* ===== ABA PLANO — igual à do KORPUS, nas cores do Navy =====
   Classificador de exercício (RULES do classifier.ts da c38,
   mesma ordem), composição de séries do dia (dayMuscleComposition
   + compositionLines do hoje.ts: parceiro do super-set entra com
   as mesmas séries; até 3 linhas, 4+ grupos viram "Outros") e
   tempo estimado (estimateDayMinutes: séries × 2,5 min,
   arredondado de 5 em 5). */
const EX_RULES = [
  [/triceps|testa|corda|frances|mergulho|coice.*triceps|rope extension/, 'Tríceps'],
  [/rosca inversa|punho|antebraco|wrist|hand squeeze/, 'Antebraço'],
  [/leg curl|nordic|hamstring|romanian|\brdl\b/, 'Posterior'],
  [/crucifixo inverso/, 'Ombros'],
  [/rosca|biceps|curl/, 'Bíceps'],
  [/supino|crucifixo|flexao|fly|peck|crossover|voador|chest|bench press|pullover|pull over|incline dumbbell|decline dumbbell|incline press|decline press/, 'Peito'],
  [/remada|puxada|pull ?down|pulldown|barra fixa|chin.?up|pull.?up|deadlift|levantamento terra|hiperextensao|serrote|cavalinho|back extension|extensao de coluna|\brow\b|rowing/, 'Costas'],
  [/desenvolvimento|military|arnold|elevacao lateral|elevacao frontal|lateral raise|front raise|face ?pull|crucifixo inverso|encolhimento|trapezio|ombro|shrug|shoulder press|overhead press/, 'Ombros'],
  [/agachamento|squat|leg press|cadeira extensora|extensora|leg extension|adutor|aducao|afundo|avanco|lunge|hack|sumo/, 'Quadríceps'],
  [/stiff|flexora|mesa flexora|leg curl|romeno|good.?morning|nordic|hamstring/, 'Posterior'],
  [/hip thrust|ponte de gluteo|gluteo|abdutor|abducao|hip lift|glute bridge|elevacao pelvica|kickback/, 'Glúteos'],
  [/panturrilha|calf|gemeos|soleo/, 'Panturrilha'],
  [/pescoco|neck/, 'Ombros'],
  [/serrat/, 'Peito'],
  [/abdominal|prancha|plank|crunch|\babs\b|infra|supra|sit ?up|heel|obliquo|side bend|twist|pallof|wheel|roller|knee raise|leg raise|v ?up/, 'Abdômen'],
];
const PAREN_HINTS = [
  [/biceps/, 'Bíceps'], [/triceps/, 'Tríceps'], [/peito|peitoral/, 'Peito'],
  [/costas|dorsal/, 'Costas'], [/ombro|deltoide/, 'Ombros'],
  [/quadriceps/, 'Quadríceps'], [/posterior/, 'Posterior'],
  [/gluteo/, 'Glúteos'], [/panturrilha/, 'Panturrilha'],
  [/abdomen|abdominal/, 'Abdômen'],
];
function primaryMuscleOf(name) {
  const n = String(name || '');
  const open = n.lastIndexOf('('), close = n.lastIndexOf(')');
  if (open >= 0 && close > open) {
    const hint = normName(n.substring(open + 1, close));
    for (const [re, g] of PAREN_HINTS) if (re.test(hint)) return g;
  }
  const t = normName(n);
  if (!t) return null;
  for (const [re, g] of EX_RULES) if (re.test(t)) return g;
  return null;
}
const plannedSetsOf = ex => { const v = parseInt(ex && ex.sets, 10); return isNaN(v) ? 3 : v; };
const dayPlannedSets = d => (d.exercises || []).reduce((a, ex) => a + plannedSetsOf(ex), 0);
function estimateDayMinutes(d) {
  const sets = dayPlannedSets(d);
  return sets <= 0 ? 0 : Math.max(5, Math.round((sets * 2.5) / 5) * 5);
}
function dayComposition(d) {
  const counts = new Map();
  const add = (name, sets) => {
    const g = primaryMuscleOf(name);
    if (g) counts.set(g, (counts.get(g) || 0) + sets);
  };
  (d.exercises || []).forEach(ex => {
    const sets = parseInt(ex.sets, 10);
    const w = isNaN(sets) ? 1 : sets;
    add(ex.nameA, w);
    const m = /^super-?set com (.+)$/i.exec(String(ex.technique || '').trim());
    if (m) add(m[1].trim(), w);
  });
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((a, [, n]) => a + n, 0);
  if (!total) return { total: 0, lines: [] };
  const head = sorted.length <= 3 ? sorted : sorted.slice(0, 2);
  const lines = head.map(([group, sets]) => ({ group, sets, frac: sets / total, other: false }));
  if (sorted.length > 3) {
    const rest = sorted.slice(2).reduce((a, [, n]) => a + n, 0);
    lines.push({ group: 'Outros', sets: rest, frac: rest / total, other: true });
  }
  return { total, lines };
}
/* grupos acesos na figura do dia: primários dos exercícios
   (planDayGroups do KORPUS); sem nenhum, cai pro rótulo do dia */
function planDayLitGroups(d) {
  const out = [];
  (d.exercises || []).forEach(ex => {
    const g = primaryMuscleOf(ex.nameA) || primaryMuscleOf(ex.nameB);
    if (g && !out.includes(g)) out.push(g);
  });
  return out.length ? out : mmapExpand(muscleGroupsOf(dayLabel(d))).map(figName);
}
function dayRestLabel(d) {
  const counts = {};
  (d.exercises || []).forEach(ex => {
    const v = parseInt(ex.rest, 10);
    if (isNaN(v) || v <= 0) return;
    const min = v > 10 ? Math.round(v / 60) : v;
    counts[min] = (counts[min] || 0) + 1;
  });
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] + ' min' : '3 min';
}

function planTabHTML() {
  const days = S.plan.days;
  if (!days.length) return '<div class="card"><h3>Meu plano</h3><div class="sub">Nenhum dia no plano ainda — toque em Editar.</div></div>';
  if (S.planMapIdx == null || S.planMapIdx >= days.length) S.planMapIdx = Math.min(S.todayIdx || 0, days.length - 1);
  const sel = days[S.planMapIdx];
  const totEx = days.reduce((a, d) => a + d.exercises.length, 0);
  const totSets = days.reduce((a, d) => a + dayPlannedSets(d), 0);
  const perDay = Math.round(totSets / days.length);
  const todayBadge = '<span class="plan-hoje">HOJE</span>';
  const chips = days.map((d, i) =>
    `<span class="plan-chip-wrap">${i === S.todayIdx ? todayBadge : ''}` +
    `<button type="button" class="plan-chip ${i === S.planMapIdx ? 'on' : ''}" data-planmap="${i}">${esc(d.day)}</button></span>`).join('');
  const lit = planDayLitGroups(sel).join(',');
  const exList = sel.exercises.map((ex, ei) =>
    `<div class="plan-ex-row"><span class="plan-ex-num">${ei + 1}</span>
      <span class="plan-ex-txt"><b>${esc(ex.nameA)}</b>
      <small>${esc(ex.sets || '')} × ${esc(ex.reps || '')}${ex.technique ? ' · ' + esc(ex.technique) : ''}</small></span>
      <button class="yt-btn" data-ytday="${S.planMapIdx}" data-ytex="${ei}" title="Ver vídeo no YouTube">▶️</button>${ex.custom_video ? '<span title="Você tem um vídeo próprio">📹</span>' : ''}</div>`).join('');
  const barColors = ['var(--navy)', 'var(--gold)', '#7fb3d9'];
  const minis = days.map((d, i) => {
    const comp = dayComposition(d);
    const lines = comp.lines.map((l, ci) =>
      `<div class="plan-comp-line"><span class="plan-comp-name ${ci === 0 ? 'strong' : ''}">${esc(l.group)}</span>
        <span class="plan-comp-track"><span class="plan-comp-fill" style="width:${Math.max(3, l.frac * 100).toFixed(1)}%;background:${barColors[ci]}"></span></span>
        <span class="plan-comp-sets ${ci === 0 ? 'strong' : ''}">${l.sets}</span></div>`).join('');
    return `<button type="button" class="plan-mini ${i === S.planMapIdx ? 'on' : ''}" data-planmap="${i}">
      <span class="plan-mini-title"><b>${esc(dayLabel(d))}</b>${i === S.todayIdx ? todayBadge : ''}</span>
      <span class="plan-mini-showing">${i === S.planMapIdx ? 'Em exibição' : ''}</span>
      <span class="plan-mini-fig">${bodyFiguresHTML(`data-lit="${planDayLitGroups(d).join(',')}"`, true)}</span>
      <span class="plan-comp-head">DISTRIBUIÇÃO DAS SÉRIES</span>
      <span class="plan-comp-sum"><b>${comp.total || dayPlannedSets(d)} séries</b> · ~${estimateDayMinutes(d)} min</span>
      ${lines}</button>`;
  }).join('');
  return `<div class="plan-head"><h3>${esc(S.plan.name || 'Rotação A–F')}</h3></div>
  <div class="card plan-nums">
    <div><span class="plan-num-ic">📅</span><b>${days.length}</b><small>dias</small></div>
    <div><span class="plan-num-ic">☰</span><b>${totEx}</b><small>exercícios</small></div>
    <div><span class="plan-num-ic">🏋️</span><b>${totSets}</b><small>séries (~${perDay}/dia)</small></div>
  </div>
  <div class="plan-chips">${chips}</div>
  <div class="card plan-big" id="plan-big">
    <div class="plan-big-head"><h3>${esc(dayLabel(sel))}</h3>${S.planMapIdx === S.todayIdx ? todayBadge : ''}</div>
    <div class="sub">${sel.exercises.length} exercícios · descanso padrão ${dayRestLabel(sel)}</div>
    <div class="plan-big-fig">${bodyFiguresHTML(`data-lit="${lit}"`, true)}</div>
    ${exList}
  </div>
  <div class="plan-todos">TODOS OS DIAS</div>
  <div class="plan-minis">${minis}</div>
  <div class="sub" style="text-align:center;margin-top:10px">O plano pode ser atualizado a qualquer momento — ex: a cada 3 meses. Toque em Editar plano.</div>`;
}

/* Lista de exercícios da Hoje igual à do KORPUS (ordem 10/12):
   mini boneco com músculo em vermelho, pílula do músculo,
   pílulas coloridas de técnica, PRÓXIMO/Iniciar, play circular
   e barrinha de segmentos por série — nas cores do Navy. */
const EX_BACK_GROUPS = ['Costas', 'Tríceps', 'Posterior', 'Glúteos', 'Panturrilha'];
function techniquePill(technique) {
  const t = String(technique || '').trim();
  if (!t) return '';
  const n = normName(t);
  let cls = 'other', label = t.toUpperCase();
  if (/rest-?pause/.test(n)) { cls = 'rest'; label = 'REST-PAUSE'; }
  else if (/drop-?set/.test(n)) { cls = 'drop'; label = 'DROPSET'; }
  else if (/super-?set/.test(n)) { cls = 'super'; label = 'SUPERSET'; }
  return `<span class="ex-tech ${cls}" title="${esc(t)}">${esc(label)}</span>`;
}
function exSetsState(ex, st, savedEntry) {
  const total = Math.max(0, parseInt((st && st.sets) || ex.sets, 10) || 0);
  let done = 0;
  if (st && Array.isArray(st.doneSets)) done = st.doneSets.filter(Boolean).length;
  else if (savedEntry) done = Math.max(0, savedEntry.doneSets || 0);
  done = Math.min(done, total || done);
  return { total: total || done, done, complete: total > 0 && done >= total };
}

function renderHoje() {
  const days = S.plan.days;
  if (!days.length) { $('#hoje-content').innerHTML = '<div class="card">Nenhum dia no plano. Vá em Plano para montar.</div>'; return; }
  const offline = (typeof navigator !== 'undefined' && navigator.onLine === false);
  const d = days[S.todayIdx];
  const draft = S.draft;
  const isDraftDay = draft && draft.dayIdx === S.todayIdx && draft.logDate === S.todayDate;
  // se o treino da data em vista já foi concluído, avisa — o plano do dia continua o mesmo.
  // v61: registro sozinho NÃO é conclusão — desde a v60 o registro nasce durante o
  // treino (salvamento progressivo). Concluído = tem registro e NÃO tem rascunho
  // ativo daquela data (o Concluir apaga o rascunho; treino em andamento o mantém).
  const viewedDone = !!latestTodayLog() && !isDraftDay;
  const doneToday = (S.todayDate === todayISO()) && viewedDone;
  // Dia do curso Navy na data em vista (null sem ciclo ativo). O peso
  // fica inteiro sempre; o PRT entra como fechamento depois da Finalização.
  const navy = navyDayFor(S.todayDate);

  let h = profileBar() + checkinCard() + muralDailyHTML() + noteBanner() + deloadBanner() + (offline
    ? `<div class="card" style="border-color:var(--gold)"><div class="sub">📶 <b>Sem internet</b> — pode treinar normal, tudo sincroniza quando o sinal voltar.</div></div>`
    : '')
    + `<div class="card"><div class="day-head">
      <h3>${esc(dayLabel(d))}</h3><span class="badge">${esc(S.todayDate ? fmtBR(S.todayDate) : '')}</span>
    </div>
    <div class="sub">${d.exercises.length} exercícios • descanso padrão 3 min</div>
    ${(() => { const dv = draftVolume(); return dv ? `<div class="vol-live">🔥 Volume do treino: <b>${dv.toLocaleString('pt-BR')} lbs</b></div>` : ''; })()}
    <label class="lbl">Data do treino</label>
    <input type="date" id="hoje-logdate" value="${esc(S.todayDate)}">
    <label class="lbl">Treinar outro dia do plano</label>
    <select id="hoje-daypick">${days.map((x,i)=>`<option value="${i}" ${i===S.todayIdx?'selected':''}>${esc(dayLabel(x))}</option>`).join('')}</select>
  </div>`
  + (viewedDone
    ? `<div class="card" style="border:2px solid #34c759"><div class="sub">✅ <b>${doneToday ? 'Treino de hoje já concluído' : 'Treino desse dia já concluído'}</b> — registrado no calendário com os pesos.${doneToday ? ' O plano do dia continua o mesmo.' : ''}</div></div>`
    : '');

  h += recoveryCard();
  /* estado real das séries: rascunho do dia ou, sem rascunho, o
     registro já concluído da data em vista (casado pelo nome) */
  const savedEntries = (!isDraftDay && viewedDone)
    ? ((latestTodayLog() || {}).entries || []).filter(e => e && !e.kind) : [];
  const exStates = d.exercises.map((ex, i) => {
    const st = isDraftDay && draft.entries[i];
    const name = st && st.variant === 'B' && ex.nameB ? ex.nameB : ex.nameA;
    const saved = savedEntries.find(e => e.name === name) || savedEntries[i];
    return { st, name, ...exSetsState(ex, st, saved) };
  });
  const exDoneCount = exStates.filter(s => s.complete).length;
  const exPct = d.exercises.length ? Math.round(100 * exDoneCount / d.exercises.length) : 0;
  const nextIdx = exStates.findIndex(s => !s.complete);
  h += `<div class="ex-list-head"><span>🏋️ <b>${exDoneCount} de ${d.exercises.length} exercícios</b></span><b>${exPct}%</b></div>
    <div class="ex-list-bar"><span style="width:${exPct}%;background:${rgbCss(progressRgbAt(exPct / 100))}"></span></div>`;
  d.exercises.forEach((ex, i) => {
    const { st, name, total, done: doneSets, complete: done } = exStates[i];
    const w = st ? [st.weight, st.partnerWeight].filter(Boolean).map(esc).join(' + ') : '';
    const muscle = primaryMuscleOf(name) || primaryMuscleOf(ex.nameA) || primaryMuscleOf(ex.nameB);
    const side = muscle && EX_BACK_GROUPS.includes(muscle) ? 'back' : 'front';
    /* segmentos na régua do KORPUS (ordem 10/12): cada série feita
       ganha a cor da sua posição — vermelho → laranja → amarelo →
       verde, e verde só quando o exercício termina (última série) */
    const segs = Array.from({ length: total }, (_, k) => {
      if (k >= doneSets) return '<span class="ex-seg"></span>';
      const c = rgbCss(progressRgbAt((k + 1) / total));
      return `<span class="ex-seg on" style="background:${c};border-color:${c}"></span>`;
    }).join('');
    h += `<div class="ex ${done?'done':''} ${i === nextIdx ? 'next' : ''}" data-ex="${i}">
      <div class="ex-main">
      <div class="num">${done ? '✓' : (i+1)}</div>
      <div class="ex-fig"><img class="bodyfig-img" data-bodyfig="${side}" data-lit="${esc(muscle || '')}" alt="Boneco anatômico${muscle ? ' — ' + esc(muscle) + ' em vermelho' : ''}"></div>
      <div class="info"><b>${esc(name)}</b>
      <div class="ex-meta">${muscle ? `<span class="ex-muscle">${esc(muscle.toUpperCase())}</span>` : ''}<span class="ex-sets">${esc(ex.sets||'')}× ${esc(ex.reps||'')}</span>${w?`<span class="w">${w}</span>`:''}</div>
      ${i === nextIdx ? '<div class="ex-next"><span class="ex-next-badge">PRÓXIMO</span><span class="ex-start">Iniciar ›</span></div>' : ''}
      ${techniquePill((st && st.technique) || ex.technique)}</div>
      ${ex.custom_video?'<span title="Você tem um vídeo próprio neste exercício">📹</span>':''}<button class="yt-btn" data-yt="${i}" data-v="${st && st.variant === 'B' && ex.nameB ? 'B' : 'A'}" title="Ver vídeo no YouTube" aria-label="Ver vídeo de ${esc(name)}">▶</button><div class="chev">›</div></div>
      ${total ? `<div class="ex-segs" aria-label="${doneSets} de ${total} séries feitas">${segs}</div>` : ''}</div>`;
  });

  // finalização + fechamento PRT + concluir (concluir o peso não conclui
  // o fechamento e vice-versa — cada um salva o seu)
  {
  // sem rascunho (peso já concluído), a Finalização mostra o cardio/abs
  // já registrados no dia — inclusive os preenchidos pelo fechamento
  const savedLog = !isDraftDay ? latestTodayLog() : null;
  const savedCardio = savedLog && (savedLog.entries || []).find(e => e.kind === 'cardio');
  const savedAbs = savedLog && (savedLog.entries || []).find(e => e.kind === 'abs');
  const fc = (isDraftDay && draft.cardio) || (savedCardio
    ? { done: true, machine: savedCardio.machine || '', minutes: savedCardio.minutes } : {});
  const fa = (isDraftDay && draft.abs) || (savedAbs
    ? { done: true, exercise: savedAbs.exercise || '', sets: savedAbs.sets } : {});
  h += `<div class="card"><h3>Finalização 🏁</h3>
    <label class="lbl">Cardio</label>
    <div class="row2">
      <select id="f-cardio-done">
        <option value="">Não fiz</option>
        <option value="1" ${fc.done?'selected':''}>Fiz cardio</option>
      </select>
      <select id="f-cardio-machine">${CARDIO_MACHINES.map(m=>`<option ${fc.machine===m?'selected':''}>${m}</option>`).join('')}</select>
    </div>
    <div class="row2"><div><label class="lbl">Minutos</label>
      <input id="f-cardio-min" type="number" inputmode="numeric" min="1" placeholder="20" value="${esc(fc.minutes||'')}"></div>
    </div>
    <label class="lbl">Abdominais</label>
    <div class="row2">
      <select id="f-abs-done">
        <option value="">Não fiz</option>
        <option value="1" ${fa.done?'selected':''}>Fiz abs</option>
      </select>
      <select id="f-abs-ex">${ABS_EXERCISES.map(m=>`<option ${fa.exercise===m?'selected':''}>${m}</option>`).join('')}</select>
    </div>
    <div class="row2"><div><label class="lbl">Séries</label>
      <input id="f-abs-sets" type="number" inputmode="numeric" min="1" placeholder="3" value="${esc(fa.sets||'')}"></div>
      <div><label class="lbl">Esforço (RPE 1–10)</label>
      <select id="f-rpe"><option value="">—</option>${[1,2,3,4,5,6,7,8,9,10].map(n=>`<option value="${n}" ${String(draft&&draft.rpe)===String(n)?'selected':''}>${n}</option>`).join('')}</select></div>
    </div>
    <div class="sub">O cardio e o abs entram no histórico e nas estatísticas. 💪</div>
    <label class="lbl">Foto do treino 📸</label>
    <div class="row2"><div><button class="btn" id="f-photo">📸 Adicionar foto do treino</button></div></div>
    <div id="f-photos" class="mini-thumbs"></div>
  </div>`;
  h += navyFechamentoCard(navy, d);
  h += `<button class="btn primary" id="btn-finish">Concluir treino ✓</button>
        <button class="btn spotify" id="btn-spotify">🎵 Tocar playlist de treino</button>
        <button class="btn" id="btn-discard" style="${isDraftDay?'':'display:none'}">Descartar rascunho</button>`;
  }
  $('#hoje-content').innerHTML = h;
  hydrateBodyFigures($('#hoje-content'));
  wireFechamento(); // fechamento executa aqui na Hoje, sem ir pra aba Navy
  $('#hoje-date').textContent = weekdayBR(S.todayDate);
  wireCheckinCard();

  const btnSpotify = $('#btn-spotify');
  if (btnSpotify) btnSpotify.addEventListener('click', () => {
    window.open((S.meta && S.meta.spotify_playlist) || DEFAULT_SPOTIFY, '_blank');
  });

  $('#hoje-logdate').addEventListener('change', e => {
    S.todayDate = e.target.value || todayISO();
    S.todayIdx = computeTodayIdx(); // o plano acompanha a data escolhida
    ensureDraft();
    renderHoje();
  });
  const daypick = $('#hoje-daypick');
  if (daypick) daypick.addEventListener('change', async e => {
    S.todayIdx = +e.target.value; clearDraft();
    // a escolha passa a ser a nova âncora: a rotação por data conta daqui em diante
    try {
      const n = S.plan.days.length || 1;
      S.meta.rotation_base_date = S.todayDate;
      S.meta.rotation_base_idx = (((+e.target.value) % n) + n) % n;
      await Store.saveMeta(S.meta);
    } catch (err) {}
    renderHoje();
  });
  $$('#hoje-content .ex').forEach(el => el.addEventListener('click', () => openExercise(+el.dataset.ex)));  $$('#hoje-content .yt-btn').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const ex = S.plan.days[S.todayIdx].exercises[+b.dataset.yt];
    window.open(ytUrlFor(ex, b.dataset.v), '_blank');
  }));
  wireProfileBar();
  wireNoteBanner();
  wireMuralDaily();
  wireDeloadBanner();
  const btnFinish = $('#btn-finish');
  if (btnFinish) btnFinish.addEventListener('click', finishWorkout);
  // finalização: salva no rascunho a cada mudança
  const updFin = () => {
    ensureDraft();
    S.draft.cardio = { done: $('#f-cardio-done').value === '1', machine: $('#f-cardio-machine').value, minutes: $('#f-cardio-min').value };
    S.draft.abs = { done: $('#f-abs-done').value === '1', exercise: $('#f-abs-ex').value, sets: $('#f-abs-sets').value };
    S.draft.rpe = $('#f-rpe').value;
    saveDraft();
  };
  ['f-cardio-done','f-cardio-machine','f-cardio-min','f-abs-done','f-abs-ex','f-abs-sets','f-rpe']
    .forEach(id => { const el = document.getElementById(id); if (el) el.addEventListener('change', updFin); });
  const fp = document.getElementById('f-photo');
  if (fp) fp.addEventListener('click', () => pickPhoto(f => openPhotoEditor(f, S.todayDate, dayLabel(S.plan.days[S.todayIdx]))));
  paintTodayThumbs();
  const btnDiscard = $('#btn-discard');
  if (btnDiscard) btnDiscard.addEventListener('click', () => { clearDraft(); renderHoje(); toast('Rascunho descartado.'); });
}

function ensureDraft() {
  if (!S.draft || S.draft.dayIdx !== S.todayIdx || S.draft.logDate !== S.todayDate) {
    S.draft = { dayIdx: S.todayIdx, logDate: S.todayDate, entries: {}, notes: '',
      cardio: { done: false, machine: '', minutes: '' }, abs: { done: false, exercise: '', sets: '' }, rpe: '' };
    saveDraft();
    // marca o início do treino (pra duração no "treino pago") assim que o
    // rascunho nasce — vale pra qualquer fluxo, não só abrindo exercício
    try {
      const wk = 'wstart.' + (Store.user && Store.user.id) + '.' + S.draft.logDate;
      if (!localStorage.getItem(wk)) localStorage.setItem(wk, String(Date.now()));
    } catch (e) {}
  }
}

// pesos do último treino concluído deste mesmo dia do plano.
// Quando o treino é finalizado, o próximo treino desse plano já abre
// com as cargas usadas da última vez — é só ajustar se for aumentar.
function lastEntryFor(ex, dayLbl) {
  const targets = [normName(ex.nameA), normName(ex.nameB)].filter(Boolean);
  if (!targets.length) return null;
  for (const l of (S.logs || [])) {
    if (l.day_label !== dayLbl) continue;
    for (const e of (l.entries || [])) {
      if (e.kind) continue;
      if (targets.includes(normName(e.name))) {
        return { weight: e.weight || '', partnerWeight: e.partnerWeight || '', partnerReps: e.partnerReps || '', notes: e.notes || '',
          setRows: (e.setRows || []).map(rw => ({ w: rw.w || '', w2: rw.w2 || '', r: rw.r || '', done: false, warm: rw.warm === true, drop: rw.drop === true })) };
      }
    }
  }
  return null;
}
// repsFieldInitial do iOS (finish.ts): na abertura, a reps da linha só
// nasce do valor salvo quando ele é número puro plausível (1–100);
// faixa do plano ("8-12") NÃO preenche o campo — fica vazio pra digitar.
function repsFieldInitialWeb(savedR) {
  const t = String(savedR == null ? '' : savedR).trim();
  if (t !== '' && /^\d+$/.test(t)) {
    const n = parseInt(t, 10);
    return n >= 1 && n <= 100 ? String(n) : '';
  }
  return '';
}
// legacyToRows do iOS (finish.ts): treino antigo sem setRows, só com o
// peso geral ("80/85" ou "80+85") — cada carga vira uma linha, reps vazia.
function legacyToRowsWeb(weight, partnerWeight) {
  const parse = s => String(s || '').split(/[+/]/)
    .map(p => parseFloat(p.trim().replace(',', '.')))
    .filter(n => !isNaN(n) && n > 0);
  const a = parse(weight), b = parse(partnerWeight);
  const n = Math.max(a.length, b.length);
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({ w: a[i] != null ? String(a[i]) : '', w2: b[i] != null ? String(b[i]) : '',
      r: '', done: false, warm: false, drop: false });
  }
  return out;
}
// peso "geral" = resumo das séries — mantém compat com telas antigas, CSV e volume.
// Se todas as séries têm o mesmo peso, mostra um valor só ("80", não "80/80/80").
function syncWeightFromRows(st) {
  const ws = (st.setRows || []).map(rw => (rw.w || '').trim()).filter(Boolean);
  st.weight = ws.length && ws.every(w => w === ws[0]) ? ws[0] : ws.join('/');
  const w2s = (st.setRows || []).map(rw => (rw.w2 || '').trim()).filter(Boolean);
  if (w2s.length) st.partnerWeight = w2s.every(w => w === w2s[0]) ? w2s[0] : w2s.join('/');
}
/* Calculadora de anilhas (COD-07) — porte literal de
   src/lib/core/plates.ts do iOS (PlatesCalc do Android): dado o
   peso total e a barra, as anilhas de CADA LADO (guloso, da maior
   pra menor), na unidade de exibição. A unidade segue o meta.unit
   como no iOS (padrão lbs, que é a unidade do editor web; kg
   quando configurado) — as cargas moram em lbs. */
function platesBars(lbs) { return lbs ? [45, 35] : [20, 15]; }
function platesList(lbs) { return lbs ? [45, 35, 25, 10, 5, 2.5] : [25, 20, 15, 10, 5, 2.5, 1.25]; }
function platesCalc(target, bar, lbs) {
  if (target <= bar) return null;
  let side = (target - bar) / 2;
  const used = [];
  for (const p of platesList(lbs)) {
    while (side >= p - 1e-9) {
      used.push(p);
      side = Math.round((side - p) * 100) / 100;
    }
  }
  const achieved = bar + 2 * used.reduce((a, b) => a + b, 0);
  return { perSide: used, achieved, exact: Math.abs(achieved - target) <= 0.01 };
}
function fmtPlate(v) {
  if (v === Math.floor(v)) return String(Math.trunc(v));
  return String(v).replace(/0+$/, '').replace(/\.$/, '');
}
/* texto do resultado do painel — os mesmos textos do PlatesPanel
   do iOS, incluindo o aviso quando não fecha exato. */
function platesResultHtml(target, bar, lbs, unit) {
  const parsed = Number(String(target).replace(',', '.'));
  const t = Number.isFinite(parsed) ? parsed : 0;
  if (t <= 0) return '<div class="plates-hint">Digite o peso total pra ver as anilhas.</div>';
  if (t <= bar) return '<div class="plates-hint">O peso é menor ou igual ao da barra — sem anilhas.</div>';
  const r = platesCalc(t, bar, lbs);
  if (!r) return '';
  return `<div class="plates-result">Cada lado: ${r.perSide.length === 0 ? '—' : r.perSide.map(fmtPlate).join(' + ')} (${unit} por lado)</div>`
    + `<div class="plates-sub">${r.exact ? '✓ Fecha exato!' : `Mais perto possível: ${fmtPlate(r.achieved)} ${unit}`}</div>`;
}

// banner de recorde VIVO do editor (paridade com o PrBanner do iOS):
// recorde = maior carga de TRABALHO do histórico, fora o log do dia do
// rascunho (série feita, sem aquecimento/drop; importado/seed fora)
function histMaxLoadWeb(nm) {
  const k = normName(nm); if (!k) return null;
  const draftDate = (S.draft && S.draft.logDate) || S.todayDate;
  let best = null;
  const consider = w => { if (w != null && (best == null || w > best)) best = w; };
  (S.logs || []).forEach(l => {
    if (l.log_date === draftDate) return;
    (l.entries || []).forEach(e => {
      if (e.kind || e.seeded) return;
      const side = (name, pick, fallback) => {
        if (!name || normName(name) !== k) return;
        const rows = e.setRows || [];
        if (rows.length) {
          let saw = false;
          rows.forEach(rw => {
            const raw = pick(rw) || '';
            if (String(raw).trim() !== '') saw = true;
            if (!rw.done || rw.warm === true || rw.drop === true) return;
            consider(maxLoad(raw));
          });
          if (saw) return;
        }
        consider(maxLoad(fallback));
      };
      side(e.name, rw => rw.w, e.weight);
      if (e.partnerName) side(e.partnerName, rw => rw.w2, e.partnerWeight);
    });
  });
  return best;
}
// melhor carga de trabalho atual do editor (aquecimento/drop fora;
// não precisa estar marcada — é ao vivo, enquanto digita)
function curBestWeb(st, partnerSide) {
  let best = null;
  (st.setRows || []).forEach(rw => {
    if (rw.warm === true || rw.drop === true) return;
    const w = maxLoad(partnerSide ? rw.w2 : rw.w);
    if (w != null && (best == null || w > best)) best = w;
  });
  return best;
}
function openExercise(i) {
  ensureDraft();
  // marca o início do treino (pra calcular a duração no "treino pago")
  try {
    const wk = 'wstart.' + (Store.user && Store.user.id) + '.' + S.todayDate;
    if (!localStorage.getItem(wk)) localStorage.setItem(wk, String(Date.now()));
  } catch (e) {}
  const ex = S.plan.days[S.todayIdx].exercises[i];
  let st = S.draft.entries[i];
  let prefilled = false;
  if (!st) {
    st = { variant: 'A', weight: '', partnerWeight: '', partnerReps: '', doneSets: [], setRows: null, notes: '', sets: ex.sets, reps: ex.reps, technique: ex.technique, rest: ex.rest };
    const last = lastEntryFor(ex, dayLabel(S.plan.days[S.todayIdx]));
    if (last && (last.weight || last.partnerWeight || last.notes || (last.setRows && last.setRows.length))) {
      st.weight = last.weight; st.partnerWeight = last.partnerWeight; st.partnerReps = last.partnerReps;
      st.notes = last.notes || '';
      if (last.setRows && last.setRows.length) st._prefillRows = last.setRows;
      else if (last.weight || last.partnerWeight) st._legacyLast = { weight: last.weight, partnerWeight: last.partnerWeight };
      prefilled = true;
    }
  }
  // Plano atual = o variant salvo; ausente/inválido cai no A (iOS: variant ?? 'A')
  if (st.variant !== 'A' && st.variant !== 'B') st.variant = 'A';
  const name = st.variant === 'B' && ex.nameB ? ex.nameB : ex.nameA;
  const partner = ssPartner(st.technique || ex.technique);
  const histMain = histMaxLoadWeb(name);
  const histPartner = partner ? histMaxLoadWeb(partner) : null;
  const nSets = Math.max(1, parseInt(st.sets || ex.sets || '3', 10) || 3);
  // Tabela por série: peso e reps individuais. Na primeira abertura, preenche com as
  // séries do último treino (se houver) ou com o peso/reps do plano.
  if (!st.setRows || !st.setRows.length) {
    if (st._legacyLast) {
      // treino antigo sem setRows: as cargas do peso geral viram as linhas
      st.setRows = legacyToRowsWeb(st._legacyLast.weight, st._legacyLast.partnerWeight);
      delete st._legacyLast;
    } else {
      const src = st._prefillRows || [];
      const defW = String(st.weight || '').split('/').map(s => s.trim());
      const defW2 = String(st.partnerWeight || '').split('/').map(s => s.trim());
      st.setRows = [];
      for (let k = 0; k < nSets; k++) {
        const pr = src[k] || {};
        st.setRows.push({
          w: pr.w || defW[k] || defW[0] || '',
          w2: pr.w2 || defW2[k] || defW2[0] || '',
          r: repsFieldInitialWeb(pr.r),
          done: !!(st.doneSets && st.doneSets[k]),
          warm: pr.warm === true,
          drop: pr.drop === true,
        });
      }
      delete st._prefillRows;
    }
  }
  while (st.setRows.length < nSets) {
    const f = st.setRows[0] || {};
    st.setRows.push({ w: f.w || '', w2: f.w2 || '', r: '', done: false, warm: false, drop: false });
  }
  if (st.setRows.length > nSets) st.setRows.length = nSets;
  st.doneSets = st.setRows.map(rw => !!rw.done);
  syncWeightFromRows(st);
  // se a técnica do plano mudou depois que o rascunho nasceu (ex.: patch colocou
  // o drop-set), reflete no treino de hoje — só preenche quando está vazio
  if (!st.technique && ex.technique) { st.technique = ex.technique; }

  const rowsHtml = `
    <div class="set-tools"><button type="button" class="btn small" id="m-markall">✓✓ Marcar todas as séries</button><button type="button" class="btn small set-count" id="m-set-minus" title="Remover série" aria-label="Remover série"${st.setRows.length <= 1 ? ' disabled' : ''}>− série</button><button type="button" class="btn small set-count" id="m-set-plus" title="Adicionar série" aria-label="Adicionar série">+ série</button></div>
    <div class="set-hint">🔥 = aquecimento · D = drop</div>
    <div class="settable" id="m-setrows">
      <div class="setrow sethead${partner ? ' cols5' : ''}"><span>#</span><span>Peso (lbs)</span>${partner ? '<span>Peso 2 (lbs)</span>' : ''}<span>Reps</span><span></span><span></span><span></span></div>
      ${st.setRows.map((rw, k) => `
      <div class="setrow${partner ? ' cols5' : ''}" data-k="${k}">
        <span class="setnum">${k + 1}<small class="set-aq"${rw.warm ? '' : ' hidden'}>AQ</small><small class="set-drop"${rw.drop ? '' : ' hidden'}>DROP</small></span>
        <input class="set-w" inputmode="decimal" value="${esc(rw.w)}" placeholder="—" aria-label="Peso série ${k + 1}">
        ${partner ? `<input class="set-w2" inputmode="decimal" value="${esc(rw.w2)}" placeholder="—" aria-label="Peso 2 série ${k + 1}">` : ''}
        <input class="set-r" inputmode="numeric" value="${esc(rw.r)}" placeholder="—" aria-label="Reps série ${k + 1}">
        <button class="set-flag${rw.warm ? ' on' : ''}" data-k="${k}" data-flag="warm" title="Aquecimento (AQ)" aria-label="Aquecimento série ${k + 1}">🔥</button>
        <button class="set-flag${rw.drop ? ' on' : ''}" data-k="${k}" data-flag="drop" title="Drop-set" aria-label="Drop série ${k + 1}">D</button>
        <button class="set-done${rw.done ? ' on' : ''}" data-k="${k}" title="Marcar série concluída">✓</button>
      </div>`).join('')}
    </div>`;

  const loadHtml = partner ? `
    <div><label class="lbl">Séries</label><input id="m-sets" value="${esc(st.sets || ex.sets || '')}"></div>
    <div class="row2">
      <div><label class="lbl">Reps (padrão)</label><input id="m-reps" value="${esc(st.reps || ex.reps || '')}"></div>
      <div><label class="lbl">Técnica</label><input id="m-tech" value="${esc(st.technique || ex.technique || '')}"></div>
    </div>
    <div class="ss-head">1 — ${esc(name)}</div>
    <div class="ss-head">2 — ${esc(partner)} <small>(super-set)</small></div>
    <label class="lbl">Séries — peso e reps por série</label>
    <div id="m-prbanner"></div>
    ${rowsHtml}` : `
    <div class="row2">
      <div><label class="lbl">Séries</label><input id="m-sets" value="${esc(st.sets || ex.sets || '')}"></div>
      <div><label class="lbl">Reps (padrão)</label><input id="m-reps" value="${esc(st.reps || ex.reps || '')}"></div>
    </div>
    <div><label class="lbl">Técnica</label><input id="m-tech" value="${esc(st.technique || ex.technique || '')}"></div>
    <label class="lbl">Séries — peso e reps por série</label>
    <div id="m-prbanner"></div>
    ${rowsHtml}`;

  openModal(`
    <h3>${esc(name)}${partner ? ' <small style="color:var(--muted)">+ super-set</small>' : ''}</h3>
    <div class="sub">${esc(S.plan.days[S.todayIdx].muscle || '')}</div>
    <button class="btn" id="m-yt">▶️ Ver vídeo do exercício</button>
    <div class="card" style="margin:8px 0"><h4 style="margin:0 0 6px">📹 Meu vídeo</h4>
      <div id="m-myvideo"></div>
      <div class="row2">
        <button class="btn" id="m-record">🎥 Gravar agora</button>
        <button class="btn" id="m-upload">📁 Enviar vídeo</button>
      </div>
      <input type="file" id="m-videofile" accept="video/*" style="display:none">
      <input type="file" id="m-videocam" accept="video/*" capture="user" style="display:none">
      <div class="sub" id="m-videostatus"></div>
    </div>
    <button class="btn small" id="m-plates-toggle">🏋️ Anilhas</button>
    <div class="plates-panel" id="m-plates" hidden></div>
    ${ex.nameB ? `<div class="ab-toggle">
      <button type="button" class="${st.variant==='A'?'active':''}" data-v="A" aria-pressed="${st.variant==='A'}"><span class="ab-tag">Plano A</span><span class="ab-name">${esc(ex.nameA)}</span></button>
      <button type="button" class="${st.variant==='B'?'active':''}" data-v="B" aria-pressed="${st.variant==='B'}"><span class="ab-tag">Plano B</span><span class="ab-name">${esc(ex.nameB)}</span></button>
    </div>` : `<div class="plan-a-only"><span>Plano A</span><b>${esc(ex.nameA)}</b></div>`}
    ${loadHtml}
    ${prefilled ? '<div class="prefill-note">↩ puxei o peso e as observações do seu último treino deste plano — ajusta se precisar 💪</div>' : ''}
    <div class="rest-korpus">
      <div class="rest-caps">⏱ Descanso (segundos)</div>
      <div class="rest-row">
        <button type="button" class="rest-btn rest-step" id="m-rest-minus" title="Tirar 10 segundos">−10</button>
        <span class="rest-num" id="m-rest-num">${esc(restToSec(st.rest || ex.rest))}</span>
        <button type="button" class="rest-btn rest-step" id="m-rest-plus" title="Adicionar 10 segundos">+10</button>
      </div>
      <input id="m-rest" type="hidden" value="${esc(st.rest || ex.rest || 180)}">
    </div>
    <button class="btn rest-start" id="m-timer">⏱ Descanso</button>
    <label class="lbl" for="m-notes">Anotações</label>
    <textarea id="m-notes" rows="2">${esc(st.notes)}</textarea>
    <button class="btn primary" id="m-save">Salvar</button>
    <button class="btn" id="m-close">Voltar</button>`);

  const readFields = () => {
    st.sets = $('#m-sets').value; st.reps = $('#m-reps').value; st.technique = $('#m-tech').value;
    st.rest = $('#m-rest').value; st.notes = $('#m-notes').value;
    $$('#m-setrows .setrow[data-k]').forEach(row => {
      const k = +row.dataset.k, rw = st.setRows[k];
      if (!rw) return;
      rw.w = row.querySelector('.set-w').value;
      rw.r = row.querySelector('.set-r').value;
      const w2 = row.querySelector('.set-w2');
      if (w2) rw.w2 = w2.value;
    });
    st.doneSets = st.setRows.map(rw => !!rw.done);
    syncWeightFromRows(st);
    if (partner) st.partnerReps = st.reps;
  };

  // banner de recorde ao vivo (mesma regra e textos do iOS):
  // bateu -> faixa dourada 🔥; senão, linha calma 🏆 com o recorde
  const paintPrBanner = () => {
    const box = $('#m-prbanner'); if (!box) return;
    const side = (label, hist, cur) => {
      if (hist == null) return '';
      if (cur != null && cur > hist)
        return `<div class="pr-hot">🔥 ${label ? esc(label) + ' — ' : ''}Você está batendo seu recorde: ${cur} lbs (era ${hist} lbs)!</div>`;
      return `<div class="pr-calm">🏆 ${label ? esc(label) + ': ' : ''}Seu recorde: ${hist} lbs — bata ele! 💪</div>`;
    };
    const html = side(partner ? name : '', histMain, curBestWeb(st, false))
      + (partner ? side(partner, histPartner, curBestWeb(st, true)) : '');
    box.innerHTML = html ? `<div class="pr-wrap">${html}</div>` : '';
  };
  paintPrBanner();

  $$('#modal-card .ab-toggle button').forEach(b => b.addEventListener('click', () => {
    if (st.variant === b.dataset.v) return; // já ativo: no-op, como o sessionSetVariant do iOS
    readFields(); // descarrega a edição pendente antes de trocar (flushTextPush do iOS): nada se perde
    st.variant = b.dataset.v; S.draft.entries[i] = st; saveDraft(); openExercise(i);
  }));
  $('#m-yt').addEventListener('click', () => window.open(ytUrlFor(ex, st.variant), '_blank'));
  // ---- calculadora de anilhas (COD-07, espelho do PlatesPanel do iOS) ----
  // O painel monta ao abrir e desmonta ao fechar: o alvo nasce do
  // peso da primeira série de trabalho (parte antes da '/'),
  // convertido pra unidade de exibição, e a barra é a primeira da
  // unidade — igual ao remember do iOS. Como o campo só nasce no
  // clique, ele fica fora do auto-save do editor (não é dado do
  // exercício, é só conta).
  $('#m-plates-toggle').addEventListener('click', () => {
    const panel = $('#m-plates');
    if (!panel.hidden) { panel.hidden = true; panel.innerHTML = ''; return; }
    const kg = !!(S.meta && S.meta.unit === 'kg');
    const unit = kg ? 'kg' : 'lbs';
    const bars = platesBars(!kg);
    let bar = bars[0];
    const firstW = String((st.setRows.find(rw => rw.warm !== true) || {}).w || '').split('/')[0].trim();
    const firstLbs = parseFloat(firstW.replace(',', '.'));
    const target0 = firstLbs > 0
      ? String(Math.round((kg ? firstLbs / 2.20462 : firstLbs) * 10) / 10).replace('.', ',')
      : '';
    panel.innerHTML = `
      <div class="plates-title">🏋️ Calculadora de anilhas</div>
      <div class="plates-row">
        <div class="plates-col">
          <label class="plates-label" for="m-plates-target">Peso total (${unit})</label>
          <input id="m-plates-target" inputmode="decimal" value="${esc(target0)}">
        </div>
        <div class="plates-col">
          <div class="plates-label">Barra (${unit})</div>
          <div class="plates-bars">${bars.map(b => `<button type="button" class="plates-bar${b === bar ? ' on' : ''}" data-bar="${b}">${fmtPlate(b)}</button>`).join('')}</div>
        </div>
      </div>
      <div id="m-plates-result"></div>`;
    panel.hidden = false;
    const paintPlates = () => {
      $('#m-plates-result').innerHTML = platesResultHtml($('#m-plates-target').value, bar, !kg, unit);
    };
    $('#m-plates-target').addEventListener('input', paintPlates);
    $$('#m-plates .plates-bar').forEach(b => b.addEventListener('click', () => {
      bar = +b.dataset.bar;
      $$('#m-plates .plates-bar').forEach(x => x.classList.toggle('on', x === b));
      paintPlates();
    }));
    paintPlates();
  });
  // ---- vídeo próprio do exercício ----
  const mvBox = $('#m-myvideo'), mvStatus = $('#m-videostatus');
  const paintMyVideo = () => {
    if (!mvBox) return;
    mvBox.innerHTML = ex.custom_video
      ? `<video src="${esc(ex.custom_video)}" controls playsinline style="width:100%;border-radius:10px;max-height:280px;background:#000"></video>
         <button class="btn" id="m-videorm" style="margin-top:6px">🗑️ Remover meu vídeo</button>`
      : `<div class="sub">Nenhum vídeo seu ainda — grave sua execução pra conferir a forma 💪</div>`;
    const rm = $('#m-videorm');
    if (rm) rm.addEventListener('click', async () => {
      if (!confirm('Remover seu vídeo deste exercício?')) return;
      ex.custom_video = '';
      try { await Store.savePlan(S.plan); } catch (e) {}
      paintMyVideo(); toast('Vídeo removido ✓');
    });
  };
  paintMyVideo();
  const handleVideoFile = async (file) => {
    if (!file) return;
    if (!file.type.startsWith('video/')) { toast('Escolha um arquivo de vídeo 🎥'); return; }
    if (file.size > 200 * 1024 * 1024) { toast('Vídeo muito grande (máx 200MB) ⚠️'); return; }
    if (mvStatus) mvStatus.textContent = 'Enviando vídeo... ⏳';
    try {
      const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().slice(0, 4);
      const path = Store.user.id + '/' + Date.now() + '.' + ext;
      await SB.storageUploadTo('exercise-videos', path, file, file.type);
      ex.custom_video = SB.storagePublicUrl('exercise-videos', path);
      await Store.savePlan(S.plan);
      paintMyVideo();
      if (mvStatus) mvStatus.textContent = '';
      toast('Seu vídeo foi salvo! 📹✓');
    } catch (e) {
      if (mvStatus) mvStatus.textContent = '';
      toast('Erro ao enviar: ' + (e.message || e));
    }
  };
  $('#m-record').addEventListener('click', () => $('#m-videocam').click());
  $('#m-upload').addEventListener('click', () => $('#m-videofile').click());
  $('#m-videocam').addEventListener('change', e => handleVideoFile(e.target.files[0]));
  $('#m-videofile').addEventListener('change', e => handleVideoFile(e.target.files[0]));
  $('#m-sets').addEventListener('change', e => {
    st.sets = e.target.value;
    const n = Math.max(1, parseInt(st.sets, 10) || 3);
    const rows = [];
    for (let k = 0; k < n; k++) {
      rows.push(st.setRows[k] || { w: (st.setRows[0] || {}).w || '', w2: (st.setRows[0] || {}).w2 || '', r: st.reps || ex.reps || '', done: false, warm: false, drop: false });
    }
    st.setRows = rows;
    st.doneSets = rows.map(rw => !!rw.done);
    S.draft.entries[i] = st; saveDraft(); openExercise(i);
  });
  // ✓✓ Marcar todas as séries (COD-08, espelho do sessionMarkAll do iOS):
  // marca TODAS de uma vez e salva; tocar de novo NÃO desmarca (idempotente,
  // igual ao iOS). Sem timer de descanso — o iOS também não dispara aqui.
  $('#m-markall').addEventListener('click', () => {
    readFields(); // captura pesos/reps digitados antes de marcar
    st.setRows.forEach(rw => { rw.done = true; });
    $$('#m-setrows .set-done').forEach(b => b.classList.add('on'));
    st.doneSets = st.setRows.map(x => !!x.done);
    S.draft.entries[i] = st; saveDraft(); // volume/recorde leem do rascunho salvo
  });
  // + série / − série (restaurados a pedido do dono): adiciona/remove a
  // última linha respeitando o mínimo de 1, sem perder o que foi digitado.
  const stepSets = d => {
    readFields();
    const n = Math.max(1, st.setRows.length + d);
    if (n === st.setRows.length) return;
    if (d > 0) {
      const last = st.setRows[st.setRows.length - 1] || {};
      st.setRows.push({ w: last.w || '', w2: last.w2 || '', r: st.reps || ex.reps || '', done: false, warm: false, drop: false });
    } else st.setRows.length = n;
    st.sets = String(n);
    st.doneSets = st.setRows.map(x => !!x.done);
    syncWeightFromRows(st);
    S.draft.entries[i] = st; saveDraft(); openExercise(i);
  };
  $('#m-set-plus').addEventListener('click', () => stepSets(1));
  $('#m-set-minus').addEventListener('click', () => stepSets(-1));
  $$('#m-setrows .set-done').forEach(b => b.addEventListener('click', () => {
    const k = +b.dataset.k, rw = st.setRows[k];
    if (!rw) return;
    rw.done = !rw.done; b.classList.toggle('on', rw.done);
    st.doneSets = st.setRows.map(x => !!x.done);
    S.draft.entries[i] = st; saveDraft(); // marca série e já salva
    if (rw.done) startRestTimer(restToSec(st.rest), name); // série feita → descansa
  }));
  // toggles 🔥 aquecimento / D drop por série (flags warm/drop, como no iOS)
  $$('#m-setrows .set-flag').forEach(b => b.addEventListener('click', () => {
    const k = +b.dataset.k, rw = st.setRows[k], f = b.dataset.flag;
    if (!rw || (f !== 'warm' && f !== 'drop')) return;
    rw[f] = !rw[f]; b.classList.toggle('on', rw[f]);
    const lab = b.closest('.setrow').querySelector(f === 'warm' ? '.set-aq' : '.set-drop');
    if (lab) lab.hidden = !rw[f];
    S.draft.entries[i] = st; saveDraft();
  }));
  // AUTO-SAVE: qualquer valor digitado salva na hora (aparelho + nuvem).
  // Fechar o app no meio do exercício não apaga mais nada.
  $$('#modal-card input, #modal-card textarea').forEach(el => {
    el.addEventListener('input', () => { readFields(); paintPrBanner(); S.draft.entries[i] = st; saveDraft(); });
  });
  // pílula KORPUS do descanso: −10/+10 ajusta os segundos configurados
  // (o #m-rest oculto guarda o valor; readFields/auto-save seguem iguais)
  const paintRestNum = () => { const n = $('#m-rest-num'); if (n) n.textContent = restToSec($('#m-rest').value); };
  const stepRest = d => {
    const inp = $('#m-rest'); if (!inp) return;
    inp.value = Math.max(10, (parseInt(inp.value, 10) || 180) + d);
    paintRestNum();
    inp.dispatchEvent(new Event('input', { bubbles: true })); // auto-save lê o valor novo
  };
  $('#m-rest-minus').addEventListener('click', () => stepRest(-10));
  $('#m-rest-plus').addEventListener('click', () => stepRest(10));
  $('#m-timer').addEventListener('click', () => {
    readFields();
    S.draft.entries[i] = st; saveDraft(); closeModal();
    startRestTimer(restToSec(st.rest), name);
    toast('Descansando… te aviso quando acabar ⏱');
  });
  // Salvar/Voltar (COD-14, espelho do ExerciseSheet iOS): os dois
  // persistem séries/flags/notas/plano e fecham sem aviso — no iOS o
  // close(saved) sempre grava a entry; a única diferença é o toast.
  // Tocar no fundo do modal é o mesmo Voltar (o onRequestClose de lá).
  const closeExercise = (saved) => {
    readFields();
    S.draft.entries[i] = st; saveDraft(); closeModal(); renderHoje();
    if (saved) toast('Exercício salvo ✓');
  };
  $('#m-save').addEventListener('click', () => closeExercise(true));
  $('#m-close').addEventListener('click', () => closeExercise(false));
  modalBackdropClose = () => closeExercise(false);
}

/* timer de descanso flutuante: aparece sozinho ao concluir uma série,
   não bloqueia a tela — dá pra mexer no app enquanto descansa.
   Contagem por timestamp (endAt) + salva no localStorage: continua certa
   mesmo com o app minimizado ou se a página recarregar. */
let restTimer = null;
const REST_KEY = 'cn_rest_timer';
function restLeft() {
  if (!restTimer) return 0;
  const ms = restTimer.paused ? restTimer.leftMs : restTimer.endAt - Date.now();
  return Math.max(0, Math.ceil(ms / 1000));
}
function persistRest() {
  try {
    if (restTimer) localStorage.setItem(REST_KEY, JSON.stringify({ endAt: restTimer.endAt, total: restTimer.total, label: restTimer.label, paused: !!restTimer.paused, leftMs: restTimer.paused ? restTimer.leftMs : null, min: !!restTimer.min }));
    else localStorage.removeItem(REST_KEY);
  } catch (e) {}
}
// barra de descanso visível = respiro extra no fim da tela (v104)
function setRestBarVisible(on) {
  const bar = $('#restbar'); if (bar) bar.classList.toggle('hidden', !on);
  document.body.classList.toggle('rest-on', !!on);
  // minimizada = barra fina (igual ao Expo): respiro menor no conteúdo
  const mini = !!(on && restTimer && restTimer.min);
  if (bar) bar.classList.toggle('mini', mini);
  document.body.classList.toggle('rest-mini', mini);
}
function startRestTimer(secs, label) {
  secs = Math.max(5, parseInt(secs, 10) || 180);
  stopRestTimer();
  const bar = $('#restbar'); if (!bar) return;
  restTimer = { endAt: Date.now() + secs * 1000, total: secs, label: label || 'Descanso', int: null, paused: false, leftMs: null, min: false };
  persistRest();
  setRestBarVisible(true);
  paintRest();
  restTimer.int = setInterval(restTick, 250);
  if (!isiPhone()) pipWarmup(); // iPhone usa a tela de bloqueio, não o PiP
  lockTimerStart(); // tela de bloqueio (iPhone) + notificação de mídia (Android)
}
function restTick() {
  if (!restTimer) return;
  if (restLeft() <= 0) {
    const wasPip = pipOn;
    if (wasPip) drawPip(true);
    lockTimerEnd(); // tela de bloqueio mostra BORA!
    lockEnding = true;
    stopRestTimer(wasPip); // mantém a janela flutuante com "BORA!" por alguns segundos
    lockEnding = false;
    if (wasPip) setTimeout(unfloatTimer, 6000);
    beep();
    try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) {}
    toast('Descanso terminado! Bora 💪🔥');
    return;
  }
  paintRest();
}
function paintRest() {
  const r = restTimer; if (!r) return;
  const left = restLeft();
  const t = $('#rest-time'); if (t) t.textContent = fmtT(left);
  const lb = $('#rest-label'); if (lb) lb.textContent = (isiPhone() && lockOn ? '🔒 ' : '') + r.label;
  const tg = $('#rest-toggle'); if (tg) tg.textContent = r.paused ? '▶ Continuar' : '⏸ Pausar';
  const mt = $('#rest-mini-time'); if (mt) mt.textContent = fmtT(left);
  const tm = $('#rest-toggle-mini'); if (tm) { tm.textContent = r.paused ? '▶' : '⏸'; tm.title = r.paused ? 'Continuar descanso' : 'Pausar descanso'; }
  const mb = $('#rest-min'); if (mb) { mb.textContent = r.min ? '⌃' : '⌄'; mb.title = r.min ? 'Expandir descanso' : 'Minimizar descanso'; }
  const bar = $('#restbar'); if (bar) bar.classList.toggle('paused', !!r.paused);
  const fg = $('#rest-fg'); if (fg) fg.style.width = (100 * left / r.total) + '%';
  if (pipOn) drawPip(false);
  if (!r.paused) lockTimerPaint(); // atualiza a contagem na tela de bloqueio / mídia
}
function stopRestTimer(keepPip) {
  if (restTimer && restTimer.int) clearInterval(restTimer.int);
  restTimer = null;
  persistRest();
  setRestBarVisible(false);
  if (!keepPip) unfloatTimer();
  if (!lockEnding) lockTimerStop(); // parada manual: limpa a tela de bloqueio
}
// botão largo da pílula KORPUS: pausar congela a contagem, continuar retoma
function toggleRestTimer() {
  if (!restTimer) return;
  if (restTimer.paused) {
    restTimer.paused = false;
    restTimer.endAt = Date.now() + restTimer.leftMs;
    restTimer.leftMs = null;
    persistRest(); paintRest();
    restTimer.int = setInterval(restTick, 250);
    if (!isiPhone()) pipWarmup();
    lockTimerStart(); // volta tela de bloqueio / mídia
  } else {
    restTimer.leftMs = Math.max(0, restTimer.endAt - Date.now());
    restTimer.paused = true;
    if (restTimer.int) clearInterval(restTimer.int);
    restTimer.int = null;
    persistRest(); paintRest();
    if (pipOn) drawPip(false);
    lockTimerStop(); // pausado: limpa tela de bloqueio / mídia até continuar
  }
}
// se o app foi minimizado/fechado no meio do descanso, restaura o timer ao voltar
function resumeRestTimer() {
  if (restTimer) { paintRest(); return; }
  try {
    const raw = localStorage.getItem(REST_KEY); if (!raw) return;
    const s = JSON.parse(raw);
    if (s.paused) { // descanso pausado quando o app fechou: volta pausado, sem contar
      const bar = $('#restbar'); if (!bar) return;
      restTimer = { endAt: Date.now() + (s.leftMs || 0), total: s.total || Math.ceil((s.leftMs || 0) / 1000) || 1, label: s.label || 'Descanso', int: null, paused: true, leftMs: s.leftMs || 0, min: !!s.min };
      setRestBarVisible(true);
      paintRest();
      return;
    }
    const left = Math.ceil((s.endAt - Date.now()) / 1000);
    if (left <= 0) {
      localStorage.removeItem(REST_KEY);
      // o descanso terminou com o app fechado: avisa ao voltar (só se foi recente)
      if (Date.now() - s.endAt < 10 * 60 * 1000) {
        beep();
        try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) {}
        toast('Descanso terminado! Bora 💪🔥');
      }
      return;
    }
    const bar = $('#restbar'); if (!bar) return;
    restTimer = { endAt: s.endAt, total: s.total || left, label: s.label || 'Descanso', int: null, paused: false, leftMs: null, min: !!s.min };
    setRestBarVisible(true);
    paintRest();
    restTimer.int = setInterval(restTick, 250);
  } catch (e) {}
}
/* ---------- timer flutuante fora do app (Picture-in-Picture) ---------- */
// Janelinha por cima de outros apps (WhatsApp etc.) — SÓ MANUAL, pelo botão
// "Flutuar" na pílula do descanso. O PiP automático foi removido: a janela do
// Chrome aparecia sozinha (e quebrada, sem o timer) toda vez que minimizava.
let pipVideo = null, pipCanvas = null, pipCtx = null, pipStream = null, pipOn = false;

function pipEnsure() {
  if (pipCanvas) return true;
  try {
    pipCanvas = document.createElement('canvas');
    pipCanvas.width = 480; pipCanvas.height = 270;
    pipCtx = pipCanvas.getContext('2d');
    pipVideo = document.createElement('video');
    pipVideo.muted = true;
    pipVideo.playsInline = true;
    pipVideo.setAttribute('playsinline', '');
    pipVideo.disablePictureInPicture = false;
    // (sem autoPictureInPicture: o PiP só abre pelo botão "Flutuar")
    // fora da tela, mas RENDERIZÁVEL (display:none quebra o PiP no Chrome)
    pipVideo.style.cssText = 'position:fixed;left:-20px;top:-20px;width:4px;height:4px;opacity:0.01;pointer-events:none;';
    document.body.appendChild(pipVideo);
    pipVideo.addEventListener('enterpictureinpicture', () => { pipOn = true; });
    pipVideo.addEventListener('leavepictureinpicture', () => { pipOn = false; });
    pipStream = pipCanvas.captureStream(30);
    pipVideo.srcObject = pipStream;
    return true;
  } catch (e) { return false; }
}

// deixa o vídeo tocando desde o início do descanso (app visível + gesto do usuário)
function pipWarmup() {
  if (pipOn) return;
  if (!pipEnsure()) return;
  try {
    drawPip(false);
    const p = pipVideo.play();
    if (p && p.catch) p.catch(() => {});
  } catch (e) {}
}

// (pipAuto removido: PiP automático desligado — só pelo botão "Flutuar")

function drawPip(done) {
  if (!pipCtx) return;
  const W = 480, H = 270;
  const r = restTimer;
  const left = r ? restLeft() : 0;
  const total = (r && r.total) || 1;
  const g = pipCtx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#16283c'); g.addColorStop(1, '#0b1524');
  pipCtx.fillStyle = g; pipCtx.fillRect(0, 0, W, H);
  pipCtx.textAlign = 'center';
  pipCtx.fillStyle = '#8aa2b8';
  pipCtx.font = '600 28px system-ui, sans-serif';
  const label = done ? 'DESCANSO TERMINADO' : ('⏱ ' + (r ? r.label : 'Descanso')).toUpperCase().slice(0, 28);
  pipCtx.fillText(label, W / 2, 54);
  pipCtx.fillStyle = done ? '#4ade80' : '#ffffff';
  pipCtx.font = '800 116px system-ui, sans-serif';
  pipCtx.fillText(done ? 'BORA!' : fmtT(left), W / 2, 178);
  pipCtx.fillStyle = '#223448';
  pipCtx.fillRect(40, 222, W - 80, 18);
  pipCtx.fillStyle = done ? '#4ade80' : '#1b7cbb';
  pipCtx.fillRect(40, 222, (W - 80) * (done ? 1 : left / total), 18);
}

async function floatTimer(quiet) {
  if (isiPhone()) { if (!quiet) toast('No iPhone o timer vai pra tela de bloqueio 🔒 — é só bloquear a tela'); return; }
  if (pipOn) { unfloatTimer(); return; }
  if (!restTimer) { if (!quiet) toast('Inicia um descanso primeiro ⏱'); return; }
  pipWarmup();
  try {
    // espera o vídeo ter dados (no máx. 2s) antes de pedir o PiP
    for (let i = 0; i < 20 && pipVideo.readyState < 2; i++) await new Promise(r => setTimeout(r, 100));
    if (pipVideo.requestPictureInPicture) await pipVideo.requestPictureInPicture();
    else if (pipVideo.webkitSetPresentationMode) pipVideo.webkitSetPresentationMode('picture-in-picture');
    else throw new Error('sem PiP');
    if (!quiet) toast('Timer flutuando 🪟 — pode minimizar o app');
  } catch (e) {
    if (!quiet) toast('Seu aparelho não suporta janela flutuante 😕');
  }
}

async function unfloatTimer() {
  try {
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else if (pipVideo && pipVideo.webkitSetPresentationMode) pipVideo.webkitSetPresentationMode('inline');
  } catch (e) {}
  pipOn = false;
}

// PiP automático desligado: minimizar o app NÃO abre mais a janelinha sozinha.
// Quem quiser o timer flutuando usa o botão "Flutuar" na pílula do descanso.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (isiPhone() && restTimer) { lockLastTitleSec = -1; iphoneLockPaint(); } // título fresquinho na hora de bloquear
  }
  else if (restTimer) pipWarmup();
});
window.addEventListener('pagehide', () => {
  if (isiPhone() && restTimer) { lockLastTitleSec = -1; iphoneLockPaint(); }
});

/* ---------- timer na tela de bloqueio ---------- */
// ANDROID: PiP flutuante + Media Session (notificação).
// iPHONE: o iOS não tem Media Session API nem PiP — o caminho nativo é um
// <audio> tocando (silêncio): o iOS mostra o widget "Tocando agora" na tela
// de bloqueio sozinho, lendo o TÍTULO da página como contagem regressiva.
// O áudio ainda mantém a página viva em background → o beep do fim toca.
let lockAC = null, lockSilentSrc = null, lockEnding = false, lockLastSec = -1, lockHandlers = false, lockOn = false;
let lockAudioEl = null, lockLastTitleSec = -1;
const DOC_TITLE = document.title;
function isiPhone() { return /iPhone|iPod/.test(navigator.userAgent || ''); }
function lockArtwork() {
  try { return [{ src: 'icon-512.png', sizes: '512x512', type: 'image/png' }]; } catch (e) { return []; }
}
// --- iPhone: áudio silencioso + título do documento ---
function iphoneLockStart() {
  try {
    if (!lockAudioEl) {
      lockAudioEl = document.createElement('audio');
      lockAudioEl.loop = true;
      lockAudioEl.preload = 'auto';
      lockAudioEl.setAttribute('playsinline', '');
      lockAudioEl.src = 'audio/silence.mp3';
    }
    const p = lockAudioEl.play();
    if (p && p.catch) p.catch(() => {});
    beepCtx(); // cria a sessão do beep já no gesto (pra ele tocar com o app minimizado)
    lockOn = true;
    lockLastTitleSec = -1;
    iphoneLockPaint();
  } catch (e) {}
}
function iphoneLockPaint() {
  if (!restTimer) return;
  const left = restLeft();
  if (left === lockLastTitleSec) return;
  lockLastTitleSec = left;
  try { document.title = '⏱ ' + fmtT(left) + ' — ' + restTimer.label; } catch (e) {}
}
function iphoneLockEnd() {
  try { document.title = 'BORA! 💪🔥 • Casal Navy'; } catch (e) {}
  setTimeout(() => {
    try { if (lockAudioEl) lockAudioEl.pause(); } catch (e) {}
    try { document.title = DOC_TITLE; } catch (e) {}
    lockOn = false; lockLastTitleSec = -1;
  }, 8000);
}
function iphoneLockStop() {
  try { if (lockAudioEl) lockAudioEl.pause(); } catch (e) {}
  try { document.title = DOC_TITLE; } catch (e) {}
  lockOn = false; lockLastTitleSec = -1;
}
// --- Android/desktop: Media Session ---
function lockTimerStart() {
  if (isiPhone()) { iphoneLockStart(); return; }
  if (!('mediaSession' in navigator)) return;
  try {
    if (!lockHandlers) {
      lockHandlers = true;
      try { navigator.mediaSession.setActionHandler('play', () => {}); } catch (e) {}
      try { navigator.mediaSession.setActionHandler('pause', () => {}); } catch (e) {}
    }
    // 'paused' (não 'playing'): a notificação/tela de bloqueio mostra o timer,
    // mas o Android NÃO trata o app como player ativo — o Spotify/YouTube
    // continua tocando. Com 'playing', o sistema pausa a música alheia.
    navigator.mediaSession.playbackState = 'paused';
    // cria a sessão de áudio do beep já no gesto: sem isso o Chrome bloqueia
    // o beep com o app minimizado. (Sem áudio em loop: não abaixa Spotify/YouTube.)
    beepCtx();
    lockLastSec = -1;
    lockOn = true; // indicador 🔒 na pílula: modo tela de bloqueio ativo
    lockTimerPaint();
  } catch (e) {}
}
function lockTimerPaint() {
  if (isiPhone()) { iphoneLockPaint(); return; }
  if (!('mediaSession' in navigator) || !restTimer) return;
  try {
    const left = restLeft();
    if (left === lockLastSec) return;
    lockLastSec = left;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: '⏱ ' + fmtT(left),
      artist: restTimer.label + ' • Casal Navy',
      album: 'Descanso',
      artwork: lockArtwork()
    });
  } catch (e) {}
}
function lockTimerCleanup() {
  try { if (lockSilentSrc) lockSilentSrc.stop(); } catch (e) {}
  lockSilentSrc = null;
  try { if (lockAC) lockAC.close(); } catch (e) {}
  lockAC = null;
  try {
    navigator.mediaSession.playbackState = 'none';
    navigator.mediaSession.metadata = null;
  } catch (e) {}
  lockLastSec = -1;
  lockOn = false;
}
function lockTimerEnd() {
  if (isiPhone()) { iphoneLockEnd(); return; }
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: 'BORA! 💪🔥', artist: 'Descanso terminado • Casal Navy',
      album: 'Descanso', artwork: lockArtwork()
    });
  } catch (e) {}
  setTimeout(lockTimerCleanup, 8000);
}
function lockTimerStop() { // parada manual: limpa na hora
  if (isiPhone()) { iphoneLockStop(); return; }
  if (!('mediaSession' in navigator)) return;
  lockTimerCleanup();
}
// o beep do fim do descanso usa a sessão de áudio já ativa (toca até com o app minimizado)
function beepCtx() {
  // Cria o contexto no gesto (desbloqueia o autoplay pro beep final) mas o mantém
  // SUSPENSO: um AudioContext rodando segura o foco de áudio do Android e abaixa
  // o Spotify/YouTube durante o descanso inteiro. O resume acontece só no beep.
  if (lockAC) return lockAC;
  try {
    if (!window._beepAC) window._beepAC = new (window.AudioContext || window.webkitAudioContext)();
    try { window._beepAC.suspend(); } catch (e) {}
    return window._beepAC;
  } catch (e) { return null; }
}

// iPhone: dispara o timer NATIVO do iOS via app Atalhos (configurado uma vez na aba Conta).
// Contagem na tela de bloqueio, Dynamic Island, e toca mesmo no silencioso.
function iphoneNativeTimer() {
  if (!restTimer) { toast('Inicia um descanso primeiro ⏱'); return; }
  const secs = restLeft();
  if (secs <= 0) return;
  try {
    window.location.href = 'shortcuts://run-shortcut?name=' + encodeURIComponent('DescansoCasalNavy') + '&input=text&text=' + secs;
  } catch (e) { toast('Crie o atalho DescansoCasalNavy no app Atalhos 📲'); }
}

/* barra de descanso fixa embaixo (v104): sem arrastar e sem posição
   salva — o lugar dela é acima da navegação, igual ao KORPUS. */
function initRestBar() {
  try { localStorage.removeItem('cn_rest_pos'); } catch (e) {}
  // no iPhone o botão vira o timer nativo (via Atalhos)
  if (isiPhone()) { const fb = $('#rest-float'); if (fb) { fb.textContent = '⏱ Timer'; fb.title = 'Usar o timer nativo do iPhone'; fb.setAttribute('aria-label', 'Usar o timer nativo do iPhone'); } }
}
function fmtT(s){ return pad(Math.floor(s/60)) + ':' + pad(s%60); }
function beep(){
  try{
    const ctx = beepCtx(); if (!ctx) return;
    const play = () => {
      try {
        [0,250,500].forEach(t=>{ const o=ctx.createOscillator(), g=ctx.createGain();
          o.connect(g); g.connect(ctx.destination); o.frequency.value=880;
          o.start(ctx.currentTime+t/1000); o.stop(ctx.currentTime+t/1000+0.2); });
      } catch(e){}
      // solta o foco de áudio logo após o beep: a música volta ao normal sozinha
      setTimeout(() => { try { ctx.suspend(); } catch(e){} }, 1500);
    };
    if (ctx.state === 'suspended') { try { ctx.resume().then(play, play); } catch(e){ play(); } }
    else play();
  }catch(e){}
}

async function finishWorkout() {
  ensureDraft();
  const d = S.plan.days[S.todayIdx];
  // montagem das entradas compartilhada com o salvamento progressivo (v60)
  const built = buildEntriesFromDraft(d);
  const { cardioMin, absSets, cardioMachine } = built;
  // mesma trava do salvamento progressivo: concluir de novo só com o
  // fechamento (cardio/abs) não apaga o peso já registrado no dia
  const prevLog = (S.logs || []).find(x => String(x.log_date) === String(S.draft.logDate));
  const entries = (prevLog && typeof FechamentoCore !== 'undefined')
    ? FechamentoCore.mergeEntries(prevLog.entries, built.entries) : built.entries;
  if (!entries.length) { toast('Marque ao menos um exercício antes de concluir.'); return; }
  const prevPRs = prsByExercise();
  const log = { log_date: S.draft.logDate, day_label: dayLabel(d), entries,
    notes: S.draft.notes || '' };
  try {
    await Store.saveLog(log);
    S.logs = await Store.getLogs();
    // resumo pro duelo do casal + cartão "treino pago"
    const wk = 'wstart.' + (Store.user && Store.user.id) + '.' + S.draft.logDate;
    let durMin = 0;
    try {
      const t0 = parseInt(localStorage.getItem(wk) || '0', 10);
      if (t0) {
        durMin = Math.max(1, Math.round((Date.now() - t0) / 60000));
      } else {
        // reserva: check-in na academia de hoje (chegada → agora)
        try {
          const mine = String(Store.user && Store.user.id);
          const ck = (S.checkins || []).find(c => String(c.user_id) === mine && isTodayISO(c.created_at) && (c.type || 'in') === 'in');
          if (ck && ck.created_at) {
            const t1 = new Date(ck.created_at).getTime();
            if (t1) durMin = Math.max(1, Math.round((Date.now() - t1) / 60000));
          }
        } catch (e2) {}
      }
      localStorage.removeItem(wk);
    } catch (e) {}
    const rpe = parseInt(S.draft.rpe, 10) || null;
    const kcal = estKcal({ durMin, cardioMin, cardioMachine, absSets, weightKg: bodyWeightKg() });
    try { await saveWorkoutExtra(S.draft.logDate, { rpe, kcal }); } catch (e) {}
    const summary = { log_date: S.draft.logDate, day_label: dayLabel(d),
      volume_lbs: logVolume({ entries }), duration_min: durMin,
      exercises_count: entries.filter(e => !e.kind).length };
    try { await Store.saveSummary(summary); S.summaries = await Store.getSummaries(); } catch (e) {}
    const streak = streakDays();
    clearDraft();
    // recordes pessoais batidos neste treino
    const newPRs = [];
    entries.forEach(e => {
      if (e.kind) return;
      const k = normName(e.name), w = maxLoad(e.weight);
      if (k && w != null && (!prevPRs[k] || w > prevPRs[k].w)) newPRs.push({ name: e.name, w });
    });
    // cartão de conquista na conversa dos Recados (só número real salvo)
    postWinCard({
      key: 'gym-' + summary.log_date, d: summary.log_date,
      title: 'Treino concluído', label: summary.day_label,
      vol: summary.volume_lbs || null, dur: summary.duration_min || null,
      ex: summary.exercises_count || null, streak: streak || null,
      extra: newPRs.length
        ? '🏆 Recorde: ' + newPRs.map(p => p.name + ' ' + p.w + ' lbs').join(' · ') : null,
    });
    // o plano de hoje continua o mesmo; a rotação só anda amanhã
    S.todayIdx = computeTodayIdx();
    const nn = S.plan.days.length || 1;
    const nx = (((S.todayIdx + 1) % nn) + nn) % nn;
    renderHoje(); renderHistorico(); renderDesafios();
    savedToast('Treino salvo! Amanhã: ' + dayLabel(S.plan.days[nx]) + ' 💪');
    if (newPRs.length) setTimeout(() => savedToast('🏆 Recorde pessoal: ' + newPRs.map(p => p.name + ' ' + p.w + ' lbs').join(' • ')), 1200);
    openShareCard(Object.assign({}, summary, { streak, entries, kcal }));
  } catch(e){ toast('Erro ao salvar: ' + e.message); }
}

/* ================= CARTÃO "TREINO PAGO" 📸 ================= */
// Gera uma imagem bonita com o resumo do treino pra compartilhar no story.
function fmtDur(min) {
  min = Math.round(+min || 0);
  if (min <= 0) return '—';
  if (min < 60) return min + ' min';
  const h = Math.floor(min / 60), m = min % 60;
  return m ? h + 'h ' + m + 'min' : h + 'h';
}
function shareCardCanvas(o) {
  const W = 1080, H = 1350, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  // ---- fundo ----
  const g = x.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#0b2a4a'); g.addColorStop(1, '#1b5c9e');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  const rg = x.createRadialGradient(W/2, 260, 40, W/2, 260, 520);
  rg.addColorStop(0, 'rgba(159,208,245,.28)'); rg.addColorStop(1, 'rgba(159,208,245,0)');
  x.fillStyle = rg; x.fillRect(0, 0, W, H);
  const rg2 = x.createRadialGradient(W/2, H - 140, 40, W/2, H - 140, 480);
  rg2.addColorStop(0, 'rgba(20,120,200,.22)'); rg2.addColorStop(1, 'rgba(20,120,200,0)');
  x.fillStyle = rg2; x.fillRect(0, 0, W, H);
  x.textAlign = 'center';
  // texto centralizado que encolhe a fonte até caber na largura — nada estoura o balão
  function fitText(text, cx, y, maxW, base, weight) {
    let size = base;
    x.font = weight + ' ' + size + 'px system-ui, sans-serif';
    while (x.measureText(text).width > maxW && size > 24) {
      size -= 2;
      x.font = weight + ' ' + size + 'px system-ui, sans-serif';
    }
    x.fillText(text, cx, y);
  }
  // ---- cabeçalho ----
  x.fillStyle = '#9fd0f5';
  fitText('C A S A L  N A V Y', W/2, 88, W - 160, 36, '700');
  x.fillStyle = '#ffffff';
  fitText('TREINO PAGO', W/2, 196, W - 120, 88, '800');
  x.font = '84px system-ui, sans-serif'; x.fillText('\uD83D\uDCAA', W/2, 300);
  x.fillStyle = '#cfe7fa';
  fitText(fmtBR(o.log_date) + '  \u2022  ' + String(o.day_label || '').split(' \u2014 ')[0], W/2, 368, W - 160, 38, '500');
  // ---- 4 stats em grade 2x2 ----
  const stats = [
    [(+o.volume_lbs || 0).toLocaleString('pt-BR'), 'volume (lbs)', '\uD83C\uDFCB\uFE0F'],
    [fmtDur(o.duration_min), 'dura\u00E7\u00E3o', '\u23F1\uFE0F'],
    [String(o.exercises_count || 0), 'exerc\u00EDcios', '\uD83D\uDCCB'],
    [String(o.streak || 0), 'dias seguidos', '\uD83D\uDD25'],
  ];
  const bw = 440, bh = 150, gx = (W - bw * 2 - 36) / 2, gy = 408;
  stats.forEach(([v, l, ic], k) => {
    const bx = gx + (k % 2) * (bw + 36), by = gy + Math.floor(k / 2) * (bh + 24);
    x.fillStyle = 'rgba(255,255,255,.12)';
    x.beginPath(); x.roundRect(bx, by, bw, bh, 26); x.fill();
    x.fillStyle = '#ffffff';
    fitText(ic + ' ' + v, bx + bw / 2, by + 78, bw - 48, 52, '800');
    x.fillStyle = '#9fd0f5';
    fitText(l, bx + bw / 2, by + 122, bw - 48, 30, '500');
  });
  let y = gy + 2 * (bh + 24) + 30;
  // ---- kcal (chip fino, uma linha) ----
  if (+o.kcal > 0) {
    const kh = 64;
    x.fillStyle = 'rgba(255,255,255,.12)';
    x.beginPath(); x.roundRect(gx, y, bw * 2 + 36, kh, 24); x.fill();
    x.fillStyle = '#ffffff';
    fitText('\uD83D\uDD25 ~' + (+o.kcal).toLocaleString('pt-BR') + ' kcal', W/2, y + 44, W - 240, 42, '800');
    y += kh + 18;
  }
  // ---- destaques em balões (só quantos couberem antes do rodapé) ----
  const FOOT = H - 160;
  let tops = ((o.entries || []).map(e => ({ e, v: entryVolume(e) }))
    .filter(t => t.v > 0).sort((a, b) => b.v - a.v).slice(0, 2));
  const boxH = 128, gap = 12, titleH = 52, fullW = bw * 2 + 36;
  while (tops.length && y + titleH + tops.length * (boxH + gap) - gap > FOOT) tops.pop();
  if (tops.length) {
    x.fillStyle = '#9fd0f5';
    fitText('D E S T A Q U E S   D O   T R E I N O', W/2, y + 32, W - 200, 28, '700');
    y += titleH;
    tops.forEach(t => {
      x.fillStyle = 'rgba(255,255,255,.10)';
      x.beginPath(); x.roundRect(gx, y, fullW, boxH, 24); x.fill();
      let name = String(t.e.name || 'Exerc\u00EDcio');
      if (name.length > 40) name = name.slice(0, 39) + '\u2026';
      x.fillStyle = '#ffffff';
      fitText('\uD83C\uDFC5 ' + name, W/2, y + 56, fullW - 96, 38, '700');
      let sets = t.e.doneSets > 0 ? t.e.doneSets : (parseInt(t.e.sets, 10) || 0);
      let repsTxt = t.e.reps || '', wTxt = t.e.weight ? t.e.weight + ' lbs' : '';
      if (t.e.setRows && t.e.setRows.length) {
        const doneRows = t.e.setRows.filter(rw => rw.done);
        const rows = doneRows.length ? doneRows : t.e.setRows;
        sets = doneRows.length || rows.length;
        const reps = rows.map(rw => (rw.r || '').trim()).filter(Boolean);
        if (reps.length) repsTxt = [...new Set(reps)].join('/');
        const ws = rows.map(rw => (rw.w || '').trim()).filter(Boolean);
        if (ws.length) wTxt = [...new Set(ws)].join('/') + ' lbs';
      }
      const det = (sets + '\u00D7 ' + repsTxt + (wTxt ? '  \u2022  ' + wTxt : '')).trim();
      x.fillStyle = '#9fd0f5';
      fitText(det, W/2, y + 98, fullW - 96, 28, '500');
      y += boxH + gap;
    });
  }
  // ---- rodapé ancorado (nunca sobrepõe o conteúdo) ----
  const streak = +o.streak || 0;
  const frases = ['Consist\u00EAncia vence motiva\u00E7\u00E3o \uD83D\uDCAA', 'Feito \u00E9 melhor que perfeito \uD83D\uDD25', 'O shape agradece \uD83C\uDFCB\uFE0F', 'Amanh\u00E3 tem mais \uD83D\uDE24'];
  const frase = streak >= 5 ? '\uD83D\uDD25 ' + streak + ' dias seguidos \u2014 sequ\u00EAncia insana!'
    : streak >= 3 ? '\uD83D\uDD25 ' + streak + ' dias seguidos \u2014 mant\u00E9m o ritmo!'
    : frases[(new Date().getDate() + streak) % frases.length];
  x.fillStyle = '#ffd76a';
  fitText(frase, W/2, H - 100, W - 160, 34, '700');
  x.fillStyle = '#9fd0f5';
  fitText('Feito no Casal Navy \uD83C\uDFCB\uFE0F', W/2, H - 48, W - 160, 30, '500');
  return cv;
}
async function dlFile(f) {
  // No app instalado (PWA) o download direto via <a> é bloqueado no Android —
  // usa o menu de compartilhar, que oferece salvar na galeria/arquivos.
  try {
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      toast('Escolha onde salvar no menu 📥');
      await navigator.share({ files: [f], title: 'Treino pago 💪' });
      return;
    }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(f); a.download = f.name || 'treino-pago.png';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Imagem baixada ⬇️');
}
function openShareCard(o) {
  openModal(`<h3>Treino pago! 💪🔥</h3>
    <div class="sub">Mostra pro mundo (ou só pra ela 😏)</div>
    <img id="share-img" alt="Treino pago" style="width:100%;border-radius:12px;margin:10px 0;display:block">
    <button class="btn primary" id="sh-share">Compartilhar 📤</button>
    <button class="btn" id="sh-dl">Baixar imagem ⬇️</button>
    <button class="btn" id="sh-close">Fechar</button>`);
  const cv = shareCardCanvas(o);
  $('#share-img').src = cv.toDataURL('image/png');
  const getFile = () => new Promise(res =>
    cv.toBlob(b => res(new File([b], 'treino-pago.png', { type: 'image/png' })), 'image/png'));
  $('#sh-share').addEventListener('click', async () => {
    try {
      const f = await getFile();
      if (navigator.canShare && navigator.canShare({ files: [f] })) {
        await navigator.share({ files: [f], title: 'Treino pago 💪', text: 'Treino pago no Casal Navy 💪🔥' });
      } else { dlFile(f); toast('Imagem baixada ⬇️'); }
    } catch (e) { if (!e || e.name !== 'AbortError') toast('Não deu pra compartilhar 😕'); }
  });
  $('#sh-dl').addEventListener('click', async () => dlFile(await getFile()));
  $('#sh-close').addEventListener('click', closeModal);
}

/* ================= ÁLBUM DO CASAL 📸 ================= */
// Fotos do treino guardadas no aparelho (IndexedDB — funciona offline).
// No fim da semana dá pra gerar o vídeo "Quadrinhos da Semana" em estilo HQ.
function albumDB() {
  return new Promise((res, rej) => {
    const rq = indexedDB.open('casal-navy', 1);
    rq.onupgradeneeded = () => {
      if (!rq.result.objectStoreNames.contains('photos'))
        rq.result.createObjectStore('photos', { keyPath: 'id', autoIncrement: true });
    };
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
}
async function albumAdd(ph) {
  const db = await albumDB();
  return new Promise((res, rej) => {
    const rq = db.transaction('photos', 'readwrite').objectStore('photos').add(Object.assign({ createdAt: Date.now() }, ph));
    rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
  });
}
async function albumList() {
  const db = await albumDB();
  return new Promise((res, rej) => {
    const rq = db.transaction('photos').objectStore('photos').getAll();
    rq.onsuccess = () => res((rq.result || []).sort((a, b) => b.createdAt - a.createdAt));
    rq.onerror = () => rej(rq.error);
  });
}
async function albumDelete(id) {
  const db = await albumDB();
  return new Promise((res, rej) => {
    const rq = db.transaction('photos', 'readwrite').objectStore('photos').delete(id);
    rq.onsuccess = () => res(); rq.onerror = () => rej(rq.error);
  });
}
function pickPhoto(cb) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = () => { const f = inp.files && inp.files[0]; if (f) cb(f); };
  inp.click();
}
function blobToImage(blob) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = rej; img.src = url;
  });
}
async function downscaleBlob(blob, maxW) {
  const img = await blobToImage(blob);
  const sc = Math.min(1, maxW / img.naturalWidth);
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(img.naturalWidth * sc));
  cv.height = Math.max(1, Math.round(img.naturalHeight * sc));
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  return new Promise(res => cv.toBlob(b => res(b || blob), 'image/jpeg', 0.85));
}
// filtro HQ: posteriza + satura + contorno (Sobel)
function comicCanvas(img, maxW) {
  // v2 "HQ de verdade": suaviza, posteriza em 6 níveis, tinta grossa (Sobel
  // com limiar baixo) e meio-tom (halftone) nas sombras — textura de gibi.
  const sc = Math.min(1, (maxW || 1100) / img.naturalWidth);
  const W = Math.max(2, Math.round(img.naturalWidth * sc)), H = Math.max(2, Math.round(img.naturalHeight * sc));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.drawImage(img, 0, 0, W, H);
  const id = ctx.getImageData(0, 0, W, H), px = id.data;
  const N = W * H;
  // 1) blur 3x3 pra limpar ruído antes de posterizar
  const sm = new Float32Array(N * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const j = (yy * W + xx) * 4;
      r += px[j]; g += px[j + 1]; b += px[j + 2]; n++;
    }
    const i3 = (y * W + x) * 3;
    sm[i3] = r / n; sm[i3 + 1] = g / n; sm[i3 + 2] = b / n;
  }
  // 2) saturação + contraste + posterização em 6 níveis
  const poster = v => { const l = 6; return Math.round(Math.round(v / 255 * (l - 1)) / (l - 1) * 255); };
  const gray = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const i3 = i * 3;
    let r = sm[i3], g = sm[i3 + 1], b = sm[i3 + 2];
    const avg = (r + g + b) / 3;
    r = avg + (r - avg) * 1.7; g = avg + (g - avg) * 1.7; b = avg + (b - avg) * 1.7;
    r = (r - 128) * 1.12 + 128; g = (g - 128) * 1.12 + 128; b = (b - 128) * 1.12 + 128;
    r = poster(r); g = poster(g); b = poster(b);
    const j = i * 4;
    px[j] = r; px[j + 1] = g; px[j + 2] = b;
    gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }
  // 3) tinta: Sobel com limiar baixo = traço grosso de gibi
  const edge = new Uint8Array(N);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    const gx = -gray[i - W - 1] - 2 * gray[i - 1] - gray[i + W - 1] + gray[i - W + 1] + 2 * gray[i + 1] + gray[i + W + 1];
    const gy = -gray[i - W - 1] - 2 * gray[i - W] - gray[i - W + 1] + gray[i + W - 1] + 2 * gray[i + W] + gray[i + W + 1];
    if (gx * gx + gy * gy > 4900) edge[i] = 1;
  }
  // 4) halftone: pontinhos nas sombras
  const dot = 7;
  for (let i = 0; i < N; i++) {
    const j = i * 4;
    if (edge[i]) { px[j] = 20; px[j + 1] = 20; px[j + 2] = 26; continue; }
    const lum = gray[i] / 255;
    if (lum < 0.55) {
      const x = i % W, y = (i / W) | 0;
      const dx = (x % dot) - dot / 2, dy = (y % dot) - dot / 2;
      const rad = (0.55 - lum) / 0.55 * dot * 0.62;
      if (dx * dx + dy * dy < rad * rad) { px[j] = 20; px[j + 1] = 20; px[j + 2] = 26; }
    }
  }
  ctx.putImageData(id, 0, 0);
  return cv;
}
function muscleShort(label) {
  const s = String(label || '');
  return s.split(' — ')[1] || s.split(' — ')[0] || '';
}
function openPhotoEditor(file, dateISO, dayLabel) {
  const url = URL.createObjectURL(file);
  openModal(`<h3>📸 Nova foto</h3>
    <img src="${url}" style="width:100%;border-radius:12px;max-height:46vh;object-fit:cover;display:block;margin-bottom:8px">
    <label class="lbl">Data</label><input type="date" id="pe-d" value="${esc(dateISO || todayISO())}">
    <label class="lbl">Legenda (opcional)</label><input id="pe-c" placeholder="Ex: peitão pago 😏" maxlength="80">
    <button class="btn primary" id="pe-save">Salvar no álbum ✓</button>
    <button class="btn" id="pe-x">Cancelar</button>`);
  $('#pe-x').addEventListener('click', () => { URL.revokeObjectURL(url); closeModal(); });
  $('#pe-save').addEventListener('click', async () => {
    toast('Salvando... ⏳');
    try {
      const small = await downscaleBlob(file, 1280);
      await albumAdd({ date: $('#pe-d').value || todayISO(), dayLabel: dayLabel || '',
        caption: $('#pe-c').value.trim().slice(0, 80), blob: small });
      URL.revokeObjectURL(url); closeModal();
      savedToast('Foto salva no álbum! 📸');
      if (S.screen === 'album') renderAlbum(); else renderHoje();
    } catch (e) { toast('Não deu pra salvar 😕'); }
  });
}
function openAlbumPhoto(id) {
  albumList().then(all => {
    const p = all.find(x => x.id === id); if (!p) return;
    const url = URL.createObjectURL(p.blob);
    openModal(`<h3>${esc(fmtBR(p.date))}</h3>
      <div class="sub">${esc(muscleShort(p.dayLabel))}${p.caption ? ' • ' + esc(p.caption) : ''}</div>
      <img src="${url}" style="width:100%;border-radius:12px;display:block;margin:8px 0">
      <button class="btn danger" id="ap-del">Excluir foto</button>
      <button class="btn" id="ap-x">Fechar</button>`);
    $('#ap-x').addEventListener('click', () => { URL.revokeObjectURL(url); closeModal(); });
    $('#ap-del').addEventListener('click', async () => {
      if (!confirm('Excluir esta foto do álbum?')) return;
      await albumDelete(id); URL.revokeObjectURL(url); closeModal(); renderAlbum();
    });
  });
}
async function renderAlbum() {
  const el = $('#album-content'); if (!el) return;
  el.innerHTML = `<div class="album-hero"><h3>🎬 Quadrinhos da Semana</h3>
    <div class="sub">Suas fotos dos últimos 7 dias viram um vídeo estilo HQ com beat, pronto pra postar.</div>
    <label class="beat-row"><input type="checkbox" id="beat-toggle" checked> 🎵 Com beat no vídeo</label>
    <button class="btn gold" id="alb-video">Gerar vídeo da semana 🎞️</button></div>
    <button class="btn primary" id="alb-add">📸 Adicionar foto</button>
    <div class="album-grid" id="alb-grid"><div class="sub">Carregando... ⏳</div></div>`;
  $('#alb-add').addEventListener('click', () => pickPhoto(f => openPhotoEditor(f, todayISO(), '')));
  $('#alb-video').addEventListener('click', makeComicVideo);
  let all = [];
  try { all = await albumList(); } catch (e) {}
  const g = $('#alb-grid'); if (!g) return;
  if (!all.length) { g.innerHTML = '<div class="sub">Nenhuma foto ainda. Adicione a primeira! 📸</div>'; return; }
  g.innerHTML = '';
  all.forEach(p => {
    const d = document.createElement('div');
    d.className = 'album-ph';
    const url = URL.createObjectURL(p.blob);
    const img = document.createElement('img');
    img.loading = 'lazy'; img.src = url;
    img.addEventListener('click', () => openAlbumPhoto(p.id));
    const cap = document.createElement('div');
    cap.className = 'cap';
    cap.innerHTML = esc(fmtBR(p.date)) + (muscleShort(p.dayLabel) ? ' • ' + esc(muscleShort(p.dayLabel)) : '') + (p.caption ? '<br>' + esc(p.caption) : '');
    const del = document.createElement('button');
    del.className = 'del'; del.textContent = '×'; del.title = 'Excluir';
    del.addEventListener('click', async ev => {
      ev.stopPropagation();
      if (!confirm('Excluir esta foto do álbum?')) return;
      await albumDelete(p.id); URL.revokeObjectURL(url); renderAlbum();
    });
    d.appendChild(img); d.appendChild(cap); d.appendChild(del);
    g.appendChild(d);
  });
}
function sleepMs(ms) { return new Promise(r => setTimeout(r, ms)); }
function fitText(ctx, txt, maxW) {
  let t = String(txt || '');
  while (t.length > 4 && ctx.measureText(t).width > maxW) t = t.slice(0, -2);
  return t.length < String(txt).length ? t.slice(0, -1) + '…' : t;
}
async function playCard(ctx, W, H, l1, l2, sub, secs) {
  secs = secs || 1.8;
  const frames = Math.max(1, Math.round(secs * 30));
  for (let f = 0; f < frames; f++) {
    const t = f / frames;
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#0b2a4a'); g.addColorStop(1, '#1b5c9e');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,.07)';
    for (let y = 24; y < H; y += 48) for (let x = 24; x < W; x += 48) {
      ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill();
    }
    const sc = 0.7 + 0.3 * t;
    ctx.save(); ctx.translate(W / 2, H / 2 - 40); ctx.scale(sc, sc);
    ctx.textAlign = 'center'; ctx.lineWidth = 10; ctx.strokeStyle = '#0b2a4a';
    ctx.font = '900 92px system-ui, sans-serif';
    ctx.strokeText(l1, 0, 0); ctx.fillStyle = '#ffd76a'; ctx.fillText(l1, 0, 0);
    ctx.strokeText(l2, 0, 104); ctx.fillStyle = '#ffffff'; ctx.fillText(l2, 0, 104);
    ctx.restore();
    ctx.fillStyle = '#cfe7fa'; ctx.font = '500 40px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(sub || '', W / 2, H - 220);
    await sleepMs(1000 / 30);
  }
}
async function playPhoto(ctx, W, H, cc, caption, secs) {
  const fps = 30, frames = Math.max(1, Math.round(secs * fps));
  const sc0 = Math.max(W / cc.width, H / cc.height);
  for (let f = 0; f < frames; f++) {
    const t = f / frames;
    const z = sc0 * (1 + 0.10 * t);
    const dw = cc.width * z, dh = cc.height * z;
    const dx = (W - dw) / 2 - 30 * t, dy = (H - dh) / 2;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    ctx.drawImage(cc, dx, dy, dw, dh);
    const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.35)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    if (caption) {
      const bh = 120;
      ctx.fillStyle = '#ffd76a'; ctx.fillRect(0, H - bh - 90, W, bh);
      ctx.fillStyle = '#0b2a4a'; ctx.font = '800 50px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(fitText(ctx, caption, W - 60), W / 2, H - 90 - 44);
    }
    await sleepMs(1000 / fps);
  }
}
// Beat "phonk" 140 BPM sintetizado via WebAudio — vai EMBUTIDO no vídeo,
// então toca em qualquer lugar (WhatsApp, galeria, Instagram).
function hypeBeatDestination() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  const ac = new AC();
  const dest = ac.createMediaStreamDestination();
  const master = ac.createGain(); master.gain.value = 0.5;
  const comp = ac.createDynamicsCompressor();
  master.connect(comp); comp.connect(dest);
  const bpm = 140, s16 = 60 / bpm / 4;
  const nb = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const nd = nb.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  function kick(t) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(160, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.11);
    g.gain.setValueAtTime(1, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.26);
  }
  function hat(t, open) {
    const s = ac.createBufferSource(); s.buffer = nb;
    const f = ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7500;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.3, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (open ? 0.18 : 0.045));
    s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + 0.2);
  }
  function snare(t) {
    const s = ac.createBufferSource(); s.buffer = nb;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 0.8;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + 0.18);
  }
  function bass(t, freq, len) {
    const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = freq;
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.45, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(f); f.connect(g); g.connect(master); o.start(t); o.stop(t + len + 0.03);
  }
  const bassLine = [55, 0, 55, 0, 65.4, 0, 55, 0, 49, 0, 49, 0, 58.3, 0, 73.4, 0,
                    55, 0, 55, 0, 65.4, 0, 55, 0, 49, 0, 58.3, 0, 65.4, 82.4, 0, 0];
  function scheduleBar(t0) {
    for (let s = 0; s < 32; s++) {
      const t = t0 + s * s16;
      if (s % 8 === 0) kick(t);
      if (s % 8 === 4) snare(t);
      if (s % 2 === 0) hat(t, false);
      if (s % 4 === 2) hat(t, true);
      const bf = bassLine[s];
      if (bf) bass(t, bf, s16 * 1.8);
    }
  }
  return {
    stream: dest.stream,
    start(durSec) {
      try { if (ac.state === 'suspended') ac.resume(); } catch (e) {}
      const t0 = ac.currentTime + 0.08;
      const barLen = 32 * s16;
      for (let t = t0; t < t0 + durSec + 2; t += barLen) scheduleBar(t);
    },
    stop() { try { ac.close(); } catch (e) {} }
  };
}

async function makeComicVideo() {
  toast('Gerando seu vídeo... 🎬');
  try {
    const all = await albumList();
    const since = todayISO(new Date(Date.now() - 6 * 864e5));
    const list = all.filter(p => p.date >= since).slice(0, 10).reverse();
    if (!list.length) { toast('Sem fotos nos últimos 7 dias 📸'); return; }
    const withBeat = $('#beat-toggle') ? $('#beat-toggle').checked : true;
    const items = [];
    for (const p of list) items.push({ p, img: await blobToImage(p.blob), cc: null });
    toast('Aplicando estilo HQ... 🎨');
    items.forEach(it => { it.cc = comicCanvas(it.img, 1100); });
    const W = 720, H = 1280;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    const vstream = cv.captureStream(30);
    let beat = null, mstream = vstream;
    if (withBeat) {
      beat = hypeBeatDestination();
      if (beat && beat.stream.getAudioTracks().length) {
        mstream = new MediaStream([...vstream.getVideoTracks(), ...beat.stream.getAudioTracks()]);
        beat.start(90);
      } else beat = null;
    }
    const qmime = getVideoMime();
    const rec = qmime ? new MediaRecorder(mstream, { mimeType: qmime, videoBitsPerSecond: 5000000 })
                      : new MediaRecorder(mstream);
    const chunks = [];
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    const done = new Promise(res => { rec.onstop = res; });
    rec.start(500);
    const ds = list.map(p => p.date).sort();
    await playCard(ctx, W, H, 'QUADRINHOS', 'DA SEMANA 💪', fmtBR(ds[0]) + ' — ' + fmtBR(ds[ds.length - 1]));
    for (const it of items) {
      const mus = muscleShort(it.p.dayLabel);
      await playPhoto(ctx, W, H, it.cc, (mus ? mus : 'Treino') + ' 💪', 2.6);
    }
    await playCard(ctx, W, H, 'SEMANA', 'PAGA! 🔥', 'Feito no Casal Navy 🏋️');
    rec.stop(); await done;
    if (beat) beat.stop();
    const qtype = (qmime || '').split(';')[0] || 'video/mp4';
    const qext = qtype.includes('mp4') ? 'mp4' : 'webm';
    const blob = new Blob(chunks, { type: qtype });
    if (!blob.size) { toast('Falha ao gerar o vídeo 😕'); return; }
    const file = new File([blob], 'quadrinhos-da-semana.' + qext, { type: qtype });
    openComicPreview(file);
  } catch (e) { toast('Não deu pra gerar o vídeo 😕'); }
}

// prévia do vídeo dentro do app: assiste antes de salvar/compartilhar
function openComicPreview(file) {
  const url = URL.createObjectURL(file);
  openModal(`<h3>🎬 Quadrinhos da Semana</h3>
    <video src="${url}" controls playsinline style="width:100%;border-radius:12px;max-height:52vh;background:#000;display:block"></video>
    <div class="sub">Assiste aqui primeiro — depois salva ou compartilha 💪</div>
    <button class="btn primary" id="cq-share">Compartilhar 📤</button>
    <button class="btn" id="cq-dl">Salvar na galeria ⬇️</button>
    <button class="btn" id="cq-x">Fechar</button>`);
  $('#cq-share').addEventListener('click', async () => {
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Quadrinhos da Semana 💪', text: 'Semana paga no Casal Navy 🔥' });
      } else dlFile(file);
    } catch (e) { if (!e || e.name !== 'AbortError') toast('Não deu pra compartilhar 😕'); }
  });
  $('#cq-dl').addEventListener('click', () => dlFile(file));
  $('#cq-x').addEventListener('click', () => { URL.revokeObjectURL(url); closeModal(); });
}

async function paintTodayThumbs() {
  const box = document.getElementById('f-photos'); if (!box) return;
  try {
    const all = await albumList();
    const tod = all.filter(p => p.date === S.todayDate).slice(0, 6);
    box.innerHTML = '';
    tod.forEach(p => {
      const img = document.createElement('img');
      img.src = URL.createObjectURL(p.blob); img.alt = 'foto do treino';
      box.appendChild(img);
    });
    if (!tod.length) box.innerHTML = '<div class="sub" style="margin:0">Tire a foto do pump de hoje 💪</div>';
  } catch (e) {}
}

/* ================= DESAFIOS DO CASAL ⚔️ ================= */
function weekStartISO(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); // segunda-feira
  return todayISO(x);
}
function renderDesafios() {
  const sums = S.summaries || [];
  const me = Store.user ? String(Store.user.id) : '';
  const ws = weekStartISO(new Date()), today = todayISO();
  const byUser = {};
  sums.forEach(s => {
    if (s.log_date < ws || s.log_date > today) return;
    const k = String(s.user_id);
    byUser[k] = byUser[k] || { name: s.user_name || 'Alguém', vol: 0, treinos: 0 };
    byUser[k].vol += (+s.volume_lbs || 0);
    byUser[k].treinos += 1;
  });
  const rank = Object.entries(byUser).sort((a, b) => b[1].vol - a[1].vol);
  const maxV = Math.max(1, ...rank.map(([, u]) => u.vol));
  const daysLeft = 6 - ((new Date().getDay() + 6) % 7);
  let h = `<div class="card"><h3>⚔️ Duelo da semana</h3>
    <div class="sub">Quem levanta mais volume até domingo? ${
      daysLeft === 0 ? 'É hoje! Último dia 🔥' : 'Faltam ' + daysLeft + ' dias'}</div>`;
  if (!rank.length) h += `<div class="sub" style="margin-top:8px">Nenhum treino registrado ainda essa semana. Bora começar? 💪</div>`;
  rank.forEach(([uid, u], idx) => {
    const pct = Math.round(100 * u.vol / maxV);
    h += `<div class="duel-row"><div class="duel-head"><b>${idx === 0 ? '👑 ' : ''}${esc(u.name)}${uid === me ? ' (você)' : ''}</b>`
      + `<span>${u.vol.toLocaleString('pt-BR')} lbs • ${u.treinos} treino${u.treinos === 1 ? '' : 's'}</span></div>`
      + `<div class="duel-bar"><div class="duel-fg${uid === me ? ' me' : ''}" style="width:${pct}%"></div></div></div>`;
  });
  h += `</div>`;
  h += `<div class="card"><h3>🔥 Sua sequência</h3>
    <div class="sub">Dias seguidos treinando</div><div class="streak-big">${streakDays()} 🔥</div></div>`;
  h += `<div class="card"><h3>🏅 Últimas semanas</h3>`;
  const past = [];
  for (let w = 1; w <= 4; w++) {
    const d0 = new Date(); d0.setDate(d0.getDate() - 7 * w);
    const s0 = weekStartISO(d0);
    const d1 = new Date(d0); d1.setDate(d1.getDate() + 6);
    const s1 = todayISO(d1);
    const wk = {};
    sums.forEach(s => {
      if (s.log_date < s0 || s.log_date > s1) return;
      const k = String(s.user_id);
      wk[k] = wk[k] || { name: s.user_name || '?', vol: 0 };
      wk[k].vol += (+s.volume_lbs || 0);
    });
    const r2 = Object.entries(wk).sort((a, b) => b[1].vol - a[1].vol);
    if (r2.length) past.push({ label: 'semana de ' + fmtBR(s0), win: r2[0][1] });
  }
  if (!past.length) h += `<div class="sub">Sem histórico de duelos ainda — o primeiro começa agora! ⚔️</div>`;
  past.forEach(p => {
    h += `<div class="duel-row"><div class="duel-head"><b>${esc(p.label)}</b>`
      + `<span>👑 ${esc(p.win.name)} — ${p.win.vol.toLocaleString('pt-BR')} lbs</span></div></div>`;
  });
  h += `</div>`;
  const el = $('#desaf-content');
  if (el) el.innerHTML = h;
}

/* ================= HISTORICO / EVOLUCAO ================= */
function entrySets(e) { if (e.kind) return 0; return e.doneSets > 0 ? e.doneSets : (parseInt(e.sets, 10) || 0); }
function entryVolume(e) {
  if (e.kind) return 0;
  if (e.setRows && e.setRows.length) {
    let v = 0;
    e.setRows.forEach(rw => {
      if (!rw.done) return;
      const m = maxLoad(rw.w); if (m != null) v += m;
      const m2 = maxLoad(rw.w2); if (m2 != null) v += m2;
    });
    return v;
  }
  const s = entrySets(e); let v = 0;
  const m = maxLoad(e.weight); if (m != null) v += m * s;
  const m2 = maxLoad(e.partnerWeight); if (m2 != null) v += m2 * s;
  return v;
}
function logVolume(log) { return Math.round((log.entries || []).reduce((a, e) => a + entryVolume(e), 0)); }
// volume do rascunho em andamento (séries já marcadas) — mostrado ao vivo no Hoje
function draftVolume() {
  const d = S.draft; if (!d || !d.entries) return 0;
  let v = 0;
  Object.values(d.entries).forEach(st => {
    if (st.setRows && st.setRows.length) {
      st.setRows.forEach(rw => {
        if (!rw.done) return;
        const m = maxLoad(rw.w); if (m != null) v += m;
        const m2 = maxLoad(rw.w2); if (m2 != null) v += m2;
      });
      return;
    }
    const n = (st.doneSets || []).filter(Boolean).length;
    if (!n) return;
    const m = maxLoad(st.weight); if (m != null) v += m * n;
    const m2 = maxLoad(st.partnerWeight); if (m2 != null) v += m2 * n;
  });
  return Math.round(v);
}
function kpiStats(days) {
  const sinceISO = days ? todayISO(new Date(Date.now() - (days - 1) * 864e5)) : '';
  let treinos = 0, series = 0, vol = 0;
  S.logs.forEach(l => {
    if (sinceISO && l.log_date < sinceISO) return;
    treinos++;
    l.entries.forEach(e => { series += entrySets(e); vol += entryVolume(e); });
  });
  return { treinos, series, vol: Math.round(vol) };
}
function streakDays() {
  const set = new Set(S.logs.map(l => l.log_date));
  const d = new Date();
  if (!set.has(todayISO(d))) d.setDate(d.getDate() - 1);
  let s = 0;
  while (set.has(todayISO(d))) { s++; d.setDate(d.getDate() - 1); }
  return s;
}

/* ================= FINALIZAÇÃO: cardio/abs/RPE + kcal + medidas ================= */
const CARDIO_MACHINES = ['Esteira', 'Bike', 'Elíptico', 'Escada', 'Remo', 'Caminhada', 'Outro'];
const CARDIO_METS = { 'Esteira': 9, 'Bike': 7.5, 'Elíptico': 8, 'Escada': 9, 'Remo': 8, 'Caminhada': 4, 'Outro': 7 };
const ABS_EXERCISES = ['Supra', 'Infra', 'Oblíquo', 'Prancha', 'Outro'];

function bodyMetrics() { return (S.meta && S.meta.bodyMetrics) || []; }
function latestBodyMetric() { const ms = bodyMetrics(); return ms.length ? ms[ms.length - 1] : null; }
function bodyWeightKg() {
  const m = latestBodyMetric();
  const lbs = parseFloat(String((m && m.weight) || '').replace(',', '.'));
  return lbs > 0 ? lbs / 2.20462 : null;
}
async function saveBodyMetric(m) {
  const ms = bodyMetrics().filter(x => x.d !== m.d);
  ms.push({ d: m.d, weight: m.weight || '', fat: m.fat || '', muscle: m.muscle || '' });
  ms.sort((a, b) => String(a.d).localeCompare(String(b.d)));
  S.meta.bodyMetrics = ms.slice(-365);
  await Store.saveMeta(S.meta);
}
function workoutExtras() { return (S.meta && S.meta.workoutExtras) || {}; }
async function saveWorkoutExtra(date, patch) {
  const ex = workoutExtras();
  ex[date] = Object.assign({}, ex[date], patch);
  S.meta.workoutExtras = ex;
  await Store.saveMeta(S.meta);
}
// estimativa de kcal: METs × peso × tempo. Sem frequência cardíaca é aproximado (±20-30%).
function estKcal(o) {
  const kg = o.weightKg;
  if (!kg) return null;
  const cardioMin = Math.max(0, +o.cardioMin || 0);
  const strengthMin = Math.max(0, (+o.durMin || 0) - cardioMin);
  let k = 6 * kg * (strengthMin / 60);
  if (cardioMin > 0) k += (CARDIO_METS[o.cardioMachine] || 7) * kg * (cardioMin / 60);
  const absSets = Math.max(0, +o.absSets || 0);
  if (absSets > 0) k += 4.5 * kg * ((absSets * 1.5) / 60);
  return Math.round(k);
}
// recordes pessoais: maior carga por exercício em todo o histórico
function prsByExercise() {
  const best = {};
  (S.logs || []).forEach(l => (l.entries || []).forEach(e => {
    if (e.kind) return;
    const cands = [[e.name, e.weight]];
    if (e.partnerName) cands.push([e.partnerName, e.partnerWeight]);
    cands.forEach(([nm, wt]) => {
      const k = normName(nm); if (!k) return;
      const w = maxLoad(wt); if (w == null) return;
      if (!best[k] || w > best[k].w) best[k] = { name: nm, w, d: l.log_date };
    });
  }));
  return best;
}
const MUSCLE_KEYS = [
  [/costa/, 'Costas'], [/bicep/, 'Bíceps'], [/peito/, 'Peito'], [/ombro/, 'Ombro'],
  [/tricep/, 'Tríceps'], [/quadricep/, 'Quadríceps'], [/posterior/, 'Posterior'],
  [/gluteo/, 'Glúteo'], [/perna/, 'Pernas'], [/panturrilha/, 'Panturrilha'], [/abdomen|\babs\b/, 'Abdômen'],
];
function muscleGroupsOf(label) {
  const t = normName(label);
  const gs = MUSCLE_KEYS.filter(([re]) => re.test(t)).map(([, n]) => n);
  return gs.length ? gs : ['Outros'];
}
function cardioStats(days) {
  const since = days ? todayISO(new Date(Date.now() - (days - 1) * 864e5)) : '';
  let min = 0, sess = 0;
  (S.logs || []).forEach(l => {
    if (since && l.log_date < since) return;
    (l.entries || []).forEach(e => { if (e.kind === 'cardio') { min += (+e.minutes || 0); sess++; } });
  });
  return { min, sess };
}
function kcalStats(days) {
  const since = days ? todayISO(new Date(Date.now() - (days - 1) * 864e5)) : '';
  let k = 0;
  (S.logs || []).forEach(l => {
    if (since && l.log_date < since) return;
    const ex = workoutExtras()[l.log_date];
    if (ex && ex.kcal) k += ex.kcal;
  });
  return k;
}
// platô: exercícios com 4+ semanas de histórico cujo máximo recente não supera o anterior
function plateauList() {
  const out = [], per = {};
  (S.logs || []).forEach(l => (l.entries || []).forEach(e => {
    if (e.kind) return;
    const k = normName(e.name); if (!k) return;
    const w = maxLoad(e.weight); if (w == null) return;
    (per[k] = per[k] || []).push({ d: l.log_date, w, name: e.name });
  }));
  Object.keys(per).forEach(k => {
    const pts = per[k].sort((a, b) => a.d.localeCompare(b.d));
    if (pts.length < 4) return;
    const weeks = (new Date(pts[pts.length - 1].d) - new Date(pts[0].d)) / 6048e5;
    if (weeks < 4) return;
    const rMax = Math.max(...pts.slice(-3).map(p => p.w));
    const oMax = Math.max(...pts.slice(0, -3).map(p => p.w));
    if (rMax <= oMax) out.push({ name: pts[0].name, w: rMax, weeks: Math.round(weeks) });
  });
  return out.slice(0, 6);
}
function heatmapWeeks(n) {
  const set = new Set((S.logs || []).map(l => l.log_date));
  const weeks = [], d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // segunda-feira
  const now = new Date();
  for (let w = n - 1; w >= 0; w--) {
    const days = [];
    for (let i = 0; i < 7; i++) {
      const dd = new Date(d); dd.setDate(dd.getDate() - w * 7 + i);
      const iso = todayISO(dd);
      days.push({ iso, on: set.has(iso), future: dd > now });
    }
    weeks.push(days);
  }
  return weeks;
}

function renderHistorico() {
  const r = S.histRange || 30;
  const st = kpiStats(r);
  let h = `<div class="seg">
      ${[[7,'7 dias'],[30,'30 dias'],[0,'Tudo']].map(([v,l]) =>
        `<button data-r="${v}" class="${r===v?'active':''}">${l}</button>`).join('')}</div>
    <div class="kpis">
      <div class="kpi"><b>${st.treinos}</b><small>treinos</small></div>
      <div class="kpi"><b>${st.series}</b><small>séries</small></div>
      <div class="kpi"><b>${st.vol.toLocaleString('pt-BR')}</b><small>volume (lbs)</small></div>
      <div class="kpi"><b>${streakDays()} 🔥</b><small>dias seguidos</small></div>
    </div>`;
  // kcal + cardio do período
  const kc = kcalStats(r), cd = cardioStats(r);
  h += `<div class="kpis">
      <div class="kpi"><b>${kc ? '~' + kc.toLocaleString('pt-BR') : '—'}</b><small>kcal estimadas</small></div>
      <div class="kpi"><b>${cd.min ? cd.min + ' min' : '—'}</b><small>cardio${cd.sess ? ' (' + cd.sess + 'x)' : ''}</small></div>
    </div>`;

  // recordes pessoais
  const prList = Object.values(prsByExercise()).sort((a, b) => b.w - a.w).slice(0, 10);
  h += `<div class="card"><h3>🏆 Recordes pessoais</h3>` +
    (prList.length ? prList.map(p => `<div class="kv"><span>${esc(p.name)}<br><small style="color:var(--muted)">${esc(fmtBR(p.d))}</small></span><b style="color:var(--gold)">${p.w} lbs</b></div>`).join('')
      : '<div class="sub">Sem recordes ainda. Bora treinar! 💪</div>') + `</div>`;

  // mapa de calor de frequência — 12 semanas
  h += `<div class="card"><h3>🗓️ Frequência — últimas 12 semanas</h3><div class="heatmap">` +
    heatmapWeeks(12).map(w => `<div class="hm-w">` + w.map(dy =>
      `<div class="hm-d${dy.on ? ' on' : ''}${dy.future ? ' fut' : ''}" title="${dy.iso}"></div>`).join('') + `</div>`).join('') +
    `</div><div class="sub">Cada quadradinho é um dia treinado.</div></div>`;

  // volume por grupo muscular — 28 dias
  const since28 = todayISO(new Date(Date.now() - 27 * 864e5));
  const mvol = {};
  (S.logs || []).forEach(l => {
    if (l.log_date < since28) return;
    const v = logVolume(l); if (!v) return;
    muscleGroupsOf(l.day_label).forEach(g => { mvol[g] = (mvol[g] || 0) + v; });
  });
  const mkeys = Object.keys(mvol).sort((a, b) => mvol[b] - mvol[a]);
  const mmax = mkeys.length ? mvol[mkeys[0]] : 1;
  h += `<div class="card"><h3>💪 Volume por grupo — 28 dias</h3>` +
    (mkeys.length ? mkeys.map(g => `<div class="mbar"><span>${g}</span><div class="mbar-t"><div class="mbar-f" style="width:${Math.max(4, Math.round(100 * mvol[g] / mmax))}%"></div></div><b>${(mvol[g] / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}k</b></div>`).join('')
      : '<div class="sub">Sem dados no período.</div>') + `</div>`;

  // platôs
  const plats = plateauList();
  if (plats.length) {
    h += `<div class="card"><h3>⚠️ Possíveis platôs</h3><div class="sub">Carga máxima sem evoluir há 4+ semanas:</div>` +
      plats.map(p => `<div class="kv"><span>${esc(p.name)}<br><small style="color:var(--muted)">estagnado há ~${p.weeks} semanas</small></span><b>${p.w} lbs</b></div>`).join('') + `</div>`;
  }

  // medidas corporais
  const ms = bodyMetrics(), lm = latestBodyMetric();
  h += `<div class="card"><h3>📏 Medidas corporais</h3>
    <div class="sub">Peso, gordura e massa muscular — da balança ou manual. O peso alimenta a estimativa de kcal.</div>
    <div class="row2"><div><label class="lbl">Data</label><input type="date" id="bm-d" value="${todayISO()}"></div>
    <div><label class="lbl">Peso (lbs)</label><input id="bm-w" type="number" inputmode="decimal" placeholder="${lm && lm.weight ? esc(String(lm.weight)) : 'ex: 185'}"></div></div>
    <div class="row2"><div><label class="lbl">Gordura %</label><input id="bm-f" type="number" inputmode="decimal" placeholder="${lm && lm.fat ? esc(String(lm.fat)) : 'ex: 18,5'}"></div>
    <div><label class="lbl">Massa muscular (lbs)</label><input id="bm-m" type="number" inputmode="decimal" placeholder="${lm && lm.muscle ? esc(String(lm.muscle)) : 'ex: 145'}"></div></div>
    <button class="btn primary" id="bm-save">Salvar medida ✓</button>
    <div id="bm-list" style="margin-top:8px">` +
    (ms.length ? ms.slice(-8).reverse().map(m => `<div class="kv"><span>${esc(fmtBR(m.d))}</span><b>${m.weight ? esc(String(m.weight)) + ' lbs' : '—'}${m.fat ? ' • ' + esc(String(m.fat)) + '% gord.' : ''}${m.muscle ? ' • ' + esc(String(m.muscle)) + ' lbs mús.' : ''}</b></div>`).join('')
      : '<div class="sub">Nenhuma medida ainda.</div>') + `</div>
    ${bodyMetrics().filter(m => parseFloat(String(m.weight).replace(',', '.')) > 0).length >= 2 ? '<canvas class="chart" id="bm-chart" width="640" height="200" style="margin-top:8px"></canvas>' : ''}
  </div>`;

  h += `<div class="card"><h3>Progressão por exercício</h3>
    <label class="lbl">Exercício</label><select id="h-exsel"></select>
    <canvas class="chart" id="h-chart" width="640" height="220"></canvas>
    <div class="sub" id="h-stat" style="margin-top:6px"></div></div>`;

  const logsOpen = !!S.histLogsOpen;
  const logsShown = logsOpen ? S.logs.slice(0,120) : S.logs.slice(0,3);
  h += `<div class="card"><div class="card-head"><h3>Treinos registrados</h3>` +
    (S.logs.length > 3
      ? `<button class="hist-toggle" id="h-logs-toggle" aria-expanded="${logsOpen}">${logsOpen ? 'Recolher ▴' : `Ver todos (${S.logs.length}) ▾`}</button>`
      : '') +
    `</div><div id="h-list">`;
  if (!S.logs.length) h += '<div class="sub">Nenhum treino ainda. Bora treinar! 💪</div>';
  logsShown.forEach(l => {
    h += `<div class="log-item" data-id="${l.id}"><div><b>${esc(fmtBR(l.log_date))}</b>
      <small>${esc(l.day_label)} • ${l.entries.length} exercícios</small></div><div class="chev">›</div></div>`;
  });
  h += `</div></div>`;
  if (!S.meta.seed_imported) {
    h += `<button class="btn gold" id="btn-seed">📥 Importar meu histórico da planilha (Tony)</button>
          <div class="sub" style="text-align:center">Traz seus pesos de ago/2025 até hoje para o gráfico de progressão.</div>`;
  }
  $('#hist-content').innerHTML = h;

  $$('#hist-content .seg button').forEach(b => b.addEventListener('click', () => {
    S.histRange = +b.dataset.r; renderHistorico();
  }));

  // preenche select de exercicios
  const names = {};
  S.logs.forEach(l => l.entries.forEach(e => {
    if (e.kind) return;
    const k = normName(e.name); if (k && !names[k]) names[k] = e.name;
    const pk = normName(e.partnerName); if (pk && !names[pk]) names[pk] = e.partnerName;
  }));
  (S.plan.days||[]).forEach(d => d.exercises.forEach(ex => {
    [ex.nameA, ex.nameB].forEach(nm => { const k = normName(nm); if (k && !names[k]) names[k] = nm; });
  }));
  const keys = Object.keys(names).sort((a,b)=>names[a].localeCompare(names[b]));
  $('#h-exsel').innerHTML = keys.map(k=>`<option value="${esc(k)}">${esc(names[k])}</option>`).join('');
  if (keys.length) { drawChart(keys[0], names); $('#h-exsel').addEventListener('change', e=>drawChart(e.target.value, names)); }

  $$('#h-list .log-item').forEach(el => el.addEventListener('click', ()=>openLog(el.dataset.id)));
  const hlt = $('#h-logs-toggle');
  if (hlt) hlt.addEventListener('click', () => {
    S.histLogsOpen = !S.histLogsOpen;
    const y = window.scrollY; renderHistorico(); window.scrollTo(0, y);
  });
  const bs = $('#btn-seed'); if (bs) bs.addEventListener('click', importSeed);
  // medidas corporais
  const bms = $('#bm-save');
  if (bms) bms.addEventListener('click', async () => {
    const d = $('#bm-d').value || todayISO();
    const w = $('#bm-w').value.trim().replace(',', '.');
    if (!w || !(parseFloat(w) > 0)) { toast('Informe o peso.'); return; }
    await saveBodyMetric({ d, weight: w,
      fat: $('#bm-f').value.trim().replace(',', '.'), muscle: $('#bm-m').value.trim().replace(',', '.') });
    savedToast('Medida salva! 📏');
    renderHistorico();
  });
  drawBodyChart();
}

// gráfico de peso corporal (medidas)
function drawBodyChart() {
  const cv = document.getElementById('bm-chart'); if (!cv) return;
  const pts = bodyMetrics()
    .map(m => ({ d: m.d, w: parseFloat(String(m.weight).replace(',', '.')) }))
    .filter(p => p.w > 0).slice(-30);
  const ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
  ctx.clearRect(0, 0, W, H);
  if (pts.length < 2) return;
  const ws = pts.map(p => p.w);
  let mn = Math.min(...ws), mx = Math.max(...ws);
  if (mx - mn < 2) { mn -= 1; mx += 1; }
  const px = i => 46 + (W - 62) * (i / (pts.length - 1));
  const py = w => (H - 28) - (H - 54) * ((w - mn) / (mx - mn));
  ctx.strokeStyle = '#c6e2f5'; ctx.fillStyle = '#5d84a6'; ctx.font = '11px sans-serif';
  [mn, (mn + mx) / 2, mx].forEach(v => {
    const y = py(v);
    ctx.beginPath(); ctx.moveTo(42, y); ctx.lineTo(W - 8, y); ctx.stroke();
    ctx.fillText(String(Math.round(v * 10) / 10), 4, y + 4);
  });
  ctx.beginPath();
  pts.forEach((p, i) => { const x = px(i), y = py(p.w); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  ctx.strokeStyle = '#1b7cbb'; ctx.lineWidth = 2.5; ctx.stroke();
  pts.forEach((p, i) => {
    const x = px(i), y = py(p.w);
    ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 7); ctx.fillStyle = '#d9931e'; ctx.fill();
  });
  ctx.fillStyle = '#5d84a6';
  ctx.fillText(fmtBR(pts[0].d), 46, H - 8);
  const last = fmtBR(pts[pts.length - 1].d);
  ctx.fillText(last, W - 46 - ctx.measureText(last).width, H - 8);
}

function chartPoints(key) {
  const pts = [];
  S.logs.forEach(l => l.entries.forEach(e => {
    if (e.kind) return;
    let w = null;
    if (normName(e.name) === key) w = maxLoad(e.weight);
    else if (e.partnerName && normName(e.partnerName) === key) w = maxLoad(e.partnerWeight);
    if (w == null) return;
    pts.push({ d: l.log_date, w });
  }));
  pts.sort((a,b)=>a.d.localeCompare(b.d));
  // agrega por data (maior carga do dia)
  const by = {};
  pts.forEach(p => { if (!by[p.d] || p.w > by[p.d]) by[p.d] = p.w; });
  return Object.keys(by).sort().map(d => ({ d, w: by[d] }));
}

function drawChart(key, names) {
  const pts = chartPoints(key);
  const cv = $('#h-chart'); const ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height; ctx.clearRect(0,0,W,H);
  const stat = $('#h-stat');
  if (pts.length < 1) { stat.textContent = 'Sem registros com carga para este exercício.'; return; }
  const ws = pts.map(p=>p.w);
  let mn = Math.min(...ws), mx = Math.max(...ws);
  if (mn === mx) { mn -= 5; mx += 5; }
  const px = i => 40 + (W-60) * (pts.length===1 ? 0.5 : i/(pts.length-1));
  const py = w => (H-34) - (H-60) * ((w-mn)/(mx-mn));
  ctx.strokeStyle = '#c6e2f5'; ctx.fillStyle = '#5d84a6'; ctx.font = '11px sans-serif';
  [mn, (mn+mx)/2, mx].forEach(v => { const y = py(v);
    ctx.beginPath(); ctx.moveTo(36,y); ctx.lineTo(W-8,y); ctx.stroke();
    ctx.fillText(String(Math.round(v*10)/10), 4, y+4); });
  ctx.beginPath();
  pts.forEach((p,i)=>{ const x=px(i), y=py(p.w); i?ctx.lineTo(x,y):ctx.moveTo(x,y); });
  ctx.strokeStyle = '#1b7cbb'; ctx.lineWidth = 2.5; ctx.stroke();
  pts.forEach((p,i)=>{ const x=px(i), y=py(p.w);
    ctx.beginPath(); ctx.arc(x,y,3.5,0,7); ctx.fillStyle = '#d9931e'; ctx.fill(); });
  const first = pts[0], last = pts[pts.length-1];
  const evo = last.w - first.w;
  stat.innerHTML = `${pts.length} registros • de <b>${first.w}</b> para <b>${last.w} lbs</b> ` +
    `(<span style="color:${evo>=0?'var(--ok)':'var(--danger)'}">${evo>=0?'+':''}${Math.round(evo*10)/10}</span>)`;
}

function openLog(id) {
  const l = S.logs.find(x => String(x.id) === String(id)); if (!l) return;
  let h = `<h3>${esc(fmtBR(l.log_date))}</h3><div class="sub">${esc(l.day_label)} • ${esc(weekdayBR(l.log_date))}</div>`;
  l.entries.forEach(e => {
    if (e.kind === 'cardio') {
      h += `<div class="kv"><span>🏃 Cardio — ${esc(e.machine || 'Outro')}</span><b>${e.minutes} min</b></div>`;
      return;
    }
    if (e.kind === 'abs') {
      h += `<div class="kv"><span>🔥 Abs — ${esc(e.exercise || 'Abs')}</span><b>${e.sets ? esc(String(e.sets)) + ' séries' : '—'}</b></div>`;
      return;
    }
    h += `<div class="kv"><span>${esc(e.name)} <small style="color:var(--muted)">(${esc(e.variant||'A')})</small><br>
      <small style="color:var(--muted)">${esc(e.sets||'')}× ${esc(e.reps||'')} ${esc(e.technique||'')}</small></span>
      <b style="color:var(--gold)">${esc(e.weight||'—')}</b></div>`;
    if (e.partnerName) h += `<div class="kv"><span>+ ${esc(e.partnerName)} <small style="color:var(--muted)">(super-set${e.partnerReps ? ' • ' + esc(e.partnerReps) + ' reps' : ''})</small></span>
      <b style="color:var(--gold)">${esc(e.partnerWeight||'—')}</b></div>`;
    if (e.notes) h += `<div class="sub" style="margin:-2px 0 6px">📝 ${esc(e.notes)}</div>`;
  });
  const ex = workoutExtras()[l.log_date] || {};
  if (ex.kcal || ex.rpe) {
    h += `<div class="kv"><span>📊 Resumo do treino</span><b>${ex.kcal ? '🔥 ~' + ex.kcal + ' kcal' : ''}${ex.kcal && ex.rpe ? ' • ' : ''}${ex.rpe ? 'RPE ' + ex.rpe + '/10' : ''}</b></div>`;
  }
  if (l.notes) h += `<div class="sub">📝 ${esc(l.notes)}</div>`;
  h += `<button class="btn primary" id="l-card">Ver cartão 📸</button><button class="btn danger" id="l-del">Excluir este treino</button><button class="btn" id="l-close">Fechar</button>`;
  openModal(h);
  $('#l-close').addEventListener('click', closeModal);
  $('#l-card').addEventListener('click', () => {
    const sum = (S.summaries || []).find(s => s.log_date === l.log_date) || {};
    openShareCard({ log_date: l.log_date, day_label: l.day_label,
      volume_lbs: logVolume({ entries: l.entries }), duration_min: +sum.duration_min || 0,
      exercises_count: l.entries.filter(e => !e.kind).length, streak: streakDays(),
      entries: l.entries, kcal: ex.kcal || null });
  });
  $('#l-del').addEventListener('click', async () => {
    if (!confirm('Excluir este treino do histórico?')) return;
    await Store.deleteLog(id); S.logs = await Store.getLogs();
    closeModal(); renderHistorico(); savedToast('Treino excluído.');
  });
}

async function importSeed() {
  if (!confirm('Importar ' + SEED_HISTORY.length + ' registros da planilha para o seu histórico?')) return;
  toast('Importando histórico... ⏳');
  const byDate = {};
  SEED_HISTORY.forEach(([d, k, name, w]) => {
    (byDate[d] = byDate[d] || []).push({ name, variant: 'A', sets: '', reps: '', technique: '',
      weight: String(w).replace('.', ','), doneSets: 0, notes: '', seeded: true });
  });
  const dates = Object.keys(byDate).sort();
  let n = 0;
  for (const d of dates) {
    if (S.logs.some(l => l.log_date === d && l.day_label === 'Importado da planilha')) continue;
    await Store.saveLog({ log_date: d, day_label: 'Importado da planilha', entries: byDate[d], notes: '' });
    if (++n % 60 === 0) toast(`Importando... ${n}/${dates.length}`);
  }
  S.meta.seed_imported = true; await Store.saveMeta(S.meta);
  S.logs = await Store.getLogs();
  renderHistorico(); savedToast('Histórico importado! 📈 Veja sua progressão no gráfico.');
}

/* ================= CALENDARIO ================= */
function renderCalendario() {
  const now = new Date();
  if (S.calY == null) { S.calY = now.getFullYear(); S.calM = now.getMonth(); }
  const y = S.calY, m = S.calM;
  const first = new Date(y, m, 1);
  const startDow = first.getDay();
  const daysIn = new Date(y, m + 1, 0).getDate();
  const daysPrev = new Date(y, m, 0).getDate();
  const byDate = {};
  S.logs.forEach(l => { (byDate[l.log_date] = byDate[l.log_date] || []).push(l); });
  const monthName = first.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const tISO = todayISO();
  let h = `<div class="card"><div class="cal-head">
    <button class="btn small" id="cal-prev">‹</button><h3>${monthName}</h3><button class="btn small" id="cal-next">›</button></div>
    <div class="cal-grid">${['D','S','T','Q','Q','S','S'].map(d => `<div class="cal-dow">${d}</div>`).join('')}`;
  for (let i = startDow; i > 0; i--) h += `<div class="cal-day dim">${daysPrev - i + 1}</div>`;
  for (let d = 1; d <= daysIn; d++) {
    const iso = `${y}-${pad(m + 1)}-${pad(d)}`;
    const has = byDate[iso] && byDate[iso].length;
    const cls = 'cal-day' + (iso === tISO ? ' today' : '') + (has ? ' has' : '') + (iso === S.calSel ? ' sel' : '');
    h += `<div class="${cls}" data-d="${iso}">${d}</div>`;
  }
  const trail = (7 - (startDow + daysIn) % 7) % 7;
  for (let d = 1; d <= trail; d++) h += `<div class="cal-day dim">${d}</div>`;
  h += `</div></div><div id="cal-daylist">${calDayList(byDate)}</div>`;
  $('#cal-content').innerHTML = h;
  $('#cal-prev').addEventListener('click', () => { const d = new Date(y, m - 1, 1); S.calY = d.getFullYear(); S.calM = d.getMonth(); renderCalendario(); });
  $('#cal-next').addEventListener('click', () => { const d = new Date(y, m + 1, 1); S.calY = d.getFullYear(); S.calM = d.getMonth(); renderCalendario(); });
  $$('#cal-content .cal-day[data-d]').forEach(el => el.addEventListener('click', () => { S.calSel = el.dataset.d; renderCalendario(); }));
  $$('#cal-daylist .log-item').forEach(el => el.addEventListener('click', () => openLog(el.dataset.id)));
}
function calDayList(byDate) {
  const iso = S.calSel || todayISO();
  const logs = byDate[iso] || [];
  let h = `<div class="card"><h3>${esc(fmtBR(iso))} <span class="sub">• ${esc(weekdayBR(iso))}</span></h3>`;
  if (!logs.length) h += `<div class="sub">Sem treino registrado neste dia.</div>`;
  logs.forEach(l => {
    h += `<div class="log-item" data-id="${l.id}"><div><b>${esc(l.day_label)}</b>
      <small>${l.entries.length} exercícios</small></div><div class="chev">›</div></div>`;
  });
  return h + `</div>`;
}

/* ================= PLANO ================= */
function renderPlano() {
  const days = S.plan.days;
  let h;
  if (!S.editPlan) {
    h = planTabHTML();
  } else {
    h = `<div class="card"><div class="day-head"><h3>${esc(S.plan.name || 'Meu plano')}</h3>
    <span class="badge gold">editando</span></div>`;
    h += `<label class="lbl">Nome do plano</label><input id="p-name" value="${esc(S.plan.name||'')}">`;
    days.forEach((d, di) => {
      h += `<div class="section-title">${esc(d.day)} <button class="btn small danger" data-delday="${di}" style="display:inline-block">remover dia</button></div>
        <label class="lbl">Rótulo do dia</label><input data-day="${di}" data-f="day" value="${esc(d.day)}">
        <label class="lbl">Grupamento</label><input data-day="${di}" data-f="muscle" value="${esc(d.muscle||'')}">`;
      d.exercises.forEach((ex, ei) => {
        h += `<div class="plan-ex">
          <input data-day="${di}" data-ex="${ei}" data-f="nameA" value="${esc(ex.nameA||'')}" placeholder="Exercício — Plano A (principal)">
          <input data-day="${di}" data-ex="${ei}" data-f="nameB" value="${esc(ex.nameB||'')}" placeholder="Exercício — Plano B (alternativo)">
          <div class="row2">
            <input data-day="${di}" data-ex="${ei}" data-f="ytA" value="${esc(ex.ytA||'')}" placeholder="▶ Link YouTube — Plano A">
            <input data-day="${di}" data-ex="${ei}" data-f="ytB" value="${esc(ex.ytB||'')}" placeholder="▶ Link YouTube — Plano B">
          </div>
          <div class="row2">
            <input data-day="${di}" data-ex="${ei}" data-f="sets" value="${esc(ex.sets||'')}" placeholder="Séries">
            <input data-day="${di}" data-ex="${ei}" data-f="reps" value="${esc(ex.reps||'')}" placeholder="Reps">
          </div>
          <div class="row2">
            <input data-day="${di}" data-ex="${ei}" data-f="technique" value="${esc(ex.technique||'')}" placeholder="Técnica">
            <input data-day="${di}" data-ex="${ei}" data-f="rest" value="${esc(ex.rest||'')}" placeholder="Descanso (s)">
          </div>
          <div class="mini-btns">
            <button class="btn small" data-mv="-1" data-day="${di}" data-ex="${ei}">↑</button>
            <button class="btn small" data-mv="1" data-day="${di}" data-ex="${ei}">↓</button>
            <button class="btn small danger" data-delex="${ei}" data-day="${di}">remover</button>
          </div></div>`;
      });
      h += `<button class="btn small" data-addex="${di}">+ exercício</button>`;
    });
    h += `<button class="btn small" id="p-addday">+ dia</button><div class="divider"></div>
      <label class="lbl">Trocar pelo modelo pronto</label>
      <div class="row2"><button class="btn small" id="p-tpl6">Rotação A–F (6 treinos)</button>
      <button class="btn small" id="p-tpl3">A/B/C mesclado (3 treinos)</button></div>
      <button class="btn primary" id="p-save">Salvar plano ✓</button>
      <button class="btn" id="p-cancel">Cancelar</button></div>`;
  }
  $('#plano-content').innerHTML = h;
  hydrateBodyFigures($('#plano-content'));
  $$('#plano-content [data-planmap]').forEach(b => b.addEventListener('click', () => { const fromMini = b.classList.contains('plan-mini'); S.planMapIdx = +b.dataset.planmap; renderPlano(); if (fromMini) { const el = $('#plan-big'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }));
  $$('#plano-content .yt-btn').forEach(b => b.addEventListener('click', () => {
    const ex = S.plan.days[+b.dataset.ytday].exercises[+b.dataset.ytex];
    window.open(ytUrlFor(ex, 'A'), '_blank');
  }));
  $('#btn-plan-edit').textContent = S.editPlan ? 'Ver' : 'Editar';
  if (!S.editPlan) return;

  const collect = () => {
    const plan = { name: $('#p-name').value, days: [] };
    $$('#plano-content [data-day][data-f]').forEach(inp => {
      const di = +inp.dataset.day, f = inp.dataset.f;
      if (inp.dataset.ex === undefined) {
        plan.days[di] = plan.days[di] || { day:'', muscle:'', exercises: [] };
        plan.days[di][f] = inp.value;
      } else {
        const ei = +inp.dataset.ex;
        plan.days[di] = plan.days[di] || { day:'', muscle:'', exercises: [] };
        plan.days[di].exercises[ei] = plan.days[di].exercises[ei] || {};
        plan.days[di].exercises[ei][f] = inp.value;
      }
    });
    return plan;
  };

  $$('#plano-content [data-delex]').forEach(b => b.addEventListener('click', () => {
    const p = collect(); p.days[+b.dataset.day].exercises.splice(+b.dataset.delex, 1);
    S.plan = p; renderPlano();
  }));
  $$('#plano-content [data-delday]').forEach(b => b.addEventListener('click', () => {
    if (!confirm('Remover este dia do plano?')) return;
    const p = collect(); p.days.splice(+b.dataset.delday, 1); S.plan = p; renderPlano();
  }));
  $$('#plano-content [data-mv]').forEach(b => b.addEventListener('click', () => {
    const p = collect(); const di = +b.dataset.day, ei = +b.dataset.ex, mv = +b.dataset.mv;
    const arr = p.days[di].exercises; const ni = ei + mv;
    if (ni < 0 || ni >= arr.length) return;
    [arr[ei], arr[ni]] = [arr[ni], arr[ei]]; S.plan = p; renderPlano();
  }));
  $$('#plano-content [data-addex]').forEach(b => b.addEventListener('click', () => {
    const p = collect(); p.days[+b.dataset.addex].exercises.push({ nameA:'', nameB:'', sets:'3', reps:'10-12', technique:'', rest:'180' });
    S.plan = p; renderPlano();
  }));
  $('#p-addday').addEventListener('click', () => {
    const p = collect(); p.days.push({ day: 'Novo dia', muscle: '', exercises: [] }); S.plan = p; renderPlano();
  });
  $('#p-tpl6').addEventListener('click', () => { if (confirm('Substituir pelo modelo rotação A–F (6 treinos)?')) { S.plan = { name:'Rotação A–F', days: JSON.parse(JSON.stringify(PLAN_6DAY)) }; renderPlano(); } });
  $('#p-tpl3').addEventListener('click', () => { if (confirm('Substituir pelo modelo A/B/C mesclado (3 treinos)?')) { S.plan = { name:'Rotação A/B/C', days: JSON.parse(JSON.stringify(PLAN_3DAY)) }; renderPlano(); } });
  $('#p-save').addEventListener('click', async () => {
    try { const p = collect(); await Store.savePlan(p); S.plan = await Store.getPlan();
      S.editPlan = false; renderPlano(); renderHoje(); savedToast('Plano atualizado! ✓'); }
    catch(e){ toast('Erro: ' + e.message); }
  });
  $('#p-cancel').addEventListener('click', async () => { S.plan = await Store.getPlan(); S.editPlan = false; renderPlano(); });
}
$('#btn-plan-edit').addEventListener('click', () => { S.editPlan = !S.editPlan; renderPlano(); });

/* ================= CONTA ================= */
/* ================= RECADOS = CHAT | MURAL | COACH (v108) =================
   Três pílulas fixas no topo. Chat: a conversa de sempre (balões,
   lacrado, frases prontas, incentivo, reações, responder, guardados).
   Mural: post-its de até 120 letras + 1 foto, tabela própria
   mural_posts (supabase/mural.sql) — nunca a tabela do chat; conquista
   nova vai pro Mural e o Chat mostra só uma linha discreta. Guardados
   virou link no fim do Mural (continua pessoal). Coach: Coach Navy,
   função própria navy-coach, sem paywall. */
const _mediaURLs = new Map();
let _sendingNote = false; // trava anti-duplicidade no envio de recados
const RC = () => (typeof RecadosCore !== 'undefined' ? RecadosCore : null);
function parseNoteSafe(n) {
  const rc = RC();
  return rc ? rc.parseNote(n) : { kind: 'plain', text: String((n && n.message) || ''), meta: null };
}
// escolhe um mimeType de vídeo que o aparelho suporta (mp4 primeiro: roda no iPhone e no Android)
function pickVideoMime() {
  const cands = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  try {
    if (window.MediaRecorder && MediaRecorder.isTypeSupported) {
      for (const c of cands) if (MediaRecorder.isTypeSupported(c)) return c;
    }
  } catch (e) {}
  return '';
}
const _videoMime = { v: null };
function getVideoMime() {
  if (_videoMime.v === null) _videoMime.v = pickVideoMime();
  return _videoMime.v;
}
function pickAudioMime() {
  const cands = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
  try {
    if (window.MediaRecorder && MediaRecorder.isTypeSupported) {
      for (const c of cands) if (MediaRecorder.isTypeSupported(c)) return c;
    }
  } catch (e) {}
  return '';
}

/* ---- estado do compositor: sobrevive a qualquer re-render da conversa.
   É a correção estrutural dos defeitos 1 e 2 (anexo/reação apagando o
   texto): o rascunho mora aqui, não só no textarea. ---- */
const _composer = { text: '', replyTo: null, media: null, sealed: null };
let _recadosOpened = false;   // conversa aberta NESTA sessão (defeito 3)
let _recPollT = null, _recRefreshing = false, _recSig = '';
const _sealedClosedSeen = new Set(); // lacrados vistos fechados nesta sessão

function myId() { return String(Store.user && Store.user.id); }
function firstName(name) { return String(name || '').trim().split(/\s+/)[0] || ''; }
function partnerDisplayName() {
  // apelido do casal primeiro ("Eliza"/"Antonio", não o nome completo)
  const nick = partnerDefault();
  if (nick) return nick;
  if (S.partnerName) return firstName(S.partnerName);
  const theirs = (S.notes || []).find(n => String(n.from_user_id) !== myId() && n.from_name);
  if (theirs) return firstName(theirs.from_name);
  const ck = (S.checkins || []).find(c => String(c.user_id) !== myId() && c.user_name);
  if (ck) return firstName(ck.user_name);
  return 'seu amor';
}
function partnerToName() { return partnerDefault() || partnerDisplayName(); }
function articleFor(name) {
  if (/^(eliza|elizama)/i.test(name || '')) return 'a ';
  if (/^(antonio|tony)/i.test(name || '')) return 'o ';
  return '';
}
function composerPlaceholder() {
  const name = partnerDisplayName();
  return 'Escreva para ' + articleFor(name) + name + '…';
}

/* ---- guardados / fixado / lacrados abertos: meta do próprio perfil ---- */
function recMeta() {
  S.meta = S.meta || {};
  if (!S.meta.recados) {
    let local = null;
    try { local = JSON.parse(localStorage.getItem('cn_recados_meta_' + myId()) || 'null'); } catch (e) {}
    S.meta.recados = local || { saved: [], pinned: null, opened: [], pushOpened: [], muted: false, hiddenMural: [] };
  }
  const r = S.meta.recados;
  r.saved = r.saved || []; r.opened = r.opened || []; r.pushOpened = r.pushOpened || [];
  // v105: silenciar recados + post-its escondidos — pessoais, moram na
  // meta do próprio perfil (profiles.meta.recados, já sincroniza) com
  // espelho local por usuário via persistRecMeta. O outro nunca vê.
  r.hiddenMural = r.hiddenMural || [];
  if (r.muted === undefined) r.muted = false;
  if (r.pinned === undefined) r.pinned = null;
  return r;
}
let _recMetaT = null;
function persistRecMeta() {
  const r = recMeta();
  const uid = myId();
  try { localStorage.setItem('cn_recados_meta_' + uid, JSON.stringify(r)); } catch (e) {}
  clearTimeout(_recMetaT);
  _recMetaT = setTimeout(async () => {
    if (myId() !== uid) return; // trocou de perfil no meio: não grava no outro
    try {
      // relê a meta fresca antes de gravar: não atropela o rascunho do
      // treino (meta.draft) que outro fluxo possa ter salvo no meio.
      const fresh = await Store.getMeta();
      fresh.recados = r;
      S.meta = fresh;
      await Store.saveMeta(fresh);
    } catch (e) { /* espelho local já guardou */ }
  }, 400);
}

/* ---- lacrado: contexto de abertura (eventos de QUEM RECEBE) ---- */
function myTestDate() {
  try {
    const st = navyCourseState();
    if (st && st.cycle && st.cycle.test_date) return st.cycle.test_date;
  } catch (e) {}
  return null;
}
function sealedCtxFor(n) {
  const recipientId = String(n.from_user_id) === myId() ? null : myId(); // null = parceiro
  const isRecipient = id => recipientId ? String(id) === recipientId : String(id) !== myId();
  const ck = (S.checkins || []).filter(c => isRecipient(c.user_id));
  return {
    now: new Date(),
    createdAt: n.created_at,
    partnerCheckinAt: ck.filter(c => (c.type || 'in') === 'in').map(c => c.created_at),
    partnerCheckoutAt: ck.filter(c => c.type === 'out').map(c => c.created_at),
    partnerSummaryAt: (S.summaries || []).filter(s => isRecipient(s.user_id))
      .map(s => s.created_at || (s.log_date ? s.log_date + 'T23:59:00' : null)).filter(Boolean),
    testDate: recipientId ? myTestDate() : null,
    opened: recMeta().opened.includes(String(n.id)),
  };
}
function noteView(n) {
  const parsed = parseNoteSafe(n);
  let sealedClosed = false, reason = null;
  if (parsed.kind === 'sealed') {
    const rc = RC();
    const st = rc ? rc.sealedState(parsed.meta, sealedCtxFor(n)) : { open: false, reason: 'waiting' };
    sealedClosed = !st.open;
    reason = st.reason;
  }
  return { parsed, sealedClosed, reason };
}
// Detecta lacrado que abriu: registra (não relacra se o evento sair da
// janela de leitura), avisa quem recebeu e empurra push de quem enviou.
function evaluateSealedTransitions() {
  const r = recMeta();
  let changed = false;
  (S.notes || []).forEach(n => {
    const v = noteView(n);
    if (v.parsed.kind !== 'sealed') return;
    const id = String(n.id);
    if (v.sealedClosed) { _sealedClosedSeen.add(id); return; }
    const wasClosed = _sealedClosedSeen.has(id);
    if (!r.opened.includes(id)) { r.opened.push(id); changed = true; }
    if (String(n.from_user_id) !== myId() && wasClosed) {
      toast('🔓 Um recado lacrado de ' + firstName(n.from_name || partnerDisplayName()) + ' abriu! 💌');
    }
    if (String(n.from_user_id) === myId() && !r.pushOpened.includes(id)) {
      const openedAt = v.reason === 'fallback' ? v.parsed.meta.fb
        : v.reason === 'datetime' ? v.parsed.meta.at : null;
      const recent = wasClosed || (openedAt && Date.now() - new Date(openedAt).getTime() < 12 * 3600000);
      if (recent) {
        Store.fireNotePush('🔓 Seu recado lacrado abriu — corre pra ver! 💌', n.id);
      }
      r.pushOpened.push(id); changed = true;
    }
    _sealedClosedSeen.delete(id);
  });
  if (changed) persistRecMeta();
}

/* ---- mídia: miniatura leve, arquivo cheio só ao tocar (defeito 5) ---- */
async function mediaURL(path) {
  if (!path) return '';
  if (_mediaURLs.has(path)) return _mediaURLs.get(path);
  const blob = await SB.storageDownload(path);
  if (!blob || !blob.size) throw new Error('arquivo vazio');
  const url = URL.createObjectURL(blob);
  _mediaURLs.set(path, url);
  return url;
}
let _thumbObserver = null;
function hydrateThumbs(root) {
  const els = (root || document).querySelectorAll('img[data-thumb]');
  const load = async img => {
    const p = img.getAttribute('data-thumb');
    if (!p || img.dataset.done) return;
    img.dataset.done = '1';
    try { img.src = await mediaURL(p); img.classList.add('on'); }
    catch (e) { img.classList.add('no-thumb'); /* foto antiga sem miniatura: fica o placeholder, sem baixar a cheia */ }
  };
  if (typeof IntersectionObserver !== 'undefined') {
    if (!_thumbObserver) {
      _thumbObserver = new IntersectionObserver(entries => {
        entries.forEach(en => { if (en.isIntersecting) { _thumbObserver.unobserve(en.target); load(en.target); } });
      }, { rootMargin: '240px' });
    }
    els.forEach(img => { if (!img.dataset.done) _thumbObserver.observe(img); });
  } else {
    els.forEach(load); // sem observer: só miniaturas (leves), nunca a cheia
  }
}
// miniatura de foto nova, gerada no aparelho (máx 320px, jpeg)
async function makeThumb(file) {
  try {
    let bmp = null;
    if (typeof createImageBitmap !== 'undefined') bmp = await createImageBitmap(file);
    else {
      bmp = await new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => res(img); img.onerror = rej;
        img.src = URL.createObjectURL(file);
      });
    }
    const w = bmp.width, h = bmp.height;
    if (!w || !h) return null;
    const scale = Math.min(1, 320 / Math.max(w, h));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(w * scale));
    cv.height = Math.max(1, Math.round(h * scale));
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    return await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.72));
  } catch (e) { return null; }
}
function mediaTileHTML(n) {
  if (!n.media_path) return '';
  if (n.media_type === 'photo') {
    const rc = RC();
    const tp = rc ? rc.thumbPath(n.media_path) : '';
    return `<button type="button" class="chat-media" data-media="${esc(n.id)}" aria-label="Ver foto">
      <img data-thumb="${esc(tp)}" alt="foto do recado"><span class="chat-media-tag">📷 toque pra ver</span></button>`;
  }
  if (n.media_type === 'video') {
    return `<button type="button" class="chat-media video" data-media="${esc(n.id)}" aria-label="Assistir vídeo">
      <span class="chat-play">▶</span><span class="chat-media-tag">🎥 vídeo — toque pra assistir</span></button>`;
  }
  if (n.media_type === 'audio') {
    return `<div class="chat-audio" data-audio-box="${esc(n.id)}">
      <button type="button" class="chat-audio-btn" data-audio-play="${esc(n.id)}" aria-label="Ouvir áudio">▶</button>
      <span>🎙️ Áudio</span></div>`;
  }
  return '';
}
async function openMediaViewer(n) {
  openModal(`<h3>${n.media_type === 'video' ? '🎥 Vídeo' : n.media_type === 'audio' ? '🎙️ Áudio' : '📷 Foto'}</h3>
    <div class="sub">Carregando… ⏳</div><div id="media-view"></div>
    <button class="btn" id="media-close">Fechar</button>`);
  $('#media-close').addEventListener('click', closeModal);
  try {
    const url = await mediaURL(n.media_path);
    const box = $('#media-view'); if (!box) return;
    const sub = document.querySelector('#modal-card .sub'); if (sub) sub.remove();
    box.innerHTML = n.media_type === 'video'
      ? `<video src="${url}" controls autoplay playsinline class="note-media"></video>`
      : n.media_type === 'audio'
        ? `<audio src="${url}" controls autoplay style="width:100%"></audio>`
        : `<img src="${url}" class="note-media" alt="foto do recado">`;
  } catch (e) {
    const box = $('#media-view');
    if (box) box.innerHTML = `<div class="sub">⚠️ Não consegui baixar a mídia (${esc(e.message || 'falha')}).</div>
      <button class="btn primary" id="media-retry">Tentar de novo</button>`;
    const rt = $('#media-retry');
    if (rt) rt.addEventListener('click', () => { _mediaURLs.delete(n.media_path); openMediaViewer(n); });
  }
}

/* ---- banner de notificações: compacto, dispensável, dica iPhone só no iPhone ---- */
function pushDismissKey() { return 'cn_push_dismiss_' + myId(); }
function pushBannerHTML() {
  if (Store.mode !== 'cloud') return '';
  try { if (localStorage.getItem(pushDismissKey())) return ''; } catch (e) {}
  const ios = typeof isiPhone === 'function' && isiPhone();
  const standalone = (typeof navigator !== 'undefined' && navigator.standalone) ||
    (typeof matchMedia !== 'undefined' && matchMedia('(display-mode: standalone)').matches);
  const iosHint = (ios && !standalone)
    ? `<div class="push-hint">No iPhone: Safari → Compartilhar → Adicionar à Tela de Início 📲</div>` : '';
  const x = `<button type="button" class="push-x" id="push-dismiss" aria-label="Dispensar">✕</button>`;
  if (!Store.pushSupported()) {
    if (!ios) return '';
    return `<div class="push-banner"><span>🔔 Pra receber os recados na hora, instala o app na Tela de Início.</span>${x}${iosHint}</div>`;
  }
  const perm = Store.pushPermission();
  if (perm === 'granted') return '';
  if (perm === 'denied') {
    return `<div class="push-banner"><span>🔕 Notificações bloqueadas neste aparelho — libera nas configurações pra receber os recados na hora.</span>${x}${iosHint}</div>`;
  }
  return `<div class="push-banner"><span>🔔 Receber os recadinhos <b>na hora</b>, mesmo com o app fechado?</span>
    <button type="button" class="push-on" id="push-enable">Ativar</button>${x}${iosHint}</div>`;
}
function wirePushBanner() {
  const x = $('#push-dismiss');
  if (x) x.addEventListener('click', () => {
    try { localStorage.setItem(pushDismissKey(), '1'); } catch (e) {}
    renderRecados();
  });
  const pe = $('#push-enable');
  if (pe) pe.addEventListener('click', async () => {
    pe.disabled = true; pe.textContent = 'Ativando…';
    try { await Store.enablePush(); toast('Notificações ativadas! 🔔💌'); renderRecados(); }
    catch (e) { pe.disabled = false; pe.textContent = 'Ativar'; toast(e.message || 'Não deu pra ativar 😕'); }
  });
}

const REACT_EMOJIS = ['❤️', '😂', '🔥', '💪', '😮', '👏', '🥰'];
const QUICK_CHEERS = ['💪 Força, amor!', '❤️ Orgulho de você', '🔥 Arrasa!'];

/* ================= COACH NAVY ⚓ (v105) =================
   Nome num lugar só: CoachCore.COACH_NAME. Chama a Edge Function
   própria navy-coach (nunca coach-chat, sem paywall/créditos), que
   recebe o contexto REAL montado aqui do estado do app — plano A–F do
   dia, fechamento, semana do ciclo, testes, falta pra 60, data da
   prova, últimos 14 dias. Chat e Mural NUNCA entram no contexto.
   Sugestão de ajuste vem com marcador de ação e vira botão Aplicar:
   só reduz o fechamento de hoje ou troca equivalente de hoje; o peso
   A–F nunca é alterado. Voz: Web Speech API quando existe. */
const COACH_NAME = (typeof CoachCore !== 'undefined' && CoachCore.COACH_NAME) || 'Coach Navy';
function coachKey() { return 'coachchat.' + (Store.user && Store.user.id); }
function coachHist() { try { return JSON.parse(localStorage.getItem(coachKey()) || '[]'); } catch (e) { return []; } }
function coachSave(h) { try { localStorage.setItem(coachKey(), JSON.stringify(h.slice(-40))); } catch (e) {} }

function speechRecCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}
function coachVoiceSupported() { return !!speechRecCtor(); }
let _coachSpeaking = false;
function coachSpeak(text) {
  if (typeof speechSynthesis === 'undefined') return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(text || ''));
    u.lang = 'pt-BR';
    const v = (speechSynthesis.getVoices() || []).find(x => /^pt[-_]BR/i.test(x.lang || ''))
      || (speechSynthesis.getVoices() || []).find(x => /^pt/i.test(x.lang || ''));
    if (v) u.voice = v;
    u.onend = u.onerror = () => { _coachSpeaking = false; paintCoachVoiceBtn(); };
    _coachSpeaking = true;
    speechSynthesis.speak(u);
    paintCoachVoiceBtn();
  } catch (e) { _coachSpeaking = false; }
}
function coachShutUp() {
  try { if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); } catch (e) {}
  _coachSpeaking = false;
  paintCoachVoiceBtn();
}
function paintCoachVoiceBtn() {
  const b = $('#coach-shutup');
  if (b) b.classList.toggle('hidden', !_coachSpeaking);
}

/* Contexto real do estado — nada inventado, nada de Chat/Mural. */
function coachContext() {
  const d = (S.plan.days || [])[S.todayIdx] || { exercises: [] };
  const letter = navyLetterOf(d);
  const navy = navyDayFor(S.todayDate);
  const st = navyCourseState();
  let fechamento = null;
  if (navy && typeof NavyCore !== 'undefined' && typeof FechamentoCore !== 'undefined') {
    try {
      const f = fechLoad(navy, d);
      fechamento = {
        title: f.f.title, minutesLabel: f.f.minutesLabel, adjusted: !!f.adjusted,
        exercises: f.f.exercises.map((e, i) => ({
          name: e.name, sets: e.sets, targetLabel: e.targetLabel,
          doneSets: FechamentoCore.exDoneCount(f.state, i),
        })),
      };
    } catch (e) { fechamento = null; }
  }
  const tests = st ? (st.tests || []).filter(t => t && t.is_valid !== false && t.pushups != null)
    .slice().sort((a, b) => (a.taken_on < b.taken_on ? 1 : -1)) : [];
  const latest = tests[0] || null;
  let latestScore = null, missing60 = null;
  if (latest && typeof NavyCore !== 'undefined') {
    const t = { pushups: latest.pushups, plankSec: latest.plank_s, runSec: latest.run_s };
    latestScore = NavyCore.scoreTest(t);
    missing60 = Object.assign({}, NavyCore.missingTo(t, 60),
      { text: NavyCore.missingGoalText(t) });
  }
  const cutoff = new Date(S.todayDate + 'T12:00:00');
  cutoff.setDate(cutoff.getDate() - 13);
  const cutoffISO = todayISO(cutoff);
  const last14Logs = (S.logs || [])
    .filter(l => l && String(l.log_date) >= cutoffISO && String(l.log_date) <= S.todayDate)
    .map(l => ({ date: l.log_date, label: l.day_label,
      exercises: (l.entries || []).filter(e => e && !e.kind).length }));
  const last14Sessions = st ? (st.sessions || [])
    .filter(x => x && String(x.planned_on) >= cutoffISO && String(x.planned_on) <= S.todayDate)
    .map(x => ({ date: x.planned_on, kind: x.kind, status: x.status, week: x.week })) : [];
  const draftEntries = (S.draft && S.draft.logDate === S.todayDate) ? S.draft.entries : null;
  return {
    date: S.todayDate,
    planToday: {
      letter, label: dayLabel(d),
      exercises: (d.exercises || []).map((ex, i) => ({
        name: ex.nameA, alt: ex.nameB || '', sets: ex.sets, reps: ex.reps,
        technique: ex.technique || '',
        doneSets: draftEntries && draftEntries[i]
          ? (draftEntries[i].doneSets || []).filter(Boolean).length : 0,
      })),
    },
    fechamento,
    cycle: navy ? { week: navy.week, kind: navy.kind, dayIndex: navy.dayIndex, done: navy.done } : null,
    testDate: (st && st.cycle && st.cycle.test_date) || null,
    tests: tests.slice(0, 5).map(t => ({ date: t.taken_on, kind: t.kind,
      pushups: t.pushups, plankSec: t.plank_s, runSec: t.run_s })),
    latestScore, missing60,
    last14Days: { workouts: last14Logs, navySessions: last14Sessions },
  };
}

function renderCoach(seg) {
  const voice = coachVoiceSupported();
  $('#recados-content').innerHTML = seg + `<div class="card coach-card">
    <h3>⚓ ${esc(COACH_NAME)}</h3>
    <div class="sub">Calmo e direto: ele enxerga seu plano de hoje, o fechamento, a semana do ciclo e seus testes — e sugere o próximo passo. Não lê o Chat nem o Mural.</div>
    <div id="coach-msgs" class="coach-msgs"></div>
    ${voice ? '' : '<div class="coach-voice-note">🎙️ Voz não disponível neste navegador (ex.: Safari do iPhone) — escreve a pergunta que ele responde igual.</div>'}
    </div>
    <div class="rec-footer coach-footer">
      <div class="composer-row">
        <button type="button" class="composer-plus coach-mic" id="coach-mic" ${voice ? '' : 'disabled'}
          aria-label="Perguntar falando" title="${voice ? 'Perguntar falando' : 'Voz não disponível neste navegador'}">🎙️</button>
        <input id="coach-in" placeholder="Pergunta pro ${esc(COACH_NAME)}…" maxlength="500" autocomplete="off"
          aria-label="Pergunta pro ${esc(COACH_NAME)}">
        <button type="button" class="composer-send" id="coach-send" aria-label="Enviar pergunta">➤</button>
      </div>
      <button type="button" class="coach-shutup hidden" id="coach-shutup">🔇 Calar a voz</button>
    </div>`;
  wireRecSeg();
  paintCoachMsgs(false);
  paintCoachVoiceBtn();
  const send = () => coachSend(false);
  $('#coach-send').addEventListener('click', send);
  $('#coach-in').addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
  const mic = $('#coach-mic');
  if (mic && voice) mic.addEventListener('click', coachListen);
  const shut = $('#coach-shutup');
  if (shut) shut.addEventListener('click', coachShutUp);
}

function coachActionBtnHTML(m, i) {
  if (!m.action || m.applied) return m.applied ? '<div class="coach-applied">✓ Aplicado no fechamento de hoje</div>' : '';
  const ctx = coachContext();
  const exs = ctx.fechamento ? ctx.fechamento.exercises : [];
  const valid = (typeof CoachCore !== 'undefined') ? CoachCore.validateAction(m.action, exs) : null;
  if (!valid) return '';
  return `<button type="button" class="coach-apply" data-coach-apply="${i}">Aplicar: ${esc(valid.label)}</button>`;
}
function paintCoachMsgs(typing) {
  const box = $('#coach-msgs'); if (!box) return;
  const hist = coachHist();
  if (!hist.length && !typing) {
    box.innerHTML = `<div class="sub" style="text-align:center;padding:18px 0">Ex.: "tô cansada, o que faço hoje?"<br>ou "quanto falta pra meta de 60?" ⚓</div>`;
    return;
  }
  box.innerHTML = hist.map((m, i) =>
    `<div class="cmsg ${m.role === 'assistant' ? 'assistant' : 'user'}">${esc(m.text)}${m.role === 'assistant' ? coachActionBtnHTML(m, i) : ''}</div>`).join('')
    + (typing ? `<div class="cmsg assistant typing"><span></span><span></span><span></span></div>` : '');
  $$('#coach-msgs [data-coach-apply]').forEach(b =>
    b.addEventListener('click', () => coachApplySuggestion(+b.dataset.coachApply)));
  box.scrollTop = box.scrollHeight;
  window.scrollTo(0, document.documentElement.scrollHeight);
}

async function coachApplySuggestion(i) {
  const hist = coachHist();
  const m = hist[i];
  if (!m || !m.action || m.applied) return;
  const navy = navyDayFor(S.todayDate);
  const d = (S.plan.days || [])[S.todayIdx];
  if (!navy || !d) { toast('Sem fechamento hoje pra ajustar.'); return; }
  const f = fechLoad(navy, d);
  const next = (typeof CoachCore !== 'undefined')
    ? CoachCore.applyAction(f.f.exercises, m.action) : null;
  if (!next) { toast('Essa sugestão não vale mais pro fechamento de hoje.'); return; }
  await saveFechOverride({ date: S.todayDate, letter: f.letter, week: navy.week,
    exercises: next, at: Date.now() });
  m.applied = true;
  coachSave(hist);
  paintCoachMsgs(false);
  renderHoje();
  toast('✓ Fechamento de hoje ajustado — peso A–F intacto.');
}

async function coachSend(speakReply, presetText) {
  const inp = $('#coach-in');
  const txt = String(presetText != null ? presetText : ((inp && inp.value) || '')).trim();
  if (!txt) return;
  if (inp) inp.value = '';
  const hist = coachHist();
  hist.push({ role: 'user', text: txt, at: Date.now() });
  coachSave(hist); paintCoachMsgs(true);
  try {
    const res = await coachAsk(txt, hist.slice(-12));
    hist.push({ role: 'assistant', text: res.reply, action: res.action || null, at: Date.now() });
    coachSave(hist); paintCoachMsgs(false);
    if (speakReply) coachSpeak(res.reply);
  } catch (e) {
    hist.push({ role: 'assistant', text: '⚠️ ' + (e.message || 'Não consegui responder agora. Tenta de novo?'), at: Date.now() });
    coachSave(hist); paintCoachMsgs(false);
  }
}

async function coachAsk(txt, hist) {
  if (Store.mode !== 'cloud' || !SB.token) throw new Error('O ' + COACH_NAME + ' precisa da nuvem ativada. ☁️');
  const base = String((Store.cfg && Store.cfg.url) || '').replace(/\/+$/, '');
  const r = await fetch(base + '/functions/v1/navy-coach', {
    method: 'POST',
    headers: { 'apikey': Store.cfg.key, 'Authorization': 'Bearer ' + SB.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: txt, history: hist, context: coachContext(), userName: Store.user.name }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
  return data;
}

/* Voz tempo real (web): fala -> transcreve -> envia -> resposta falada. */
let _coachRec = null;
function coachListen() {
  const Ctor = speechRecCtor();
  if (!Ctor) { toast('Voz não disponível neste navegador 🎙️'); return; }
  if (_coachRec) { try { _coachRec.stop(); } catch (e) {} return; }
  coachShutUp();
  const rec = new Ctor();
  _coachRec = rec;
  rec.lang = 'pt-BR';
  rec.interimResults = true;
  rec.continuous = false;
  const mic = $('#coach-mic');
  const inp = $('#coach-in');
  if (mic) { mic.classList.add('listening'); mic.textContent = '⏹️'; }
  if (inp) inp.placeholder = 'Ouvindo… fala aí 🎙️';
  let finalText = '';
  rec.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) finalText += t; else interim += t;
    }
    if (inp) inp.value = (finalText + interim).trim();
  };
  rec.onerror = e => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
      toast('Sem permissão pro microfone — libera nas configurações do navegador 🎙️');
    } else if (e.error !== 'aborted' && e.error !== 'no-speech') {
      toast('Não consegui ouvir — tenta de novo ou escreve 🎙️');
    }
  };
  rec.onend = () => {
    _coachRec = null;
    const m2 = $('#coach-mic');
    if (m2) { m2.classList.remove('listening'); m2.textContent = '🎙️'; }
    const i2 = $('#coach-in');
    if (i2) i2.placeholder = 'Pergunta pro ' + COACH_NAME + '…';
    const txt = finalText.trim();
    if (txt) coachSend(true, txt);
  };
  try { rec.start(); } catch (e) { _coachRec = null; toast('Não consegui abrir o microfone 🎙️'); }
}

/* ================= MURAL DE POST-ITS 📌 (v105) =================
   Tabela própria mural_posts — post-it nunca vai pra couple_notes.
   Até 120 letras + 1 foto opcional (mesmo upload de mídia do chat),
   os dois postam, cada um edita/apaga só o seu, reação só emoji,
   sem push, sem comentário, não expira (12 visíveis + Arquivo).
   Se a tabela não responder: "Mural aguardando ativação", sem fingir
   que salvou. */
const MC = () => (typeof MuralCore !== 'undefined' ? MuralCore : null);
let _muralArchiveOpen = false;

async function refreshMural() {
  try {
    S.mural = await Store.getMural();
    S.muralState = 'ok';
  } catch (e) {
    S.muralState = e.muralUnavailable ? 'unavailable' : 'error';
    if (S.muralState === 'unavailable') S.mural = [];
  }
  return S.muralState;
}
function muralUnavailableHTML() {
  return `<div class="card mural-wait">
    <h3>📌 Mural aguardando ativação</h3>
    <div class="sub">O Mural ainda não foi ativado no servidor, então nenhum post-it foi salvo — nada aqui é fingido. Assim que ativar, os post-its de vocês aparecem nesta aba.</div>
  </div>`;
}
const POSTIT_COLORS = ['#fff7c2', '#ffe3ec', '#dff3ff', '#e4f7df', '#f3e8ff', '#ffe9d6'];
function postitColor(p) {
  const s = String(p.id || p.created_at || '');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = ((h * 31) + s.charCodeAt(i)) >>> 0;
  return POSTIT_COLORS[h % POSTIT_COLORS.length];
}
function postitHTML(p) {
  const mc = MC();
  const mine = String(p.author_id) === myId();
  const who = mine ? 'Você' : firstName(p.author_name || partnerDisplayName());
  const reactions = mc ? mc.reactionList(p.reactions) : [];
  const myReaction = (p.reactions || {})[myId()] || '';
  const rc = RC();
  const photo = p.media_path
    ? `<button type="button" class="postit-photo" data-mural-photo="${esc(p.id)}" aria-label="Ver foto do post-it">
         <img data-thumb="${esc(rc ? rc.thumbPath(p.media_path) : '')}" alt="foto do post-it">
         <span class="chat-media-tag">📷 toque pra ver</span></button>`
    : '';
  return `<article class="postit${p.kind === 'win' ? ' win' : ''}" style="background:${postitColor(p)}" data-postit="${esc(p.id)}">
    <div class="postit-head"><b>${esc(who)}</b><span>${esc(fmtDT(p.created_at))}</span>
      <button type="button" class="postit-menu" data-mural-menu="${esc(p.id)}" aria-label="Ações do post-it">⋯</button></div>
    ${photo}
    ${p.text ? `<p class="postit-text">${esc(p.text)}</p>` : ''}
    <div class="postit-reactions">
      ${reactions.length ? `<span class="postit-reacted">${reactions.map(r => esc(r.emoji)).join('')}</span>` : ''}
      ${REACT_EMOJIS.map(e => `<button type="button" class="postit-react${myReaction === e ? ' on' : ''}"
        data-mural-react="${esc(p.id)}" data-emoji="${e}" aria-label="Reagir ${e}">${e}</button>`).join('')}
    </div>
  </article>`;
}
function muralHTML() {
  const guardadosLink = `<button type="button" class="guardados-link" id="goto-guardados">📌 Guardados — os recados que você guardou ›</button>`;
  if (S.muralState === 'unavailable') return muralUnavailableHTML() + guardadosLink;
  if (S.muralState === 'error') {
    return `<div class="card mural-wait"><h3>📌 Mural</h3>
      <div class="sub">Não consegui carregar o Mural agora (rede?). Nada foi apagado — tenta de novo já já.</div>
      <button type="button" class="btn primary" id="mural-retry">Tentar de novo</button></div>` + guardadosLink;
  }
  const mc = MC();
  const parts = mc ? mc.split(S.mural || [], recMeta().hiddenMural)
    : { visible: S.mural || [], archive: [] };
  const grid = parts.visible.length
    ? `<div class="mural-grid">${parts.visible.map(postitHTML).join('')}</div>`
    : `<div class="chat-empty">Nenhum post-it ainda.<br>Cola o primeiro aqui embaixo! 📌</div>`;
  const archive = parts.archive.length
    ? `<details class="mural-archive" ${_muralArchiveOpen ? 'open' : ''}>
         <summary>🗂️ Arquivo (${parts.archive.length} post-it${parts.archive.length === 1 ? '' : 's'} mais antigo${parts.archive.length === 1 ? '' : 's'})</summary>
         <div class="mural-grid">${parts.archive.map(postitHTML).join('')}</div>
       </details>`
    : '';
  return `<div class="mural-intro">Post-its de vocês dois — até 120 letras, com foto se quiser. Não expira: os 12 mais novos ficam aqui, o resto no Arquivo.</div>`
    + grid + archive + guardadosLink;
}
function muralFooterHTML() {
  return `<div class="rec-footer mural-footer">
    <button type="button" class="mural-new" id="mural-new">+ Novo post-it</button>
  </div>`;
}
function wireMural() {
  const g = $('#goto-guardados');
  if (g) g.addEventListener('click', () => { S.recMode = 'guardados'; renderRecados(); });
  const retry = $('#mural-retry');
  if (retry) retry.addEventListener('click', async () => { await refreshMural(); renderRecados(); });
  const nw = $('#mural-new');
  if (nw) nw.addEventListener('click', () => openPostitEditor(null));
  const arch = $('.mural-archive');
  if (arch) arch.addEventListener('toggle', () => { _muralArchiveOpen = arch.open; });
}

/* Editor de post-it: novo ou edição do próprio. Foto opcional reusando
   o upload de mídia existente (bucket recado-media + miniatura). */
function openPostitEditor(post, presetText) {
  const mc = MC();
  const max = mc ? mc.MAX_TEXT : 120;
  let photoFile = null, photoThumb = null;
  const initial = post ? (post.text || '') : (presetText || '');
  openModal(`<h3>${post ? '✏️ Editar post-it' : '📌 Novo post-it'}</h3>
    <textarea id="postit-text" maxlength="${max}" rows="3"
      placeholder="Até ${max} letras, direto ao ponto 💌">${esc(initial)}</textarea>
    <div class="postit-count"><span id="postit-count">${initial.length}</span>/${max} letras</div>
    ${post && post.media_path ? '<div class="sub">Este post-it já tem foto — ela continua.</div>' : `
    <button type="button" class="act-btn" id="postit-photo-btn">📷 Adicionar 1 foto (opcional)</button>
    <div class="sub" id="postit-photo-name"></div>`}
    <button type="button" class="btn primary" id="postit-save">${post ? 'Salvar' : 'Colar no Mural 📌'}</button>
    <button type="button" class="btn" id="postit-cancel">Cancelar</button>`);
  const ta = $('#postit-text');
  ta.addEventListener('input', () => { $('#postit-count').textContent = ta.value.length; });
  ta.focus();
  const photoBtn = $('#postit-photo-btn');
  if (photoBtn) photoBtn.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*';
    input.addEventListener('change', async () => {
      const f = input.files && input.files[0];
      if (!f) return;
      if (f.size > 25 * 1024 * 1024) { toast('Foto muito grande (máx 25MB) 😕'); return; }
      photoFile = f;
      photoThumb = await makeThumb(f);
      const nm = $('#postit-photo-name');
      if (nm) nm.textContent = '📷 Foto pronta: ' + (f.name || 'imagem');
    });
    input.click();
  });
  $('#postit-cancel').addEventListener('click', closeModal);
  $('#postit-save').addEventListener('click', async () => {
    const btn = $('#postit-save');
    const hasPhoto = !!photoFile || !!(post && post.media_path);
    const v = mc ? mc.validatePost(ta.value, hasPhoto) : { ok: true, text: ta.value.trim() };
    if (!v.ok) { toast(v.error); return; }
    btn.disabled = true; btn.textContent = 'Colando…';
    try {
      if (post) {
        await Store.updateMuralPost(post.id, { text: v.text });
      } else {
        let mediaPath = '';
        if (photoFile) {
          const up = await Store.uploadRecadoMedia(photoFile, 'photo', photoThumb);
          mediaPath = up.path;
        }
        await Store.createMuralPost({ text: v.text, mediaPath });
      }
      await refreshMural();
      closeModal();
      S.recMode = 'mural';
      renderRecados();
      toast(post ? 'Post-it atualizado 📌' : 'Post-it colado no Mural! 📌');
    } catch (e) {
      btn.disabled = false; btn.textContent = post ? 'Salvar' : 'Colar no Mural 📌';
      if (e.muralUnavailable) {
        S.muralState = 'unavailable';
        toast('📌 Mural aguardando ativação — nada foi salvo.');
      } else toast(e.message || 'Não deu pra salvar o post-it 😕');
    }
  });
}

function openPostitActions(p) {
  const mine = String(p.author_id) === myId();
  openModal(`<h3>📌 Post-it ${mine ? 'seu' : 'de ' + esc(firstName(p.author_name || partnerDisplayName()))}</h3>
    <div class="act-list">
      ${mine ? '<button type="button" class="act-btn" data-mact="edit">✏️ Editar</button>' : ''}
      <button type="button" class="act-btn" data-mact="hide">🙈 Esconder pra mim</button>
      ${mine ? '<button type="button" class="act-btn danger" data-mact="del">🗑️ Apagar</button>' : ''}
      <button type="button" class="act-btn" data-mact="close">Fechar</button>
    </div>`);
  $$('#modal-card [data-mact]').forEach(b => b.addEventListener('click', async () => {
    const act = b.dataset.mact;
    closeModal();
    if (act === 'edit') { openPostitEditor(p); return; }
    if (act === 'hide') {
      // só pra si, sem aviso ao outro
      const r = recMeta();
      if (!r.hiddenMural.includes(String(p.id))) r.hiddenMural.push(String(p.id));
      persistRecMeta();
      renderRecados();
      renderHoje();
      toast('Escondido pra você 🙈 O outro continua vendo.');
      return;
    }
    if (act === 'del') {
      if (!confirm('Apagar este post-it?')) return;
      try {
        await Store.deleteMuralPost(p.id);
        await refreshMural();
        renderRecados();
        toast('Post-it apagado.');
      } catch (e) {
        toast(e.muralUnavailable ? '📌 Mural aguardando ativação.' : (e.message || 'Não deu pra apagar 😕'));
      }
    }
  }));
}
async function reactMural(p, emoji) {
  const mc = MC();
  if (!mc) return;
  const next = mc.toggleReaction(p.reactions, myId(), emoji);
  try {
    await Store.updateMuralPost(p.id, { reactions: next });
    p.reactions = next;
    renderRecados();
  } catch (e) {
    toast(e.muralUnavailable ? '📌 Mural aguardando ativação.' : (e.message || 'Não deu pra reagir 😕'));
  }
}

/* Post-it do dia no check-in da aba Hoje: um por dia, rodízio
   determinístico (mesmo nos dois aparelhos). */
function muralDailyHTML() {
  if (S.muralState !== 'ok' || S.todayDate !== todayISO()) return '';
  const mc = MC();
  if (!mc) return '';
  const p = mc.dailyPick(S.mural || [], S.todayDate, recMeta().hiddenMural);
  if (!p) return '';
  const who = String(p.author_id) === myId() ? 'Você' : firstName(p.author_name || partnerDisplayName());
  return `<button type="button" class="card mural-daily" id="mural-daily" style="background:${postitColor(p)}">
    <span class="mural-daily-head">📌 Post-it do dia · ${esc(who)}</span>
    <span class="mural-daily-text">${esc(p.text || '📷 Foto no Mural')}</span>
  </button>`;
}
function wireMuralDaily() {
  const el = $('#mural-daily');
  if (el) el.addEventListener('click', () => {
    S.recMode = 'mural';
    showScreen('recados');
    renderRecados();
    refreshNotes();
  });
}

/* ================= CONVERSA ================= */
function wireRecSeg() {
  $$('#recados-content [data-rm]').forEach(b => b.addEventListener('click', () => {
    if (S.recMode === 'coach' && b.dataset.rm !== 'coach') coachShutUp();
    S.recMode = b.dataset.rm;
    if (S.recMode === 'chat') _recadosOpened = true;
    renderRecados({ scrollBottom: S.recMode === 'chat' });
    if (S.recMode === 'mural') refreshMural().then(() => { if (S.recMode === 'mural') renderRecados(); });
  }));
}
/* Três pílulas FIXAS no topo da aba: Chat | Mural | Coach.
   Guardados não é pílula: é link no fim do Mural (pílula Mural acesa). */
function recSegHTML(mode) {
  const active = mode === 'guardados' ? 'mural' : mode;
  const pill = (m, label) =>
    `<button type="button" data-rm="${m}" class="rec-pill${active === m ? ' active' : ''}" aria-pressed="${active === m}">${label}</button>`;
  return `<div class="rec-pills" role="tablist" aria-label="Recados">
    ${pill('chat', '💌 Chat')}${pill('mural', '📌 Mural')}${pill('coach', '⚓ Coach')}</div>`;
}
function muteToggleHTML() {
  const muted = !!recMeta().muted;
  return `<div class="mute-row">
    <span>${muted ? '🔕 Recados silenciados pra você' : '🔔 Recados com aviso'}</span>
    <button type="button" class="mute-toggle${muted ? ' on' : ''}" id="mute-toggle"
      aria-pressed="${muted}" aria-label="Silenciar recados">${muted ? 'Silenciado' : 'Silenciar'}</button>
  </div>`;
}
function wireMuteToggle() {
  const b = $('#mute-toggle');
  if (!b) return;
  b.addEventListener('click', () => {
    const r = recMeta();
    r.muted = !r.muted;
    persistRecMeta();
    updateRecadosBadge();
    renderRecados();
    renderHoje();
    toast(r.muted ? '🔕 Silenciado: sem push, sem badge, sem banner pra você.'
                  : '🔔 Avisos de recado ligados de novo.');
  });
}
/* Badge da aba Recados: recados do outro ainda não vistos.
   Silenciado = sem badge. */
function updateRecadosBadge() {
  const el = document.getElementById('rec-badge');
  if (!el) return;
  let n = 0;
  try {
    if (!recMeta().muted) {
      const seen = seenNotes();
      n = (S.notes || []).filter(x => String(x.from_user_id) !== myId()
        && !seen.has(String(x.id)) && !noteView(x).sealedClosed).length;
    }
  } catch (e) { n = 0; }
  el.textContent = n > 9 ? '9+' : String(n);
  el.classList.toggle('hidden', n === 0);
}
function sortedNotes() {
  return (S.notes || []).slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
}
function reactionsOf(id) { return (S.reactions || []).filter(r => String(r.note_id) === String(id)); }
function reactionBadgeHTML(n) {
  const rs = reactionsOf(n.id);
  if (!rs.length) return '';
  const emojis = [...new Set(rs.map(r => r.emoji))];
  const names = rs.map(r => firstName(r.user_name)).filter(Boolean).join(', ');
  return `<span class="chat-react" title="${esc(names)}">${emojis.map(esc).join('')}</span>`;
}
function quoteHTML(n, byId) {
  if (!n.parent_id) return '';
  const p = byId[String(n.parent_id)];
  if (!p) return `<div class="chat-quote">↩️ Respondendo a um recado</div>`;
  const v = noteView(p);
  const who = String(p.from_user_id) === myId() ? 'Você' : firstName(p.from_name || partnerDisplayName());
  let txt = v.sealedClosed ? '🔒 Recado lacrado'
    : (v.parsed.text || '').replace(/\s+/g, ' ').slice(0, 90);
  if (!txt && p.media_type) txt = RC() ? RC().mediaPlaceholder(p.media_type) : '💌';
  return `<div class="chat-quote"><b>${esc(who)}</b><span>${esc(txt)}</span></div>`;
}
function envelopeHTML(n, v, mine) {
  const rc = RC();
  const who = partnerDisplayName();
  const label = rc ? rc.triggerLabel(v.parsed.meta, mine ? partnerDisplayName() : 'você') : '';
  return `<div class="chat-envelope">
    <span class="chat-seal" aria-hidden="true">🔒</span>
    <div class="chat-env-txt"><b>Recado lacrado${mine ? ' pra ' + esc(who) : ' de ' + esc(who)}</b>
    <span>${esc(label)}</span>
    ${v.parsed.meta.trig !== 'datetime' && v.parsed.meta.trig !== 'prova'
      ? '<span class="chat-env-fb">se o momento não acontecer, abre à noite 🌙</span>' : ''}
    </div></div>`;
}
function winCardHTML(n, v, mine) {
  const m = v.parsed.meta || {};
  const who = mine ? 'Você' : firstName(n.from_name || partnerDisplayName());
  const nums = [];
  if (m.vol) nums.push(Number(m.vol).toLocaleString('pt-BR') + ' lbs');
  if (m.dur) nums.push(m.dur + ' min');
  if (m.ex) nums.push(m.ex + (m.ex === 1 ? ' exercício' : ' exercícios'));
  if (m.streak && m.streak > 1) nums.push(m.streak + ' dias seguidos 🔥');
  return `<div class="chat-win">
    <div class="chat-win-title">🏆 ${esc(m.title || 'Conquista')}${m.label ? ' — ' + esc(m.label) : ''}</div>
    <div class="chat-win-who">${esc(who)}${nums.length ? ' · ' + esc(nums.join(' · ')) : ''}</div>
    ${m.extra ? `<div class="chat-win-extra">${esc(m.extra)}</div>` : ''}
    <div class="chat-win-actions">
      ${['❤️', '🔥', '👏'].map(e => `<button type="button" class="chat-win-react" data-win-react="${esc(n.id)}" data-emoji="${e}" aria-label="Reagir ${e}">${e}</button>`).join('')}
      <button type="button" class="chat-win-share" data-win-share="${esc(n.id)}">Compartilhar</button>
    </div></div>`;
}
function bubbleHTML(n, prev, byId) {
  const mine = String(n.from_user_id) === myId();
  const v = noteView(n);
  if (v.parsed.kind === 'winline') {
    const who = mine ? 'Você' : firstName(n.from_name || partnerDisplayName());
    return `<div class="chat-row winline-row" data-row="${esc(n.id)}">
      <button type="button" class="chat-winline" data-goto-mural="1"
        aria-label="Conquista no Mural — toque pra abrir">${esc(v.parsed.text)}<span>${esc(who)} · ${esc(hhmm(n.created_at))}</span></button></div>`;
  }
  const rc = RC();
  const blockStart = !prev || !(rc && rc.sameBlock(prev, n));
  const avatar = !mine
    ? (blockStart
      ? `<span class="chat-ava"><img src="img/fundo-casal.svg" alt="" onerror="this.remove()"><i>${esc((firstName(n.from_name || partnerDisplayName()) || '💌').slice(0, 1))}</i></span>`
      : '<span class="chat-ava spacer"></span>')
    : '';
  let inner = '';
  if (v.sealedClosed) {
    inner = envelopeHTML(n, v, mine);
  } else if (v.parsed.kind === 'win') {
    inner = winCardHTML(n, v, mine);
  } else {
    const hideText = rc && rc.isMediaPlaceholder(v.parsed.text, n.media_type) && n.media_path;
    inner = quoteHTML(n, byId)
      + mediaTileHTML(n)
      + (hideText || !v.parsed.text ? '' : `<div class="chat-text">${esc(v.parsed.text)}</div>`)
      + (v.parsed.kind === 'sealed' ? '<div class="chat-opened-tag">🔓 recado lacrado aberto</div>' : '');
  }
  const pinned = recMeta().pinned === String(n.id);
  return `<div class="chat-row ${mine ? 'mine' : 'theirs'}${blockStart ? ' block-start' : ''}" data-row="${esc(n.id)}">
    ${avatar}
    <div class="bubble ${mine ? 'mine' : 'theirs'}${v.sealedClosed ? ' sealed' : ''}${v.parsed.kind === 'win' ? ' win' : ''}"
      data-bubble="${esc(n.id)}" role="button" tabindex="0" aria-label="Recado — toque para ações">
      ${pinned ? '<span class="chat-pin">📌</span>' : ''}
      ${inner}
      <span class="chat-time">${esc(hhmm(n.created_at))}</span>
      ${reactionBadgeHTML(n)}
    </div></div>`;
}
function pinnedBarHTML(notes) {
  const pid = recMeta().pinned;
  if (!pid) return '';
  const n = notes.find(x => String(x.id) === pid);
  if (!n) return '';
  const v = noteView(n);
  const txt = v.sealedClosed ? '🔒 Recado lacrado' : (v.parsed.text || '').replace(/\s+/g, ' ').slice(0, 80);
  return `<div class="chat-pinned"><button type="button" class="chat-pinned-main" data-jump="${esc(n.id)}">
    📌 <span>${esc(txt || 'Recado fixado')}</span></button>
    <button type="button" class="chat-pinned-x" id="chat-unpin" aria-label="Desfixar">✕</button></div>`;
}
function incentiveHTML() {
  const rc = RC();
  if (!rc) return '';
  const t = rc.partnerTraining(S.checkins || [], myId(), new Date());
  if (!t.training) return '';
  const name = partnerDisplayName();
  return `<div class="chat-cheer"><span class="chat-cheer-label">💪 ${esc(name)} está treinando agora — manda um incentivo:</span>
    <div class="chat-cheer-row">${QUICK_CHEERS.map(q =>
      `<button type="button" class="chat-cheer-btn" data-quick="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>`;
}
function composerHTML() {
  const reply = _composer.replyTo
    ? (S.notes || []).find(n => String(n.id) === String(_composer.replyTo)) : null;
  const replyChip = reply ? (() => {
    const v = noteView(reply);
    const txt = v.sealedClosed ? '🔒 Recado lacrado' : (v.parsed.text || '').replace(/\s+/g, ' ').slice(0, 60);
    return `<div class="composer-chip"><span>↩️ Respondendo: ${esc(txt || 'recado')}</span>
      <button type="button" id="composer-reply-x" aria-label="Cancelar resposta">✕</button></div>`;
  })() : '';
  const sealedChip = _composer.sealed ? (() => {
    const rc = RC();
    const label = rc ? rc.triggerLabel({ trig: _composer.sealed.trig, at: _composer.sealed.at }, partnerDisplayName()) : '';
    return `<div class="composer-chip sealed"><span>🔒 Lacrado — ${esc(label)}</span>
      <button type="button" id="composer-sealed-x" aria-label="Deslacrar">✕</button></div>`;
  })() : '';
  const mediaChip = _composer.media ? `<div class="composer-chip">
      <span>${_composer.media.type === 'photo' ? '📷 Foto pronta'
        : _composer.media.type === 'audio' ? '🎙️ Áudio pronto' : '🎥 Vídeo pronto'}</span>
      <button type="button" id="composer-media-x" aria-label="Remover anexo">✕</button></div>` : '';
  return `<div class="chat-composer" id="chat-composer">
    ${incentiveHTML()}
    <div class="chat-phrases${_composer.text.trim() ? ' hidden' : ''}" id="chat-phrases">
      ${NOTE_IDEAS.map(t => `<button type="button" class="chat-phrase" data-idea="${esc(t)}">${esc(t)}</button>`).join('')}
    </div>
    ${replyChip}${sealedChip}${mediaChip}
    <div class="composer-row">
      <button type="button" class="composer-plus" id="composer-plus" aria-label="Anexar foto, vídeo, áudio ou lacrar">+</button>
      <textarea id="chat-input" rows="1" maxlength="500" placeholder="${esc(composerPlaceholder())}"
        aria-label="Escrever recado">${esc(_composer.text)}</textarea>
      <button type="button" class="composer-send" id="composer-send" aria-label="Enviar recado">➤</button>
    </div></div>`;
}
function guardadosHTML(notes) {
  const r = recMeta();
  const byId = {};
  notes.forEach(n => { byId[String(n.id)] = n; });
  const saved = r.saved.map(id => byId[id]).filter(Boolean)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const pinned = r.pinned ? byId[r.pinned] : null;
  const media = notes.filter(n => n.media_path && (n.media_type === 'photo' || n.media_type === 'video')
    && !noteView(n).sealedClosed).slice().reverse();
  const rc = RC();
  const savedRow = n => {
    const v = noteView(n);
    const who = String(n.from_user_id) === myId() ? 'Você' : firstName(n.from_name || partnerDisplayName());
    const txt = v.sealedClosed ? '🔒 Recado lacrado' : (v.parsed.text || '').replace(/\s+/g, ' ').slice(0, 110);
    return `<button type="button" class="saved-row" data-jump="${esc(n.id)}">
      <span class="saved-who">${r.pinned === String(n.id) ? '📌 ' : ''}${esc(who)} · ${esc(fmtDT(n.created_at))}</span>
      <span class="saved-txt">${esc(txt || (rc ? rc.mediaPlaceholder(n.media_type) : '💌'))}</span></button>`;
  };
  return `<div class="card"><h3>📌 Guardados</h3>
    <div class="sub">Os recados que você guardou e as fotos de vocês — só você vê esta lista. Toque num recado pra ver na conversa.</div>
    ${pinned ? `<div class="saved-sec">Fixado no topo</div>${savedRow(pinned)}` : ''}
    ${saved.length ? `<div class="saved-sec">Recados guardados</div>${saved.map(savedRow).join('')}`
      : '<div class="sub" style="text-align:center;padding:10px 0">Nada guardado ainda. Toque num balão da conversa e escolha <b>Guardar</b>. 💌</div>'}
    ${media.length ? `<div class="saved-sec">Fotos e vídeos</div><div class="saved-grid">${media.map(n =>
      n.media_type === 'photo'
        ? `<button type="button" class="saved-cell" data-media="${esc(n.id)}" aria-label="Ver foto"><img data-thumb="${esc(rc ? rc.thumbPath(n.media_path) : '')}" alt="foto guardada"><span>📷</span></button>`
        : `<button type="button" class="saved-cell video" data-media="${esc(n.id)}" aria-label="Assistir vídeo"><span class="chat-play">▶</span></button>`
    ).join('')}</div>` : ''}
  </div>`;
}

function captureComposer() {
  const ta = $('#chat-input');
  // o evento input já sincroniza _composer.text a cada tecla (inclusive
  // apagar tudo); aqui só resgata texto que esteja no campo e não no
  // estado — nunca apaga o rascunho guardado (defeitos 1 e 2).
  if (ta && ta.value) _composer.text = ta.value;
}
function renderRecados(opts) {
  opts = opts || {};
  if (!opts.skipCapture) captureComposer();
  const content = $('#recados-content');
  if (!content) return;
  let mode = S.recMode || 'chat';
  if (mode === 'recados') mode = 'chat'; // nome antigo da conversa
  if (['chat', 'mural', 'coach', 'guardados'].indexOf(mode) < 0) mode = 'chat';
  S.recMode = mode;
  const seg = recSegHTML(mode);
  content.classList.toggle('has-composer', mode === 'chat');
  content.classList.toggle('has-footer', mode === 'mural' || mode === 'coach');
  updateRecadosBadge();
  if (mode === 'coach') { renderCoach(seg); return; }
  const notes = sortedNotes();
  // Defeito 3: só marca como lido ao ABRIR a conversa nesta sessão —
  // renderizar em segundo plano (abrir o app) não marca nada. Lacrado
  // fechado também não conta como lido.
  if (mode === 'chat' && _recadosOpened && S.screen === 'recados') {
    notes.forEach(n => {
      if (String(n.from_user_id) !== myId() && !noteView(n).sealedClosed) markNoteSeen(n.id);
    });
    updateRecadosBadge();
  }
  const prevY = (typeof window !== 'undefined' && window.scrollY) || 0;
  const docH = (typeof document !== 'undefined' && document.documentElement)
    ? document.documentElement.scrollHeight : 0;
  const nearBottom = docH && (prevY + (window.innerHeight || 0) >= docH - 260);
  const wasFocused = typeof document !== 'undefined' && document.activeElement
    && document.activeElement.id === 'chat-input';

  if (mode === 'guardados') {
    content.innerHTML = seg
      + `<button type="button" class="guardados-link back" id="back-mural">‹ Voltar ao Mural</button>`
      + guardadosHTML(notes);
    wireRecSeg();
    wireChatDelegation();
    const back = $('#back-mural');
    if (back) back.addEventListener('click', () => { S.recMode = 'mural'; renderRecados(); });
    hydrateThumbs(content);
    return;
  }
  if (mode === 'mural') {
    content.innerHTML = seg + muralHTML() + muralFooterHTML();
    wireRecSeg();
    wireChatDelegation();
    wireMural();
    hydrateThumbs(content);
    if (prevY && opts.fromPoll) window.scrollTo(0, prevY);
    return;
  }
  const byId = {};
  notes.forEach(n => { byId[String(n.id)] = n; });
  const rc = RC();
  const groups = rc ? rc.groupByDay(notes, new Date()) : [{ label: '', items: notes }];
  let chat = '';
  groups.forEach(g => {
    chat += `<div class="chat-day"><span>${esc(g.label)}</span></div>`;
    g.items.forEach((n, i) => { chat += bubbleHTML(n, g.items[i - 1] || null, byId); });
  });
  if (!notes.length) {
    chat = `<div class="chat-empty">Nenhum recadinho ainda.<br>Escreve o primeiro aqui embaixo! 💌</div>`;
  }
  content.innerHTML = seg + muteToggleHTML() + pushBannerHTML() + pinnedBarHTML(notes)
    + `<div class="chat-list" id="chat-list">${chat}</div>` + composerHTML();
  wireRecSeg();
  wireMuteToggle();
  wirePushBanner();
  wireChatDelegation();
  wireComposer();
  const unpin = $('#chat-unpin');
  if (unpin) unpin.addEventListener('click', () => { recMeta().pinned = null; persistRecMeta(); renderRecados(); });
  hydrateThumbs(content);
  // posição: abrir/enviar vai pro fim; re-render de fundo não pula a tela
  if (opts.scrollBottom || (opts.fromPoll && nearBottom)) {
    window.scrollTo(0, document.documentElement.scrollHeight);
  } else if (prevY) {
    window.scrollTo(0, prevY);
  }
  if (wasFocused) {
    const ta = $('#chat-input');
    if (ta) { ta.focus(); try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) {} }
  }
  if (opts.focusId) focusNoteRow(opts.focusId);
}
function focusNoteRow(id) {
  const row = document.querySelector('[data-row="' + id + '"]');
  if (!row) return;
  row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  row.classList.add('focus');
  setTimeout(() => row.classList.remove('focus'), 2400);
}
// abrir a conversa de verdade (aba, banner, notificação, link)
function openRecados(focusId) {
  _recadosOpened = true;
  S.recMode = 'chat';
  showScreen('recados');
  renderRecados({ scrollBottom: !focusId, focusId });
  refreshNotes();
}
function handleDeepLink() {
  const m = String((typeof location !== 'undefined' && location.hash) || '').match(/recados(?:=([^&]+))?/);
  if (!m) return false;
  openRecados(m[1] ? decodeURIComponent(m[1]) : null);
  return true;
}

/* ---- atualização sozinha: polling leve + voltar pra aba (defeito 4) ---- */
function notesSignature() {
  const ids = a => (a || []).map(x => String(x.id || (x.user_id + '|' + x.log_date))).join(',');
  const muralSig = (S.mural || []).map(p => String(p.id) + ':' + JSON.stringify(p.reactions || {}) + ':' + (p.text || '')).join(',');
  return ids(S.notes) + '#' + ids(S.reactions) + '#' + ids(S.checkins) + '#' + ids(S.summaries) + '#' + muralSig;
}
async function refreshNotes() {
  if (_recRefreshing || !Store.user) return;
  _recRefreshing = true;
  try {
    const [notes, reactions, checkins, summaries] = await Promise.all([
      Store.getNotes().catch(() => S.notes),
      Store.getReactions().catch(() => S.reactions),
      Store.getCheckins().catch(() => S.checkins),
      Store.getSummaries().catch(() => S.summaries),
      refreshMural(),
    ]);
    const before = _recSig;
    S.notes = notes || S.notes; S.reactions = reactions || S.reactions;
    S.checkins = checkins || S.checkins; S.summaries = summaries || S.summaries;
    _recSig = notesSignature();
    updateRecadosBadge();
    evaluateSealedTransitions();
    if (_recSig === before) return;
    const modalOpen = !$('#modal').classList.contains('hidden');
    if (S.screen === 'recados' && !modalOpen) renderRecados({ fromPoll: true });
    else if (S.screen === 'hoje' && !modalOpen) {
      // não atropela quem está digitando no treino
      const ae = document.activeElement;
      const typing = ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName || '');
      if (!typing) renderHoje();
    }
  } catch (e) { /* fundo: tenta no próximo ciclo */ }
  finally { _recRefreshing = false; }
}
function startNotesPolling() {
  if (_recPollT) return;
  _recSig = notesSignature();
  _recPollT = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    refreshNotes();
  }, 20000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshNotes();
  });
}

/* ---- ações do balão: reagir, responder, guardar, fixar, apagar ---- */
function openNoteActions(n) {
  const mine = String(n.from_user_id) === myId();
  const r = recMeta();
  const saved = r.saved.includes(String(n.id));
  const pinned = r.pinned === String(n.id);
  const v = noteView(n);
  openModal(`<h3>Recado ${mine ? 'seu' : 'de ' + esc(firstName(n.from_name || partnerDisplayName()))}</h3>
    <div class="act-emojis">${REACT_EMOJIS.map(e =>
      `<button type="button" class="act-emoji" data-act-react="${e}" aria-label="Reagir ${e}">${e}</button>`).join('')}</div>
    <div class="act-list">
      <button type="button" class="act-btn" data-act="reply">↩️ Responder</button>
      <button type="button" class="act-btn" data-act="save">${saved ? '📌 Remover dos guardados' : '📌 Guardar'}</button>
      <button type="button" class="act-btn" data-act="pin">${pinned ? '📍 Desfixar do topo' : '📍 Fixar no topo'}</button>
      ${v.parsed.kind === 'win' ? '<button type="button" class="act-btn" data-act="share">📤 Compartilhar conquista</button>' : ''}
      ${mine && v.parsed.kind !== 'sealed' && v.parsed.kind !== 'winline' && (v.parsed.text || '').trim()
        ? '<button type="button" class="act-btn" data-act="mural">📌 Publicar no mural</button>' : ''}
      ${mine ? '<button type="button" class="act-btn danger" data-act="del">🗑️ Apagar</button>' : ''}
      <button type="button" class="act-btn" data-act="close">Fechar</button>
    </div>`);
  $$('#modal-card [data-act-react]').forEach(b => b.addEventListener('click', async () => {
    closeModal();
    await reactTo(n, b.dataset.actReact);
  }));
  $$('#modal-card [data-act]').forEach(b => b.addEventListener('click', async () => {
    const act = b.dataset.act;
    closeModal();
    if (act === 'reply') {
      _composer.replyTo = n.id;
      renderRecados({ scrollBottom: true });
      const ta = $('#chat-input'); if (ta) ta.focus();
    } else if (act === 'save') {
      const rr = recMeta();
      if (saved) rr.saved = rr.saved.filter(id => id !== String(n.id));
      else rr.saved.push(String(n.id));
      persistRecMeta();
      toast(saved ? 'Removido dos guardados.' : 'Guardado! 📌 Fica em Guardados, no fim do Mural.');
      renderRecados();
    } else if (act === 'pin') {
      recMeta().pinned = pinned ? null : String(n.id);
      persistRecMeta();
      toast(pinned ? 'Desfixado.' : 'Fixado no topo da conversa 📍');
      renderRecados();
    } else if (act === 'share') {
      shareWin(n);
    } else if (act === 'mural') {
      const mc = MC();
      openPostitEditor(null, mc ? mc.toPostItText(v.parsed.text) : v.parsed.text);
    } else if (act === 'del') {
      if (!confirm('Apagar este recado?')) return;
      await Store.deleteNote(n.id);
      const rr = recMeta();
      rr.saved = rr.saved.filter(id => id !== String(n.id));
      if (rr.pinned === String(n.id)) rr.pinned = null;
      persistRecMeta();
      await refreshNotes();
      renderRecados();
    }
  }));
}
async function reactTo(n, emoji) {
  try {
    const added = await Store.toggleReaction(n.id, emoji);
    // reação em cartão de conquista avisa o outro na hora
    if (added && noteView(n).parsed.kind === 'win' && String(n.from_user_id) !== myId()) {
      Store.fireNotePush(emoji + ' ' + firstName(Store.user.name) + ' reagiu à sua conquista 🏆', n.id);
    }
    S.reactions = await Store.getReactions();
    _recSig = notesSignature();
    renderRecados(); // compositor preservado pelo captureComposer (defeito 2)
  } catch (e) { toast(e.message || 'Não deu pra reagir 😕'); }
}
async function shareWin(n) {
  const text = noteView(n).parsed.text || '🏆 Conquista no Casal Navy';
  try {
    if (navigator.share) { await navigator.share({ text }); return; }
    throw new Error('sem share');
  } catch (e) {
    try { await navigator.clipboard.writeText(text); toast('Conquista copiada! 📋 Cola onde quiser.'); }
    catch (e2) { toast(text); }
  }
}
// delegação única no conteúdo (sobrevive aos re-renders sem duplicar)
function wireChatDelegation() {
  const content = $('#recados-content');
  if (!content || content.dataset.chatWired) return;
  content.dataset.chatWired = '1';
  content.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset && e.target.dataset.bubble) {
      e.preventDefault();
      const n = (S.notes || []).find(x => String(x.id) === String(e.target.dataset.bubble));
      if (n) openNoteActions(n);
    }
  });
  content.addEventListener('click', async e => {
    const find = sel => e.target.closest ? e.target.closest(sel) : null;
    const byId = id => (S.notes || []).find(n => String(n.id) === String(id));
    const gotoMural = find('[data-goto-mural]');
    if (gotoMural) {
      S.recMode = 'mural'; renderRecados();
      refreshMural().then(() => { if (S.recMode === 'mural') renderRecados(); });
      return;
    }
    const muralReact = find('[data-mural-react]');
    if (muralReact) {
      const p = (S.mural || []).find(x => String(x.id) === String(muralReact.dataset.muralReact));
      if (p) reactMural(p, muralReact.dataset.emoji);
      return;
    }
    const muralMenu = find('[data-mural-menu]');
    if (muralMenu) {
      const p = (S.mural || []).find(x => String(x.id) === String(muralMenu.dataset.muralMenu));
      if (p) openPostitActions(p);
      return;
    }
    const muralPhoto = find('[data-mural-photo]');
    if (muralPhoto) {
      const p = (S.mural || []).find(x => String(x.id) === String(muralPhoto.dataset.muralPhoto));
      if (p) openMediaViewer({ id: p.id, media_path: p.media_path, media_type: 'photo' });
      return;
    }
    const jump = find('[data-jump]');
    if (jump) { S.recMode = 'chat'; _recadosOpened = true; renderRecados({ focusId: jump.dataset.jump }); return; }
    const winReact = find('[data-win-react]');
    if (winReact) { const n = byId(winReact.dataset.winReact); if (n) reactTo(n, winReact.dataset.emoji); return; }
    const winShare = find('[data-win-share]');
    if (winShare) { const n = byId(winShare.dataset.winShare); if (n) shareWin(n); return; }
    const audioBtn = find('[data-audio-play]');
    if (audioBtn) {
      const n = byId(audioBtn.dataset.audioPlay);
      if (!n) return;
      audioBtn.disabled = true; audioBtn.textContent = '⏳';
      try {
        const url = await mediaURL(n.media_path);
        const box = document.querySelector('[data-audio-box="' + n.id + '"]');
        if (box) box.innerHTML = `<audio src="${url}" controls autoplay style="width:100%"></audio>`;
      } catch (err) {
        audioBtn.disabled = false; audioBtn.textContent = '▶';
        toast('Não consegui baixar o áudio 😕');
      }
      return;
    }
    const media = find('[data-media]');
    if (media) { const n = byId(media.dataset.media); if (n) openMediaViewer(n); return; }
    const bubble = find('[data-bubble]');
    if (bubble) { const n = byId(bubble.dataset.bubble); if (n) openNoteActions(n); }
  });
}

/* ---- compositor: anexos, lacrado, áudio, envio ---- */
function wireComposer() {
  const ta = $('#chat-input');
  if (!ta) return;
  const grow = () => {
    ta.style.height = 'auto';
    ta.style.height = Math.min(120, ta.scrollHeight) + 'px';
    const ph = $('#chat-phrases');
    if (ph) ph.classList.toggle('hidden', !!ta.value.trim());
  };
  ta.addEventListener('input', () => { _composer.text = ta.value; grow(); });
  grow();
  // frases prontas: SÓ os botões com data-idea (defeito 1 era o seletor
  // genérico .chip pegando também Foto/Vídeo e gravando "undefined")
  $$('#chat-phrases [data-idea]').forEach(c => c.addEventListener('click', () => {
    _composer.text = c.dataset.idea;
    ta.value = c.dataset.idea;
    grow(); ta.focus();
  }));
  $$('#chat-composer [data-quick]').forEach(c => c.addEventListener('click', () => sendQuick(c.dataset.quick, c)));
  const plus = $('#composer-plus');
  if (plus) plus.addEventListener('click', openAttachMenu);
  const send = $('#composer-send');
  if (send) send.addEventListener('click', sendComposer);
  const rx = $('#composer-reply-x');
  if (rx) rx.addEventListener('click', () => { _composer.replyTo = null; renderRecados(); });
  const sx = $('#composer-sealed-x');
  if (sx) sx.addEventListener('click', () => { _composer.sealed = null; renderRecados(); });
  const mx = $('#composer-media-x');
  if (mx) mx.addEventListener('click', () => { _composer.media = null; renderRecados(); });
}
function pickMediaFile(accept, type) {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = accept;
  input.addEventListener('change', async () => {
    const f = input.files && input.files[0];
    if (!f) return;
    if (f.size > 25 * 1024 * 1024) { toast('Arquivo muito grande (máx 25MB) 😕'); return; }
    const thumb = type === 'photo' ? await makeThumb(f) : null;
    _composer.media = { blob: f, type, thumb };
    renderRecados(); // texto do compositor preservado (defeito 1)
    toast(type === 'photo' ? '📷 Foto pronta pra enviar' : '🎥 Vídeo pronto pra enviar');
  });
  input.click();
}
function openAttachMenu() {
  openModal(`<h3>Adicionar ao recado</h3><div class="act-list">
    <button type="button" class="act-btn" data-attach="photo">📷 Foto</button>
    <button type="button" class="act-btn" data-attach="video">🎥 Vídeo</button>
    <button type="button" class="act-btn" data-attach="videonote">⏺️ Vídeo-note (gravar agora)</button>
    <button type="button" class="act-btn" data-attach="audio">🎙️ Áudio (até 30s)</button>
    <button type="button" class="act-btn" data-attach="sealed">🔒 Recado lacrado (abre no momento certo)</button>
    <button type="button" class="act-btn" data-attach="close">Cancelar</button>
  </div>`);
  $$('#modal-card [data-attach]').forEach(b => b.addEventListener('click', () => {
    const a = b.dataset.attach;
    closeModal();
    if (a === 'photo') pickMediaFile('image/*', 'photo');
    else if (a === 'video') pickMediaFile('video/*', 'video');
    else if (a === 'videonote') openVideoNoteRecorder();
    else if (a === 'audio') openAudioRecorder();
    else if (a === 'sealed') openSealedPicker();
  }));
}
function openSealedPicker() {
  const name = partnerDisplayName();
  const td = myTestDate();
  const opt = (trig, title, sub) => `<button type="button" class="act-btn sealed-opt" data-trig="${trig}">
    <b>${title}</b><span>${sub}</span></button>`;
  openModal(`<h3>🔒 Recado lacrado</h3>
    <div class="sub">Escreve agora, ${esc(name)} só lê no momento que você escolher. Se o momento não acontecer, abre à noite 🌙</div>
    <div class="act-list">
      ${opt('checkin', '💪 No check-in', (RC() && RC().partnerTraining(S.checkins || [], myId(), new Date()).training)
        ? esc(name) + ' já está na academia — esse abriria só à noite 🌙'
        : 'quando ' + esc(name) + ' chegar na academia')}
      ${opt('lastset', '🔥 Na última série', 'quando ' + esc(name) + ' estiver terminando o treino')}
      ${opt('conclude', '🏁 Ao concluir o treino', 'quando ' + esc(name) + ' fechar o treino do dia')}
      ${opt('prova', '⚓ Na manhã da prova', td ? 'prova em ' + esc(td.split('-').reverse().join('/')) : 'na manhã da prova do ciclo Navy')}
      ${opt('datetime', '⏰ Num horário marcado', 'você escolhe data e hora')}
    </div>
    <div id="sealed-when" class="hidden">
      <label class="lbl">Abre em</label>
      <input type="datetime-local" id="sealed-at">
      <button type="button" class="btn primary" id="sealed-confirm">Lacrar pra esse horário 🔒</button>
    </div>
    <button type="button" class="btn" id="sealed-cancel">Cancelar</button>`);
  $('#sealed-cancel').addEventListener('click', closeModal);
  $$('#modal-card [data-trig]').forEach(b => b.addEventListener('click', () => {
    const trig = b.dataset.trig;
    if (trig === 'datetime') {
      $('#sealed-when').classList.remove('hidden');
      const inp = $('#sealed-at');
      const d = new Date(Date.now() + 3600000);
      const p = x => String(x).padStart(2, '0');
      inp.value = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
        + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
      inp.focus();
      return;
    }
    _composer.sealed = { trig };
    closeModal();
    renderRecados();
    const ta = $('#chat-input'); if (ta) ta.focus();
    toast('🔒 Lacrado! Agora escreve o recado e envia.');
  }));
  $('#sealed-confirm').addEventListener('click', () => {
    const v = $('#sealed-at').value;
    if (!v) { toast('Escolhe a data e a hora ⏰'); return; }
    const at = new Date(v);
    if (isNaN(at) || at.getTime() <= Date.now()) { toast('Escolhe um horário no futuro ⏰'); return; }
    _composer.sealed = { trig: 'datetime', at: at.toISOString() };
    closeModal();
    renderRecados();
    const ta = $('#chat-input'); if (ta) ta.focus();
    toast('🔒 Lacrado! Agora escreve o recado e envia.');
  });
}
function openVideoNoteRecorder() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    toast('Este aparelho não suporta gravação 😕'); return;
  }
  openModal(`<h3>⏺️ Vídeo-note</h3>
    <video id="vn-view" autoplay muted playsinline class="note-media"></video>
    <div class="note-rec-bar"><span class="sub" id="vn-timer">0s / 30s</span></div>
    <button type="button" class="btn primary" id="vn-stop">⏹️ Parar e usar</button>
    <button type="button" class="btn" id="vn-cancel">Cancelar</button>`);
  let stream = null, recorder = null, chunks = [], timer = null, cancelled = false;
  const cleanup = () => {
    if (timer) clearInterval(timer);
    if (stream) stream.getTracks().forEach(t => t.stop());
  };
  $('#vn-cancel').addEventListener('click', () => {
    cancelled = true;
    if (recorder && recorder.state !== 'inactive') { try { recorder.stop(); } catch (e) {} }
    cleanup(); closeModal();
  });
  $('#vn-stop').addEventListener('click', () => {
    if (recorder && recorder.state !== 'inactive') { try { recorder.stop(); } catch (e) {} }
  });
  navigator.mediaDevices.getUserMedia({ video: true, audio: true }).then(s => {
    stream = s;
    const view = $('#vn-view');
    if (!view) { cleanup(); return; }
    view.srcObject = s;
    const vmime = getVideoMime();
    recorder = vmime ? new MediaRecorder(s, { mimeType: vmime }) : new MediaRecorder(s);
    recorder.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      cleanup();
      if (cancelled) return;
      const blob = new Blob(chunks, { type: (vmime || '').split(';')[0] || 'video/mp4' });
      closeModal();
      if (!blob.size) { toast('Gravação vazia, tenta de novo 😕'); return; }
      _composer.media = { blob, type: 'video', thumb: null };
      renderRecados();
      toast('⏺️ Vídeo-note pronto pra enviar');
    };
    recorder.start();
    let sec = 0;
    timer = setInterval(() => {
      sec++;
      const el = $('#vn-timer'); if (el) el.textContent = sec + 's / 30s';
      if (sec >= 30 && recorder.state !== 'inactive') { try { recorder.stop(); } catch (e) {} }
    }, 1000);
  }).catch(() => { closeModal(); toast('Não consegui acessar a câmera 😕'); });
}
function openAudioRecorder() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    pickMediaFile('audio/*', 'audio'); return;
  }
  openModal(`<h3>🎙️ Áudio pra ${esc(partnerDisplayName())}</h3>
    <div class="sub" id="au-status">Toque em gravar — até 30 segundos.</div>
    <div class="au-timer" id="au-timer">0s / 30s</div>
    <div id="au-preview"></div>
    <button type="button" class="btn primary" id="au-rec">⏺️ Gravar</button>
    <button type="button" class="btn hidden" id="au-use">Usar este áudio ✓</button>
    <button type="button" class="btn" id="au-cancel">Cancelar</button>`);
  let stream = null, recorder = null, chunks = [], timer = null, blob = null, mime = '';
  const cleanup = () => {
    if (timer) clearInterval(timer);
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null;
  };
  $('#au-cancel').addEventListener('click', () => {
    if (recorder && recorder.state !== 'inactive') { try { recorder.stop(); } catch (e) {} }
    cleanup(); closeModal();
  });
  $('#au-use').addEventListener('click', () => {
    if (!blob) return;
    _composer.media = { blob, type: 'audio', thumb: null };
    closeModal();
    renderRecados();
    toast('🎙️ Áudio pronto pra enviar');
  });
  $('#au-rec').addEventListener('click', async () => {
    const btn = $('#au-rec');
    if (recorder && recorder.state === 'recording') {
      try { recorder.stop(); } catch (e) {}
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      closeModal();
      toast('Sem acesso ao microfone — escolhe um arquivo de áudio 🎙️');
      pickMediaFile('audio/*', 'audio');
      return;
    }
    chunks = []; blob = null;
    mime = pickAudioMime();
    recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    recorder.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      cleanup();
      blob = new Blob(chunks, { type: (mime || '').split(';')[0] || 'audio/mp4' });
      const st = $('#au-status'), pv = $('#au-preview'), use = $('#au-use'), rec = $('#au-rec');
      if (!blob.size) { if (st) st.textContent = 'Gravação vazia — tenta de novo 😕'; return; }
      if (st) st.textContent = 'Ouve aí — se gostou, usa no recado 💌';
      if (pv) pv.innerHTML = `<audio src="${URL.createObjectURL(blob)}" controls style="width:100%"></audio>`;
      if (use) use.classList.remove('hidden');
      if (rec) rec.textContent = '⏺️ Gravar de novo';
    };
    recorder.start();
    btn.textContent = '⏹️ Parar';
    const st = $('#au-status'); if (st) st.textContent = 'Gravando… fala com carinho 💌';
    let sec = 0;
    const tm = $('#au-timer'); if (tm) tm.textContent = '0s / 30s';
    timer = setInterval(() => {
      sec++;
      const el = $('#au-timer'); if (el) el.textContent = sec + 's / 30s';
      if (sec >= 30 && recorder.state !== 'inactive') { try { recorder.stop(); } catch (e) {} }
    }, 1000);
  });
}
async function sendComposer() {
  if (_sendingNote) return;
  captureComposer();
  const text = _composer.text.trim();
  const media = _composer.media;
  const sealed = _composer.sealed;
  const rc = RC();
  if (!text && !media) { toast('Escreve algo ou anexa uma foto, vídeo ou áudio 💌'); return; }
  if (sealed && !text) { toast('Escreve o recado lacrado primeiro 🔒'); return; }
  const btn = $('#composer-send');
  _sendingNote = true;
  try {
    if (btn) { btn.disabled = true; btn.textContent = '…'; }
    let uploaded = null;
    if (media) uploaded = await Store.uploadRecadoMedia(media.blob, media.type, media.thumb);
    let message, pushMessage = null;
    if (sealed && rc) {
      message = rc.encodeSealed(text, sealed.trig, {
        at: sealed.at, testDate: sealed.trig === 'prova' ? myTestDate() : null, now: new Date(),
      });
      pushMessage = '🔒 Você recebeu um recado lacrado de ' + firstName(Store.user.name)
        + ' — ele abre no momento certo 💌';
    } else {
      message = text || (rc ? rc.mediaPlaceholder(media.type) : '💌 Recado');
    }
    const row = await Store.saveNote(partnerToName(), message, _composer.replyTo, uploaded, { pushMessage });
    _composer.text = ''; _composer.replyTo = null; _composer.media = null; _composer.sealed = null;
    S.notes = await Store.getNotes();
    if (row && !(S.notes || []).some(n => String(n.id) === String(row.id))) S.notes = [row].concat(S.notes || []);
    _recSig = notesSignature();
    evaluateSealedTransitions();
    renderRecados({ scrollBottom: true, skipCapture: true });
    toast(sealed ? 'Recado lacrado enviado! 🔒💌' : 'Recadinho enviado! 💌');
  } catch (e) {
    toast(e.message || 'Não deu pra enviar 😕');
    renderRecados(); // rascunho continua no compositor
  } finally {
    _sendingNote = false;
    const b = $('#composer-send');
    if (b) { b.disabled = false; b.textContent = '➤'; }
  }
}
async function sendQuick(text, btn) {
  if (_sendingNote) return;
  _sendingNote = true;
  if (btn) btn.disabled = true;
  try {
    const row = await Store.saveNote(partnerToName(), text, null, null);
    S.notes = await Store.getNotes();
    if (row && !(S.notes || []).some(n => String(n.id) === String(row.id))) S.notes = [row].concat(S.notes || []);
    _recSig = notesSignature();
    renderRecados({ scrollBottom: true });
    toast('Incentivo enviado! 💪💌');
  } catch (e) { toast(e.message || 'Não deu pra enviar 😕'); }
  finally { _sendingNote = false; if (btn) btn.disabled = false; }
}

/* ---- cartão de conquista: dado real registrado, sem inventar número.
   Chamado ao concluir treino (app.js) e ao salvar PRT/sessão Navy
   (navytest.js). Dedupe pela chave do evento. ---- */
async function postWinCard(data) {
  try {
    const rc = RC();
    if (!rc || !Store.user || !data || !data.key) return;
    const inChat = (S.notes || []).some(n => {
      const p = parseNoteSafe(n);
      return (p.kind === 'win' || p.kind === 'winline') && p.meta && p.meta.key === data.key
        && String(n.from_user_id) === myId();
    });
    if (inChat) return;
    const to = partnerToName();
    if (!to || to === 'seu amor') return;
    // conquista nova vai pro MURAL; o Chat mostra só a linha discreta.
    // Se o Mural não responder (aguardando ativação), cai pro cartão de
    // conquista no Chat — a conquista nunca se perde nem se finge salva.
    let muralOk = false;
    try {
      await refreshMural();
      const already = (S.mural || []).some(p => p.win_key === data.key
        && String(p.author_id) === myId());
      if (!already) {
        const mc = MC();
        const text = mc ? mc.toPostItText(rc.winHuman(data)) : rc.winHuman(data).slice(0, 120);
        await Store.createMuralPost({ text, kind: 'win', winKey: data.key });
        await refreshMural();
      }
      muralOk = true;
    } catch (e) { muralOk = false; }
    const row = await Store.saveNote(to,
      muralOk ? rc.encodeWinLine(data) : rc.encodeWin(data), null, null);
    S.notes = await Store.getNotes();
    if (row && !(S.notes || []).some(n => String(n.id) === String(row.id))) S.notes = [row].concat(S.notes || []);
    _recSig = notesSignature();
    if (S.screen === 'recados') renderRecados({ fromPoll: true });
    if (S.screen === 'hoje') renderHoje();
  } catch (e) { /* conquista é bônus: nunca quebra o treino */ }
}

/* ---- banner do último recado no Hoje + controle de lido ---- */
const SEEN_KEY = 'cn_notes_seen';
function seenNotes() {
  try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); }
  catch (e) { return new Set(); }
}
function markNoteSeen(id) {
  try {
    const s = seenNotes(); s.add(String(id));
    localStorage.setItem(SEEN_KEY, JSON.stringify([...s].slice(-200)));
  } catch (e) {}
}
function firstUnseenNote() {
  const seen = seenNotes();
  return sortedNotes().reverse().find(n => String(n.from_user_id) !== myId() && !seen.has(String(n.id)));
}
function noteBanner() {
  if (recMeta().muted) return ''; // silenciado: sem banner pra você
  const rec = firstUnseenNote();
  if (!rec) return '';
  const v = noteView(rec);
  const rc = RC();
  const body = v.sealedClosed
    ? `<div class="note-msg">🔒 Recado lacrado — ${esc(rc ? rc.triggerLabel(v.parsed.meta, 'você') : 'abre no momento certo')}</div>`
    : `<div class="note-msg">${esc(v.parsed.text || (rc ? rc.mediaPlaceholder(rec.media_type) : '💌'))}</div>`;
  return `<div class="card note-banner" id="note-banner">
    <button class="note-x" id="note-dismiss" title="Fechar">✕</button>
    <div class="note-head"><b>💌 Recado de ${esc(firstName(rec.from_name || partnerDisplayName()))}</b><span>${esc(fmtDT(rec.created_at))}</span></div>
    ${body}
    <button class="btn small" id="note-goto">Ver na conversa 💕</button>
  </div>`;
}
function wireNoteBanner() {
  const g = $('#note-goto');
  if (g) g.addEventListener('click', () => {
    const rec = firstUnseenNote();
    openRecados(rec ? rec.id : null);
  });
  const x = $('#note-dismiss');
  if (x) x.addEventListener('click', () => {
    const rec = firstUnseenNote();
    if (rec) markNoteSeen(rec.id);
    renderHoje();
  });
}

/* ---------- check-in na academia ---------- */
function isTodayISO(iso) {
  if (!iso) return false;
  const d = new Date(iso), t = new Date();
  return d.getFullYear() === t.getFullYear() && d.getMonth() === t.getMonth() && d.getDate() === t.getDate();
}
function hhmm(iso) {
  const d = new Date(iso);
  return pad(d.getHours()) + ':' + pad(d.getMinutes());
}
// Cartão de check-in/check-out no topo do Hoje: mostra quem já chegou e quem já
// saiu (eu + o outro) e o botão pra marcar presença. Check-in e check-out avisam
// o outro no celular na hora 📲.
function checkinCard() {
  if (!Store.user || S.todayDate !== todayISO()) return '';
  const mine = String(Store.user.id);
  const myName = String(Store.user.name || 'Você');
  const today = (S.checkins || []).filter(c => isTodayISO(c.created_at));
  const isIn = c => (c.type || 'in') === 'in';
  const myIn = today.find(c => String(c.user_id) === mine && isIn(c));
  const myOut = today.find(c => String(c.user_id) === mine && c.type === 'out');
  const otherIn = today.find(c => String(c.user_id) !== mine && isIn(c));
  const otherId = otherIn ? otherIn.user_id
    : (today.find(c => String(c.user_id) !== mine) || {}).user_id;
  const otherOut = otherId
    ? today.find(c => String(c.user_id) === String(otherId) && c.type === 'out') : null;
  const otherName = otherIn ? String(otherIn.user_name || 'Seu amor') : (partnerDefault() || 'Seu amor');
  const row = (name, ckIn, ckOut) => `<div class="checkin-row"><b>${esc(name)}</b><span>${
    ckIn ? '✅ ' + esc(hhmm(ckIn.created_at)) + (ckOut ? ' → 🏁 ' + esc(hhmm(ckOut.created_at)) : '')
         : '⏳ ainda não chegou'}</span></div>`;
  let action = '';
  if (!myIn) action = `<button class="btn primary" id="btn-checkin" style="margin-top:8px">Fazer check-in 💪</button>`;
  else if (!myOut) action = `<button class="btn primary" id="btn-checkout" style="margin-top:8px">Fazer check-out 🏁</button>`;
  else action = `<div class="sub" style="margin-top:6px">✅ Treino de hoje registrado de ponta a ponta! 💪🔥</div>`;
  return `<div class="card checkin-card">
    <div class="checkin-head"><b>🏋️ Check-in na academia</b></div>
    ${row(myName, myIn, myOut)}
    ${row(otherName, otherIn, otherOut)}
    ${action}
  </div>`;
}
function wireCheckinCard() {
  const bi = $('#btn-checkin');
  if (bi) bi.addEventListener('click', async () => {
    bi.disabled = true; bi.textContent = 'Fazendo check-in… 💪';
    try {
      await Store.doCheckin();
      S.checkins = await Store.getCheckins();
      refreshNotes(); // lacrado "no check-in" abre agora, se houver
      renderHoje();
      toast('Check-in feito! 💪 O outro foi avisado no celular 📲');
    } catch (e) {
      bi.disabled = false; bi.textContent = 'Fazer check-in 💪';
      toast(e.message || 'Não deu pra fazer check-in 😕');
    }
  });
  const bo = $('#btn-checkout');
  if (bo) bo.addEventListener('click', async () => {
    bo.disabled = true; bo.textContent = 'Fazendo check-out… 🏁';
    try {
      await Store.doCheckout();
      S.checkins = await Store.getCheckins();
      refreshNotes(); // lacrado "na última série" abre agora, se houver
      renderHoje();
      toast('Check-out feito! 🏁 Bom descanso 😌');
    } catch (e) {
      bo.disabled = false; bo.textContent = 'Fazer check-out 🏁';
      toast(e.message || 'Não deu pra fazer check-out 😕');
    }
  });
}

/* ---------- semana de regeneração (deload a cada 8 semanas) ---------- */
// Conta 8 semanas desde o início do ciclo; quando vence, mostra um aviso
// no topo do treino sugerindo uma semana leve (~-25% de carga).
function deloadInfo() {
  const meta = S.meta || {};
  if (!meta.deload_start) {
    meta.deload_start = todayISO();
    try { Store.saveMeta(meta); } catch (e) {}
  }
  const d0 = new Date(meta.deload_start + 'T12:00:00').getTime();
  const days = Math.floor((Date.now() - d0) / 864e5);
  let snoozed = false;
  if (meta.deload_snooze) {
    const ds = new Date(meta.deload_snooze + 'T12:00:00').getTime();
    snoozed = Math.floor((Date.now() - ds) / 864e5) < 7;
  }
  return { due: days >= 56 && !snoozed, weeks: Math.floor(days / 7) };
}
function deloadBanner() {
  const info = deloadInfo();
  if (!info.due) return '';
  return `<div class="card" style="border-color:var(--gold)">
    <div class="day-head"><h3>💆 Semana de regeneração</h3><span class="badge gold">ciclo de 8 semanas</span></div>
    <div class="sub">Já faz <b>${info.weeks} semanas</b> de treino pesado. Que tal uma semana mais leve?
    Diminui as cargas em <b>~25%</b>, capricha na técnica e deixa o corpo se recuperar. 💙</div>
    <div class="row2">
      <button class="btn primary" id="btn-deload-done">✓ Fiz a semana leve</button>
      <button class="btn" id="btn-deload-later">Lembrar depois</button>
    </div></div>`;
}
function wireDeloadBanner() {
  const done = $('#btn-deload-done'), later = $('#btn-deload-later');
  if (done) done.addEventListener('click', async () => {
    S.meta.deload_start = todayISO(); delete S.meta.deload_snooze;
    try { await Store.saveMeta(S.meta); } catch (e) {}
    renderHoje(); toast('Ciclo reiniciado — te aviso de novo em 8 semanas 💆');
  });
  if (later) later.addEventListener('click', async () => {
    S.meta.deload_snooze = todayISO();
    try { await Store.saveMeta(S.meta); } catch (e) {}
    renderHoje(); toast('Combinado, te lembro em 1 semana ⏰');
  });
}

function renderConta() {
  const cloud = Store.mode === 'cloud';
  const cfg = Store.cfg;
  let h = `<div class="card"><h3>${esc(Store.user.name)}</h3>
    <div class="sub">${esc(Store.user.email)}</div>
    <span class="badge ${cloud?'':'dim'}">${cloud ? '☁️ conta na nuvem' : '📱 conta local'}</span></div>`;

  h += `<div class="card"><h3>💞 Pareamento</h3><div class="sub" id="c-pairinfo">Verificando... ⏳</div></div>`;

  h += `<div class="card"><h3>🔄 Sincronizar</h3>
    <div class="sub">Baixa seus dados da nuvem de novo (treinos, recados, check-ins).</div>
    <button class="btn primary" id="c-syncnow">Sincronizar agora 🔄</button></div>`;

  h += `<div class="card"><h3>👥 Convidar amigo</h3>
    <div class="sub">Ele recebe um link no e-mail e entra direto — com conta própria, plano próprio e <b>sem acesso aos seus dados</b> nem aos da Eliza.</div>
    <label class="lbl">E-mail do amigo</label>
    <input id="c-invemail" type="email" inputmode="email" placeholder="amigo@email.com">
    <button class="btn primary" id="c-invite">Enviar convite ✉️</button></div>`;

  h += `<div class="card"><h3>Banco de dados (nuvem)</h3>
    <div class="sub">☁️ Nuvem já configurada — é só criar sua conta que tudo sincroniza entre o Android e o iPhone (e a conta da Eliza).</div>
    <label class="lbl">Supabase URL</label><input id="c-url" placeholder="https://xyz.supabase.co" value="${esc(cfg.url||'')}">
    <label class="lbl">Supabase anon key</label><input id="c-key" placeholder="cole a anon key" value="${esc(cfg.key||'')}">
    <button class="btn primary" id="c-save">Salvar conexão</button>
    <button class="btn" id="c-clear">Voltar ao padrão</button>
    <div class="sub">Só mexa aqui se um dia quiser trocar de projeto no Supabase.</div></div>`;

  h += `<div class="card"><h3>Backup</h3>
    <button class="btn" id="c-expjson">⬇ Exportar backup (JSON)</button>
    <button class="btn" id="c-expcsv">⬇ Exportar planilha (CSV)</button>
    <label class="lbl">Restaurar backup (JSON)</label><input type="file" id="c-imp" accept=".json">
    </div>`;

  h += `<div class="card"><h3>👥 Perfis neste aparelho</h3>
    <div class="sub">Troque entre o seu treino e o da Eliza sem precisar sair e entrar toda vez.</div>`;
  Store._savedSessions().forEach(p => {
    h += `<div class="kv"><span><b>${esc(p.name)}</b><br><small style="color:var(--muted)">${esc(p.email || '')}</small></span>
      <span style="display:flex;gap:6px;align-items:center">${p.userId === Store.user.id
        ? '<span class="badge">atual</span>'
        : `<button class="btn small" data-useprof="${p.userId}">usar</button>`}
      <button class="btn small danger" data-delprof="${p.userId}" title="Remover perfil">×</button></span></div>`;
  });
  h += `<button class="btn" id="c-addprof">＋ Adicionar perfil</button></div>`;

  h += `<div class="card"><h3>🎵 Spotify</h3>
    <div class="sub">Um botão na tela de treino abre sua playlist de academia com 1 toque. (O navegador não permite tocar música sozinho ao abrir o app.)</div>
    <label class="lbl">Link da playlist</label><input id="c-spotify" placeholder="https://open.spotify.com/playlist/..." value="${esc((S.meta&&S.meta.spotify_playlist)||DEFAULT_SPOTIFY)}">
    <button class="btn primary" id="c-spsave">Salvar playlist</button></div>`;

  if (isiPhone()) h += `<div class="card"><h3>⏱ Timer nativo do iPhone</h3>
    <div class="sub">Faz o descanso usar o <b>timer de verdade do iPhone</b>: contagem na tela de bloqueio, sem atraso e toca mesmo no silencioso. Configure <b>uma vez só</b>:</div>
    <div class="sub" style="text-align:left">1️⃣ Abra o app <b>Atalhos</b> → toque em <b>+</b><br>
    2️⃣ Adicione a ação <b>“Iniciar Timer”</b> (do app Relógio)<br>
    3️⃣ Toque na <b>duração</b> → escolha <b>Entrada do Atalho</b><br>
    4️⃣ Toque no nome no topo e chame de <b>DescansoCasalNavy</b> → OK</div>
    <div class="sub">Depois é só tocar no botão <b>⏱ Timer</b> da barra do descanso. ✅</div></div>`;

  h += `<button class="btn danger" id="c-logout">Sair da conta</button>`;
  h += `<div class="sub" style="text-align:center;margin-top:10px" id="app-ver">versão do app: ${APP_VERSION} — <span style="text-decoration:underline">toque para verificar atualização</span></div>`;
  h += `<div style="text-align:center;margin-top:8px"><button class="btn" id="force-upd" style="font-size:13px;padding:8px 16px">Forçar atualização 🔄</button></div>`;
  $('#conta-content').innerHTML = h;
  const av = $('#app-ver');
  if (av) av.addEventListener('click', async () => {
    toast('Verificando atualização… ⏳');
    try {
      const reg = (S.swReg) || await navigator.serviceWorker.getRegistration();
      if (reg) await reg.update();
    } catch (e) { toast('Não foi possível verificar agora.'); }
  });
  const fu = $('#force-upd');
  if (fu) fu.addEventListener('click', async () => {
    // força bruta sem perder nada: remove o service worker e os caches do app,
    // recarrega tudo fresquinho da internet. Treinos, cargas e login ficam salvos.
    toast('Forçando atualização… 🔄');
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.unregister()));
      const ks = await caches.keys();
      await Promise.all(ks.filter(k => k.indexOf('casal-navy') === 0).map(k => caches.delete(k)));
    } catch (e) {}
    setTimeout(() => location.reload(), 600);
  });

  $('#c-addprof').addEventListener('click', startAddProfile);
  $$('#conta-content [data-useprof]').forEach(b => b.addEventListener('click', async () => {
    toast('Trocando de perfil... ⏳');
    try { await Store.switchProfile(b.dataset.useprof); await enterApp(); }
    catch (e) { toast('Erro: ' + e.message); }
  }));
  $$('#conta-content [data-delprof]').forEach(b => b.addEventListener('click', async () => {
    const p = Store._savedSessions().find(x => x.userId === b.dataset.delprof);
    if (!confirm(`Remover o perfil "${p ? p.name : ''}" deste aparelho?`)) return;
    const wasCurrent = b.dataset.delprof === Store.user.id;
    Store.removeProfile(b.dataset.delprof);
    if (wasCurrent) {
      const rest = Store._savedSessions();
      if (rest.length) { try { await Store.switchProfile(rest[0].userId); } catch (e) {} await enterApp(); }
      else { await Store.signOut(); location.reload(); }
    } else { renderConta(); }
    toast('Perfil removido.');
  }));

  $('#c-spsave').addEventListener('click', async () => {
    S.meta.spotify_playlist = $('#c-spotify').value.trim();
    try { await Store.saveMeta(S.meta); savedToast('Playlist salva! 🎵'); }
    catch(e){ toast('Erro: ' + e.message); }
  });

  $('#c-save').addEventListener('click', () => {
    const url = $('#c-url').value.trim(), key = $('#c-key').value.trim();
    if (!url || !key) { toast('Cole a URL e a anon key.'); return; }
    Store.saveSbConfig(url, key);
    toast('Nuvem conectada! Saia e entre de novo para usar a conta na nuvem. ☁️');
    renderConta();
  });
  const cc = $('#c-clear'); if (cc) cc.addEventListener('click', () => {
    localStorage.removeItem('casalnavy.sbconfig'); Store.cfg = {...DEFAULT_SB}; SB.configure(Store.cfg.url, Store.cfg.key); renderConta(); toast('Conexão padrão restaurada. ☁️');
  });
  const inv = $('#c-invite');
  if (inv) inv.addEventListener('click', async () => {
    const em = $('#c-invemail').value;
    toast('Enviando convite... ⏳');
    try {
      await Store.inviteFriend(em);
      $('#c-invemail').value = '';
      savedToast('Convite enviado! ✉️ Ele entra pelo link no e-mail.');
    } catch (e) { toast('Erro: ' + e.message); }
  });
  Store.getPair().then(p => {
    const el = document.getElementById('c-pairinfo');
    if (!el) return;
    el.innerHTML = p
      ? `Emparelhado com <b>${esc(p.partner_name || 'parceiro(a)')}</b> 💞<div class="sub" style="margin:4px 0 0">Vocês veem o Duelo e os check-ins um do outro. Amigos sem pareamento não veem nada de vocês.</div>`
      : `Sem pareamento — só você vê seus dados. 💪`;
  });
  const csync = $('#c-syncnow');
  if (csync) csync.addEventListener('click', async () => {
    toast('Sincronizando... ⏳');
    try {
      S.plan = await Store.getPlan();
      S.logs = await Store.getLogs();
      S.meta = await Store.getMeta();
      S.notes = await Store.getNotes();
      S.checkins = await Store.getCheckins();
      S.reactions = await Store.getReactions();
      S.summaries = await Store.getSummaries();
      renderHoje(); renderHistorico(); renderPlano(); renderConta(); renderCalendario(); renderRecados(); renderDesafios(); renderAlbum();
      savedToast('Sincronizado! ☁️✓');
    } catch (e) { toast('Erro: ' + (e.message || e)); }
  });
  $('#c-expjson').addEventListener('click', async () => {
    const data = { app: 'casal-navy', user: Store.user.name, exported_at: new Date().toISOString(),
      plan: await Store.getPlan(), logs: await Store.getLogs(), meta: await Store.getMeta() };
    download('casal-navy-backup.json', JSON.stringify(data), 'application/json');
  });
  $('#c-expcsv').addEventListener('click', async () => {
    const logs = await Store.getLogs();
    const rows = [['Data','Dia da Semana','Grupamento','Exercicio','Variante','Series','Repeticoes','Tecnica','Carga (lbs)','Series feitas','Observacoes']];
    logs.forEach(l => l.entries.forEach(e => rows.push([
      fmtBR(l.log_date), weekdayBR(l.log_date), l.day_label, e.name, e.variant||'A',
      e.sets||'', e.reps||'', e.technique||'', e.weight||'', e.doneSets||'', (e.notes||'').replace(/\n/g,' ')])));
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g,'""')}"`).join(';')).join('\n');
    download('casal-navy-historico.csv', '﻿' + csv, 'text/csv');
  });
  $('#c-imp').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data.plan || !data.logs) throw new Error('Arquivo inválido.');
      if (!confirm('Substituir plano e histórico atuais pelos do backup?')) return;
      await Store.savePlan({ name: data.plan.name, days: data.plan.days });
      for (const l of data.logs) await Store.saveLog({ log_date: l.log_date, day_label: l.day_label, entries: l.entries, notes: l.notes||'' });
      if (data.meta) await Store.saveMeta(data.meta);
      S.plan = await Store.getPlan(); S.logs = await Store.getLogs(); S.meta = await Store.getMeta();
      renderHoje(); renderHistorico(); renderPlano(); savedToast('Backup restaurado! ✓');
    } catch(err){ toast('Erro: ' + err.message); }
  });
  $('#c-logout').addEventListener('click', async () => {
    if (!confirm('Sair deste perfil? (os outros perfis continuam salvos no aparelho)')) return;
    await Store.signOut(); location.reload();
  });
}

function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- auth events ---------- */
$$('#screen-auth .tab').forEach(t => t.addEventListener('click', () => {
  $$('#screen-auth .tab').forEach(x => x.classList.remove('active')); t.classList.add('active');
  $('#auth-login').classList.toggle('hidden', t.dataset.authtab !== 'login');
  $('#auth-signup').classList.toggle('hidden', t.dataset.authtab !== 'signup');
  $('#auth-err').textContent = '';
}));
async function authGo(fn) {
  $('#auth-err').textContent = '';
  // NB: navigator.onLine MENTE no Android (diz online sem internet de verdade),
  // então falha de rede também é detectada pela mensagem do erro.
  const netErr = (m) => /failed to fetch|networkerror|network request failed|load failed|timed out|timeout|abort/i.test(m || '');
  const emailOf = () => {
    const loginVisible = !$('#auth-login').classList.contains('hidden');
    return (((loginVisible ? $('#login-email').value : $('#su-email').value) || '').trim().toLowerCase());
  };
  // sem internet: se já existe sessão salva desse e-mail neste aparelho, entra com ela (offline)
  const enterOffline = async () => {
    const em = emailOf();
    const saved = (Store._savedSessions ? Store._savedSessions() : []).find(x => (x.email || '').toLowerCase() === em && x.userId);
    if (!saved) return false;
    try { await Store.switchProfile(saved.userId); S.addingProfile = false; $('#auth-cancel').classList.add('hidden'); await enterApp(); return true; }
    catch (e) { return false; }
  };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (await enterOffline()) return;
    $('#auth-err').textContent = 'Sem internet 📶 — conecte-se para entrar na primeira vez.';
    return;
  }
  try { await fn(); S.addingProfile = false; $('#auth-cancel').classList.add('hidden'); await enterApp(); }
  catch(e){
    const msg = (e && e.message) || '';
    if (netErr(msg)) {
      if (await enterOffline()) return;
      $('#auth-err').textContent = 'Sem internet 📶 — conecte-se para entrar.';
      return;
    }
    $('#auth-err').textContent = msg || 'Erro. Tente de novo.';
  }
}
$('#auth-cancel').addEventListener('click', () => {
  S.addingProfile = false; $('#auth-cancel').classList.add('hidden'); enterApp();
});
$('#btn-login').addEventListener('click', () => authGo(() => Store.signIn($('#login-email').value, $('#login-pass').value)));
$('#btn-signup').addEventListener('click', () => authGo(() => Store.signUp($('#su-name').value, $('#su-email').value, $('#su-pass').value)));

/* ---------- nav ---------- */
/* v62: ao entrar no Histórico/Calendário, busca os registros de novo em
   segundo plano e redesenha — a lista em memória pode estar velha (app aberto
   antes de o treino do dia existir, registro vindo de outro aparelho etc.). */
async function refreshLogsSoft() {
  try { const rows = await Store.getLogs(); if (rows) { S.logs = rows; refreshActive(); } } catch (e) {}
}
$$('#tabbar button').forEach(b => b.addEventListener('click', () => {
  const s = b.dataset.screen;
  if (s === 'recados') { openRecados(); return; } // abre a conversa + atualiza na hora
  showScreen(s);
  if (s === 'historico' || s === 'calendario') refreshLogsSoft();
  if (s === 'hoje') renderHoje(); if (s === 'historico') renderHistorico();
  if (s === 'plano') renderPlano(); if (s === 'conta') renderConta();
  if (s === 'calendario') renderCalendario(); if (s === 'desafios') renderDesafios();
  if (s === 'album') renderAlbum();
}));

document.addEventListener('DOMContentLoaded', boot);

/* botoes do timer de descanso flutuante */
document.addEventListener('click', e => {
  if (e.target && e.target.id === 'rest-minus' && restTimer) {
    // −10s: passo da pílula KORPUS (ordem do Antonio, COD-03 — o iOS
    // espelha na COD-04; substitui o passo de 30s de 2026-12-03).
    // Tira do fim com PISO 0 (o que resta nunca fica negativo; zerou,
    // o próximo tique encerra com bip/vibração/toast) e o total acompanha.
    if (restTimer.paused) restTimer.leftMs = Math.max(0, restTimer.leftMs - 10000);
    else {
      restTimer.endAt -= 10000;
      if (restTimer.endAt < Date.now()) restTimer.endAt = Date.now();
    }
    restTimer.total = Math.max(restTimer.total - 10, restLeft(), 1);
    persistRest(); paintRest();
  }
  if (e.target && e.target.id === 'rest-plus' && restTimer) {
    if (restTimer.paused) restTimer.leftMs += 10000;
    else restTimer.endAt += 10000;
    restTimer.total += 10; persistRest(); paintRest();
  }
  if (e.target && e.target.id === 'rest-toggle') toggleRestTimer();
  if (e.target && e.target.id === 'rest-toggle-mini') toggleRestTimer();
  if (e.target && e.target.id === 'rest-min' && restTimer) {
    restTimer.min = !restTimer.min;
    persistRest(); setRestBarVisible(true); paintRest();
  }
  if (e.target && e.target.id === 'rest-float') {
    if (isiPhone()) iphoneNativeTimer();
    else floatTimer();
  }
  if (e.target && e.target.id === 'rest-stop') stopRestTimer();
});
