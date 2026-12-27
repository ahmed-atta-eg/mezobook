/* حساب الشاشات — preview (counts only, editable) */
(() => {
'use strict';

const $  = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

const MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
const DAYS   = ['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
const KEY    = 'screentest-events-v1';
/* حادثة «صفّر كل حاجة» اللي اتضغطت بالغلط في 9 ديسمبر 2026 على جهاز تجريبي ومسحت دفتر الشاشات.
   اتشالت من السيرفر، وبنستثنيها هنا كمان عشان الأجهزة اللي عندها نسخة قديمة في الكاش ترجع تشوف الدفتر. */
const VOID_RESET = '6decd2ed-2603-47c2-8842-29c495ac2a19';

let entries = [];      // {id, m, q, d}
let payments = [];     // {id, d, n, note}
let events = [];       // كل الحركات — دي اللي بتتحفظ على الجهاز وبتتزامن
let syncing = false;
let mode = 'entry';    // sheet mode
let editingId = null;
let editingIds = null; // entries behind the line being edited in the log
let openDays = new Set();   // which date cards are open in the log
let openModels = new Set(); // which item rows are open in الأصناف
let logLinesMap = new Map();
let tab = 'add', logQuery = '', modelQuery = '';
let dirty = false;

/* ---------- helpers ---------- */
const fmt   = n => Number(n || 0).toLocaleString('en-US');
const norm  = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
const b64d  = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const esc   = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const parseISO = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const dayLabel = s => { const d = parseISO(s); return d.getDate() + ' ' + MONTHS[d.getMonth()]; };
const weekday  = s => DAYS[parseISO(s).getDay()];
const todayISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const uid = () => 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ---------- state: كل حركة بتتسجل كحادثة، والحساب بيتبني منها ---------- */
const DEVKEY = 'screentest-device-v1';
/* حماية الحفظ: لو مساحة الجهاز خلصت، الشغل اللي ما اترفعش بيتحفظ في نسخة إنقاذ، والمستخدم بيعرف */
const RESCUE = 'screentest-outbox-rescue';
let storageOk = true, storageRescue = false, rejected = [];


function deviceId() {
  try {
    let d = localStorage.getItem(DEVKEY);
    if (!d) {
      const kind = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 'موبايل' : 'لابتوب';
      d = kind + ' ' + Math.random().toString(36).slice(2, 5).toUpperCase();
      localStorage.setItem(DEVKEY, d);
    }
    return d;
  } catch (e) { return 'جهاز'; }
}

function newId() {
  try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
  return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function loadEvents() {
  let list = [];
  try {
    const a = JSON.parse(localStorage.getItem(KEY) || '[]');
    list = Array.isArray(a) ? a.filter(e => e && e.id !== VOID_RESET) : [];
  } catch (e) { list = []; }
  /* نسخة الإنقاذ: أي حركة لسه ما اترفعتش وضاعت من السجل الأساسي */
  try {
    const r = JSON.parse(localStorage.getItem(RESCUE) || '[]');
    if (Array.isArray(r) && r.length) {
      const have = new Set(list.map(e => e.id));
      r.forEach(function (e) { if (e && e.id && !have.has(e.id)) list.push(e); });
      list.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    }
  } catch (e) {}
  rejected = list.filter(e => e.rejected).map(e => e.id);
  return list;
}

function saveEvents() {
  const uns = events.filter(e => !e.synced);
  const synced = events.filter(e => e.synced).slice(-3000);
  const toSave = synced.concat(uns).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  let rescueOk = false;
  try { localStorage.setItem(RESCUE, JSON.stringify(uns)); rescueOk = true; } catch (e) { rescueOk = false; }
  let ok = false;
  try { localStorage.setItem(KEY, JSON.stringify(toSave)); ok = true; } catch (e) { ok = false; }
  storageOk = ok; storageRescue = rescueOk;
  if (!ok) { try { toast('الجهاز مليان — الشغل محفوظ مؤقتًا، امسح مساحة'); } catch (e) {} }
}

/* تحويل رفض السيرفر لجملة عربية، والتفاصيل التقنية تحت زرار */
function humanReason(reason) {
  const raw = String(reason || ''), low = raw.toLowerCase();
  const has = (x) => low.indexOf(x) >= 0;
  let title = 'السيرفر رفض الحركة', hint = 'جرّب ترفعها تاني. لو فضلت مرفوضة، ابعت التفاصيل.';
  if (has('foreign key')) { title = 'فيه حاجة مربوطة بالحركة دي مش موجودة'; hint = 'اتأكد من العميل والصنف في الحركة وارفعها تاني.'; }
  else if (has('invalid input syntax') || has('out of range') || has('numeric')) { title = 'فيه رقم مكتوب بشكل مش مفهوم'; hint = 'راجع خانات الأرقام (الكمية أو المبلغ) وارفعها تاني.'; }
  else if (has('not-null') || has('null value')) { title = 'فيه خانة أساسية فاضية'; hint = 'كمّل الخانة الناقصة وارفعها تاني.'; }
  else if (has('duplicate') || has('unique constraint') || has('23505') || has('409')) { title = 'الحركة دي متسجلة قبل كده'; hint = 'مش محتاجة تترفع تاني.'; }
  else if (has('permission denied') || has('row-level security')) { title = 'الحساب مش مسموح له بالحركة دي'; hint = 'سجّل الدخول تاني، ولو فضلت، الحساب محتاج صلاحية.'; }
  else if (has('jwt') || has('expired') || has('401')) { title = 'الجلسة انتهت'; hint = 'سجّل الدخول من جديد وهترفع لوحدها.'; }
  else if (/^5\d\d/.test(raw.trim())) { title = 'مشكلة مؤقتة في السيرفر'; hint = 'مش غلطتك. جرّب بعد شوية.'; }
  else if (has('timeout') || has('network') || has('failed to fetch') || has('مفيش نت')) { title = 'السيرفر ماردش'; hint = 'النت كان ضعيف. جرّب ترفعها تاني بعد شوية.'; }
  return { title, hint, tech: raw };
}

/* قايمة محتاج مراجعة — لأحمد بس */
function isOwner() {
  try { if (String((window.Cloud && Cloud.userName()) || '').toLowerCase() === 'ahmedatta') return true; } catch (e) {}
  /* لو الجلسة خلصت، بنعتمد على صاحب الحركات المسجلة على الجهاز */
  for (let i = events.length - 1; i >= 0; i--) {
    const u = String(events[i] && events[i].user || '').toLowerCase();
    if (u) return u === 'ahmedatta';
  }
  return false;
}
function rejectedList() {
  return events.filter(e => e.rejected).map(e => ({ id: e.id, kind: e.kind, at: e.at, reason: e.rejected.reason }));
}
function closeReview() {
  const el = document.getElementById('sc-review');
  if (el && el.parentNode) el.parentNode.removeChild(el);
}
function openReview() {
  closeReview();
  const list = rejectedList();
  const box = document.createElement('div');
  box.id = 'sc-review';
  box.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(15,23,42,.55);display:flex;align-items:flex-start;justify-content:center;padding:20px;overflow:auto;direction:rtl;font-family:inherit';
  const card = document.createElement('div');
  card.style.cssText = 'background:#fff;border-radius:16px;max-width:620px;width:100%;padding:18px;box-shadow:0 20px 60px rgba(0,0,0,.25)';
  const h = document.createElement('div');
  h.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;font-weight:700;font-size:17px;color:#0F172A';
  h.textContent = 'محتاج مراجعة (' + list.length + ')';
  const x = document.createElement('button');
  x.type = 'button'; x.textContent = '×';
  x.style.cssText = 'border:0;background:#F1F5F9;border-radius:10px;width:32px;height:32px;font-size:20px;cursor:pointer;color:#334155';
  x.onclick = closeReview;
  h.appendChild(x); card.appendChild(h);
  if (!list.length) {
    const e0 = document.createElement('div');
    e0.style.cssText = 'color:#64748B;padding:14px 0';
    e0.textContent = 'مفيش حاجة محتاجة مراجعة.';
    card.appendChild(e0);
  }
  list.forEach(function (item) {
    const row = document.createElement('div');
    row.style.cssText = 'border:1px solid #E2E8F0;border-radius:12px;padding:12px;margin-bottom:10px';
    const hr = humanReason(item.reason);
    const l1 = document.createElement('div');
    l1.style.cssText = 'font-weight:600;color:#0F172A;margin-bottom:4px';
    const KIND_AR = { 'entry.upsert': 'صنف / كمية', 'entry.del': 'حذف صنف', 'pay.upsert': 'دفعة', 'pay.del': 'حذف دفعة', 'all.reset': 'تصفير' };
    l1.textContent = (KIND_AR[item.kind] || item.kind || '') + ' — ' + String(item.at || '').slice(0, 16).replace('T', ' ');
    const l2 = document.createElement('div');
    l2.style.cssText = 'color:#0F172A;font-size:14px;margin-bottom:4px';
    l2.textContent = hr.title;
    const l3 = document.createElement('div');
    l3.style.cssText = 'color:#64748B;font-size:13px;margin-bottom:8px';
    l3.textContent = hr.hint;
    const tech = document.createElement('pre');
    tech.style.cssText = 'display:none;margin-top:8px;direction:ltr;text-align:left;color:#475569;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:8px;font-size:11px;white-space:pre-wrap;word-break:break-word';
    tech.textContent = hr.tech;
    const det = document.createElement('button');
    det.type = 'button'; det.textContent = 'تفاصيل';
    det.style.cssText = 'display:block;border:0;background:transparent;color:#64748B;font-size:12px;cursor:pointer;padding:0;margin:0 0 10px;text-decoration:underline';
    det.onclick = function () { tech.style.display = tech.style.display === 'none' ? 'block' : 'none'; };
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = 'جرّب ترفعها تاني';
    b.style.cssText = 'border:0;background:#0F766E;color:#fff;border-radius:10px;padding:8px 14px;font-size:14px;cursor:pointer';
    b.onclick = function () {
      events.forEach(function (e) { if (e.rejected) delete e.rejected; });
      rejected = []; saveEvents(); closeReview(); renderAll(); sync();
    };
    row.appendChild(l1); row.appendChild(l2); row.appendChild(l3); row.appendChild(det); row.appendChild(tech); row.appendChild(b);
    card.appendChild(row);
  });
  box.appendChild(card);
  document.body.appendChild(box);
}
function reviewChip() {
  let el = document.getElementById('sc-review-chip');
  const n = rejected.length;
  if (!n || !isOwner()) { if (el && el.parentNode) el.parentNode.removeChild(el); return; }
  if (!el) {
    el = document.createElement('button');
    el.id = 'sc-review-chip'; el.type = 'button';
    el.style.cssText = 'position:fixed;bottom:44px;left:12px;z-index:2147482000;border:0;border-radius:999px;background:#B91C1C;color:#fff;padding:8px 14px;font-size:13px;font-family:inherit;cursor:pointer;box-shadow:0 6px 18px rgba(185,28,28,.35);direction:rtl';
    el.onclick = openReview;
    document.body.appendChild(el);
  }
  el.textContent = n + ' محتاج مراجعة';
}

function applyEvent(ev) {
  const p = ev.payload || {};
  if (ev.kind === 'entry.upsert') {
    const row = { id: p.id, m: p.m, q: Math.max(1, Math.round(Number(p.q) || 1)), d: p.d || null };
    const i = entries.findIndex(x => x.id === p.id);
    if (i >= 0) entries[i] = row; else entries.push(row);
  } else if (ev.kind === 'entry.del') {
    entries = entries.filter(x => x.id !== p.id);
  } else if (ev.kind === 'pay.upsert') {
    const row = { id: p.id, n: Math.max(1, Math.round(Number(p.n) || 1)), d: p.d || null, note: p.note || '' };
    const i = payments.findIndex(x => x.id === p.id);
    if (i >= 0) payments[i] = row; else payments.push(row);
  } else if (ev.kind === 'pay.del') {
    payments = payments.filter(x => x.id !== p.id);
  } else if (ev.kind === 'all.reset') {
    if (ev.id === VOID_RESET) return;   /* الحادثة الملغية — مش بتصفّر حاجة */
    entries = []; payments = [];
  }
}

function rebuild() {
  entries = []; payments = [];
  events.slice().sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).forEach(applyEvent);
}

function record(kind, payload) {
  const ev = {
    id: newId(), kind: kind, entity_id: (payload && payload.id) || null, payload: payload || {},
    at: new Date().toISOString(), user: (window.Cloud && Cloud.userName()) || 'ahmedatta',
    device: deviceId(), synced: false
  };
  events.push(ev);
  applyEvent(ev);
  saveEvents();
  renderAll();
  initSyncChip();
  syncSoon();
  return ev;
}

function pendingCount() { return events.filter(e => !e.synced && !e.rejected).length; }

/* الحالة الافتراضية عند الفتح: متزامن لو مفيش حاجة مستنية، مش متصل لو فيه شغل مستني */
function initSyncChip() {
  try {
    if (!window.Cloud || !Cloud.ready()) return;
    if (!Cloud.hasSession()) { setSyncStatus('expired'); return; }
    setSyncStatus(pendingCount() ? 'offline' : 'ok');
  } catch (e) {}
}

function setSyncStatus(state) {
  const el = $('#syncChip');
  if (!el) return;
  const t = new Date();
  const hh = String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0');
  try { reviewChip(); } catch (e) {}
  if (!storageOk) {
    el.className = 'sync-chip off';
    el.textContent = 'الجهاز مليان · الشغل محفوظ مؤقتًا';
    el.title = 'امسح مساحة على الجهاز عشان الحفظ يرجع طبيعي';
    return;
  }
  if (rejected.length) {
    el.className = 'sync-chip login';
    el.textContent = rejected.length + ' محتاج مراجعة';
    el.title = 'دوس على الشارة الحمرا تحت عشان تشوف السبب';
  } else if (state === 'offline') {
    el.className = 'sync-chip off';
    const last = window.Cloud && Cloud.lastSync;
    const lastTxt = last ? (' · آخر مزامنة ' + String(last.getHours()).padStart(2, '0') + ':' + String(last.getMinutes()).padStart(2, '0')) : '';
    el.textContent = pendingCount() ? ('مش متصل · ' + pendingCount() + ' مستني' + lastTxt) : ('مش متصل' + lastTxt);
  } else if (state === 'syncing') {
    el.className = 'sync-chip';
    el.textContent = 'بيزامن…';
  } else if (state === 'expired') {
    el.className = 'sync-chip login';
    el.textContent = 'دخول' + (pendingCount() ? ' · ' + pendingCount() + ' مستني' : '');
    el.title = 'الجلسة خلصت — دوس للدخول';
  } else {
    el.className = 'sync-chip ok';
    el.textContent = 'متصل · آخر مزامنة ' + hh;
  }
}

let syncTimer = null;
let lastPullAt = 0;
function syncSoon() { clearTimeout(syncTimer); syncTimer = setTimeout(sync, 900); }

function withTimeout(p, ms, label) {
  return Promise.race([
    p,
    new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout:' + (label || ''))); }, ms); })
  ]);
}

async function sync() {
  if (syncing || !window.Cloud || !Cloud.ready() || !Cloud.hasSession()) {
    if (!syncing && !(window.Cloud && Cloud.hasSession())) setSyncStatus('expired');
    return;
  }
  syncing = true;
  setSyncStatus('syncing');
  /* لو الرفع علّق أكتر من 30 ثانية، الشارة ما تفضلش معلقة على "بيزامن" */
  const watchdog = setTimeout(function () {
    if (syncing) { syncing = false; setSyncStatus('offline'); }
  }, 30000);
  try {
    const pending = events.filter(e => !e.synced && !e.rejected);
    if (pending.length) {
      try {
        await withTimeout(Cloud.push(pending), 25000, 'push');
        pending.forEach(e => { e.synced = true; });
        saveEvents();
        renderEvents();
      } catch (batchErr) {
        /* الدفعة كلها فشلت: نجرب واحدة واحدة عشان حركة وحشة ما تقفلش الطابور */
        const generic = /jwt|expired|401|unauthor|token|مفيش نت|Failed to fetch|network/i.test(String(batchErr && batchErr.message || batchErr));
        if (generic) throw batchErr;
        for (const ev of pending) {
          try { await withTimeout(Cloud.push([ev]), 20000, 'push1'); ev.synced = true; }
          catch (oneErr) {
            const msg = String(oneErr && oneErr.message || oneErr);
            if (/jwt|expired|401|unauthor|token|مفيش نت|Failed to fetch|network/i.test(msg)) throw oneErr;
            ev.rejected = { at: new Date().toISOString(), reason: msg };
            if (rejected.indexOf(ev.id) < 0) rejected.push(ev.id);
          }
        }
        saveEvents();
        renderEvents();
      }
    }
    const rows = (Date.now() - lastPullAt > 45000) ? await withTimeout(Cloud.pull(), 25000, 'pull') : [];
    lastPullAt = Date.now();
    const known = new Set(events.map(e => e.id));
    let added = 0;
    rows.forEach(r => {
      if (!r || !r.id || known.has(r.id)) return;
      const ev = { id: r.id, kind: r.kind, entity_id: r.entity_id, payload: r.payload || {}, at: r.at, user: r.user_name || '', device: r.device || '', synced: true };
      events.push(ev); applyEvent(ev); added++;
    });
    if (added) {
      events.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
      saveEvents(); renderAll();
    }
    Cloud.lastSync = new Date();
    setSyncStatus('online');
  } catch (e) {
    /* لو التوكن خلص ومقدرناش نجدده: نوريه إنه محتاج يدخل تاني بدل ما يفضل أوفلاين وخلاص */
    const dead = !window.Cloud || !Cloud.hasSession() || (Cloud.isAuthError && Cloud.isAuthError(e));
    setSyncStatus(dead ? 'expired' : 'offline');
  } finally {
    clearTimeout(watchdog);
    syncing = false;
  }
}

function totals() {
  const total = entries.reduce((a, e) => a + e.q, 0);
  const paid  = payments.reduce((a, p) => a + p.n, 0);
  return { total, paid, rem: total - paid };
}

/* ---------- grouping ---------- */
function byDay() {
  const map = new Map();
  entries.forEach(e => {
    const k = e.d || '';
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(e);
  });
  const keys = Array.from(map.keys()).sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a < b ? -1 : 1));
  return keys.map(k => ({ key: k, items: map.get(k) }));
}

function byModel() {
  const map = new Map();
  entries.forEach(e => {
    const k = norm(e.m);
    if (!map.has(k)) map.set(k, { name: e.m, q: 0, last: null });
    const o = map.get(k);
    o.q += e.q;
    if (e.d && (!o.last || e.d > o.last)) o.last = e.d;
  });
  return Array.from(map.values()).sort((a, b) => b.q - a.q || a.name.localeCompare(b.name));
}

/* ---------- render: overview ---------- */
function renderHome() {
  const t = totals();
  const days = new Set(entries.filter(e => e.d).map(e => e.d)).size;
  const cards = [
    { lbl: 'إجمالي الشاشات', val: fmt(t.total), sub: 'من ' + fmt(days) + ' يوم', cls: '' },
    { lbl: 'مدفوع',          val: fmt(t.paid),  sub: 'اللي اتحسب', cls: 'ok' },
    { lbl: 'باقي',           val: fmt(t.rem),   sub: t.rem > 0 ? 'لسه متحاسبش' : (t.total ? 'الحساب مقفول' : 'لسه مفيش حساب'), cls: t.rem > 0 ? 'pend' : 'ok' },
    { lbl: 'عدد الأصناف',    val: fmt(byModel().length), sub: 'موديلات مختلفة', cls: '' }
  ];
  $('#statCards').innerHTML = cards.map(c =>
    `<div class="stat ${c.cls}"><div class="lbl">${c.lbl}</div><div class="val">${c.val}</div><div class="sub">${c.sub}</div></div>`
  ).join('');

  const pct = t.total > 0 ? Math.max(0, Math.min(100, Math.round(t.paid / t.total * 100))) : 0;
  $('#ring').style.setProperty('--p', pct);
  $('#ringPct').textContent = pct + '%';
  $('#ringChip').textContent = fmt(t.paid) + ' / ' + fmt(t.total);
  $('#lgPaid').textContent  = fmt(t.paid) + ' شاشة';
  $('#lgRem').textContent   = fmt(t.rem) + ' شاشة';
  $('#lgTotal').textContent = fmt(t.total) + ' شاشة';

  const groups = byDay();
  const dated = groups.filter(g => g.key);
  const undated = groups.find(g => !g.key);
  const max = Math.max(1, ...groups.map(g => g.items.reduce((a, e) => a + e.q, 0)));
  let bars = '';
  if (undated) {
    const n = undated.items.reduce((a, e) => a + e.q, 0);
    bars += `<div class="bar pend" title="بدون تاريخ — ${fmt(n)} شاشة"><i style="height:${Math.max(6, n / max * 100)}%"></i><span>؟</span></div>`;
  }
  dated.forEach((g, i) => {
    const n = g.items.reduce((a, e) => a + e.q, 0);
    const lbl = (i % 5 === 0) ? String(parseISO(g.key).getDate()) : '';
    bars += `<div class="bar" title="${dayLabel(g.key)} — ${fmt(n)} شاشة"><i style="height:${Math.max(6, n / max * 100)}%"></i><span>${lbl}</span></div>`;
  });
  $('#chart').innerHTML = bars;
  const dk = dated.map(g => g.key).sort();
  $('#chartRange').textContent = dk.length ? dayLabel(dk[0]) + ' — ' + dayLabel(dk[dk.length - 1]) : '';

  const top = byModel().slice(0, 8);
  const tmax = top.length ? top[0].q : 1;
  $('#topModels').innerHTML = top.map(m =>
    `<li><span class="name">${esc(m.name)}</span><span class="n">${fmt(m.q)}</span>
       <span class="track"><i style="width:${m.q / tmax * 100}%"></i></span></li>`
  ).join('');

  if (!entries.length) {
    $('#chart').innerHTML = `<div class="muted small" style="padding:44px 0;text-align:center;width:100%">الشغل هيظهر هنا أول ما تضيف سطور</div>`;
    $('#topModels').innerHTML = `<li class="muted small" style="padding:14px 0">لسه مفيش أصناف.</li>`;
  }
}

/* ---------- render: log (one card per date, items open inside) ---------- */
const CHEV = `<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`;
const PENCIL = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 20h4l10-10-4-4L4 16v4Z"/><path d="m14.5 5.5 4 4"/></svg>`;

function dayLines(group) {
  const map = new Map();
  group.items.forEach(e => {
    const k = norm(e.m);
    if (!map.has(k)) map.set(k, { m: e.m, q: 0, ids: [] });
    const o = map.get(k);
    o.q += e.q;
    o.ids.push(e.id);
  });
  return Array.from(map.values()).sort((a, b) => b.q - a.q || a.m.localeCompare(b.m));
}

function dayTotal(group) { return group.items.reduce((a, e) => a + e.q, 0); }

function renderLog() {
  const q = norm(logQuery);
  logLinesMap = new Map();
  if (!entries.length) {
    $('#logList').innerHTML = `<div class="card empty-state">
        <div class="es-ico">+</div>
        <b>لسه مفيش شغل متسجل</b>
        <p class="muted small">أول ما تضيف أول سطر من تاب «إضافة»، اليوم بتاعه هيبقى كارت هنا لوحده.</p>
        <button class="btn primary" type="button" data-go-add>أضف أول سطر</button>
      </div>`;
    $('#logCount').textContent = '';
    return;
  }
  let days = 0, screens = 0, lines = 0;
  const groups = byDay().slice().reverse();   // newest date first, "بدون تاريخ" last
  const html = groups.map(group => {
    const items = dayLines(group).filter(l => !q || norm(l.m).includes(q));
    if (!items.length) return '';
    const total = dayTotal(group);
    days++; screens += total; lines += items.length;
    const open = q ? true : openDays.has(group.key);
    const head = group.key
      ? `<span class="d">${dayLabel(group.key)}</span><span class="w">${weekday(group.key)}</span>`
      : `<span class="d">بدون تاريخ</span><span class="w">الحساب السابق</span>`;
    const rows = items.map(l => {
      const lk = group.key + '|' + norm(l.m);
      logLinesMap.set(lk, l);
      return `<div class="row" data-key="${esc(lk)}">
        <span class="m">${esc(l.m)}</span>
        <span class="q">×${fmt(l.q)}</span>
        <span class="edit">${PENCIL}</span>
      </div>`;
    }).join('');
    return `<div class="day${open ? ' open' : ''}" data-day="${esc(group.key)}">
      <div class="day-h" role="button" tabindex="0" aria-expanded="${open ? 'true' : 'false'}">
        ${head}<span class="sp"></span>
        <button class="btn btn-sm day-print" type="button" data-print-day="${esc(group.key)}">طباعة اليوم ده</button>
        <span class="cnt${group.key ? '' : ' pend'}">${fmt(total)} شاشة</span>${CHEV}
      </div>
      <div class="day-body">${rows}</div>
    </div>`;
  }).join('');
  $('#logList').innerHTML = html || `<div class="card muted" style="text-align:center">مفيش حاجة بالاسم ده</div>`;
  $('#logCount').textContent = lines ? `${fmt(days)} يوم · ${fmt(screens)} شاشة` : '';
}

function toggleDay(el) {
  const open = el.classList.toggle('open');
  const h = el.querySelector('.day-h');
  if (h) h.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) openDays.add(el.dataset.day); else openDays.delete(el.dataset.day);
}

