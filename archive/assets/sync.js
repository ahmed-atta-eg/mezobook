/* جملة — طبقة المزامنة: سجل حوادث (append-only) + كاش محلي + مزامنة مع السيرفر
   القاعدة: مفيش سطر بيتكتب فوقه سطر. كل تعديل حادثة بتاريخها ومين عملها. */
'use strict';
var JomlaSync = (function () {
  var CFG = { url: (window.JOMLA_SUPABASE_URL || ''), anon: (window.JOMLA_SUPABASE_ANON || '') };
  var K = { events: 'jomla-events-v2', session: 'jomla-session-v2', db: 'jomla-db-cache-v2', migrated: 'jomla-migrated-v2' };
  var OLD = { added: 'jomla-added', edits: 'jomla-item-edits', fresh: 'jomla-new-items', sales: 'jomla-added-sales', returns: 'jomla-added-returns' };
  var APP = 'jomla';
  var K_PULL = 'archive-lastpull-v1';
  var lastPullAt = 0;
  var events = [], session = null, lastSync = null, listeners = [], timer = null, busy = false, lastErr = null;

  function deviceId() {
    var d = null;
    try { d = localStorage.getItem('jomla-device'); if (!d) { d = 'dev-' + Math.random().toString(36).slice(2, 8); localStorage.setItem('jomla-device', d); } } catch (e) { d = 'dev'; }
    return d;
  }
  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }
  function nowISO() { return new Date().toISOString(); }
  function readJSON(k, dflt) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : dflt; } catch (e) { return dflt; } }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }

  /* ---------- تقليل الحوادث إلى حالة ---------- */
  function reduce(list) {
    var out = { added: [], addedSales: [], addedReturns: [], payments: [], itemEdits: {}, newItems: [] };
    var dead = {};
    var i, e, d;
    for (i = 0; i < list.length; i++) {
      e = list[i]; d = e.data || {};
      if (e.kind === 'invoice.add') { if (d.type === 'sale') out.addedSales.push(d.row); else out.added.push(d.row); }
      else if (e.kind === 'return.add') { out.addedReturns.push(d.ret); }
      else if (e.kind === 'payment.add') { if (d.pay) out.payments.push(d.pay); }
      else if (e.kind === 'return.delete') { dead[d.id] = 1; }
      else if (e.kind === 'item.new') { out.newItems.unshift(Object.assign({}, d.row)); }
    }
    var kept = [];
    for (i = 0; i < out.addedReturns.length; i++) {
      var r = out.addedReturns[i], rid = r.id || String(r.savedAt || '');
      if (!dead[rid]) kept.push(r);
    }
    out.addedReturns = kept;
    for (i = 0; i < list.length; i++) {
      e = list[i]; d = e.data || {};
      if (e.kind === 'item.edit') {
        var key = String(d.key || '');
        if (key.charAt(0) === 'n') {
          var idx = +key.slice(1);
          if (out.newItems[idx]) out.newItems[idx] = Object.assign({}, out.newItems[idx], d.row);
        } else { out.itemEdits[+key.slice(1)] = d.row; }
      } else if (e.kind === 'item.new.edit') {
        for (var j = 0; j < out.newItems.length; j++) if (out.newItems[j]._id === d.id) out.newItems[j] = Object.assign({}, out.newItems[j], d.row);
      }
    }
    return out;
  }

  function sortEvents() {
    events.sort(function (a, b) { return (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : (a.id < b.id ? -1 : 1)); });
  }
  function save() { sortEvents(); writeJSON(K.events, events); }
  function emit() {
    var st = reduce(events);
    for (var i = 0; i < listeners.length; i++) { try { listeners[i](st); } catch (e) {} }
    updateBadge();
  }

  /* ---------- تسجيل تعديل جديد ---------- */
  /* نسخة الأرشيف: الكتابة مقفولة في الكود نفسه — مش مخفية في الواجهة بس.
     مفيش حادثة بتتسجل، ومفيش حاجة بتترفع للسيرفر، فحتى لو حد لعب في الكونسول مفيش مسار كتابة جوه التطبيق. */
  function commit(kind, data) {
    throw new Error('archive_read_only');
  }

  /* ---------- الحالة والواجهة ---------- */
  function state() { return reduce(events); }
  function onChange(fn) { listeners.push(fn); }
  function pending() { var n = 0; for (var i = 0; i < events.length; i++) if (!events[i].synced) n++; return n; }
  function status() { return { online: navigator.onLine, lastSync: lastSync, pending: pending(), loggedIn: !!session, err: lastErr, server: !!CFG.url }; }

  var badgeEl = null;
  function fmtTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function updateBadge() {
    var el = document.getElementById('sync-badge');
    if (!el) return;
    var st = status();
    var txt, cls;
    if (!st.server) { txt = 'محفوظ على الجهاز'; cls = 'local'; }
    else if (!st.online) { txt = 'أوفلاين · ' + (st.pending ? st.pending + ' مستني' : 'محفوظ على الجهاز'); cls = 'off'; }
    else if (!st.loggedIn) { txt = 'مش مسجل · البيانات على الجهاز'; cls = 'err'; }
    else if (st.err) { txt = /401|invalid|session|jwt|token/i.test(String(st.err)) ? 'مش متزامن · سجّل الدخول' : 'مش متزامن · هيحاول تاني'; cls = 'err'; }
    else if (st.pending) { txt = 'بزامن… ' + st.pending; cls = 'sync'; }
    else if (!st.lastSync) { txt = 'بيتصل…'; cls = 'sync'; }
    else { txt = 'متصل · آخر مزامنة ' + fmtTime(st.lastSync); cls = 'on'; }
    el.className = 'sync-badge ' + cls;
    el.textContent = txt;
    el.title = st.err ? String(st.err).slice(0, 200) : '';
  }

  /* ---------- السيرفر ---------- */
  function api(path, opts) {
    opts = opts || {};
    var headers = Object.assign({ 'apikey': CFG.anon, 'Content-Type': 'application/json' }, opts.headers || {});
    if (session && session.access_token) headers['Authorization'] = 'Bearer ' + session.access_token;
    if (!opts.auth) delete headers['Authorization'];
    return fetch(CFG.url + path, { method: opts.method || 'GET', headers: headers, body: opts.body }).then(function (r) {
      if (r.status === 401 && opts.retry !== false) { return refresh().then(function () { return api(path, Object.assign({}, opts, { retry: false })); }); }
      if (!r.ok) return r.text().then(function (t) { throw new Error(r.status + ' ' + t.slice(0, 200)); });
      var ct = r.headers.get('content-type') || '';
      return ct.indexOf('json') >= 0 ? r.json() : r.text();
    });
  }
  function saveSession() { writeJSON(K.session, session); }

  function login(username, password) {
    var email = String(username || '').trim().toLowerCase() + '@mezobook.app';
    return fetch(CFG.url + '/auth/v1/token?grant_type=password', {
      method: 'POST', headers: { 'apikey': CFG.anon, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: password })
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error(t.indexOf('invalid') >= 0 ? 'bad_credentials' : (r.status + ' ' + t.slice(0, 160))); });
      return r.json();
    }).then(function (tok) {
      session = {
        access_token: tok.access_token, refresh_token: tok.refresh_token,
        expires_at: Date.now() + ((tok.expires_in || 3600) * 1000), actor: String(username || '').trim().toLowerCase()
      };
      saveSession(); updateBadge();
      return session;
    });
  }
  var refreshing = null;
  function refresh() {
    if (!session || !session.refresh_token) return Promise.reject(new Error('no_session'));
    if (refreshing) return refreshing;   /* طلب تجديد واحد بس في نفس الوقت */
    var tok0 = session.refresh_token;
    refreshing = fetch(CFG.url + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST', headers: { 'apikey': CFG.anon, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: tok0 })
    }).then(function (r) {
      if (!r.ok) {
        /* لو جلسة تانية جدّدت التوكن قبلنا، منمسحش الجلسة */
        if (session && session.refresh_token && session.refresh_token !== tok0 && session.expires_at && session.expires_at - 60000 > Date.now()) return session;
        session = null; saveSession(); throw new Error('session_expired');
      }
      return r.json();
    }).then(function (tok) {
      if (!tok) return session;
      session.access_token = tok.access_token; session.refresh_token = tok.refresh_token || session.refresh_token;
      session.expires_at = Date.now() + ((tok.expires_in || 3600) * 1000);
      saveSession(); return session;
    });
    refreshing.then(function () { refreshing = null; }, function () { refreshing = null; });
    return refreshing;
  }
  function ensureToken() {
    if (!session) return Promise.reject(new Error('no_session'));
    if (session.expires_at && session.expires_at - 60000 > Date.now()) return Promise.resolve(session);
    return refresh();
  }

  function pull() {
    /* الأرشيف قراءة فقط: بنجيب الجديد بس بعد أول مرة (هامش 6 ساعات لساعة الجهاز) */
    var since = null;
    try { since = localStorage.getItem(K_PULL); } catch (e) {}
    var q = '/rest/v1/events?app=eq.' + encodeURIComponent(APP) + '&select=id,kind,payload,at,user_name&order=at.asc&limit=20000';
    if (since) {
      var from = new Date(new Date(since).getTime() - 6 * 3600 * 1000).toISOString();
      q += '&at=gt.' + encodeURIComponent(from);
    }
    return api(q, { auth: true }).then(function (rows) {
      var maxAt = since;
      for (var m = 0; m < (rows || []).length; m++) if (!maxAt || rows[m].at > maxAt) maxAt = rows[m].at;
      if (maxAt) { try { localStorage.setItem(K_PULL, maxAt); } catch (e) {} }
      var byId = {}, i;
      for (i = 0; i < events.length; i++) byId[events[i].id] = events[i];
      var added = 0;
      for (i = 0; i < (rows || []).length; i++) {
        var r = rows[i];
        if (byId[r.id]) { byId[r.id].synced = true; continue; }
        events.push({ id: r.id, ts: r.at, actor: r.user_name, kind: r.kind, data: r.payload, synced: true });
        added++;
      }
      if (added) save();
      return added;
    });
  }
  function push() {
    return Promise.resolve(0);   /* الأرشيف مبيبعتش ولا بيرفع حاجة */
  }
  function pushDisabled() {
    var out = [];
    for (var i = 0; i < events.length; i++) if (!events[i].synced) out.push({
      id: events[i].id, app: APP, kind: events[i].kind, entity_id: (events[i].data && (events[i].data.id || events[i].data.key)) || null,
      payload: events[i].data || {}, at: events[i].ts, user_name: events[i].actor, device: deviceId()
    });
    if (!out.length) return Promise.resolve(0);
    return api('/rest/v1/events', {
      method: 'POST', auth: true, retry: false,
      headers: { 'Prefer': 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify(out)
    }).then(function () {
      var ids = {};
      for (var j = 0; j < out.length; j++) ids[out[j].id] = 1;
      for (var k = 0; k < events.length; k++) if (ids[events[k].id]) events[k].synced = true;
      save();
      return out.length;
    });
  }
  function sync(forcePull) {
    if (!CFG.url || !session || busy) return Promise.resolve(null);
    busy = true;
    var doPull = !!forcePull || (Date.now() - lastPullAt > 60000);
    if (doPull) lastPullAt = Date.now();
    return ensureToken().then(push).then(function () { return doPull ? pull() : null; }).then(function () {
      lastSync = nowISO(); lastErr = null; busy = false; emit(); return lastSync;
    }).catch(function (err) {
      busy = false; lastErr = err && err.message ? err.message : String(err); updateBadge(); return null;
    });
  }
  function pushSoon() { if (!CFG.url || !session) return; setTimeout(function () { sync(); }, 400); }

  function start() {
    if (!CFG.url) { updateBadge(); return; }
    window.addEventListener('online', function () { updateBadge(); sync(); });
    window.addEventListener('offline', updateBadge);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) sync(); });
    sync();
    if (timer) clearInterval(timer);
    timer = setInterval(function () { if (!document.hidden && navigator.onLine) sync(); }, 6000);
  }

  /* ---------- كاش البيانات الأساسية ---------- */
  function cacheDb(db) { writeJSON(K.db, db); }
  function cachedDb() { return readJSON(K.db, null); }

  /* ---------- نقل بيانات النسخة القديمة (مرة واحدة) ---------- */
  function migrate() {
    if (localStorage.getItem(K.migrated)) return 0;
    var added = readJSON(OLD.added, []), sales = readJSON(OLD.sales, []), rets = readJSON(OLD.returns, []);
    var edits = readJSON(OLD.edits, {}), fresh = readJSON(OLD.fresh, []);
    var n = 0, i;
    var base = Date.now() - 60000;
    function tsOf(k) { return new Date(base + (k * 7)).toISOString(); }
    for (i = 0; i < added.length; i++) { events.push({ id: uid(), ts: tsOf(n++), actor: 'migrate', kind: 'invoice.add', data: { type: 'purchase', row: added[i] }, synced: false }); }
    for (i = 0; i < sales.length; i++) { events.push({ id: uid(), ts: tsOf(n++), actor: 'migrate', kind: 'invoice.add', data: { type: 'sale', row: sales[i] }, synced: false }); }
    for (i = 0; i < rets.length; i++) { events.push({ id: uid(), ts: tsOf(n++), actor: 'migrate', kind: 'return.add', data: { ret: rets[i] }, synced: false }); }
    for (i = fresh.length - 1; i >= 0; i--) { var row = Object.assign({}, fresh[i]); if (!row._id) row._id = uid(); events.push({ id: uid(), ts: tsOf(n++), actor: 'migrate', kind: 'item.new', data: { row: row }, synced: false }); }
    var keys = Object.keys(edits || {});
    for (i = 0; i < keys.length; i++) { events.push({ id: uid(), ts: tsOf(n++), actor: 'migrate', kind: 'item.edit', data: { key: 'b' + keys[i], row: edits[keys[i]] }, synced: false }); }
    save();
    try { localStorage.setItem(K.migrated, nowISO()); } catch (e) {}
    return n;
  }

  function payload(name) {
    return ensureToken().then(function () {
      return api('/rest/v1/payloads?app=eq.' + encodeURIComponent(name) + '&select=enc', { auth: true });
    }).then(function (rows) { return rows && rows[0] ? rows[0].enc : null; });
  }

  function configValue(key) {
    return ensureToken().then(function () {
      return api('/rest/v1/app_config?select=value&key=eq.' + encodeURIComponent(key), { auth: true });
    }).then(function (rows) { return rows && rows[0] ? rows[0].value : null; });
  }

  function init() {
    events = readJSON(K.events, []);
    session = readJSON(K.session, null);
    sortEvents();
    migrate();
    return events.length;
  }
  function logout() { session = null; writeJSON(K.session, null); }

  return {
    init: init, commit: commit, state: state, onChange: onChange, status: status, start: start,
    login: login, logout: logout, sync: sync, uid: uid, cacheDb: cacheDb, cachedDb: cachedDb,
    hasSession: function () { return !!session; }, configValue: configValue, payload: payload, events: function () { return events.slice(); }
  };
})();
