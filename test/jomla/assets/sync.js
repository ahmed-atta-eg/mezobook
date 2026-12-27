/* جملة — طبقة المزامنة: سجل حوادث (append-only) + كاش محلي + مزامنة مع السيرفر
   القاعدة: مفيش سطر بيتكتب فوقه سطر. كل تعديل حادثة بتاريخها ومين عملها. */
'use strict';
var JomlaSync = (function () {
  var CFG = { url: (window.JOMLA_SUPABASE_URL || ''), anon: (window.JOMLA_SUPABASE_ANON || '') };
  /* الدفتر الجديد: حوادث باسم جديد وكاش جديد — حوادث وبيانات الدفتر القديم (jomla) بتفضل مكانها زي ما هي */
  var K = { events: 'jomla2test-events-v1', session: 'jomla2test-session-v2', db: 'jomla2test-db-v1', migrated: 'jomla2test-migrated' };
  var OLD = { added: 'jomla-added', edits: 'jomla-item-edits', fresh: 'jomla-new-items', sales: 'jomla-added-sales', returns: 'jomla-added-returns' };
  var APP = 'jomla2-test';
  var OLD_APP = 'jomla';        /* الدفتر القديم: بيتقرأ مرة واحدة بس عشان نبني منه الرصيد الافتتاحي */
  var events = [], session = null, lastSync = null, listeners = [], timer = null, busy = false, lastErr = null;
  var storageOk = true, storageRescue = false, rejected = [];
  var K_RESCUE = 'jomla2test-outbox-rescue';
  var K_PULL = 'jomla2test-lastpull';

  function deviceId() {
    var d = null;
    try { d = localStorage.getItem('jomla2test-device'); if (!d) { d = 'dev-' + Math.random().toString(36).slice(2, 8); localStorage.setItem('jomla2test-device', d); } } catch (e) { d = 'dev'; }
    return d;
  }
  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }
  function nowISO() { return new Date().toISOString(); }
  function readJSON(k, dflt) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : dflt; } catch (e) { return dflt; } }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }

  /* مفتاح ثابت للفاتورة: الفواتير الجديدة ليها id، والقديمة بيتكوّن ليها مفتاح من بياناتها */
  function invKey(r) {
    if (!r) return '';
    if (r.id) return r.id;
    return 'L' + (r.supplier || r.customer || '') + '|' + (r.savedAt || '') + '|' + (r.n === undefined || r.n === null ? '' : r.n);
  }

  /* الإجمالي بيتحسب من البنود دايمًا. الرقم المخزّن بيتبقى للمقارنة بس،
     ولو مختلف بنحتفظ بالقيمة القديمة في _storedTotal عشان تظهر للمراجعة. */
  function fixTotal(row) {
    if (!row || !row.lines || !row.lines.length) return row;
    var sum = 0;
    for (var i = 0; i < row.lines.length; i++) sum += (+row.lines[i].total || 0);
    sum = Math.round(sum * 100) / 100;
    /* صف جاي من الشيت: فيه عمود computed (مجموع البنود) وعمود total (الرقم المعتمد في الشيت).
       الرقم المعتمد بيتساب زي ما هو، وبنحتفظ بالفرق للمراجعة بس — ممنوع نكتب فوق رقم الشيت. */
    if (typeof row.computed === 'number') {
      row._linesSum = sum;
      if (Math.abs(row.computed - sum) > 0.01) row._linesMismatch = true;
      return row;
    }
    if (typeof row.total === 'number' && Math.abs(row.total - sum) > 0.01) row._storedTotal = row.total;
    row.total = sum;
    return row;
  }

  /* ---------- تقليل الحوادث إلى حالة ---------- */
  function reduce(list) {
    var out = { added: [], addedSales: [], addedReturns: [], payments: [], itemEdits: {}, newItems: [] };
    var dead = {};
    var i, e, d;
    for (i = 0; i < list.length; i++) {
      e = list[i]; d = e.data || {};
      if (e.kind === 'invoice.add') { if (d.type === 'sale') out.addedSales.push(fixTotal(d.row)); else out.added.push(fixTotal(d.row)); }
      else if (e.kind === 'return.add') { out.addedReturns.push(d.ret); }
      else if (e.kind === 'payment.add') { if (d.pay) out.payments.push(d.pay); }
      else if (e.kind === 'return.delete') { dead[d.id] = 1; }
      else if (e.kind === 'item.new') { out.newItems.unshift(Object.assign({}, d.row)); }
    }
    /* تعديل فاتورة أو حذفها: بيتم على السطور المستخرجة، والحساب كله بيتحسب من الحوادث */
    var deadInv = {};
    for (i = 0; i < list.length; i++) {
      e = list[i]; d = e.data || {};
      if (e.kind === 'invoice.edit') {
        var pool = d.type === 'sale' ? out.addedSales : out.added;
        for (var t = 0; t < pool.length; t++) {
          if (invKey(pool[t]) === d.id) { pool[t] = fixTotal(Object.assign({}, pool[t], d.row)); break; }
        }
      } else if (e.kind === 'invoice.delete') {
        deadInv[d.id] = 1;
      }
    }
    if (Object.keys(deadInv).length) {
      out.added = out.added.filter(function (r) { return !deadInv[invKey(r)]; });
      out.addedSales = out.addedSales.filter(function (r) { return !deadInv[invKey(r)]; });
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
  function save() {
    sortEvents();
    /* نسخة الإنقاذ بتتكتب الأول وبتفضل موجودة: هي الشغل اللي لسه ما وصلش السيرفر */
    var uns = [];
    for (var i = 0; i < events.length; i++) if (!events[i].synced) uns.push(events[i]);
    var rescueOk = writeJSON(K_RESCUE, uns);
    var ok = writeJSON(K.events, events);
    storageOk = ok;
    storageRescue = rescueOk;
    if (!ok) lastErr = 'storage_full';
    if (ok && !uns.length && rescueOk) { try { localStorage.removeItem(K_RESCUE); storageRescue = false; } catch (e) {} }
    idbFlush();
  }
  function emit() {
    var st = reduce(events);
    for (var i = 0; i < listeners.length; i++) { try { listeners[i](st); } catch (e) {} }
    updateBadge();
  }

  /* ---------- تسجيل تعديل جديد ---------- */
  function commit(kind, data) {
    var ev = { id: uid(), ts: nowISO(), actor: (session && session.actor) || 'local', kind: kind, data: data, synced: false };
    events.push(ev);
    save();
    emit();
    pushSoon();
    return ev;
  }

  /* ---------- خزنة IndexedDB: مساحة أكبر بكتير من localStorage ---------- */
  var IDB_NAME = 'mezobook-jomla-test', IDB_STORE = 'events', idbDb = null, idbTimer = null;
  function idbOpen() {
    if (idbDb) return Promise.resolve(idbDb);
    if (!window.indexedDB) return Promise.reject(new Error('no_idb'));
    return new Promise(function (res, rej) {
      var req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE, { keyPath: 'id' });
      };
      req.onsuccess = function () { idbDb = req.result; res(idbDb); };
      req.onerror = function () { rej(req.error || new Error('idb_open')); };
    });
  }
  function idbPutMany(list) {
    if (!list || !list.length) return Promise.resolve(0);
    return idbOpen().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(IDB_STORE, 'readwrite'), st = tx.objectStore(IDB_STORE);
        for (var i = 0; i < list.length; i++) st.put(list[i]);
        tx.oncomplete = function () { res(list.length); };
        tx.onerror = function () { rej(tx.error || new Error('idb_write')); };
      });
    });
  }
  function idbAll() {
    return idbOpen().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(IDB_STORE, 'readonly'), st = tx.objectStore(IDB_STORE), out = [];
        var r = st.openCursor();
        r.onsuccess = function () { var c = r.result; if (c) { out.push(c.value); c.continue(); } else res(out); };
        r.onerror = function () { rej(r.error || new Error('idb_read')); };
      });
    });
  }
  /* بعد الفتح: نضيف أي حادثة موجودة في الخزنة ومش موجودة في الذاكرة */
  function idbRestore() {
    return idbAll().then(function (rows) {
      if (!rows || !rows.length) return 0;
      var have = {}, i;
      for (i = 0; i < events.length; i++) have[events[i].id] = 1;
      var added = 0;
      for (i = 0; i < rows.length; i++) if (!have[rows[i].id]) { events.push(rows[i]); added++; }
      if (added) { sortEvents(); emit(); }
      return added;
    }).catch(function () { return 0; });
  }
  /* مزامنة الخزنة في الخلفية */
  function idbFlush() {
    if (idbTimer) return;
    idbTimer = setTimeout(function () {
      idbTimer = null;
      var uns = [], i;
      for (i = 0; i < events.length; i++) if (!events[i].synced || i >= events.length - 50) uns.push(events[i]);
      idbPutMany(uns).catch(function () {});
    }, 300);
  }

  /* ---------- الحالة والواجهة ---------- */
  function state() { return reduce(events); }
  function onChange(fn) { listeners.push(fn); }
  function pending() { var n = 0; for (var i = 0; i < events.length; i++) if (!events[i].synced && !events[i].rejected) n++; return n; }
  function status() { return { online: navigator.onLine, lastSync: lastSync, pending: pending(), loggedIn: !!session, err: lastErr, server: !!CFG.url, storage: storageOk ? 'ok' : (storageRescue ? 'rescued' : 'full'), rejected: rejected.length }; }

  var badgeEl = null;
  function fmtTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  /* ---------- قايمة "محتاج مراجعة" — لأحمد بس ---------- */
  var OWNER = 'ahmedatta';
  function isOwner() {
    if (session && String(session.actor || '').toLowerCase() === OWNER) return true;
    /* لو الجلسة خلصت، بنعتمد على صاحب الحركات المسجلة على الجهاز */
    for (var i = events.length - 1; i >= 0; i--) {
      var u = String((events[i] && events[i].actor) || '').toLowerCase();
      if (u) return u === OWNER;
    }
    return false;
  }
  function fmtWhen(iso) {
    if (!iso) return '';
    try { var d = new Date(iso); return d.toLocaleDateString('ar-EG') + ' ' + fmtTime(iso); } catch (e) { return iso; }
  }
  /* تحويل رفض السيرفر لجملة عربية يفهمها صاحب المحل، والتفاصيل التقنية تحت زرار */
  function humanReason(reason) {
    var raw = String(reason || '');
    var low = raw.toLowerCase();
    function has(x) { return low.indexOf(x) >= 0; }
    var title = 'السيرفر رفض الحركة', hint = 'جرّب ترفعها تاني. لو فضلت مرفوضة، ابعت التفاصيل.';
    if (has('foreign key')) {
      if (has('customer')) { title = 'العميل اللي في الحركة مش موجود'; hint = 'يمكن العميل اتشال أو اسمه اتغير. اختار العميل تاني وارفعها.'; }
      else if (has('item') || has('product')) { title = 'الصنف اللي في الحركة مش موجود'; hint = 'يمكن الصنف اتشال أو اسمه اتغير. اختار الصنف تاني وارفعها.'; }
      else if (has('supplier')) { title = 'المورد اللي في الحركة مش موجود'; hint = 'اختار المورد تاني وارفعها.'; }
      else { title = 'فيه حاجة مربوطة بالحركة دي مش موجودة'; hint = 'اتأكد من العميل والصنف في الحركة وارفعها تاني.'; }
    } else if (has('invalid input syntax') || has('out of range') || has('numeric')) {
      title = 'فيه رقم مكتوب بشكل مش مفهوم'; hint = 'راجع خانات الأرقام (الكمية أو السعر) وارفعها تاني.';
    } else if (has('not-null') || has('null value')) {
      title = 'فيه خانة أساسية فاضية'; hint = 'كمّل الخانة الناقصة وارفعها تاني.';
    } else if (has('duplicate key') || has('unique constraint') || has('already exists')) {
      title = 'الحركة دي متسجلة قبل كده'; hint = 'مش محتاجة تترفع تاني. لو مش متأكد راجعها الأول.';
    } else if (has('permission denied') || has('row-level security') || has('rls')) {
      title = 'الحساب مش مسموح له بالحركة دي'; hint = 'سجّل الدخول تاني، ولو فضلت، الحساب محتاج صلاحية.';
    } else if (has('jwt') || has('expired') || has('401')) {
      title = 'الجلسة انتهت'; hint = 'سجّل الدخول من جديد وهترفع لوحدها.';
    } else if (/^5\d\d/.test(raw.trim())) {
      title = 'مشكلة مؤقتة في السيرفر'; hint = 'مش غلطتك. جرّب ترفعها تاني بعد شوية.';
    } else if (has('timeout') || has('timed out') || has('network') || has('failed to fetch')) {
      title = 'السيرفر ماردش'; hint = 'النت كان ضعيف. جرّب ترفعها تاني بعد شوية.';
    }
    return { title: title, hint: hint, tech: raw };
  }

  function kindLabel(k) {
    var m = {
      'invoice.add': 'فاتورة', 'invoice.edit': 'تعديل فاتورة', 'invoice.delete': 'حذف فاتورة',
      'return.add': 'مرتجع', 'return.delete': 'حذف مرتجع', 'payment.add': 'دفعة',
      'item.new': 'صنف جديد', 'item.edit': 'تعديل صنف', 'item.new.edit': 'تعديل صنف جديد'
    };
    return m[k] || k;
  }
  function closeReview() {
    var el = document.getElementById('mb-review');
    if (el) el.parentNode.removeChild(el);
  }
  function openReview() {
    closeReview();
    var list = rejectedList();
    var box = document.createElement('div');
    box.id = 'mb-review';
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(15,23,42,.55);display:flex;align-items:flex-start;justify-content:center;padding:24px;overflow:auto;direction:rtl;font-family:inherit';
    var card = document.createElement('div');
    card.style.cssText = 'background:#fff;border-radius:16px;max-width:640px;width:100%;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,.25)';
    var h = document.createElement('div');
    h.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:12px';
    var t = document.createElement('div');
    t.style.cssText = 'font-weight:700;font-size:18px;color:#0F172A';
    t.textContent = 'محتاج مراجعة (' + list.length + ')';
    var x = document.createElement('button');
    x.type = 'button'; x.textContent = '×';
    x.style.cssText = 'border:0;background:#F1F5F9;border-radius:10px;width:34px;height:34px;font-size:22px;cursor:pointer;color:#334155';
    x.onclick = closeReview;
    h.appendChild(t); h.appendChild(x); card.appendChild(h);
    if (!list.length) {
      var empty = document.createElement('div');
      empty.style.cssText = 'color:#64748B;padding:16px 0';
      empty.textContent = 'مفيش حاجة محتاجة مراجعة.';
      card.appendChild(empty);
    }
    for (var i = 0; i < list.length; i++) {
      (function (item) {
        var row = document.createElement('div');
        row.style.cssText = 'border:1px solid #E2E8F0;border-radius:12px;padding:12px;margin-bottom:10px';
        var l1 = document.createElement('div');
        l1.style.cssText = 'font-weight:600;color:#0F172A;margin-bottom:4px';
        l1.textContent = kindLabel(item.kind) + ' — ' + fmtWhen(item.ts);
        var hr = humanReason(item.reason);
        var l2 = document.createElement('div');
        l2.style.cssText = 'color:#0F172A;font-size:14px;margin-bottom:4px';
        l2.textContent = hr.title;
        var l3 = document.createElement('div');
        l3.style.cssText = 'color:#64748B;font-size:13px;margin-bottom:8px';
        l3.textContent = hr.hint;
        var tech = document.createElement('pre');
        tech.style.cssText = 'display:none;margin-top:8px;direction:ltr;text-align:left;color:#475569;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:8px;font-size:11px;margin:0 0 8px;white-space:pre-wrap;word-break:break-word';
        tech.textContent = hr.tech;
        var det = document.createElement('button');
        det.type = 'button'; det.textContent = 'تفاصيل';
        det.style.cssText = 'display:block;border:0;background:transparent;color:#64748B;font-size:12px;cursor:pointer;padding:0;margin:0 0 10px;text-decoration:underline';
        det.onclick = function () { tech.style.display = tech.style.display === 'none' ? 'block' : 'none'; };
        var b = document.createElement('button');
        b.type = 'button'; b.textContent = 'جرّب ترفعها تاني';
        b.style.cssText = 'border:0;background:#0F766E;color:#fff;border-radius:10px;padding:8px 14px;font-size:14px;cursor:pointer';
        b.onclick = function () { retryRejected(); closeReview(); updateBadge(); };
        row.appendChild(l1); row.appendChild(l2); row.appendChild(l3); row.appendChild(det); row.appendChild(tech); row.appendChild(b);
        card.appendChild(row);
      })(list[i]);
    }
    box.appendChild(card);
    document.body.appendChild(box);
  }
  function reviewChip() {
    var el = document.getElementById('mb-review-chip');
    var n = rejected.length;
    if (!n || !isOwner()) { if (el) el.parentNode.removeChild(el); return; }
    if (!el) {
      el = document.createElement('button');
      el.id = 'mb-review-chip';
      el.type = 'button';
      el.style.cssText = 'position:fixed;bottom:44px;left:12px;z-index:2147482000;border:0;border-radius:999px;background:#B91C1C;color:#fff;padding:8px 14px;font-size:13px;font-family:inherit;cursor:pointer;box-shadow:0 6px 18px rgba(185,28,28,.35);direction:rtl';
      el.onclick = openReview;
      document.body.appendChild(el);
    }
    el.textContent = n + ' محتاج مراجعة';
  }

  function updateBadge() {
    try { reviewChip(); } catch (e) {}
    var el = document.getElementById('sync-badge');
    if (!el) return;
    var st = status();
    var txt, cls;
    if (st.storage !== 'ok') { txt = st.storage === 'rescued' ? 'الجهاز مليان · الشغل محفوظ مؤقتًا' : 'الجهاز مليان · امسح مساحة'; cls = 'err'; }
    else if (!st.server) { txt = 'محفوظ على الجهاز'; cls = 'local'; }
    else if (!st.online) { txt = 'مش متصل · ' + (st.pending ? st.pending + ' مستني' : 'محفوظ على الجهاز') + (st.lastSync ? ' · آخر مزامنة ' + fmtTime(st.lastSync) : ''); cls = 'off'; }
    else if (!st.loggedIn) { txt = 'مش مسجل · البيانات على الجهاز'; cls = 'err'; }
    else if (st.err) { txt = /401|invalid|session|jwt|token/i.test(String(st.err)) ? 'مش متزامن · سجّل الدخول' : 'مش متزامن · هيحاول تاني'; cls = 'err'; }
    else if (st.rejected) { txt = st.rejected + ' محتاج مراجعة'; cls = 'err'; }
    else if (st.pending) { txt = 'بيزامن… ' + st.pending; cls = 'sync'; }
    else if (!st.lastSync) { txt = 'متزامن'; cls = 'on'; }
    else { txt = 'متزامن · آخر مزامنة ' + fmtTime(st.lastSync); cls = 'on'; }
    el.className = 'sync-badge ' + cls;
    el.textContent = txt;
    el.title = st.err ? String(st.err).slice(0, 200) : '';
    try { reviewChip(); } catch (e) {}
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
        /* محاولة تانية بعد لحظة قبل ما نقفل الجلسة (نت ضعيف أو الجهاز التاني جدّد في نفس اللحظة) */
        return new Promise(function (res) { setTimeout(res, 900); }).then(function () {
          return fetch(CFG.url + '/auth/v1/token?grant_type=refresh_token', {
            method: 'POST', headers: { 'apikey': CFG.anon, 'Content-Type': 'application/json' },
            body: JSON.stringify({ refresh_token: tok0 })
          });
        }).then(function (r2) {
          if (!r2.ok) { session = null; saveSession(); throw new Error('session_expired'); }
          return r2.json();
        });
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
    /* سحب تفاضلي: بنجيب الجديد بس. أول مرة بنجيب الكل، وبعد كده من آخر وقت شفناه
       (بنرجع 6 ساعات لورا كهامش أمان لو ساعة جهاز مش مضبوطة). */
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
  function pullApp(name) {
    var q = '/rest/v1/events?app=eq.' + encodeURIComponent(name) + '&select=id,kind,payload,at,user_name&order=at.asc&limit=20000';
    return api(q, { auth: true }).then(function (rows) {
      return (rows || []).map(function (r) { return { id: r.id, ts: r.at, actor: r.user_name, kind: r.kind, data: r.payload, synced: true }; });
    });
  }
  function rowOf(e) {
    return { id: e.id, app: APP, kind: e.kind, entity_id: (e.data && (e.data.id || e.data.key)) || null,
      payload: e.data || {}, at: e.ts, user_name: e.actor, device: deviceId() };
  }
  function postRows(rows) {
    return api('/rest/v1/events', {
      method: 'POST', auth: true, retry: false,
      headers: { 'Prefer': 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify(rows)
    });
  }
  function pushOneByOne(out) {
    var i = 0, sent = 0;
    function step() {
      if (i >= out.length) return Promise.resolve(sent);
      var ev = out[i++];
      return postRows([rowOf(ev)]).then(function () {
        ev.synced = true; sent++; save(); return step();
      }, function (err) {
        var msg = err && err.message ? err.message : String(err);
        if (/^(401|403|408|429)/.test(msg) || !/^4[0-9][0-9]/.test(msg)) throw err;
        ev.synced = false;
        ev.rejected = { at: nowISO(), reason: msg.slice(0, 200) };
        if (rejected.indexOf(ev.id) < 0) rejected.push(ev.id);
        save();
        return step();
      });
    }
    return step();
  }
  function push() {
    var out = [];
    for (var i = 0; i < events.length; i++) if (!events[i].synced) out.push(events[i]);
    if (!out.length) return Promise.resolve(0);
    return postRows(out.map(rowOf)).then(function () {
      for (var j = 0; j < out.length; j++) out[j].synced = true;
      save();
      return out.length;
    }, function (err) {
      var msg = err && err.message ? err.message : String(err);
      if (!/^4[0-9][0-9]/.test(msg) || /^(401|403|408|429)/.test(msg)) throw err;
      return pushOneByOne(out);
    });
  }
  function rejectedList() {
    var out = [];
    for (var i = 0; i < events.length; i++) if (events[i].rejected) out.push({ id: events[i].id, kind: events[i].kind, ts: events[i].ts, actor: events[i].actor, reason: events[i].rejected.reason, at: events[i].rejected.at, data: events[i].data });
    return out;
  }
  function retryRejected() {
    var n = 0;
    for (var i = 0; i < events.length; i++) if (events[i].rejected) { delete events[i].rejected; n++; }
    rejected = []; save(); pushSoon();
    return n;
  }
  function withTimeout(p, ms, label) {
    return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout:' + (label || ''))); }, ms); })]);
  }
  var lastPullAt = 0;
  function sync(forcePull) {
    if (!CFG.url || !session || busy) return Promise.resolve(null);
    busy = true;
    var doPull = !!forcePull || (Date.now() - lastPullAt > 30000);
    if (doPull) lastPullAt = Date.now();
    /* لو الرفع علّق، الشارة ما تفضلش على "بيزامن" للأبد */
    var watchdog = setTimeout(function () {
      if (busy) { busy = false; lastErr = 'timeout'; updateBadge(); }
    }, 30000);
    return withTimeout(ensureToken(), 15000, 'token')
      .then(function () { return withTimeout(push(), 25000, 'push'); })
      .then(function () { return doPull ? withTimeout(pull(), 25000, 'pull') : null; })
      .then(function () {
        clearTimeout(watchdog);
        lastSync = nowISO(); lastErr = null; busy = false; emit(); return lastSync;
      }).catch(function (err) {
        clearTimeout(watchdog);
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
    var rescue = readJSON(K_RESCUE, null);
    if (rescue && rescue.length) {
      var have = {};
      for (var r = 0; r < events.length; r++) have[events[r].id] = 1;
      for (var q = 0; q < rescue.length; q++) if (!have[rescue[q].id]) events.push(rescue[q]);
    }
    for (var z = 0; z < events.length; z++) if (events[z].rejected && rejected.indexOf(events[z].id) < 0) rejected.push(events[z].id);
    session = readJSON(K.session, null);
    sortEvents();
    idbRestore();
    try { updateBadge(); } catch (e) {}
    migrate();
    return events.length;
  }
  function logout() { session = null; writeJSON(K.session, null); }

  return {
    init: init, commit: commit, state: state, onChange: onChange, status: status, start: start,
    login: login, logout: logout, sync: sync, uid: uid, cacheDb: cacheDb, cachedDb: cachedDb,
    hasSession: function () { return !!session; }, refreshNow: function () { return ensureToken().catch(function () { return refresh(); }); }, configValue: configValue, payload: payload, events: function () { return events.slice(); },
    pullApp: pullApp, reduceEvents: reduce, invKey: invKey, OLD_APP: OLD_APP,
    rejected: rejectedList, retryRejected: retryRejected, idbRestore: idbRestore, idbFlush: idbFlush, humanReason: humanReason
  };
})();