/* ---------- render: models ---------- */
function renderModels() {
  const q = norm(modelQuery);
  const rows = byModel().filter(m => !q || norm(m.name).includes(q));
  $('#mCount').textContent = fmt(rows.length) + ' صنف';
  $('#mTable tbody').innerHTML = rows.length ? rows.map(m => {
    const open = openModels.has(norm(m.name));
    const list = modelEntries(m.name);
    return `<tr data-model-row="${esc(m.name)}" style="cursor:pointer">
      <td>${esc(m.name)}</td>
      <td class="num mono"><b>${fmt(m.q)}</b></td>
      <td class="num mono muted">${m.last ? dayLabel(m.last) : '—'}</td>
    </tr>` + (open ? `<tr class="m-detail"><td colspan="3">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:6px">
        <b class="small">سطور الصنف (${fmt(list.length)})</b>
        <button class="btn btn-sm" type="button" data-print-model="${esc(m.name)}" style="margin-inline-start:auto">طباعة الصنف ده</button>
      </div>
      <table class="tbl" style="font-size:12.5px">
        <thead><tr><th>التاريخ</th><th class="num">العدد</th></tr></thead>
        <tbody>${list.map(e => `<tr><td>${e.d ? dayLabel(e.d) : 'بدون تاريخ'}</td><td class="num mono">${fmt(e.q)}</td></tr>`).join('')}</tbody>
      </table>
    </td></tr>` : '');
  }).join('') : `<tr><td colspan="3" class="muted" style="text-align:center;padding:24px">لسه مفيش أصناف — أول سطر بتضيفه هيظهر هنا.</td></tr>`;
}

