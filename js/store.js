// Store: abstrai "local" (localStorage) e "nuvem" (Supabase).
// A conta e sempre real: local = usuario+senha no aparelho;
// nuvem = Supabase Auth com sincronizacao entre aparelhos.

// Chave publica VAPID (push notifications). A privada fica no servidor (Edge Function).
const VAPID_PUBLIC = 'BP-GdgwLWLXepDtU9g1OvQ_osVvgTuwHfrIUy6nladzWrsZKUEe1SE8slnY9FjIm6iyK8ESX4mxYuV7sPgLh86Q';
function b64ToU8(s) {
  const p = '='.repeat((4 - (s.length % 4)) % 4);
  const b = (s + p).replace(/-/g, '+').replace(/_/g, '/');
  const r = atob(b); const o = new Uint8Array(r.length);
  for (let i = 0; i < r.length; i++) o[i] = r.charCodeAt(i);
  return o;
}

const Store = {
  mode: 'local',          // 'local' | 'cloud'
  user: null,             // {id, name, email}
  cfg: { url: '', key: '' },

  _ls(k, v) {
    if (v === undefined) {
      try { return JSON.parse(localStorage.getItem('casalnavy.' + k)); } catch (e) { return null; }
    }
    localStorage.setItem('casalnavy.' + k, JSON.stringify(v));
  },

  async sha(str) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('tny$' + str));
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  },
  uid() { return 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); },

  // deadline curto pras chamadas do boot: passou disso, entra com o cache
  _withTimeout(p, ms) {
    return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  },

  // ---------- sessao ----------
  async boot() {
    let cfg = this._ls('sbconfig') || DEFAULT_SB;
    // #38 (17/11/2026): quem tinha a configuração salva com a chave legada
    // (JWT "eyJ...") troca sozinho pra publishable na abertura — a legada
    // aposenta no começo de 2027 e o app não pode ficar preso nela.
    if (cfg && cfg.url === DEFAULT_SB.url && typeof cfg.key === 'string' && cfg.key.indexOf('eyJ') === 0) {
      cfg = { ...DEFAULT_SB };
      this._ls('sbconfig', cfg);
    }
    if (cfg && cfg.url && cfg.key) { this.cfg = cfg; SB.configure(cfg.url, cfg.key); }
    // Sessão viva: quando o refresh girar os tokens no meio do uso, o
    // novo par vai pro localStorage na hora (senão a próxima abertura
    // reusa o refresh antigo e a sessão morre — 05/12/2026).
    this.sessionDead = false;
    SB.onSessionRefreshed = () => { try { this._persistSession(); } catch (e) {} };
    // callback do link mágico (#access_token=...): cria a sessão sem pedir senha
    try {
      const h = (typeof location !== 'undefined' && location.hash) || '';
      if (h.indexOf('access_token=') > 0 && SB.ready) {
        const p = {};
        h.slice(1).split('&').forEach(kv => {
          const i = kv.indexOf('='); if (i > 0) p[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1));
        });
        if (p.access_token) {
          SB.token = p.access_token; SB.refreshToken = p.refresh_token || null;
          try { await SB.getUser(); } catch (e) {}
          if (SB.user && SB.user.id) {
            this.mode = 'cloud';
            this.user = { id: SB.user.id, email: SB.user.email || '', name: '' };
            // primeiro acesso: cria perfil + plano padrão
            let nm = '';
            try {
              const prof = await SB.sel('profiles', '?id=eq.' + SB.user.id + '&select=id,name');
              if (prof && prof.length) nm = prof[0].name || '';
            } catch (e) {}
            if (!nm) {
              nm = ((typeof prompt !== 'undefined' && prompt('Bem-vindo ao Casal Navy! 💪\nQual é o seu nome?')) || '').trim() || 'Atleta';
              try { await SB.ins('profiles', { id: SB.user.id, name: nm, meta: { rotation_index: 0 } }); } catch (e) {}
              try { await SB.ins('plans', { user_id: SB.user.id, name: 'Rotação A–F', days: PLAN_6DAY, active: true }); } catch (e) {}
            }
            this.user.name = nm;
            this._persistSession(); this._rememberSession();
            try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
            return true;
          }
        }
      }
    } catch (e) { /* segue pro fluxo normal */ }
    const sess = this._ls('session');
    if (!sess) return false;
    if (sess.mode === 'cloud' && SB.ready) {
      this.mode = 'cloud';
      SB.token = sess.token; SB.refreshToken = sess.refreshToken;
      const netErr = (e) => {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
        return /failed to fetch|networkerror|network request failed|load failed|timed out|timeout|abort/i.test((e && e.message) || '');
      };
      const enterCached = () => {
        // falha de rede: entra com os dados em cache em vez de deslogar; sincroniza depois
        this.user = { id: sess.userId, name: sess.name, username: sess.username || null, email: sess.email };
        return true;
      };
      // aparelho sabidamente offline: nem encosta na rede — entra com o cache
      // local na hora e sincroniza quando a internet voltar
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return enterCached();
      try {
        // valida o token atual; se vencido tenta renovar; falha de rede nao desloga
        try { await this._withTimeout(SB.getUser(), 5000); }
        catch (e) {
          if (netErr(e)) return enterCached();
          const st = await this._withTimeout(SB.refreshWithStatus(), 5000).catch(() => 'error');
          if (st === 'invalid') {
            // sessão recusada pelo servidor (refresh token morto/rotacionado).
            // Marca pra avisar na entrada: entrar com o cache em silêncio
            // deixa o usuário achando que está logado, e o envio só falha
            // depois, com erro cru (05/12/2026: "JWT expired" no recado).
            this.sessionDead = true;
            // NÃO apaga a sessão salva: o teardown antigo (signOut) destruía
            // casalnavy.session e o perfil salvo, e UMA abertura num wifi de
            // academia (portal cativo/proxy respondendo 401/403) matava a
            // sessão boa — depois disso, sem internet = tela de login pra
            // sempre. Caminho "soft": marca a sessão como morta (dead:true),
            // PRESERVA session + sessions e entra com o cache (os dados
            // locais funcionam offline). O logout explícito do usuário
            // continua apagando tudo normalmente (signOut intacto).
            try {
              const s2 = this._ls('session');
              if (s2) { s2.dead = true; this._ls('session', s2); }
              const list = this._savedSessions().map(x =>
                x.userId === sess.userId ? Object.assign({}, x, { dead: true }) : x);
              this._setSavedSessions(list);
            } catch (e) {}
            return enterCached();
          }
          if (st !== 'ok') return enterCached(); // rede/servidor instável: não desloga
          await this._withTimeout(SB.getUser(), 5000);
        }
        if (!SB.user) throw new Error('sessao expirada');
        // o perfil pode ter sido removido no servidor — sem perfil, força novo login
        try {
          const pr = await this._withTimeout(SB.sel('profiles', '?id=eq.' + SB.user.id + '&select=id&limit=1'), 5000);
          if (!pr || !pr.length) throw new Error('perfil removido');
        } catch (pe) {
          if (netErr(pe)) return enterCached();
          throw new Error('perfil removido');
        }
        this.user = { id: sess.userId, name: sess.name, email: sess.email };
        this._persistSession();
        this._rememberSession();
        return true;
      } catch (e) {
        // sessão expirada ou refresh falhou: entra com cache em vez de deslogar
        if (sess.userId) return enterCached();
        const r = await this.signOut();
        return r === 'switched';
      }
    }
    if (sess.mode === 'local') {
      const users = this._ls('users') || [];
      const u = users.find(x => x.id === sess.userId);
      if (!u) return false;
      this.mode = 'local';
      this.user = { id: u.id, name: u.name, email: u.email };
      return true;
    }
    return false;
  },

  // Convida um amigo: ele recebe um link mágico no e-mail e entra direto,
  // com conta própria e isolada (sem acesso aos seus dados). Não desloga você.
  async inviteFriend(email) {
    email = String(email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('E-mail inválido.');
    if (this.mode !== 'cloud' || !SB.ready) throw new Error('Ative o modo nuvem para convidar.');
    const redirectTo = (typeof location !== 'undefined')
      ? location.origin + location.pathname + location.search
      : undefined;
    await SB.otp(email, redirectTo, await window.korpusCaptchaToken());
    return true;
  },

  // Pareamento: se alguém me emparelhou e eu ainda não retribuí, retribuo.
  // (A tabela couple_pairs só existe após a migração do supabase/pairs.sql.)
  async ensurePairBack() {
    try {
      if (this.mode !== 'cloud' || !this.user) return;
      const me = this.user.id;
      const inbound = await SB.sel('couple_pairs', '?partner_id=eq.' + me + '&select=user_id');
      if (!inbound || !inbound.length) return;
      const mine = await SB.sel('couple_pairs', '?user_id=eq.' + me + '&select=partner_id');
      const have = new Set((mine || []).map(r => String(r.partner_id)));
      for (const r of inbound) {
        const pid = String(r.user_id);
        if (pid && pid !== String(me) && !have.has(pid)) {
          try { await SB.ins('couple_pairs', { user_id: me, partner_id: pid, partner_name: '' }); } catch (e) {}
        }
      }
    } catch (e) { /* tabela ainda não existe: ignora */ }
  },
  async getPair() {
    try {
      if (this.mode !== 'cloud' || !this.user) return null;
      const rows = await SB.sel('couple_pairs', '?user_id=eq.' + this.user.id + '&select=partner_id,partner_name&limit=1');
      return (rows && rows[0]) || null;
    } catch (e) { return null; }
  },

  async signUp(name, email, password) {
    email = email.trim().toLowerCase(); name = name.trim();
    if (!name || !email || !password || password.length < 4) throw new Error('Preencha nome, e-mail e senha (min. 4 letras).');
    if (this.cfg.url && this.cfg.key) {
      SB.configure(this.cfg.url, this.cfg.key);
      await SB.signUp(email, password, name, await window.korpusCaptchaToken());
      // garante que existe sessao (quando confirmacao de e-mail esta ativa, faz login em seguida)
      // (token do captcha é de uso único: o login de reserva pede OUTRO)
      if (!SB.token) await SB.signIn(email, password, await window.korpusCaptchaToken());
      const uid = SB.user.id;
      try { await SB.ins('profiles', { id: uid, name, meta: { rotation_index: 0 } }); } catch (e) { /* ja existe */ }
      await SB.ins('plans', { user_id: uid, name: 'Rotação A–F', days: PLAN_6DAY, active: true });
      this.mode = 'cloud'; this.user = { id: uid, name, email };
    } else {
      const users = this._ls('users') || [];
      if (users.some(x => x.email === email)) throw new Error('Este e-mail já tem conta neste aparelho.');
      const id = this.uid();
      users.push({ id, name, email, pass: await this.sha(password) });
      this._ls('users', users);
      this._ls('data.' + id, { plan: { name: 'Rotação A–F', days: PLAN_6DAY }, logs: [], meta: { rotation_index: 0 } });
      this.mode = 'local'; this.user = { id, name, email };
    }
    this._persistSession();
    this._rememberSession();
    return this.user;
  },

  async signIn(email, password) {
    email = email.trim().toLowerCase();
    if (this.cfg.url && this.cfg.key) {
      SB.configure(this.cfg.url, this.cfg.key);
      await SB.signIn(email, password, await window.korpusCaptchaToken());
      const uid = SB.user.id;
      let prof = await SB.sel('profiles', '?id=eq.' + uid + '&select=id,name,meta');
      if (!prof || !prof.length) {
        const nm = (SB.user.user_metadata && SB.user.user_metadata.name) || email.split('@')[0];
        await SB.ins('profiles', { id: uid, name: nm, meta: { rotation_index: 0 } });
        await SB.ins('plans', { user_id: uid, name: 'Rotação A–F', days: PLAN_6DAY, active: true });
        prof = [{ id: uid, name: nm }];
      }
      this.mode = 'cloud'; this.user = { id: uid, name: prof[0].name, email };
    } else {
      const users = this._ls('users') || [];
      const u = users.find(x => x.email === email);
      if (!u || u.pass !== await this.sha(password)) throw new Error('E-mail ou senha inválidos.');
      this.mode = 'local'; this.user = { id: u.id, name: u.name, email: u.email };
    }
    this._persistSession();
    this._rememberSession();
    return this.user;
  },

  _persistSession() {
    this._ls('session', this.mode === 'cloud'
      ? { mode: 'cloud', userId: this.user.id, name: this.user.name, email: this.user.email, token: SB.token, refreshToken: SB.refreshToken }
      : { mode: 'local', userId: this.user.id });
  },

  // ---------- perfis: varias contas neste aparelho (ex: Tony e Eliza) ----------
  // Cada perfil mantem sua propria conta/sessao; trocar de perfil = trocar o
  // token ativo. Os dados continuam separados por conta (RLS), sem DDL novo.
  _savedSessions() { try { return JSON.parse(localStorage.getItem('casalnavy.sessions')) || []; } catch (e) { return []; } },
  _setSavedSessions(s) { try { localStorage.setItem('casalnavy.sessions', JSON.stringify(s)); } catch (e) {} },
  _rememberSession() {
    if (!this.user) return;
    const cur = this.mode === 'cloud'
      ? { mode: 'cloud', userId: this.user.id, name: this.user.name, email: this.user.email, token: SB.token, refreshToken: SB.refreshToken }
      : { mode: 'local', userId: this.user.id, name: this.user.name, email: this.user.email };
    const rest = this._savedSessions().filter(x => x.userId !== this.user.id);
    rest.unshift(cur);
    this._setSavedSessions(rest);
  },
  async switchProfile(userId) {
    const t = this._savedSessions().find(x => x.userId === userId);
    if (!t) throw new Error('Perfil não encontrado.');
    // NB: navigator.onLine MENTE no Android (diz online sem internet de verdade),
    // então falha de rede é detectada pela mensagem do erro — e NUNCA apaga a sessão salva.
    const netErr = (e) => /failed to fetch|networkerror|network request failed|load failed|timed out|timeout|abort/i.test((e && e.message) || '');
    if (t.mode === 'cloud') {
      SB.token = t.token || null; SB.refreshToken = t.refreshToken || null; SB.user = null;
      try {
        // tenta renovar/validar; falha de rede segue offline com o cache, sem deslogar
        const ok = await SB.refresh().catch(() => false);
        if (ok || SB.token) {
          try { await SB.getUser(); }
          catch (e) { if (!netErr(e)) throw e; /* offline: entra com os dados em cache */ }
        } else {
          // sem token e refresh falhou: só condena a sessão com PROVA de rede.
          // Offline o getUser abaixo falha como erro de rede -> mantém a sessão e entra com o cache.
          try { await SB.getUser(); }
          catch (e) {
            if (netErr(e)) { /* sem internet: mantém a sessão salva */ }
            else throw new Error('sessao expirada');
          }
        }
      } catch (e) {
        if (netErr(e)) {
          // sem internet: mantém a sessão salva e entra com o cache; sincroniza depois
        } else {
          // o servidor recusou de verdade (ex.: sessão revogada): aí sim remove e pede login
          this._setSavedSessions(this._savedSessions().filter(x => x.userId !== userId));
          throw new Error('Sessão expirada. Entre de novo neste perfil.');
        }
      }
      this.mode = 'cloud';
      this.user = { id: t.userId, name: t.name, email: t.email };
      try {
        const p = await SB.sel('profiles', '?id=eq.' + t.userId + '&select=name&limit=1');
        if (p && p[0] && p[0].name) this.user.name = p[0].name;
      } catch (e) {}
    } else {
      const users = this._ls('users') || [];
      const u = users.find(x => x.id === t.userId);
      if (!u) {
        this._setSavedSessions(this._savedSessions().filter(x => x.userId !== userId));
        throw new Error('Perfil não encontrado neste aparelho.');
      }
      this.mode = 'local';
      this.user = { id: u.id, name: u.name, email: u.email };
    }
    this._persistSession();
    this._rememberSession();
    return this.user;
  },
  removeProfile(userId) {
    this._setSavedSessions(this._savedSessions().filter(x => x.userId !== userId));
  },

  async signOut() {
    const curId = this.user && this.user.id;
    if (this.mode === 'cloud') { try { await SB.signOut(); } catch (e) {} }
    if (curId) this._setSavedSessions(this._savedSessions().filter(x => x.userId !== curId));
    localStorage.removeItem('casalnavy.session');
    this.user = null; this.mode = 'local';
    const rest = this._savedSessions();
    if (rest.length) {
      try { await this.switchProfile(rest[0].userId); return 'switched'; } catch (e) {}
    }
    return 'logged-out';
  },

  // ---------- offline: fila de sincronizacao + cache local (modo nuvem) ----------
  // Sem internet, as escritas vao para uma fila (outbox) e os dados sao lidos
  // de um cache local. Quando o sinal volta, syncNow() envia tudo sozinho.
  offlineWrite: false,
  _offlineQueue() { try { return JSON.parse(localStorage.getItem('casalnavy.outbox')) || []; } catch (e) { return []; } },
  _setOutbox(q) { try { localStorage.setItem('casalnavy.outbox', JSON.stringify(q)); } catch (e) {} },
  _queueOp(op) { const q = this._offlineQueue(); q.push(Object.assign({ _ts: Date.now() }, op)); this._setOutbox(q); },
  _cache() { try { return JSON.parse(localStorage.getItem('casalnavy.cache.' + (this.user && this.user.id))) || null; } catch (e) { return null; } },
  _setCache(c) { try { localStorage.setItem('casalnavy.cache.' + this.user.id, JSON.stringify(c)); } catch (e) {} },
  // decide se um erro de rede deve ir para a fila (erro de HTTP real = problema de verdade, nao fila)
  _queueable(e) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    return !(e && e.message && /^HTTP \d+/.test(e.message));
  },

  async syncNow() {
    if (this.mode !== 'cloud' || !this.user) return { n: 0, pending: 0 };
    const q = this._offlineQueue();
    if (!q.length) return { n: 0, pending: 0 };
    const remaining = [];
    let done = 0;
    for (const op of q) {
      try {
        if (op.t === 'plan') {
          const cur = await SB.sel('plans', '?user_id=eq.' + this.user.id + '&active=eq.true&select=id&limit=1');
          const patch = { name: op.plan.name, days: op.plan.days, updated_at: new Date().toISOString() };
          if (cur && cur.length) await SB.upd('plans', '?id=eq.' + cur[0].id, patch);
          else await SB.ins('plans', Object.assign({ user_id: this.user.id, active: true }, patch));
        } else if (op.t === 'log') {
          const ex = await SB.sel('workout_logs', '?user_id=eq.' + this.user.id + '&log_date=eq.' + op.log.log_date + '&select=id&limit=1');
          const row = { user_id: this.user.id, log_date: op.log.log_date, day_label: op.log.day_label, entries: op.log.entries, notes: op.log.notes || '' };
          if (ex && ex.length) await SB.upd('workout_logs', '?id=eq.' + ex[0].id, row);
          else await SB.ins('workout_logs', row);
        } else if (op.t === 'dellog') {
          const ex = await SB.sel('workout_logs', '?user_id=eq.' + this.user.id + '&log_date=eq.' + op.log_date + '&select=id&limit=1');
          if (ex && ex.length) await SB.del('workout_logs', '?id=eq.' + ex[0].id);
        } else if (op.t === 'meta') {
          await SB.upd('profiles', '?id=eq.' + this.user.id, { meta: op.meta });
        } else { continue; }
        done++;
      } catch (e) { remaining.push(op); break; }
    }
    this._setOutbox(remaining);
    try { await this.getPlan(); await this.getLogs(); await this.getMeta(); } catch (e) {}
    return { n: done, pending: remaining.length };
  },

  // ---------- dados ----------
  _data() { return this._ls('data.' + this.user.id) || { plan: null, logs: [], meta: { rotation_index: 0 } }; },
  _saveData(d) { this._ls('data.' + this.user.id, d); },

  // Assinatura do plano salvo + carimbo de template (v23).
  // Migra qualquer rotação padrão antiga (A–F de 6 dias ou A/B/C de 3 dias)
  // Migração pro plano avançado A–F (v23). Roda só se o plano for um template
  // padrão ANTIGO conhecido (assinatura exata V1, V2 ou ABC de 3 dias).
  // Plano atual ou customizado pelo usuário NUNCA é tocado — antes, qualquer
  // ajuste (ex.: trocar técnica pra drop-set) fazia a migração restaurar o
  // template e apagar a edição. Plano com outro nome é personalizado e nunca é tocado.
  // O carimbo (planTplV, por conta) garante que a migração rode uma única vez.
  _planSig(pl) {
    try {
      return JSON.stringify((pl.days || []).map(d => ({
        day: d.day, m: d.muscle,
        ex: (d.exercises || []).map(e => [e.nameA, e.nameB, e.sets, e.reps, e.technique])
      })));
    } catch (e) { return ''; }
  },
  _stdRotationKind(pl) {
    if (!pl || !Array.isArray(pl.days)) return null;
    const nm = String(pl.name || '').trim().toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (/rotacao a\s*[–—-]\s*f/.test(nm) && pl.days.length === 6) return 'AF';
    if (/rotacao a\s*\/\s*b\s*\/\s*c/.test(nm) && pl.days.length === 3) return 'ABC';
    return null;
  },
  _tplStamp() { try { return this._ls('planTplV.' + this.user.id) || 0; } catch (e) { return 0; } },
  _tplStampSet(v) { try { this._ls('planTplV.' + this.user.id, v); } catch (e) {} },
  // patch do Plano A (25/09/2026, pedido do Antonio): Rosca Scott sozinha
  // (longe da polia); o super-set tríceps+bíceps na corda fica na
  // Rosca Martelo na Polia (tudo na polia, mesmo lugar).
  // Idempotente e sem carimbo: só mexe se o campo ainda estiver com o valor
  // antigo — edição manual do usuário nunca é sobrescrita —, então pode rodar
  // a cada abertura sem risco e se autocura se o template for restaurado.
  // Cargas, séries e histórico intactos.
  // (2ª parte, 25/09, pedido do Antonio: Scott com "Drop-set na última série".
  // Preenche uma única vez por conta quando estiver vazio; se ele limpar depois,
  // continua limpo.)
  _planPatch2Stamp() { try { return parseInt(this._ls('planPatchV2.' + this.user.id) || '0', 10) || 0; } catch (e) { return 0; } },
  _planPatch2StampSet(v) { try { this._ls('planPatchV2.' + this.user.id, String(v)); } catch (e) {} },
  // reflete uma mudança do patch no rascunho de hoje, se ele já existir e ainda
  // estiver com os valores antigos — nunca sobrescreve edição manual do treino
  _syncDraftExercise(dayIdx, exIdx, oldTech, newTech, oldSets, newSets) {
    try {
      if (!this.user) return;
      const dk = 'casalnavy.draft.' + this.user.id;
      const d = JSON.parse(localStorage.getItem(dk) || 'null');
      if (!d || d.dayIdx !== dayIdx) return;
      const t = new Date();
      const iso = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + String(t.getDate()).padStart(2, '0');
      if (d.logDate !== iso) return;
      const st = d.entries && d.entries[exIdx];
      if (!st) return;
      let touched = false;
      if (oldTech !== undefined && st.technique === oldTech) { st.technique = newTech; touched = true; }
      if (oldSets !== undefined && String(st.sets) === String(oldSets)) { st.sets = newSets; touched = true; }
      if (touched) { d.updatedAt = Date.now(); localStorage.setItem(dk, JSON.stringify(d)); }
    } catch (e) {}
  },
  _applyPlanPatch(pl) {
    if (!pl) return false;
    let changed = false;
    try {
      const dA = (pl.days || []).find(d => d.day === 'Plano A');
      ((dA && dA.exercises) || []).forEach(e => {
        if (e.nameA === 'Rosca Scott na Máquina') {
          if (e.technique === 'Super-set com Tríceps Corda na Polia') { e.technique = ''; changed = true; }
          else if (!e.technique && this._planPatch2Stamp() < 1) {
            e.technique = 'Drop-set na última série'; this._planPatch2StampSet(1); changed = true;
          }
        }
        if (e.nameA === 'Rosca Martelo na Polia' && !e.technique) { e.technique = 'Super-set com Tríceps Corda na Polia'; changed = true; }
      });
      // (28/09, pedido do Antonio — correção) Rosca Inclinada: SEM super-set nenhum
      // (técnica volta a ficar vazia); o super-set com Tríceps Francês passa para o
      // último exercício, a Rosca Concentrada. 4 séries na inclinada mantidas.
      // Idempotente: só mexe se ainda estiver com os valores antigos; edição manual
      // nunca é sobrescrita.
      const dD = (pl.days || []).find(d => d.day === 'Plano D');
      const dDIdx = (pl.days || []).indexOf(dD);
      ((dD && dD.exercises) || []).forEach((e, ei) => {
        if (e.nameA === 'Rosca Inclinada com Halteres') {
          let ec = false;
          if (e.technique === 'Super-set com Tríceps Francês na Polia' || e.technique === 'Super-set com Tríceps Francês na última série') {
            const ot = e.technique; e.technique = ''; ec = true;
            this._syncDraftExercise(dDIdx, ei, ot, '', undefined, undefined);
          }
          if (String(e.sets) === '3') { e.sets = '4'; ec = true; this._syncDraftExercise(dDIdx, ei, undefined, undefined, '3', '4'); }
          if (ec) changed = true;
        }
        if (e.nameA === 'Rosca Concentrada com Halteres' && !e.technique) {
          e.technique = 'Super-set com Tríceps Francês'; changed = true;
          this._syncDraftExercise(dDIdx, ei, '', 'Super-set com Tríceps Francês', undefined, undefined);
        }
      });
      // (30/09, pedido do Antonio) Plano F: Glúteo Coice sai — ele não sabe fazer o
      // movimento e a academia não tem o aparelho. Entra Agachamento Sumô
      // (Smith / halteres). Idempotente: só troca se ainda estiver com os nomes
      // antigos; edição manual nunca é sobrescrita.
      const dF = (pl.days || []).find(d => d.day === 'Plano F');
      ((dF && dF.exercises) || []).forEach(e => {
        if (e.nameA === 'Glúteo Coice na Máquina') {
          e.nameA = 'Agachamento Sumô no Smith'; changed = true;
          if (e.nameB === 'Coice com Halteres') e.nameB = 'Agachamento Sumô com Halteres';
        }
      });
    } catch (e) {}
    return changed;
  },
  _needsTplMigrate(pl) {
    if (!pl) return false;
    if ((pl.tpl_v || 0) >= PLAN_TPL_V || this._tplStamp() >= PLAN_TPL_V) return false;
    if (!this._stdRotationKind(pl)) return false; // personalizado: não toca
    const sig = this._planSig(pl);
    // só migra template antigo conhecido; plano atual ou customizado nunca é migrado
    if (sig === PLAN_6DAY_SIG_V1 || sig === PLAN_6DAY_SIG_V2 || sig === PLAN_3DAY_SIG_V1) return true;
    this._tplStampSet(PLAN_TPL_V);
    return false;
  },
  _freshPlan() { return { name: 'Rotação A–F', days: JSON.parse(JSON.stringify(PLAN_6DAY)), tpl_v: PLAN_TPL_V }; },

  async getPlan() {
    if (this.mode === 'cloud') {
      // Cache local fase 1 (SWR, 1:1 com o Expo): plano guardado
      // abre na hora; atualização roda atrás se passou de 5 min.
      const c0 = this._cache();
      if (c0 && c0.plan && c0.plan.days) {
        if (Date.now() - (c0.planAt || 0) > 5 * 60 * 1000 && !this._planRefreshing) {
          this._planRefreshing = true;
          this._getPlanRemote().catch(() => {}).finally(() => { this._planRefreshing = false; });
        }
        const pl = JSON.parse(JSON.stringify(c0.plan));
        if (pl.id) this._applyPlanPatch(pl);
        return pl;
      }
      return this._getPlanRemote();
    }
    const d = this._data();
    if (!d.plan) { d.plan = this._freshPlan(); this._saveData(d); this._tplStampSet(PLAN_TPL_V); }
    else if (this._needsTplMigrate(d.plan)) {
      const keepId = d.plan.id;
      d.plan = this._freshPlan();
      if (keepId) d.plan.id = keepId;
      this._saveData(d); this._tplStampSet(PLAN_TPL_V);
    }
    if (this._applyPlanPatch(d.plan)) this._saveData(d);
    return d.plan;
  },

  async _getPlanRemote() {
    if (this.mode === 'cloud') {
      try {
        const rows = await SB.sel('plans', '?user_id=eq.' + this.user.id + '&active=eq.true&select=id,name,days&limit=1');
        let pl;
        if (rows && rows.length) {
          pl = { id: rows[0].id, name: rows[0].name, days: rows[0].days };
          if (this._needsTplMigrate(pl)) {
            // rotação padrão antiga → plano avançado A–F (v23); histórico e cargas não são tocados
            const f = this._freshPlan();
            await SB.upd('plans', '?id=eq.' + pl.id, { name: f.name, days: f.days, updated_at: new Date().toISOString() });
            pl = { id: pl.id, name: f.name, days: f.days, tpl_v: f.tpl_v };
            this._tplStampSet(PLAN_TPL_V);
          }
        } else {
          const f = this._freshPlan();
          const ins = await SB.ins('plans', { user_id: this.user.id, name: f.name, days: f.days, active: true });
          pl = { id: ins[0].id, name: ins[0].name, days: ins[0].days, tpl_v: f.tpl_v };
          this._tplStampSet(PLAN_TPL_V);
        }
        this._setCache(Object.assign(this._cache() || {}, { plan: pl, planAt: Date.now() }));
        if (pl.id && this._applyPlanPatch(pl)) {
          try { await SB.upd('plans', '?id=eq.' + pl.id, { days: pl.days, updated_at: new Date().toISOString() }); } catch (e) {}
        }
        return pl;
      } catch (e) {
        if (!this._queueable(e)) throw e;
        const c = this._cache();
        if (c && c.plan) return c.plan;
        return { name: 'Rotação A–F', days: PLAN_6DAY };
      }
    }
    const d = this._data();
    if (!d.plan) { d.plan = this._freshPlan(); this._saveData(d); this._tplStampSet(PLAN_TPL_V); }
    else if (this._needsTplMigrate(d.plan)) {
      const keepId = d.plan.id;
      d.plan = this._freshPlan();
      if (keepId) d.plan.id = keepId;
      this._saveData(d); this._tplStampSet(PLAN_TPL_V);
    }
    if (this._applyPlanPatch(d.plan)) this._saveData(d);
    return d.plan;
  },

  async savePlan(plan) {
    if (this.mode === 'cloud') {
      try {
        const cur = await this.getPlan();
        if (!cur.id) throw new Error('offline');
        await SB.upd('plans', '?id=eq.' + cur.id, { name: plan.name, days: plan.days, updated_at: new Date().toISOString() });
        const c = this._cache() || {};
        c.plan = { id: cur.id, name: plan.name, days: plan.days }; c.planAt = Date.now();
        this._setCache(c);
      } catch (e) {
        if (!this._queueable(e)) throw e;
        const c = this._cache() || {};
        c.plan = { name: plan.name, days: plan.days }; c.planAt = Date.now();
        this._setCache(c);
        this._queueOp({ t: 'plan', plan: { name: plan.name, days: plan.days } });
        this.offlineWrite = true;
      }
      return;
    }
    const d = this._data(); d.plan = plan; this._saveData(d);
  },

  // Migração: treinos salvos antes do formato "séries por linha" não têm setRows.
  // Reconstrói as séries a partir de weight/doneSets/reps para o histórico e o
  // preenchimento automático voltarem a mostrar os pesos antigos.
  _migrateEntryRows(e) {
    if (!e || e.kind || (e.setRows && e.setRows.length)) return e;
    if (!e.weight && !e.partnerWeight && !(e.doneSets > 0)) return e;
    const n = Math.max(1, e.doneSets > 0 ? e.doneSets : (parseInt(e.sets, 10) || 3));
    const rows = [];
    for (let k = 0; k < n; k++) rows.push({ w: e.weight || '', w2: e.partnerWeight || '', r: e.reps || '', done: e.doneSets > 0, warm: false, drop: false });
    e.setRows = rows;
    return e;
  },
  _migrateLogRows(log) {
    try { (log.entries || []).forEach(e => this._migrateEntryRows(e)); } catch (e) {}
    return log;
  },
  async getLogs() {
    if (this.mode === 'cloud') {
      // Cache local fase 1 (SWR, 1:1 com o Expo): logs guardados
      // abrem na hora; atualização roda atrás se passou de 60s.
      const c0 = this._cache();
      if (c0 && Array.isArray(c0.logs) && c0.logs.length) {
        if (Date.now() - (c0.logsAt || 0) > 60 * 1000 && !this._logsRefreshing) {
          this._logsRefreshing = true;
          this._getLogsRemote().catch(() => {}).finally(() => { this._logsRefreshing = false; });
        }
        const logs = c0.logs.slice();
        logs.forEach(l => this._migrateLogRows(l));
        return logs.sort((a, b) => (b.log_date || '').localeCompare(a.log_date || ''));
      }
      return this._getLogsRemote();
    }
    const logs = (this._data().logs || []).slice();
    logs.forEach(l => this._migrateLogRows(l));
    return logs.sort((a, b) => (b.log_date || '').localeCompare(a.log_date || ''));
  },

  async _getLogsRemote() {
    if (this.mode === 'cloud') {
      try {
        const rows = await SB.sel('workout_logs', '?user_id=eq.' + this.user.id + '&select=id,log_date,day_label,entries,notes,created_at&order=log_date.desc,created_at.desc&limit=2000');
        rows.forEach(l => this._migrateLogRows(l));
        this._setCache(Object.assign(this._cache() || {}, { logs: rows, logsAt: Date.now() }));
        return rows;
      } catch (e) {
        if (!this._queueable(e)) throw e;
        const c = this._cache();
        const logs = ((c && c.logs) || []).slice();
        logs.forEach(l => this._migrateLogRows(l));
        return logs.sort((a, b) => (b.log_date || '').localeCompare(a.log_date || ''));
      }
    }
    const logs = (this._data().logs || []).slice();
    logs.forEach(l => this._migrateLogRows(l));
    return logs.sort((a, b) => (b.log_date || '').localeCompare(a.log_date || ''));
  },

  async saveLog(log) {
    const row = { user_id: this.user.id, log_date: log.log_date, day_label: log.day_label, entries: log.entries, notes: log.notes || '' };
    if (this.mode === 'cloud') {
      try {
        let id = log.id;
        if (id && !String(id).startsWith('off_')) {
          await SB.upd('workout_logs', '?id=eq.' + id, row);
        } else {
          // evita duplicar: se ja existe log nesta data, atualiza
          const ex = await SB.sel('workout_logs', '?user_id=eq.' + this.user.id + '&log_date=eq.' + log.log_date + '&select=id&limit=1');
          if (ex && ex.length) { id = ex[0].id; await SB.upd('workout_logs', '?id=eq.' + id, row); }
          else { const ins = await SB.ins('workout_logs', row); id = ins[0].id; }
        }
        const c = this._cache() || {}; const logs = c.logs || [];
        const full = Object.assign({}, log, { id });
        const i = logs.findIndex(x => x.log_date === log.log_date);
        if (i >= 0) logs[i] = full; else logs.unshift(full);
        c.logs = logs; c.logsAt = Date.now(); this._setCache(c);
        return id;
      } catch (e) {
        if (!this._queueable(e)) throw e;
        const c = this._cache() || {}; const logs = c.logs || [];
        if (!log.id) log.id = 'off_' + Date.now().toString(36);
        log.created_at = log.created_at || new Date().toISOString();
        const i = logs.findIndex(x => x.log_date === log.log_date);
        if (i >= 0) logs[i] = log; else logs.unshift(log);
        c.logs = logs; c.logsAt = Date.now(); this._setCache(c);
        this._queueOp({ t: 'log', log: { log_date: log.log_date, day_label: log.day_label, entries: log.entries, notes: log.notes || '' } });
        this.offlineWrite = true;
        return log.id;
      }
    }
    const d = this._data(); d.logs = d.logs || [];
    if (log.id) { const i = d.logs.findIndex(x => x.id === log.id); if (i >= 0) d.logs[i] = log; }
    else { log.id = this.uid(); log.created_at = new Date().toISOString(); d.logs.push(log); }
    this._saveData(d);
    return log.id;
  },

  async deleteLog(id) {
    if (this.mode === 'cloud') {
      try {
        if (String(id).startsWith('off_')) throw new Error('offline');
        await SB.del('workout_logs', '?id=eq.' + id);
        const c = this._cache() || {};
        c.logs = (c.logs || []).filter(x => String(x.id) !== String(id));
        this._setCache(c);
      } catch (e) {
        if (!this._queueable(e)) throw e;
        const c = this._cache() || {};
        const gone = (c.logs || []).find(x => String(x.id) === String(id));
        c.logs = (c.logs || []).filter(x => String(x.id) !== String(id));
        this._setCache(c);
        if (gone) {
          // remove da fila qualquer criacao pendente desse log (efeito liquido: nada a sincronizar)
          this._setOutbox(this._offlineQueue().filter(op => !(op.t === 'log' && op.log.log_date === gone.log_date)));
          if (!String(id).startsWith('off_')) this._queueOp({ t: 'dellog', log_date: gone.log_date });
        }
        this.offlineWrite = true;
      }
      return;
    }
    const d = this._data(); d.logs = (d.logs || []).filter(x => x.id !== id); this._saveData(d);
  },

  // ---------- resumos de treino (duelo do casal) ----------
  // Cada treino concluído grava um resumo por data; leitura é do casal todo.
  async getSummaries() {
    if (this.mode === 'cloud') {
      try {
        const r = await SB.sel('workout_summaries', '?select=user_id,user_name,log_date,day_label,volume_lbs,duration_min,exercises_count,created_at&order=log_date.desc&limit=500');
        const c = this._cache() || {}; c.summaries = r || []; this._setCache(c);
        return r || [];
      } catch (e) {
        // reserva sem created_at (banco antigo): Duelo nunca fica sem resumo
        try {
          const r = await SB.sel('workout_summaries', '?select=user_id,user_name,log_date,day_label,volume_lbs,duration_min,exercises_count&order=log_date.desc&limit=500');
          const c = this._cache() || {}; c.summaries = r || []; this._setCache(c);
          return r || [];
        } catch (e2) {
          const c = this._cache();
          if (c && c.summaries) return c.summaries;
          return [];
        }
      }
    }
    return (this._data().summaries || []).slice().sort((a, b) => (b.log_date || '').localeCompare(a.log_date || ''));
  },
  async saveSummary(s) {
    const row = { user_id: this.user.id, user_name: this.user.name || '',
      log_date: s.log_date, day_label: s.day_label || '',
      volume_lbs: Math.round(s.volume_lbs || 0), duration_min: Math.round(s.duration_min || 0),
      exercises_count: s.exercises_count || 0 };
    if (this.mode === 'cloud') {
      try {
        const ex = await SB.sel('workout_summaries', '?user_id=eq.' + this.user.id + '&log_date=eq.' + s.log_date + '&select=id&limit=1');
        if (ex && ex.length) await SB.upd('workout_summaries', '?id=eq.' + ex[0].id, row);
        else await SB.ins('workout_summaries', row);
      } catch (e) { /* resumo é acessório: nunca bloqueia o treino */ }
      return;
    }
    const d = this._data(); d.summaries = d.summaries || [];
    const i = d.summaries.findIndex(x => String(x.user_id) === String(this.user.id) && x.log_date === s.log_date);
    if (i >= 0) d.summaries[i] = Object.assign({}, d.summaries[i], row);
    else d.summaries.push(Object.assign({ id: this.uid() }, row));
    this._saveData(d);
  },

  async getMeta() {
    if (this.mode === 'cloud') {
      try {
        const r = await SB.sel('profiles', '?id=eq.' + this.user.id + '&select=meta&limit=1');
        const meta = (r && r[0] && r[0].meta) || { rotation_index: 0 };
        this._setCache(Object.assign(this._cache() || {}, { meta }));
        return meta;
      } catch (e) {
        if (!this._queueable(e)) throw e;
        const c = this._cache();
        return (c && c.meta) || { rotation_index: 0 };
      }
    }
    return this._data().meta || { rotation_index: 0 };
  },
  async saveMeta(meta) {
    if (this.mode === 'cloud') {
      try {
        await SB.upd('profiles', '?id=eq.' + this.user.id, { meta });
        const c = this._cache() || {}; c.meta = meta; this._setCache(c);
      } catch (e) {
        if (!this._queueable(e)) throw e;
        const c = this._cache() || {}; c.meta = meta; this._setCache(c);
        this._queueOp({ t: 'meta', meta });
        this.offlineWrite = true;
      }
      return;
    }
    const d = this._data(); d.meta = meta; this._saveData(d);
  },

  // ---------- recadinhos do casal ----------
  async getNotes() {
    if (this.mode === 'cloud') {
      try {
        const r = await SB.sel('couple_notes', '?select=*&order=created_at.desc&limit=200');
        const c = this._cache() || {}; c.notes = r || []; this._setCache(c);
        return r || [];
      } catch (e) {
        const c = this._cache();
        if (c && c.notes) return c.notes;
        return [];
      }
    }
    return this._ls('notes.' + this.user.id) || [];
  },
  // opts.pushMessage: texto seguro pro push quando a mensagem gravada não
  // pode aparecer na notificação (recado lacrado). Sem ele, push = mensagem.
  async saveNote(toName, message, parentId, media, opts) {
    toName = (toName || '').trim(); message = (message || '').trim();
    if (!toName || !message) throw new Error('Escreva a mensagem. 💌');
    // teto maior que os 500 de antes: o lacrado viaja codificado + marcador
    message = message.slice(0, 2000);
    if (this.mode === 'cloud') {
      const rows = await SB.ins('couple_notes', {
        from_user_id: this.user.id, from_name: this.user.name,
        to_name: toName, message,
        parent_id: parentId || null,
        media_path: (media && media.path) || '',
        media_type: (media && media.type) || '',
      });
      if (rows && rows[0]) {
        const rec = (opts && opts.pushMessage)
          ? Object.assign({}, rows[0], { message: opts.pushMessage })
          : rows[0];
        this._firePush('couple_notes', rec);
      }
      return rows && rows[0];
    }
    const k = 'notes.' + this.user.id;
    const arr = this._ls(k) || [];
    const row = { id: this.uid(), from_user_id: this.user.id, from_name: this.user.name,
      to_name: toName, message, parent_id: parentId || null,
      media_path: (media && media.path) || '', media_type: (media && media.type) || '',
      created_at: new Date().toISOString() };
    arr.unshift(row); this._ls(k, arr);
    return row;
  },
  // Push avulso pro parceiro sem gravar recado (reação em cartão de
  // conquista, lacrado que abriu). Reusa a rota couple_notes da função.
  fireNotePush(message, noteId) {
    if (!message || !this.user) return;
    this._firePush('couple_notes', {
      id: noteId || null, from_user_id: this.user.id, from_name: this.user.name,
      to_name: '', message: String(message).slice(0, 300), parent_id: null,
    });
  },
  async deleteNote(id) {
    if (this.mode === 'cloud') { try { await SB.del('couple_notes', '?id=eq.' + id); } catch (e) {} return; }
    const k = 'notes.' + this.user.id;
    const kill = new Set([id]);
    // apaga junto respostas e curtidas do recado (modo local)
    (this._ls(k) || []).forEach(x => { if (x.parent_id && kill.has(x.parent_id)) kill.add(x.id); });
    this._ls(k, (this._ls(k) || []).filter(x => !kill.has(x.id)));
    this._ls('reactions.' + this.user.id, (this._ls('reactions.' + this.user.id) || []).filter(r => !kill.has(r.note_id)));
  },

  // ---------- mural de post-its (v105): tabela própria mural_posts ----------
  // Post-it NUNCA mora em couple_notes. Se a tabela ainda não foi ativada
  // (supabase/mural.sql não aplicado), o erro sobe marcado como
  // muralUnavailable pra UI dizer "Mural aguardando ativação" sem fingir
  // que salvou. Sem push, sem comentário: aqui não dispara nada.
  _muralErr(e) {
    const msg = String((e && e.message) || e || '');
    if (/mural_posts|schema cache|does not exist|relation/i.test(msg)) {
      const err = new Error('Mural aguardando ativação');
      err.muralUnavailable = true;
      return err;
    }
    return e instanceof Error ? e : new Error(msg || 'Falha no Mural');
  },
  async getMural() {
    if (this.mode === 'cloud') {
      try {
        return await SB.sel('mural_posts', '?select=*&order=created_at.desc&limit=200') || [];
      } catch (e) { throw this._muralErr(e); }
    }
    return this._ls('mural.' + this.user.id) || [];
  },
  async createMuralPost(post) {
    const row = {
      author_id: this.user.id, author_name: this.user.name || '',
      text: String(post.text || '').slice(0, 120),
      media_path: post.mediaPath || '',
      kind: post.kind === 'win' ? 'win' : 'postit',
      win_key: post.winKey || '',
      reactions: {},
    };
    if (this.mode === 'cloud') {
      try {
        const rows = await SB.ins('mural_posts', row);
        return rows && rows[0];
      } catch (e) { throw this._muralErr(e); }
    }
    const k = 'mural.' + this.user.id;
    const arr = this._ls(k) || [];
    if (row.win_key && arr.some(x => x.win_key === row.win_key)) {
      throw new Error('conquista já está no Mural');
    }
    const full = Object.assign({ id: this.uid(), created_at: new Date().toISOString(),
      updated_at: new Date().toISOString() }, row);
    arr.unshift(full); this._ls(k, arr);
    return full;
  },
  async updateMuralPost(id, patch) {
    if (this.mode === 'cloud') {
      try {
        const rows = await SB.upd('mural_posts', '?id=eq.' + encodeURIComponent(id), patch);
        return rows && rows[0];
      } catch (e) { throw this._muralErr(e); }
    }
    const k = 'mural.' + this.user.id;
    const arr = this._ls(k) || [];
    const i = arr.findIndex(x => String(x.id) === String(id));
    if (i >= 0) { arr[i] = Object.assign({}, arr[i], patch, { updated_at: new Date().toISOString() }); this._ls(k, arr); return arr[i]; }
    return null;
  },
  async deleteMuralPost(id) {
    if (this.mode === 'cloud') {
      try { await SB.del('mural_posts', '?id=eq.' + encodeURIComponent(id)); }
      catch (e) { throw this._muralErr(e); }
      return;
    }
    const k = 'mural.' + this.user.id;
    this._ls(k, (this._ls(k) || []).filter(x => String(x.id) !== String(id)));
  },

  // ---------- mídia dos recados (foto / vídeo / vídeo-note / áudio) ----------
  // Sobe o arquivo pro bucket privado e devolve {path, type}.
  // type: 'photo' | 'video' | 'audio'. Foto com thumbBlob sobe também a
  // miniatura leve ao lado (uid/abc.thumb.jpg) — a conversa só baixa a
  // miniatura; o arquivo cheio só desce quando a pessoa toca pra ver.
  async uploadRecadoMedia(blob, type, thumbBlob) {
    if (this.mode !== 'cloud' || !SB.token) throw new Error('Ative a nuvem para enviar mídia. ☁️');
    const mt = blob.type || '';
    const ext = type === 'photo' ? (mt.includes('png') ? 'png' : 'jpg')
      : type === 'audio' ? (mt.includes('mp4') || mt.includes('m4a') ? 'm4a'
          : mt.includes('mpeg') || mt.includes('mp3') ? 'mp3'
          : mt.includes('ogg') ? 'ogg' : 'webm')
      : (mt.includes('mp4') ? 'mp4' : 'webm');
    const path = this.user.id + '/' + this.uid() + '.' + ext;
    await SB.storageUpload(path, blob, blob.type);
    if (thumbBlob && type === 'photo') {
      const tp = path.slice(0, path.lastIndexOf('.')) + '.thumb.jpg';
      try { await SB.storageUpload(tp, thumbBlob, 'image/jpeg'); } catch (e) { /* miniatura é bônus */ }
    }
    return { path, type };
  },

  // ---------- curtidas com emoji nos recados ----------
  async getReactions() {
    if (this.mode === 'cloud') {
      try {
        const r = await SB.sel('note_reactions', '?select=*&order=created_at.asc&limit=500');
        const c = this._cache() || {}; c.reactions = r || []; this._setCache(c);
        return r || [];
      } catch (e) {
        const c = this._cache();
        if (c && c.reactions) return c.reactions;
        return [];
      }
    }
    return this._ls('reactions.' + this.user.id) || [];
  },
  async toggleReaction(noteId, emoji) {
    if (this.mode === 'cloud') {
      const q = '?note_id=eq.' + encodeURIComponent(noteId)
        + '&user_id=eq.' + encodeURIComponent(this.user.id)
        + '&emoji=eq.' + encodeURIComponent(emoji);
      const existing = await SB.sel('note_reactions', q + '&select=id&limit=1').catch(() => []);
      if (existing && existing.length) {
        await SB.del('note_reactions', q).catch(() => {});
        return false; // removeu
      }
      try {
        await SB.ins('note_reactions', { note_id: noteId, user_id: this.user.id,
          user_name: this.user.name, emoji });
      } catch (e) { /* ja existia */ }
      return true; // adicionou
    }
    const k = 'reactions.' + this.user.id;
    const arr = this._ls(k) || [];
    const i = arr.findIndex(r => r.note_id === noteId && r.user_id === this.user.id && r.emoji === emoji);
    if (i >= 0) { arr.splice(i, 1); this._ls(k, arr); return false; }
    arr.push({ id: this.uid(), note_id: noteId, user_id: this.user.id,
      user_name: this.user.name, emoji, created_at: new Date().toISOString() });
    this._ls(k, arr);
    return true;
  },

  // ---------- check-in / check-out na academia ----------
  async getCheckins() {
    if (this.mode === 'cloud') {
      try {
        const r = await SB.sel('gym_checkins', '?select=*&order=created_at.desc&limit=60');
        const c = this._cache() || {}; c.checkins = r || []; this._setCache(c);
        return r || [];
      } catch (e) {
        const c = this._cache();
        if (c && c.checkins) return c.checkins;
        return [];
      }
    }
    return this._ls('checkins.' + this.user.id) || [];
  },
  async doCheckin() {
    if (this.mode === 'cloud') {
      const rows = await SB.ins('gym_checkins', {
        user_id: this.user.id, user_name: this.user.name,
      });
      if (rows && rows[0]) this._firePush('gym_checkins', rows[0]);
      return rows && rows[0];
    }
    const k = 'checkins.' + this.user.id;
    const arr = this._ls(k) || [];
    const row = { id: this.uid(), user_id: this.user.id, user_name: this.user.name,
      created_at: new Date().toISOString() };
    arr.unshift(row); this._ls(k, arr);
    return row;
  },
  async doCheckout() {
    if (this.mode === 'cloud') {
      const rows = await SB.ins('gym_checkins', {
        user_id: this.user.id, user_name: this.user.name, type: 'out',
      });
      if (rows && rows[0]) this._firePush('gym_checkins', rows[0]);
      return rows && rows[0];
    }
    const k = 'checkins.' + this.user.id;
    const arr = this._ls(k) || [];
    const row = { id: this.uid(), user_id: this.user.id, user_name: this.user.name,
      type: 'out', created_at: new Date().toISOString() };
    arr.unshift(row); this._ls(k, arr);
    return row;
  },

  // ---------- push notifications (recadinhos) ----------
  // Dispara o push pro outro do casal via Edge Function send-push, direto do app.
  // (Antes dependia de um webhook manual no dashboard do Supabase, que nunca foi
  // criado — por isso ninguém recebia nada.) Fire-and-forget: nunca quebra o fluxo.
  _firePush(table, record) {
    try {
      if (this.mode !== 'cloud' || !record) return;
      const cfg = this.cfg || {};
      const base = String(cfg.url || '').replace(/\/+$/, '');
      if (!base || !cfg.key) return;
      fetch(base + '/functions/v1/send-push', {
        method: 'POST',
        headers: { 'apikey': cfg.key, 'Authorization': 'Bearer ' + cfg.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ table: table, record: record }),
      }).catch(() => {});
    } catch (e) {}
  },
  pushSupported() {
    return ('Notification' in window) && ('PushManager' in window) && ('serviceWorker' in navigator);
  },
  pushPermission() { return ('Notification' in window) ? Notification.permission : 'denied'; },
  // Garante a inscricao push deste aparelho salva na nuvem (chamar quando já permitido).
  async ensurePushSubscription() {
    if (this.mode !== 'cloud') return false;
    if (!this.pushSupported() || Notification.permission !== 'granted') return false;
    try {
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: b64ToU8(VAPID_PUBLIC),
      });
      const j = sub.toJSON();
      // app='navy': desde 2026-11-14 push_subscriptions tem UMA linha por
      // (user_id, app) — sem isso, esta inscrição sobrescrevia a do KORPUS
      // (e o push matinal do KORPUS caía aqui, com texto do KORPUS).
      await SB.upsert('push_subscriptions', {
        user_id: this.user.id, app: 'navy', endpoint: j.endpoint,
        subscription: j, updated_at: new Date().toISOString(),
      }, 'user_id,app');
      return true;
    } catch (e) { return false; }
  },
  // Pede permissao ao usuario e ativa as notificacoes neste aparelho.
  async enablePush() {
    if (this.mode !== 'cloud') throw new Error('Entra com a sua conta pra ativar as notificações.');
    if (!this.pushSupported()) throw new Error('Este aparelho/navegador não suporta notificações push. 📵');
    let perm = Notification.permission;
    if (perm === 'default') perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Notificações bloqueadas: libera nas configurações do aparelho e tenta de novo. 🔕');
    const ok = await this.ensurePushSubscription();
    if (!ok) throw new Error('Não consegui registrar este aparelho. Tenta de novo 😕');
    return true;
  },

  // ---------- rascunho com auto-save (local imediato + nuvem) ----------
  // O treino em andamento nunca se perde: cada alteracao salva na hora
  // no aparelho e, com internet, tambem na nuvem (na meta do perfil).
  async saveDraft(draft) {
    const key = 'casalnavy.draft.' + this.user.id;
    try { localStorage.setItem(key, JSON.stringify(draft)); } catch (e) {}
    if (this.mode !== 'cloud' || !draft) return;
    const now = Date.now();
    if (now - (this._draftLast || 0) < 2000) {
      clearTimeout(this._draftT);
      this._draftT = setTimeout(() => this.saveDraft(Store._pendingDraft || draft), 2200);
      this._pendingDraft = draft;
      return;
    }
    this._draftLast = now; this._pendingDraft = null;
    try {
      const meta = (await this.getMeta()) || {};
      meta.draft = draft;
      await this.saveMeta(meta);
    } catch (e) { /* tenta de novo na proxima alteracao */ }
  },
  async loadDraft() {
    const key = 'casalnavy.draft.' + this.user.id;
    let local = null;
    try { local = JSON.parse(localStorage.getItem(key)); } catch (e) {}
    if (this.mode !== 'cloud') return local;
    try {
      const meta = await this.getMeta();
      const cloud = meta && meta.draft;
      if (cloud && cloud.dayIdx !== undefined) {
        const lt = (local && local.updatedAt) || 0, ct = cloud.updatedAt || 0;
        return ct >= lt ? cloud : local;
      }
    } catch (e) {}
    return local;
  },
  async clearDraft() {
    const key = 'casalnavy.draft.' + this.user.id;
    try { localStorage.removeItem(key); } catch (e) {}
    clearTimeout(this._draftT); this._pendingDraft = null;
    if (this.mode !== 'cloud') return;
    try {
      const meta = (await this.getMeta()) || {};
      if (meta.draft) { delete meta.draft; await this.saveMeta(meta); }
    } catch (e) {}
  },

  saveSbConfig(url, key) {
    this.cfg = { url: url.trim().replace(/\/+$/, ''), key: key.trim() };
    this._ls('sbconfig', this.cfg);
    SB.configure(this.cfg.url, this.cfg.key);
  },
};
