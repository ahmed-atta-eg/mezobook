/* حساب الشاشات — طبقة السيرفر: تسجيل الدخول والمزامنة (Supabase Auth + REST) */
window.Cloud = (function () {
  'use strict';

  const LS = 'mezobook-session-v1';
  const cfg = Object.assign(
    { url: '', anonKey: '', app: 'screens', table: 'events', userDomain: 'mezobook.app' },
    window.SCREENS_CLOUD || {}
  );

  let session = null;
  let lastSync = null;

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(LS) || 'null');
      if (s && s.token) session = s;
    } catch (e) { /* ignore */ }
    return session;
  }

  function save() {
    try {
      if (session) localStorage.setItem(LS, JSON.stringify(session));
      else localStorage.removeItem(LS);
    } catch (e) { /* ignore */ }
  }

  function ready() { return !!(cfg.url && cfg.anonKey); }
  function hasSession() { return !!(session && session.token); }
  function userName() { return session ? session.name : ''; }

  function base() { return String(cfg.url || '').replace(/\/+$/, ''); }

  function headers(extra) {
    const h = Object.assign({ 'Content-Type': 'application/json', apikey: cfg.anonKey }, extra || {});
    if (hasSession()) h.Authorization = 'Bearer ' + session.token;
    return h;
  }

  async function api(path, opts) {
    let r;
    try {
      r = await fetch(base() + path, opts);
    } catch (e) {
      throw new Error('مفيش نت');
    }
    const txt = await r.text();
    let body = null;
    try { body = txt ? JSON.parse(txt) : null; } catch (e) { body = txt; }
    if (!r.ok) {
      const msg = (body && (body.error_description || body.msg || body.message || body.error)) || ('HTTP ' + r.status);
      throw new Error(msg);
    }
    return body;
  }

  /* ahmedatta -> ahmedatta@<userDomain>, إلا لو كتب إيميل كامل */
  function toEmail(username) {
    const u = String(username || '').trim().toLowerCase();
    return u.indexOf('@') > 0 ? u : u + '@' + cfg.userDomain;
  }

  async function signIn(username, password) {
    if (!ready()) throw new Error('السيرفر مش متظبط');
    const email = toEmail(username);
    const body = await api('/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ email: email, password: password })
    });
    session = { token: body.access_token, refresh: body.refresh_token || null, email: email, name: String(username || '').trim(), at: Date.now() };
    save();
    return session;
  }

  function signOut() { session = null; save(); }

  /* التوكن بيعيش ساعة — من غير التجديد المزامنة بتقف بعد شوية والحركات تفضل مستنية */
  let refreshing = null;
  function refreshSession() {
    if (!session || !session.refresh) return Promise.reject(new Error('session_expired'));
    if (refreshing) return refreshing;
    refreshing = api('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey },
      body: JSON.stringify({ refresh_token: session.refresh })
    }).then(function (body) {
      if (body && body.access_token) {
        session = { token: body.access_token, refresh: body.refresh_token || session.refresh, email: session.email, name: session.name, at: Date.now() };
        save();
        return session;
      }
      /* محاولة تانية بعد لحظة قبل ما نطلّع شاشة الدخول (نت ضعيف أو جهاز تاني جدّد في نفس اللحظة) */
      return new Promise(function (r) { setTimeout(r, 900); }).then(function () {
        return api('/auth/v1/token?grant_type=refresh_token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey },
          body: JSON.stringify({ refresh_token: session && session.refresh })
        }).catch(function () { return null; });
      }).then(function (again) {
        if (!again || !again.access_token) { signOut(); throw new Error('session_expired'); }
        session = { token: again.access_token, refresh: again.refresh_token || session.refresh, email: session.email, name: session.name, at: Date.now() };
        save();
        return session;
      });
    }, function (e) { signOut(); throw e; });
    refreshing.then(function () { refreshing = null; }, function () { refreshing = null; });
    return refreshing;
  }

  function isAuthError(e) {
    const m = String((e && e.message) || '');
    return /jwt|expired|401|unauthor|token/i.test(m);
  }

  async function withAuth(fn) {
    try { return await fn(); }
    catch (e) {
      if (isAuthError(e) && session && session.refresh) { await refreshSession(); return await fn(); }
      throw e;
    }
  }

  const PULLKEY = 'screens-lastpull-v1';

  async function pull() {
    if (!ready() || !hasSession()) throw new Error('مفيش نت');
    return withAuth(pullOnce);
  }

  async function pullOnce() {
    let since = null;
    try { since = localStorage.getItem(PULLKEY); } catch (e) {}
    let q = '/rest/v1/' + encodeURIComponent(cfg.table) +
      '?app=eq.' + encodeURIComponent(cfg.app) +
      '&select=id,kind,entity_id,payload,at,user_name,device&order=at.asc&limit=5000';
    /* سحب تفاضلي: الجديد بس بعد أول مرة (هامش 6 ساعات) */
    if (since) {
      const from = new Date(new Date(since).getTime() - 6 * 3600 * 1000).toISOString();
      q += '&at=gt.' + encodeURIComponent(from);
    }
    const rows = await api(q, { headers: headers() });
    const list = Array.isArray(rows) ? rows : [];
    let maxAt = since;
    for (const r of list) if (r && r.at && (!maxAt || r.at > maxAt)) maxAt = r.at;
    if (maxAt) { try { localStorage.setItem(PULLKEY, maxAt); } catch (e) {} }
    return list;
  }

  async function push(list) {
    if (!ready() || !hasSession()) throw new Error('مفيش نت');
    if (!list || !list.length) return true;
    return withAuth(function () { return pushOnce(list); });
  }

  async function pushOnce(list) {
    const rows = list.map(e => ({
      id: e.id,
      app: cfg.app,
      kind: e.kind,
      entity_id: e.entity_id || null,
      payload: e.payload || {},
      at: e.at,
      user_name: e.user || null,
      device: e.device || null
    }));
    try {
      await api('/rest/v1/' + encodeURIComponent(cfg.table), {
        method: 'POST',
        headers: headers({ Prefer: 'return=minimal' }),
        body: JSON.stringify(rows)
      });
    } catch (e) {
      /* لو الحركة اترفعت قبل كده (إعادة محاولة بعد قطع نت) السيرفر بيرفض التكرار — دي مش مشكلة */
      const m = String((e && e.message) || '');
      if (!(m.indexOf('duplicate') >= 0 || m.indexOf('23505') >= 0 || m.indexOf('409') >= 0)) throw e;
    }
    return true;
  }

  load();

  return {
    cfg, ready, hasSession, userName, signIn, signOut, pull, push, toEmail,
    refreshSession: refreshSession, isAuthError: isAuthError,
    get lastSync() { return lastSync; },
    set lastSync(v) { lastSync = v; }
  };
})();