/* ---------- render: account ---------- */
function renderAccount() {
  const t = totals();
  $('#accCards').innerHTML = [
    { lbl: 'إجمالي', val: fmt(t.total) + ' شاشة', cls: '' },
    { lbl: 'مدفوع', val: fmt(t.paid) + ' شاشة', cls: 'ok' },
    { lbl: 'باقي', val: fmt(t.rem) + ' شاشة', cls: t.rem > 0 ? 'pend' : 'ok' }
  ].map(c => `<div class="stat ${c.cls}"><div class="lbl">${c.lbl}</div><div class="val">${c.val}</div></div>`).join('');

  const rows = payments.slice().sort((a, b) => {
    if (!a.d && !b.d) return 0;
    if (!a.d) return 1;
    if (!b.d) return -1;
    return a.d < b.d ? 1 : -1;
  }).map(p => `
    <tr data-pid="${p.id}">
      <td class="muted small">${p.d ? dayLabel(p.d) : '—'}</td>
      <td>${esc(p.note || 'دفعة')}</td>
      <td class="num mono">${fmt(p.n)}</td>
      <td class="num" style="white-space:nowrap"><button class="btn btn-sm" type="button" data-print-payrow="${esc(p.id)}">طباعة</button> <span class="edit">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 20h4l10-10-4-4L4 16v4Z"/><path d="m14.5 5.5 4 4"/></svg>
      </span></td>
    </tr>`).join('');
  $('#ledger tbody').innerHTML = rows || `<tr><td colspan="4" class="muted" style="text-align:center;padding:20px">لسه مفيش دفعات مسجلة.</td></tr>`;
}

/* ---------- render: quick entry ---------- */
function renderQuick() {
  const t = totals();
  $('#qTotal').textContent = fmt(t.total);
  $('#qPaid').textContent  = fmt(t.paid);
  $('#qRem').textContent   = fmt(t.rem);
  $('#qCount').textContent = fmt(entries.length) + ' سطر';
  const recent = entries.slice(-5).reverse();
  $('#qRecent').innerHTML = recent.length
    ? recent.map(e => `<li data-id="${e.id}">
        <span class="m">${esc(e.m)}</span>
        <span class="q">×${e.q}${e.d ? ' · ' + dayLabel(e.d) : ''}</span>
        <button class="x2" type="button" data-del="${e.id}" aria-label="مسح">✕</button>
      </li>`).join('')
    : `<li class="empty">لسه مضفتش حاجة من هنا.</li>`;
}

function renderAll() { renderHome(); renderLog(); renderModels(); renderAccount(); renderQuick(); renderEvents(); dirty = false; try { reviewChip(); } catch (e) {} }

/* ---------- render: event log ---------- */
const EV_LABEL = { 'entry.upsert': 'سطر', 'entry.del': 'مسح', 'pay.upsert': 'دفعة', 'pay.del': 'مسح', 'all.reset': 'تصفير' };

function evText(ev) {
  const p = ev.payload || {};
  if (ev.kind === 'entry.upsert') return (p.m || '') + ' ×' + (p.q || 1);
  if (ev.kind === 'entry.del') return 'مسح سطر من الحساب';
  if (ev.kind === 'pay.upsert') return 'دفعة ' + fmt(p.n) + ' شاشة' + (p.note ? ' · ' + p.note : '');
  if (ev.kind === 'pay.del') return 'مسح دفعة';
  if (ev.kind === 'all.reset') return 'تصفير الحساب كله';
  return ev.kind;
}

function renderEvents() {
  const el = $('#evList');
  if (!el) return;
  const list = events.slice().sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, 300);
  if (!list.length) {
    el.innerHTML = `<div class="card empty-state"><div class="es-ico">◷</div><b>لسه مفيش حوادث</b>
      <p class="muted small">كل سطر بتضيفه أو تعدّله أو تمسحه بيتسجل هنا بوقته والجهاز اللي اتعمل منه.</p></div>`;
    return;
  }
  el.innerHTML = list.map(ev => {
    const t = new Date(ev.at);
    const hh = String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0');
    const dd = t.getDate() + ' ' + MONTHS[t.getMonth()];
    return `<div class="ev">
      <span class="ev-k k-${esc(ev.kind.split('.')[0])}">${esc(EV_LABEL[ev.kind] || ev.kind)}</span>
      <span class="ev-t">${esc(evText(ev))}</span>
      <span class="ev-m">${esc(dd + ' · ' + hh)} · ${esc(ev.device || '')}${ev.synced ? '' : ' · على الجهاز'}</span>
    </div>`;
  }).join('');
}

/* ---------- sheet ---------- */
function openSheet(which, id, ids) {
  mode = which;
  editingId = id || null;
  editingIds = ids || (id ? [id] : null);
  const isEntry = which === 'entry';
  $('#fieldsEntry').hidden = !isEntry;
  $('#fieldsPay').hidden = isEntry;
  // الحقول المخفية بتفضل required وبتوقف الفورم — نعطّلها وهي مخفية
  ['#fItem', '#fQty', '#fDate'].forEach((s) => { const el = $(s); if (el) el.disabled = !isEntry; });
  ['#pQty', '#pDate', '#pNote'].forEach((s) => { const el = $(s); if (el) el.disabled = isEntry; });
  $('#delBtn').hidden = !(id || (ids && ids.length));
  $('#sheetTitle').textContent = isEntry
    ? (editingIds && editingIds.length ? 'تعديل صنف' : 'صنف جديد')
    : (id ? 'تعديل دفعة' : 'دفعة جديدة');

  if (isEntry) {
    const e = id ? entries.find(x => x.id === id) : null;
    const many = !e && editingIds && editingIds.length > 1 ? entries.filter(x => editingIds.includes(x.id)) : null;
    if (many && many.length) {
      $('#fItem').value = many[0].m;
      $('#fQty').value  = many.reduce((a, x) => a + x.q, 0);
      $('#fDate').value = many[0].d || '';
      $('#fHint').hidden = false;
      $('#fHint').textContent = 'السطر ده مجموع ' + fmt(many.length) + ' سطور في اليوم ده. لو حفظت هيبقوا سطر واحد بالعدد اللي فوق.';
      $('#delBtn').textContent = 'مسح السطر كله';
    } else {
      $('#fItem').value = e ? e.m : '';
      $('#fQty').value  = e ? e.q : 1;
      $('#fDate').value = e && e.d ? e.d : (id ? '' : todayISO());
      $('#fHint').hidden = true;
      $('#delBtn').textContent = 'مسح';
    }
  } else {
    const p = id ? payments.find(x => x.id === id) : null;
    $('#pQty').value  = p ? p.n : Math.max(1, totals().rem || 1);
    $('#pDate').value = p && p.d ? p.d : todayISO();
    $('#pNote').value = p ? (p.note || '') : '';
  }
  $('#sheet').hidden = false;
  setTimeout(() => { (isEntry ? $('#fItem') : $('#pQty')).focus(); }, 30);
}

function closeSheet() {
  $('#sheet').hidden = true;
  editingId = null;
  editingIds = null;
}

/* ---------- boot ---------- */
function startApp() {
  events = loadEvents();
  rebuild();
  $('#gate').hidden = true;
  $('#app').hidden = false;
  $('#qDate').value = todayISO();
  renderAll();
  setSyncStatus(Cloud && Cloud.hasSession() ? 'syncing' : 'offline');
  sync();
  setInterval(() => { if (!document.hidden) sync(); }, 25000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  setTimeout(() => { try { $('#qItem').focus(); } catch (e) {} }, 150);
}

/* ---------- events ---------- */
$('#gateForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  const u = $('#user').value.trim();
  const p = $('#pw').value;
  if (!u) { $('#gateMsg').textContent = 'اكتب اسم المستخدم'; $('#user').focus(); return; }
  if (!p) { $('#gateMsg').textContent = 'اكتب كلمة السر'; $('#pw').focus(); return; }
  $('#openBtn').disabled = true;
  $('#gateMsg').textContent = '';
  try {
    if (!Cloud.ready()) {
      $('#gateMsg').textContent = 'السيرفر لسه مش متظبط — التطبيق محتاج رابط السيرفر والمفتاح بتاعه.';
      return;
    }
    await Cloud.signIn(u, p);
    startApp();
  } catch (err) {
    const msg = String((err && err.message) || '');
    if (Cloud.hasSession() && msg.indexOf('نت') >= 0) { startApp(); return; }
    $('#gateMsg').textContent = msg.indexOf('نت') >= 0
      ? 'مفيش نت. جرّب تاني لما النت يرجع.'
      : (Cloud.ready() ? 'اسم المستخدم أو كلمة السر غلط.' : 'السيرفر لسه مش متظبط.');
    $('#pw').select();
  } finally {
    $('#openBtn').disabled = false;
  }
});

$('#eye').addEventListener('click', () => {
  const p = $('#pw');
  p.type = p.type === 'password' ? 'text' : 'password';
  p.focus();
});

$('#lockBtn').addEventListener('click', () => {
  $('#app').hidden = true;
  $('#gate').hidden = false;
  $('#pw').value = '';
  $('#gateMsg').textContent = '';
});

/* الشيب بتاع المزامنة: لو الجلسة خلصت، دوسة عليه تفتح شاشة الدخول */
document.addEventListener('click', (ev) => {
  const c = ev.target.closest ? ev.target.closest('#syncChip') : null;
  if (!c) return;
  if (!window.Cloud || !Cloud.hasSession()) { $('#lockBtn').click(); return; }
  sync();
});

function showTab(name) {
  tab = name;
  $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  const act = document.querySelector('.tab[data-tab="' + name + '"]');
  if (act) act.scrollIntoView({ block: 'nearest', inline: 'center' });
  ['add', 'home', 'log', 'models', 'account', 'events'].forEach(t => { $('#pane-' + t).hidden = t !== name; });
  if (dirty && name !== 'add') renderAll();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (name === 'add') { const el = $('#qItem'); if (el) el.focus(); }
}

$('#tabs').addEventListener('click', ev => {
  const b = ev.target.closest('.tab');
  if (!b) return;
  showTab(b.dataset.tab);
});

$('#logSearch').addEventListener('input', ev => { logQuery = ev.target.value; renderLog(); });
$('#mSearch').addEventListener('input', ev => { modelQuery = ev.target.value; renderModels(); });

$('#addEntryBtn').addEventListener('click', () => showTab('add'));

/* ---------- quick entry ---------- */
$('#qQty').addEventListener('focus', ev => ev.target.select());

$('#quickForm').addEventListener('submit', ev => {
  ev.preventDefault();
  const m = $('#qItem').value.trim();
  const q = Math.max(1, Math.round(Number($('#qQty').value) || 1));
  const d = $('#qDate').value || null;
  if (!m) { $('#qItem').focus(); return; }
  const id = newId();
  openDays.add(d || '');
  record('entry.upsert', { id: id, m: m, q: q, d: d });
  $('#qItem').value = '';
  $('#qQty').value = 1;
  $('#qItem').focus();
  toast('اتضاف: ' + m + ' ×' + q);
});

$('#qRecent').addEventListener('click', ev => {
  const b = ev.target.closest('[data-del]');
  if (!b) return;
  record('entry.del', { id: b.dataset.del });
  toast('اتمسح السطر');
});
$('#addPayBtn').addEventListener('click', () => openSheet('payment'));

$('#logList').addEventListener('click', ev => {
  if (ev.target.closest('[data-go-add]')) { showTab('add'); return; }
  const pday = ev.target.closest('[data-print-day]');
  if (pday) { printDoc(screensDayDocSpec(pday.getAttribute('data-print-day')), pday); return; }
  const head = ev.target.closest('.day-h');
  if (head) { toggleDay(head.closest('.day')); return; }
  const row = ev.target.closest('.row[data-key]');
  if (!row) return;
  const line = logLinesMap.get(row.dataset.key);
  if (!line) return;
  openSheet('entry', line.ids.length === 1 ? line.ids[0] : null, line.ids);
});

$('#ledger').addEventListener('click', ev => {
  const ppay = ev.target.closest('[data-print-payrow]');
  if (ppay) { printDoc(screensPaymentDocSpec(ppay.getAttribute('data-print-payrow')), ppay); return; }
  const row = ev.target.closest('tr[data-pid]');
  if (!row) return;
  openSheet('payment', row.dataset.pid);
});

$('#mTable').addEventListener('click', ev => {
  const pm = ev.target.closest('[data-print-model]');
  if (pm) { printDoc(screensModelDocSpec(pm.getAttribute('data-print-model')), pm); return; }
  const row = ev.target.closest('tr[data-model-row]');
  if (!row) return;
  const k = norm(row.getAttribute('data-model-row'));
  if (openModels.has(k)) openModels.delete(k); else openModels.add(k);
  const top = row.getBoundingClientRect().top;
  renderModels();
  const again = [...document.querySelectorAll('tr[data-model-row]')].find((r) => norm(r.getAttribute('data-model-row')) === k);
  if (again) { const d = again.getBoundingClientRect().top - top; if (Math.abs(d) > 0.5) window.scrollBy(0, d); }
});

$('#sheetClose').addEventListener('click', closeSheet);
$('#sheet').addEventListener('click', ev => { if (ev.target.id === 'sheet') closeSheet(); });
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });

$('#sheetForm').addEventListener('submit', ev => {
  ev.preventDefault();
  if (mode === 'entry') {
    const m = $('#fItem').value.trim();
    const q = Math.max(1, Math.round(Number($('#fQty').value) || 1));
    const d = $('#fDate').value || null;
    if (!m) { $('#fItem').focus(); return; }
    if (editingIds && editingIds.length > 1) {
      const keep = editingIds[0];
      editingIds.slice(1).forEach(x => record('entry.del', { id: x }));
      record('entry.upsert', { id: keep, m: m, q: q, d: d });
      if (d) openDays.add(d);
      toast('اتجمعوا في سطر واحد: ' + m + ' ×' + q);
    } else if (editingId) {
      record('entry.upsert', { id: editingId, m: m, q: q, d: d });
      toast('اتعدّل الصنف');
    } else {
      record('entry.upsert', { id: newId(), m: m, q: q, d: d });
      toast('اتضاف صنف: ' + m + ' ×' + q);
    }
  } else {
    const n = Math.max(1, Math.round(Number($('#pQty').value) || 1));
    const d = $('#pDate').value || null;
    const note = $('#pNote').value.trim();
    if (editingId) {
      record('pay.upsert', { id: editingId, n: n, d: d, note: note });
      toast('اتعدّلت الدفعة');
    } else {
      record('pay.upsert', { id: newId(), n: n, d: d, note: note });
      toast('اتسجلت دفعة ' + fmt(n) + ' شاشة');
    }
  }
  closeSheet();
  renderAll();
});

$('#delBtn').addEventListener('click', () => {
  if (!editingId && !(editingIds && editingIds.length)) return;
  if (mode === 'entry') {
    const ids = editingIds && editingIds.length ? editingIds : [editingId];
    ids.forEach(x => record('entry.del', { id: x }));
    toast(ids.length > 1 ? 'اتمسحت السطور' : 'اتمسح الصنف');
  } else {
    record('pay.del', { id: editingId });
    toast('اتمسحت الدفعة');
  }
  closeSheet();
  renderAll();
});

$('#resetBtn').addEventListener('click', ev => {
  const b = ev.target;
  if (b.dataset.armed !== '1') {
    b.dataset.armed = '1';
    b.textContent = 'متأكد؟ اضغط تاني';
    setTimeout(() => { if (b.dataset.armed === '1') { b.dataset.armed = '0'; b.textContent = 'صفّر كل حاجة'; } }, 4000);
    return;
  }
  b.dataset.armed = '0';
  b.textContent = 'صفّر كل حاجة';
  record('all.reset', {});
  toast('اتصفّر كل حاجة');
});

const SHOP_INFO = { name: 'ميزو بوك 2', kind: 'محل صيانة موبايل', addr: 'فندق ليديا المشربه دهب' };
const PDF_A4 = { w: 1240, h: 1754, m: 74 };

function pdfMoney(n) {
  if (n === null || n === undefined || n === '' || isNaN(n)) return '—';
  return (Math.round(+n * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function pdfWrap(g, text, maxW) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const out = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (!cur || g.measureText(t).width <= maxW) cur = t;
    else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  return out;
}

function pdfImage(c) {
  const url = c.toDataURL('image/jpeg', 0.9);
  const bin = atob(url.slice(url.indexOf(',') + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { bytes: bytes, w: c.width, h: c.height };
}

function buildPdf(images) {
  const enc = new TextEncoder();
  const parts = [];
  let len = 0;
  const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const offsets = [];
  put('%PDF-1.4\n%\u00E2\u00E3\u00CF\u00D3\n');
  const n = images.length;
  const kids = [];
  for (let i = 0; i < n; i++) kids.push((3 + i * 3) + ' 0 R');
  const obj = (num, body) => { offsets[num] = len; put(num + ' 0 obj\n' + body + '\nendobj\n'); };
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>');
  for (let i = 0; i < n; i++) {
    const pNum = 3 + i * 3, cNum = pNum + 1, iNum = pNum + 2;
    obj(pNum, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ' + iNum + ' 0 R >> >> /Contents ' + cNum + ' 0 R >>');
    const stream = 'q 595.28 0 0 841.89 0 0 cm /Im0 Do Q';
    obj(cNum, '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream');
    offsets[iNum] = len;
    put(iNum + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + images[i].w + ' /Height ' + images[i].h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + images[i].bytes.length + ' >>\nstream\n');
    put(images[i].bytes);
    put('\nendstream\nendobj\n');
  }
  const total = 2 + n * 3 + 1;
  const xref = len;
  let table = 'xref\n0 ' + total + '\n0000000000 65535 f \n';
  for (let k = 1; k < total; k++) table += String(offsets[k]).padStart(10, '0') + ' 00000 n \n';
  put(table);
  put('trailer\n<< /Size ' + total + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
  return new Blob(parts, { type: 'application/pdf' });
}

function b64FromBytes(u8) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
  return btoa(s);
}

function nativeShare() {
  return (window.MezoShare && typeof window.MezoShare.begin === 'function') ? window.MezoShare : null;
}

async function nativeSend(blob, filename, action) {
  const bridge = nativeShare();
  if (!bridge) return '';
  try {
    let token = '';
    if (String(bridge.available('') || '') === '0') {
      for (let i = 0; i < 25 && !window.__mezoToken; i++) await new Promise((r) => setTimeout(r, 100));
      token = window.__mezoToken || '';
      if (!token) return '';
    }
    const buf = new Uint8Array(await blob.arrayBuffer());
    const opened = token ? bridge.begin(token, filename, 'application/pdf') : bridge.begin(filename, 'application/pdf');
    if (String(opened) !== 'ok') return '';
    const CH = 48000;
    for (let i = 0; i < buf.length; i += CH) {
      const part = b64FromBytes(buf.subarray(i, i + CH));
      const res = token ? bridge.chunk(token, part) : bridge.chunk(part);
      if (String(res) !== 'ok') return '';
    }
    const done = token ? bridge.end(token, action) : bridge.end(action);
    return String(done || '');
  } catch (e) { return ''; }
}

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
  return 'saved';
}

/* ---------- Excel (.xlsx حقيقي) من نفس أعمدة الشاشة ---------- */
const XLSX_COL = (n) => {
  let t = '';
  n = n + 1;
  while (n > 0) { const r = (n - 1) % 26; t = String.fromCharCode(65 + r) + t; n = Math.floor((n - 1) / 26); }
  return t;
};
const xmlEsc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
function crc32(bytes) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1));
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function zipStore(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  const u16 = (n) => [n & 255, (n >> 8) & 255];
  const u32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const local = new Uint8Array([].concat(u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(33), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), Array.from(name)));
    parts.push(local, data);
    central.push({ name, crc, size: data.length, offset });
    offset += local.length + data.length;
  }
  const cdStart = offset;
  let cdSize = 0;
  for (const c of central) {
    const rec = new Uint8Array([].concat(u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(33), u32(c.crc), u32(c.size), u32(c.size), u16(c.name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(c.offset), Array.from(c.name)));
    parts.push(rec);
    cdSize += rec.length;
  }
  parts.push(new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(central.length), u16(central.length), u32(cdSize), u32(cdStart), u16(0))));
  return new Blob(parts, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
function xlsxFromRows(rows, sheetName) {
  const isNum = (v) => typeof v === 'number' ? isFinite(v) : (typeof v === 'string' && /^-?[\d,]+(\.\d+)?$/.test(v.trim()));
  const numOf = (v) => typeof v === 'number' ? v : Number(String(v).replace(/,/g, ''));
  const body = rows.map((r, ri) => {
    const cells = r.cells.map((v, ci) => {
      const ref = XLSX_COL(ci) + (ri + 1);
      const st = r.bold ? ' s="1"' : '';
      if (v == null || v === '') return '';
      if (isNum(v)) return `<c r="${ref}"${st}><v>${numOf(v)}</v></c>`;
      return `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
    }).join('');
    return `<row r="${ri + 1}">${cells}</row>`;
  }).join('');
  const width = Math.max.apply(null, rows.map((r) => r.cells.length).concat([1]));
  const cols = Array.from({ length: width }, (_, i) => `<col min="${i + 1}" max="${i + 1}" width="${i === 0 ? 26 : 16}" customWidth="1"/>`).join('');
  const sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="16"/><cols>' + cols + '</cols><sheetData>' + body + '</sheetData></worksheet>';
  const workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets><sheet name="' + xmlEsc(sheetName.slice(0, 31)) + '" sheetId="1" r:id="rId1"/></sheets></workbook>';
  const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>' +
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  const ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>';
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  const wbrels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
  return zipStore([
    { name: '[Content_Types].xml', data: ct },
    { name: '_rels/.rels', data: rels },
    { name: 'xl/workbook.xml', data: workbook },
    { name: 'xl/_rels/workbook.xml.rels', data: wbrels },
    { name: 'xl/styles.xml', data: styles },
    { name: 'xl/worksheets/sheet1.xml', data: sheet }
  ]);
}
// نفس أعمدة المستند المطبوع بالظبط
function xlsxRowsFromSpec(spec) {
  const rows = [];
  const push = (cells, bold) => rows.push({ cells: cells || [], bold: !!bold });
  if (!spec) return rows;
  push([spec.title + (spec.subtitle ? ' — ' + spec.subtitle : '')], true);
  push([spec.partyLabel && spec.partyName ? spec.partyLabel + ': ' + spec.partyName : '']);
  push([spec.dateLine || '']);
  push([]);
  for (const b of (spec.blocks || [])) {
    if (b.type === 'table') {
      push((b.columns || []).map((c) => c.label), true);
      for (const r of (b.rows || [])) push(r.map((c) => (c && typeof c === 'object' ? c.t : c)));
      push([]);
    } else if (b.type === 'totals') {
      for (const it of (b.items || [])) push([it.label, it.value]);
      push([]);
    } else if (b.type === 'section') {
      push([b.title], true);
    }
  }
  return rows;
}
async function exportXlsx(kind, btn) {
  const map = {
    models: () => [screensDocSpec(), 'MezoBook-Screens-Items.xlsx'],
    log: () => [screensLogDocSpec(), 'MezoBook-Screens-Log.xlsx'],
    account: () => [screensAccountDocSpec(), 'MezoBook-Screens-Account.xlsx']
  };
  const fn = map[kind];
  if (!fn) return;
  const label = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = 'بجهّز الملف…'; }
  try {
    const pair = fn();
    const spec = pair[0];
    const rows = spec ? xlsxRowsFromSpec(spec) : [];
    if (rows.length < 4) { toast('مفيش بيانات للتصدير'); }
    else {
      const blob = xlsxFromRows(rows, (spec.title || 'Sheet').replace(/[\\\/\?\*\[\]:]/g, ' '));
      const how = await sharePdf(blob, pair[1]);
      if (how === 'retry') { saveBlob(blob, pair[1]); toast('الملف اتحفظ — تقدر تبعته على واتساب'); }
      else if (how === 'saved') toast('الملف اتحفظ — تقدر تبعته على واتساب');
    }
  } catch (e) {
    toast('مقدرتش أطلع ملف الإكسل');
  }
  if (btn) { btn.disabled = false; btn.innerHTML = label; }
}

async function sharePdf(blob, filename) {
  const viaApp = await nativeSend(blob, filename, 'share');
  if (viaApp === 'ok') return 'shared';
  try {
    const file = new File([blob], filename, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: filename });
      return 'shared';
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return 'cancelled';
    return 'retry';
  }
  const viaSave = await nativeSend(blob, filename, 'save');
  if (viaSave === 'saved') return 'saved';
  return saveBlob(blob, filename);
}
/* ================= مستندات للطباعة / PDF (كشف حساب · كشف الحسابات) ================= */
function docColumnBoxes(cols) {
  const W = PDF_A4.w, M = PDF_A4.m, contentW = W - M * 2;
  const tot = cols.reduce((a, cl) => a + (cl.w || 1), 0);
  const out = [];
  let right = W - M;
  for (const cl of cols) {
    const w = contentW * ((cl.w || 1) / tot);
    out.push({ left: right - w, right: right, w: w, align: cl.align || 'right' });
    right -= w;
  }
  return out;
}

function docPages(spec) {
  const W = PDF_A4.w, H = PDF_A4.h, M = PDF_A4.m;
  const pages = [];
  let c = null, g = null, y = 0;
  const BOTTOM = H - 170;

  function drawHeader() {
    const ph = String(spec.phone || '').trim();
    g.fillStyle = '#0F766E'; g.fillRect(0, 0, W, 12);

    g.textAlign = 'right'; g.fillStyle = '#0B1220';
    g.font = '800 56px Cairo, Tahoma, sans-serif';
    g.fillText(SHOP_INFO.name, W - M, 112);
    g.font = '600 25px Cairo, Tahoma, sans-serif'; g.fillStyle = '#6B7A90';
    g.fillText(SHOP_INFO.kind, W - M, 152);

    g.textAlign = 'left'; g.font = '500 21px Cairo, Tahoma, sans-serif'; g.fillStyle = '#33415C';
    let ly = 92;
    for (const ln of pdfWrap(g, SHOP_INFO.addr, 400)) { g.fillText(ln, M, ly); ly += 29; }
    if (ph) { g.font = '700 23px Cairo, Tahoma, sans-serif'; g.fillStyle = '#0F766E'; g.fillText(ph, M, ly + 8); }

    g.strokeStyle = '#E5EAF1'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(M, 196); g.lineTo(W - M, 196); g.stroke();

    g.textAlign = 'right'; g.fillStyle = '#0B1220';
    g.font = '800 38px Cairo, Tahoma, sans-serif';
    g.fillText(spec.title + (pages.length ? ' (تابع)' : ''), W - M, 258);
    if (spec.subtitle) { g.font = '500 22px Cairo, Tahoma, sans-serif'; g.fillStyle = '#33415C'; g.fillText(spec.subtitle, W - M, 296); }
    if (spec.dateLine) { g.font = '500 21px Cairo, Tahoma, sans-serif'; g.fillStyle = '#6B7A90'; g.fillText(spec.dateLine, W - M, 330); }

    if (spec.partyName) {
      g.textAlign = 'left'; g.fillStyle = '#0B1220'; g.font = '700 26px Cairo, Tahoma, sans-serif';
      g.fillText((spec.partyLabel ? spec.partyLabel + ': ' : '') + spec.partyName, M, 296);
      if (spec.partySub) { g.font = '500 20px Cairo, Tahoma, sans-serif'; g.fillStyle = '#6B7A90'; g.fillText(spec.partySub, M, 330); }
    }
    pages.push(c);
    y = 384;
  }

  function newPage() {
    c = document.createElement('canvas'); c.width = W; c.height = H;
    g = c.getContext('2d');
    g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, W, H);
    g.direction = 'rtl'; g.textBaseline = 'alphabetic';
    drawHeader();
  }

  function drawSection(title) {
    if (y + 60 > BOTTOM) newPage();
    y += 42;
    g.textAlign = 'right'; g.fillStyle = '#0B1220'; g.font = '800 27px Cairo, Tahoma, sans-serif';
    g.fillText(title, W - M, y);
    y += 18;
  }

  function drawTableHead(boxes, cols) {
    g.font = '700 20px Cairo, Tahoma, sans-serif';
    const lines = cols.map((cl, i) => {
      const b = boxes[i];
      if (!b) return [String(cl.label || '')];
      const out = [];
      let cur = '';
      for (const w of String(cl.label || '').split(/\s+/).filter(Boolean)) {
        const t = cur ? cur + ' ' + w : w;
        if (!cur || g.measureText(t).width <= b.w - 20) cur = t;
        else { out.push(cur); cur = w; }
      }
      if (cur) out.push(cur);
      return out.slice(0, 2);
    });
    const maxLines = Math.max.apply(null, lines.map((l) => l.length));
    const hh = 18 + maxLines * 26;
    g.fillStyle = '#F1F5F9'; g.fillRect(M, y, W - M * 2, hh);
    g.fillStyle = '#33415C'; g.font = '700 20px Cairo, Tahoma, sans-serif';
    cols.forEach((cl, i) => {
      const b = boxes[i]; if (!b) return;
      lines[i].forEach((ln, k) => {
        const yy = y + 30 + k * 26;
        if (b.align === 'center') { g.textAlign = 'center'; g.fillText(ln, b.left + b.w / 2, yy); }
        else { g.textAlign = 'right'; g.fillText(ln, b.right - 12, yy); }
      });
    });
    y += hh;
  }

  function drawTable(block) {
    const cols = block.columns || [];
    const boxes = docColumnBoxes(cols);
    if (y + 110 > BOTTOM) newPage();
    drawTableHead(boxes, cols);
    const rowH = block.rowH || 46;
    if (!block.rows.length) {
      g.font = '500 21px Cairo, Tahoma, sans-serif'; g.fillStyle = '#6B7A90'; g.textAlign = 'right';
      g.fillText(block.empty || 'مفيش بيانات', W - M - 12, y + 32);
      y += rowH;
    }
    for (const row of block.rows) {
      if (y + rowH > BOTTOM) { newPage(); drawTableHead(boxes, cols); }
      g.strokeStyle = '#EFF3F8'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(M, y); g.lineTo(W - M, y); g.stroke();
      row.forEach((cell, i) => {
        const b = boxes[i], cl = cols[i]; if (!b) return;
        const isObj = cell && typeof cell === 'object';
        const txt = String(isObj ? (cell.t == null ? '—' : cell.t) : (cell == null ? '—' : cell));
        const bold = (isObj && cell.bold) || (cl && cl.bold);
        g.font = (bold ? '700 ' : '500 ') + '21px Cairo, Tahoma, sans-serif';
        g.fillStyle = (isObj && cell.color) || (cl && cl.color) || '#0B1220';
        const maxW = b.w - 22;
        const fit = g.measureText(txt).width <= maxW ? txt : (pdfWrap(g, txt, maxW)[0] || '') + '…';
        if (b.align === 'center') { g.textAlign = 'center'; g.fillText(fit, b.left + b.w / 2, y + 32); }
        else { g.textAlign = 'right'; g.fillText(fit, b.right - 12, y + 32); }
      });
      y += rowH;
    }
    g.strokeStyle = '#CBD5E1'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(M, y); g.lineTo(W - M, y); g.stroke();
    y += 10;
  }

  function drawTotals(items) {
    y += 22;
    for (const it of items) {
      const big = !!it.big;
      const h = big ? 54 : 42;
      if (y + h > BOTTOM) newPage();
      g.textAlign = 'right';
      g.font = (big ? '800 28px' : '600 23px') + ' Cairo, Tahoma, sans-serif';
      g.fillStyle = '#6B7A90'; g.fillText(it.label, W - M - 320, y);
      const num = pdfMoney(it.value);
      g.fillStyle = it.color || '#0B1220';
      g.fillText(num, W - M, y);
      const nw = g.measureText(num).width;
      g.font = (big ? '700 19px' : '600 17px') + ' Cairo, Tahoma, sans-serif';
      g.fillStyle = '#6B7A90';
      const unit = it.unit !== undefined ? it.unit : (spec.unit === undefined ? 'ج.م' : spec.unit);
      if (unit) g.fillText(unit, W - M - nw - 10, y);
      y += h;
    }
  }

  function drawNote(text) {
    y += 26;
    g.textAlign = 'right'; g.font = '500 19px Cairo, Tahoma, sans-serif'; g.fillStyle = '#6B7A90';
    for (const ln of pdfWrap(g, text, W - M * 2)) {
      if (y > BOTTOM) newPage();
      g.textAlign = 'right'; g.fillStyle = '#6B7A90'; g.font = '500 19px Cairo, Tahoma, sans-serif';
      g.fillText(ln, W - M, y);
      y += 30;
    }
  }

  function drawSummary(b) {
    const w = W - M * 2;
    const h = 200;
    if (y + h > BOTTOM) newPage();
    g.fillStyle = '#F8FAFC'; g.fillRect(M, y, w, h);
    g.fillStyle = b.color || '#0B1220'; g.fillRect(W - M - 8, y, 8, h);

    g.textAlign = 'right';
    g.fillStyle = '#6B7A90'; g.font = '600 22px Cairo, Tahoma, sans-serif';
    g.fillText(b.label, W - M - 30, y + 48);

    const unit = spec.unit === undefined ? 'ج.م' : spec.unit;
    const num = pdfMoney(b.value);
    g.font = '800 54px Cairo, Tahoma, sans-serif'; g.fillStyle = b.color || '#0B1220';
    g.fillText(num, W - M - 30, y + 120);
    if (unit) {
      const nw = g.measureText(num).width;
      g.font = '700 22px Cairo, Tahoma, sans-serif'; g.fillStyle = '#6B7A90';
      g.fillText(unit, W - M - 40 - nw, y + 118);
    }
    if (b.line) {
      g.textAlign = 'right'; g.font = '500 21px Cairo, Tahoma, sans-serif'; g.fillStyle = '#33415C';
      g.fillText(b.line, W - M - 30, y + 166);
    }
    if (b.badge) {
      g.textAlign = 'left'; g.font = '700 25px Cairo, Tahoma, sans-serif'; g.fillStyle = '#0F766E';
      g.fillText(b.badge, M + 30, y + 50);
    }
    y += h + 16;
  }

  newPage();
  for (const b of (spec.blocks || [])) {
    if (b.type === 'section') drawSection(b.title);
    else if (b.type === 'table') drawTable(b);
    else if (b.type === 'totals') drawTotals(b.items);
    else if (b.type === 'summary') drawSummary(b);
    else if (b.type === 'note') drawNote(b.text);
  }

  pages.forEach((cv, i) => {
    const gg = cv.getContext('2d');
    gg.direction = 'rtl'; gg.textAlign = 'center'; gg.textBaseline = 'alphabetic';
    gg.fillStyle = '#93A0B4'; gg.font = '500 20px Cairo, Tahoma, sans-serif';
    gg.fillText(spec.footer || 'شكراً لتعاملكم معنا', W / 2, H - 96);
    gg.font = '500 18px Cairo, Tahoma, sans-serif';
    gg.fillText(SHOP_INFO.name + ' · ' + SHOP_INFO.kind + ' · ' + SHOP_INFO.addr, W / 2, H - 66);
    gg.fillText('صفحة ' + (i + 1) + ' من ' + pages.length, W / 2, H - 38);
  });
  return pages;
}

async function docPdfBlob(spec) {
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
  try { await document.fonts.load('800 56px Cairo'); await document.fonts.load('500 22px Cairo'); } catch (e) {}
  return buildPdf(docPages(spec).map(pdfImage));
}

async function printDoc(spec, btn) {
  if (!spec) { toast('مفيش بيانات للطباعة'); return; }
  const label = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = 'بجهّز الملف…'; }
  try {
    const blob = await docPdfBlob(spec);
    const filename = spec.filename || 'MezoBook.pdf';
    const how = await sharePdf(blob, filename);
    if (how === 'retry') { saveBlob(blob, filename); toast('الملف اتحفظ — تقدر تبعته على واتساب'); }
    else if (how === 'saved') toast('الملف اتحفظ — تقدر تبعته على واتساب');
  } catch (e) {
    toast('مقدرتش أطلع الملف');
  }
  if (btn) { btn.disabled = false; btn.innerHTML = label; }
}


/* ================= طباعة قائمة الشاشات ================= */
function screensTodayLabel() {
  const d = new Date();
  return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
}

function screensDocSpec() {
  const t = totals();
  const rows = byModel().map((m) => [m.name, fmt(m.q), m.last ? dayLabel(m.last) : '—']);
  return {
    title: 'قائمة الشاشات',
    subtitle: rows.length + ' صنف · ' + fmt(t.total) + ' شاشة',
    dateLine: 'تاريخ الطباعة: ' + screensTodayLabel(),
    unit: 'شاشة',
    blocks: [
      {
        type: 'table',
        columns: [
          { label: 'الصنف', w: 2.6 },
          { label: 'عدد الشاشات', w: 1.2, bold: true },
          { label: 'آخر تاريخ', w: 1.2 }
        ],
        rows: rows,
        empty: 'لسه مفيش أصناف'
      },
      {
        type: 'totals',
        items: [
          { label: 'إجمالي الشاشات', value: t.total },
          { label: 'المدفوع', value: t.paid, color: '#0F766E' },
          { label: 'الباقي', value: t.rem, color: t.rem > 0 ? '#B91C1C' : '#0F766E', big: true }
        ]
      },
      { type: 'note', text: 'الأرقام دي من سجل الشاشات على الجهاز، وبتتزامن مع الحساب أول ما النت يرجع.' }
    ],
    filename: 'MezoBook-Screens.pdf'
  };
}

/* ================= طباعة: نظرة عامة · السجل اليومي · الحساب ================= */
function screensHomeDocSpec() {
  const t = totals();
  const days = new Set(entries.filter(e => e.d).map(e => e.d)).size;
  const models = byModel();
  return {
    title: 'ملخص الشاشات',
    subtitle: fmt(models.length) + ' صنف · ' + fmt(t.total) + ' شاشة',
    dateLine: 'تاريخ الطباعة: ' + screensTodayLabel(),
    unit: 'شاشة',
    blocks: [
      {
        type: 'summary',
        label: t.rem > 0 ? 'الباقي' : 'الحساب مقفول',
        value: t.rem,
        color: t.rem > 0 ? '#B91C1C' : '#0F766E',
        line: 'إجمالي ' + fmt(t.total) + ' شاشة · مدفوع ' + fmt(t.paid) + ' شاشة',
        badge: t.rem > 0 ? '' : 'الحساب مقفول'
      },
      {
        type: 'table',
        columns: [{ label: 'البيان', w: 2.2 }, { label: 'العدد', w: 1.2 }],
        rows: [
          ['إجمالي الشاشات', fmt(t.total)],
          ['المدفوع', fmt(t.paid)],
          ['الباقي', fmt(t.rem)],
          ['عدد الأيام', fmt(days)],
          ['عدد الأصناف', fmt(models.length)]
        ],
        empty: ''
      },
      { type: 'section', title: 'أكتر الأصناف' },
      {
        type: 'table',
        columns: [
          { label: 'الصنف', w: 2.6 },
          { label: 'الشاشات', w: 1.0, bold: true },
          { label: 'آخر تاريخ', w: 1.2 }
        ],
        rows: models.slice(0, 8).map((m) => [m.name, fmt(m.q), m.last ? dayLabel(m.last) : '—']),
        empty: 'لسه مفيش أصناف'
      },
      { type: 'note', text: 'الأرقام دي من سجل الشاشات على التطبيق لحظة الطباعة، وبتتزامن مع الحساب أول ما النت يرجع.' }
    ],
    filename: 'MezoBook-Screens-Summary.pdf'
  };
}

function screensLogDocSpec() {
  const q = norm(logQuery);
  const groups = byDay().slice().reverse();
  const rows = [];
  let days = 0, screens = 0, lines = 0, skipped = 0;
  for (const g of groups) {
    const items = dayLines(g).filter((l) => !q || norm(l.m).includes(q));
    if (!items.length) continue;
    const total = dayTotal(g);
    days++; screens += total; lines += items.length;
    const dl = g.key ? dayLabel(g.key) : 'بدون تاريخ';
    rows.push([{ t: dl, bold: true }, { t: 'إجمالي اليوم', bold: true }, { t: fmt(total), bold: true }]);
    for (const l of items) {
      if (rows.length >= 300) { skipped++; continue; }
      rows.push([dl, l.m, fmt(l.q)]);
    }
  }
  return {
    title: 'السجل اليومي',
    subtitle: fmt(days) + ' يوم · ' + fmt(screens) + ' شاشة',
    dateLine: 'تاريخ الطباعة: ' + screensTodayLabel(),
    unit: 'شاشة',
    blocks: [
      {
        type: 'table',
        columns: [
          { label: 'التاريخ', w: 1.4 },
          { label: 'الصنف', w: 2.6 },
          { label: 'العدد', w: 0.9, bold: true }
        ],
        rows: rows,
        empty: 'لسه مفيش شغل متسجل'
      },
      {
        type: 'totals',
        items: [
          { label: 'عدد الأيام', value: days, unit: '' },
          { label: 'عدد السطور', value: lines, unit: '' },
          { label: 'إجمالي الشاشات', value: screens, big: true }
        ]
      },
      { type: 'note', text: (q ? 'دي نتيجة البحث «' + String(logQuery).trim() + '». ' : '') + (skipped ? 'الورقة دي أول 300 سطر — فيه ' + skipped + ' سطر كمان في التطبيق. ' : '') + 'كل سطر محفوظ بتاريخه، وتقدر تعدّل أي سطر من نفس الشاشة.' }
    ],
    filename: 'MezoBook-Screens-Log.pdf'
  };
}

function screensAccountDocSpec() {
  const t = totals();
  const pays = payments.slice().sort((a, b) => {
    if (!a.d && !b.d) return 0;
    if (!a.d) return 1;
    if (!b.d) return -1;
    return a.d < b.d ? 1 : -1;
  });
  return {
    title: 'كشف حساب الشاشات',
    subtitle: fmt(pays.length) + ' دفعة',
    dateLine: 'تاريخ الطباعة: ' + screensTodayLabel(),
    unit: 'شاشة',
    blocks: [
      {
        type: 'summary',
        label: t.rem > 0 ? 'الباقي' : 'الحساب مقفول',
        value: t.rem,
        color: t.rem > 0 ? '#B91C1C' : '#0F766E',
        line: 'إجمالي ' + fmt(t.total) + ' شاشة · مدفوع ' + fmt(t.paid) + ' شاشة',
        badge: t.rem > 0 ? '' : 'الحساب مقفول'
      },
      {
        type: 'table',
        columns: [
          { label: 'التاريخ', w: 1.3 },
          { label: 'البيان', w: 2.4 },
          { label: 'الشاشات', w: 1.1, bold: true }
        ],
        rows: pays.map((p) => [p.d ? dayLabel(p.d) : '—', p.note || 'دفعة', fmt(p.n)]),
        empty: 'لسه مفيش دفعات مسجلة'
      },
      {
        type: 'totals',
        items: [
          { label: 'إجمالي الشاشات', value: t.total },
          { label: 'المدفوع', value: t.paid, color: '#0F766E' },
          { label: 'الباقي', value: t.rem, color: t.rem > 0 ? '#B91C1C' : '#0F766E', big: true }
        ]
      },
      { type: 'note', text: 'كل دفعة بتتسجل بعدد الشاشات اللي اتحسبت، والباقي بيقل لوحده لحد ما الحساب يوصل صفر.' }
    ],
    filename: 'MezoBook-Screens-Account.pdf'
  };
}

/* ================= طباعة: بند واحد لوحده ================= */
function screensDayDocSpec(key) {
  const g = byDay().find((x) => String(x.key) === String(key));
  if (!g) return null;
  const items = dayLines(g);
  const total = dayTotal(g);
  return {
    title: 'يوم ' + (g.key ? dayLabel(g.key) : 'بدون تاريخ'),
    subtitle: fmt(items.length) + ' سطر · ' + fmt(total) + ' شاشة',
    dateLine: 'تاريخ الطباعة: ' + screensTodayLabel(),
    unit: 'شاشة',
    blocks: [
      {
        type: 'table',
        columns: [
          { label: 'الصنف', w: 2.8 },
          { label: 'العدد', w: 0.9, bold: true }
        ],
        rows: items.map((l) => [l.m, fmt(l.q)]),
        empty: 'مفيش سطور في اليوم ده'
      },
      {
        type: 'totals',
        items: [
          { label: 'عدد السطور', value: items.length, unit: '' },
          { label: 'إجمالي اليوم', value: total, big: true }
        ]
      },
      { type: 'note', text: 'اليوم ده لوحده من سجل الشاشات، بنفس الأرقام اللي في السجل.' }
    ],
    filename: 'MezoBook-Screens-Day-' + String(g.key || 'na').replace(/[^\w-]/g, '') + '.pdf'
  };
}

function modelEntries(name) {
  const k = norm(name);
  return entries.filter((e) => norm(e.m) === k).slice().sort((a, b) => String(b.d || '').localeCompare(String(a.d || '')));
}

function screensModelDocSpec(name) {
  const list = modelEntries(name);
  if (!list.length) return null;
  const q = list.reduce((a, e) => a + (+e.q || 0), 0);
  return {
    title: 'صنف',
    subtitle: fmt(list.length) + ' سطر · ' + fmt(q) + ' شاشة',
    partyLabel: 'الصنف',
    partyName: String(name),
    dateLine: 'تاريخ الطباعة: ' + screensTodayLabel(),
    unit: 'شاشة',
    blocks: [
      {
        type: 'table',
        columns: [
          { label: 'التاريخ', w: 1.6 },
          { label: 'العدد', w: 0.9, bold: true }
        ],
        rows: list.map((e) => [e.d ? dayLabel(e.d) : 'بدون تاريخ', fmt(e.q)]),
        empty: 'مفيش سطور'
      },
      {
        type: 'totals',
        items: [
          { label: 'عدد السطور', value: list.length, unit: '' },
          { label: 'إجمالي الشاشات', value: q, big: true }
        ]
      },
      { type: 'note', text: 'ده الصنف ده لوحده من سجل الشاشات.' }
    ],
    filename: 'MezoBook-Screens-Item-' + String(name).replace(/[^\w-]/g, '_') + '.pdf'
  };
}

function screensPaymentDocSpec(id) {
  const p = payments.find((x) => String(x.id) === String(id));
  if (!p) return null;
  const t = totals();
  return {
    title: 'سند دفعة',
    subtitle: p.note || 'دفعة',
    dateLine: 'تاريخ الطباعة: ' + screensTodayLabel(),
    unit: 'شاشة',
    blocks: [
      {
        type: 'summary',
        label: 'المبلغ',
        value: p.n,
        color: '#0F766E',
        line: (p.d ? 'تاريخ الدفعة ' + dayLabel(p.d) : 'بدون تاريخ') + (p.note ? ' · ' + p.note : ''),
        badge: ''
      },
      {
        type: 'totals',
        items: [
          { label: 'إجمالي الشاشات', value: t.total },
          { label: 'المدفوع بعدها', value: t.paid, color: '#0F766E' },
          { label: 'الباقي دلوقتي', value: t.rem, color: t.rem > 0 ? '#B91C1C' : '#0F766E', big: true }
        ]
      },
      { type: 'note', text: 'الدفعة دي مسجلة في كشف حساب الشاشات، والأرقام هنا لحظة الطباعة.' }
    ],
    filename: 'MezoBook-Screens-Payment-' + String(p.id).replace(/[^\w-]/g, '') + '.pdf'
  };
}

document.addEventListener('click', (ev) => {
  const hit = (sel) => (ev.target && ev.target.closest ? ev.target.closest(sel) : null);
  const b = hit('#printModels');
  if (b) { printDoc(screensDocSpec(), b); return; }
  const h = hit('#printHome');
  if (h) { printDoc(screensHomeDocSpec(), h); return; }
  const l = hit('#printLog');
  if (l) { printDoc(screensLogDocSpec(), l); return; }
  const a = hit('#printAccount');
  if (a) { printDoc(screensAccountDocSpec(), a); return; }
  const xm = hit('#xlsModels');
  if (xm) { exportXlsx('models', xm); return; }
  const xl = hit('#xlsLog');
  if (xl) { exportXlsx('log', xl); return; }
  const xa = hit('#xlsAccount');
  if (xa) { exportXlsx('account', xa); return; }
});

window.MezoDoc = { screens: screensDocSpec, blob: docPdfBlob };
window.__mbStartApp = startApp;

})();

/* AUTO-OPEN: لو فيه جلسة محفوظة، افتح على طول بدل شاشة الدخول */
try { if (window.Cloud && Cloud.ready() && Cloud.hasSession() && typeof window.__mbStartApp === 'function') { window.__mbStartApp(); } } catch (e) {}
