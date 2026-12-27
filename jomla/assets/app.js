/* جملة — wholesale app preview */
'use strict';

const S = { db: null, added: [], addedSales: [], addedReturns: [], payments: [], itemEdits: {}, newItems: [], openStmt: null, openItem: null, tab: 'ledger', q: '', shown: 60, salesShown: 10, purShown: 20, retFilter: '', retParty: '', retKind: '' };

/* ---------- helpers ---------- */
const NF = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const nf = (n) => (n === null || n === undefined || Number.isNaN(n)) ? '—' : NF.format(Math.round(n * 100) / 100);
const df = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
const MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
function dateAr(v) {
  if (!v) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return df.format(new Date(v + 'T12:00:00'));
  return v;
}
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);

const ICONS = {
  cash: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
  home: '<path d="M3 10.6 12 3l9 7.6"/><path d="M5.5 9.5V21h13V9.5"/><path d="M9.5 21v-6h5v6"/>',
  truck: '<path d="M2 7h11v9H2z"/><path d="M13 10h4.5l3.5 3.5V16h-8z"/><circle cx="6" cy="18.5" r="1.8"/><circle cx="17" cy="18.5" r="1.8"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5"/><path d="M12 13v8"/>',
  calc: '<rect x="4" y="2.5" width="16" height="19" rx="2.5"/><path d="M8 7h8"/><path d="M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chev: '<path d="m6 9 6 6 6-6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  cart: '<path d="M20.6 12.6 12 21.2 3 12.2V4h8.2l9.4 9.4z"/><circle cx="7.6" cy="7.6" r="1.3"/>',
  back: '<path d="M3.5 12a8.5 8.5 0 1 0 2.9-6.4"/><path d="M3 4.5v5h5"/>',
  doc: '<path d="M6.5 2.5h7l4 4v15h-11z"/><path d="M13.5 2.5v4h4"/><path d="M9.5 12h5M9.5 16h5"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  edit: '<path d="M4 20h4L18.5 9.5l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  rotate: '<path d="M3.5 12a8.5 8.5 0 1 0 2.9-6.4"/><path d="M3 4.5v5h5"/>'
};
const icon = (n, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[n] || ''}</svg>`;

/* ---------- data ---------- */
function addedFor(id) { return S.added.filter((a) => a.supplier === id); }
function addedSalesFor(id) { return S.addedSales.filter((a) => a.customer === id); }
function addedReturnsFor(type, id) { return S.addedReturns.filter((r) => r.type === type && r.party === id); }
function returnsSum(type, id) { return addedReturnsFor(type, id).reduce((a, r) => a + r.total, 0); }
function localToday() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function retId(r) { return r.id || String(r.savedAt || ''); }
function deleteReturn(id) { JomlaSync.commit('return.delete', { id: id }); }

/* ---------- البداية الجديدة (2026-12-09): دفتر نظيف برصيد افتتاحي ---------- */
const BOOK_START = '2026-12-09';
const BOOK_NOTE = 'رصيد افتتاحي — جاي من حسابات قبل التطبيق';

/* بيبني الدفتر الجديد من الدفتر القديم الموجود على السيرفر: نفس الأصناف، وكل طرف برصيده الحالي كسطر افتتاحي.
   الحساب بيحصل على الجهاز، ومفيش أي حاجة على السيرفر بتتكتب أو بتتمسح. */
function buildNewBook(oldDb, st) {
  const keep = { added: S.added, addedSales: S.addedSales, addedReturns: S.addedReturns, payments: S.payments, itemEdits: S.itemEdits, newItems: S.newItems, db: S.db };
  S.added = (st && st.added) || [];
  S.addedSales = (st && st.addedSales) || [];
  S.addedReturns = (st && st.addedReturns) || [];
  S.payments = (st && st.payments) || [];
  S.itemEdits = (st && st.itemEdits) || {};
  S.newItems = (st && st.newItems) || [];
  S.db = oldDb;
  let supOpen = [], cusOpen = [];
  try {
    supOpen = oldDb.suppliers.map((x) => ({ id: x.id, name: x.name, bal: r2(summary(x).balance) }));
    cusOpen = oldDb.customers.map((c) => ({ id: c.id, name: c.name, bal: r2(custSummary(c).balance) }));
  } finally {
    Object.assign(S, keep);
  }
  return {
    meta: { book: 'new', startDate: BOOK_START, note: BOOK_NOTE, from: (oldDb.meta && oldDb.meta.from) || null },
    suppliers: supOpen.map((x) => ({
      id: x.id, name: x.name, sheet: '—', invoices: [], payments: [],
      returns: { total: 0, lines: [], groups: [] },
      totalInvoices: 0, totalPaid: 0, totalReturns: 0,
      sheetBalance: x.bal, balance: x.bal,
      opening: { date: BOOK_START, amount: x.bal, note: BOOK_NOTE }
    })),
    customers: cusOpen.map((x) => ({
      id: x.id, name: x.name, sheet: '—', invoices: [], total: 0, paid: 0, balance: x.bal,
      opening: { date: BOOK_START, amount: x.bal, note: BOOK_NOTE }
    })),
    items: oldDb.items || [],
    payments: []
  };
}

async function loadBook() {
  const cached = JomlaSync.cachedDb();
  if (cached && cached.meta && cached.meta.book === 'new') return cached;
  const enc = await JomlaSync.payload('jomla');
  const key = enc ? await JomlaSync.configValue('jomla.payload_password') : null;
  if (!enc || !key) throw new Error('مفيش بيانات متاحة على السيرفر');
  const old = await decryptPayload(enc, key);
  /* حوادث الدفتر القديم لازم تتقرأ كلها: الدفعة اللي اتسجلت من التطبيق جزء من الرصيد اللي بيتحول */
  let oldEvents;
  try { oldEvents = await JomlaSync.pullApp('jomla'); }
  catch (e) { throw new Error('محتاج نت أول مرة عشان أحسب الرصيد الافتتاحي صح'); }
  const fresh = buildNewBook(old, JomlaSync.reduceEvents(oldEvents));
  JomlaSync.cacheDb(fresh);
  return fresh;
}

/* ---------- تصفية المرتجعات (2026-12-08): المرتجعات سجل منفصل، البداية من 0، الأرشيف محفوظ زي ما هو ---------- */
const RET_RESET_DATE = '2026-12-08';
function applyReturnsReset() {
  if (!S.db || !S.db.suppliers) return;
  for (const s of S.db.suppliers) {
    if (s.returnsReset) continue;
    const r = s.returns || { total: 0, lines: [], groups: [] };
    s.returnsArchive = { total: r.total || 0, lines: r.lines || [], groups: r.groups || [] };
    s.returns = { total: 0, lines: [], groups: [] };
    s.returnsReset = { date: RET_RESET_DATE, total: r.total || 0, groups: (r.groups || []).length, lines: (r.lines || []).length };
  }
}
function archiveReturns(s) { return (s && s.returnsArchive) || { total: 0, lines: [], groups: [] }; }
function archiveTotal() { return S.db.suppliers.reduce((a, s) => a + archiveReturns(s).total, 0); }
function cashReturnsFor(type, id) { return addedReturnsFor(type, id).filter((r) => r.method !== 'swap').reduce((a, r) => a + r.total, 0); }
function balInfo(b, side) {
  const v = Math.round((b || 0) * 100) / 100;
  if (Math.abs(v) < 0.005) return { text: 'مسدد', kind: 'ok', amount: 0, dir: 0 };
  if (side === 'supplier') return v > 0
    ? { text: 'فاضل علينا', kind: 'warn', amount: v, dir: 1 }
    : { text: 'لينا عنده', kind: 'ok', amount: -v, dir: -1 };
  return v > 0
    ? { text: 'فاضل عليه', kind: 'warn', amount: v, dir: 1 }
    : { text: 'علينا له', kind: 'ok', amount: -v, dir: -1 };
}

// «اجمالى الحساب» في الشيت عمود تراكمي لكل عميل — بناخد آخر رقم مسجل لكل عميل
// ونجمعهم على العملاء (مش بنجمع كل الصفوف عشان مايتضاعفش).
function totalAccount() {
  let sum = 0;
  for (const c of S.db.customers) {
    const inv = c.invoices || [];
    let last = 0;
    for (let i = inv.length - 1; i >= 0; i--) {
      if (typeof inv[i].acc === 'number') { last = inv[i].acc; break; }
    }
    // الفواتير اللي بتتضاف من التطبيق ملهاش عمود «اجمالى الحساب»، فبنزوّد قيمتها على الحساب
    const added = addedSalesFor(c.id).reduce((a, b) => a + (b.total || 0), 0);
    sum += last + added;
  }
  return Math.round(sum * 100) / 100;
}

// الدفعات اللي بتتسجل من التطبيق (مستورد أو عميل)
function paymentsFor(type, id) {
  return (S.payments || []).filter((p) => p && p.type === type && p.party === id);
}
function paymentsTotal(type, id) {
  return Math.round(paymentsFor(type, id).reduce((a, p) => a + (p.amount || 0), 0) * 100) / 100;
}

function custSummary(c) {
  const add = addedSalesFor(c.id);
  const addTotal = add.reduce((a, b) => a + b.total, 0);
  const addPaid = add.reduce((a, b) => a + (b.paid || 0), 0);
  const rets = addedReturnsFor('sale', c.id);
  const retTotal = rets.reduce((a, b) => a + b.total, 0);
  const cashRet = cashReturnsFor('sale', c.id);
  return {
    total: c.total + addTotal,
    paid: c.paid + addPaid + paymentsTotal('sale', c.id),
    returns: retTotal,
    cashReturns: cashRet,
    balance: Math.round((c.balance + addTotal - addPaid - cashRet - paymentsTotal('sale', c.id)) * 100) / 100,
    count: c.invoices.length + add.length,
    add, rets,
    appCount: add.length, appTotal: addTotal, appPaid: addPaid + paymentsTotal('sale', c.id),
  };
}

function summary(s) {
  const add = addedFor(s.id);
  const addTotal = add.reduce((a, b) => a + b.total, 0);
  const addPaid = add.reduce((a, b) => a + (b.paid || 0), 0);
  const rets = addedReturnsFor('purchase', s.id);
  const addRet = rets.reduce((a, b) => a + b.total, 0);
  const invoicesTotal = s.totalInvoices + addTotal;
  const paid = s.totalPaid + addPaid + paymentsTotal('purchase', s.id);
  const returns = addRet;                       // سجل المرتجعات من تاريخ التصفية (منفصل عن الباقي)
  const cashRet = cashReturnsFor('purchase', s.id);
  const returnsArchive = archiveReturns(s).total;
  const payTot = paymentsTotal('purchase', s.id);
  let balance;
  if (s.settled) balance = addTotal - addPaid - cashRet - payTot;
  else if (s.sheetBalance !== null && s.sheetBalance !== undefined) balance = s.sheetBalance + addTotal - addPaid - cashRet - payTot;
  else balance = invoicesTotal - paid - returnsArchive - cashRet;
  return { invoicesTotal, paid, returns, cashReturns: cashRet, returnsArchive, balance, count: s.invoices.length + add.length, add, rets, settled: !!s.settled && !add.length, appCount: add.length, appTotal: addTotal, appPaid: addPaid + payTot };
}

// آخر فاتورة لكل حساب + المدفوع والباقي عليه
function lastInvoiceRows(list, kind) {
  return list.map((p) => {
    const invs = p.invoices || [];
    const adds = kind === 'sale' ? addedSalesFor(p.id) : addedFor(p.id);
    const sheetInv = invs.length ? invs[invs.length - 1] : null;
    const addInv = adds.length ? adds[adds.length - 1] : null;
    let inv = sheetInv;
    let idx = invs.length ? invs.length - 1 : null;
    if (addInv) {
      const dAdd = invDateKey(addInv.date) || '';
      const dSheet = sheetInv ? (invDateKey(sheetInv.date) || '') : '';
      if (!sheetInv || dAdd >= dSheet) { inv = addInv; idx = invs.length + adds.length - 1; }
    }
    const sm = kind === 'sale' ? custSummary(p) : summary(p);
    const paid = sm.paid;
    const bal = sm.balance;
    return { id: p.id, name: p.name, n: inv ? inv.n : null, date: inv ? inv.date : null, total: inv ? (inv.total || 0) : 0, paid, bal, idx, inv };
  });
}

function lastInvCard(rows, title, hrefBase, ours, theirs) {
  return `<div class="card card-pad" style="margin-top:14px">
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
      <h3 style="font-size:14px">${esc(title)}</h3>
    </div>
    <div class="table-wrap">
      <table class="ledger">
        <thead><tr><th>الحساب</th><th>آخر فاتورة</th><th>التاريخ</th><th class="n">السعر</th><th class="n">المدفوع على الحساب</th><th class="n">الباقي</th></tr></thead>
        <tbody>${rows.map((r) => `<tr>
          <td><a href="${hrefBase}${r.id}">${esc(r.name)}</a></td>
          <td class="t-main">${r.n != null ? 'فاتورة ' + esc(r.n) : '—'}</td>
          <td>${r.date ? dateAr(r.date) : '<span class="t-sub">—</span>'}</td>
          <td class="n">${nf(r.total)}</td>
          <td class="n pos">${nf(r.paid)}</td>
          <td class="n" style="color:${r.bal > 0 ? 'var(--red)' : 'var(--brandink)'};font-weight:700">${nf(Math.abs(r.bal))}${Math.abs(r.bal) < 0.005 ? ' (مسدد)' : ''}</td>
        </tr>`).join('')}</tbody>
      </table>
    </div>
    <div style="display:flex;gap:10px;margin-top:10px;flex-wrap:wrap">
      <span class="pill ok">لينا <b class="num" style="margin-inline-start:4px">${nf(ours)}</b> ج.م</span>
      <span class="pill bad">علينا <b class="num" style="margin-inline-start:4px">${nf(theirs)}</b> ج.م</span>
    </div>
  </div>`;
}

function allInvoices() {
  const out = [];
  for (const s of S.db.suppliers) {
    for (const inv of s.invoices) out.push({ supplier: s.name, supplierId: s.id, n: inv.n, date: inv.date, total: inv.total, lines: inv.lines, added: false });
  }
  for (const a of S.added) {
    const s = S.db.suppliers.find((x) => x.id === a.supplier);
    out.push({ supplier: s ? s.name : '', supplierId: a.supplier, n: a.n, date: a.date, total: a.total, lines: a.lines, added: true });
  }
  return out;
}

function monthly(sups) {
  const map = new Map();
  for (const s of sups) for (const inv of s.invoices) {
    if (!inv.date) continue;
    const k = inv.date.slice(0, 7);
    map.set(k, (map.get(k) || 0) + (inv.total || 0));
  }
  const keys = [...map.keys()].sort().slice(-10);
  return keys.map((k) => ({ k, label: MONTHS[parseInt(k.slice(5), 10) - 1], v: map.get(k) }));
}

/* ---------- shell ---------- */
const NAV = [
  { href: '#/home', label: 'الرئيسية', icon: 'home', m: 1 },
  { href: '#/invoices', label: 'الفواتير', icon: 'doc' },
  { href: '#/sales', label: 'المبيعات', icon: 'cart', m: 1 },
  { href: '#/purchases', label: 'مشتريات', icon: 'truck', m: 1 },
  { href: '#/returns', label: 'المرتجعات', icon: 'back' },
  { href: '#/payments', label: 'المدفوعات', icon: 'cash' },
  { href: '#/suppliers', label: 'المستوردين', icon: 'truck' },
  { href: '#/accounts', label: 'الحسابات', icon: 'calc', m: 1 },
  { href: '#/photo', label: 'فاتورة بصورة', icon: 'doc' },
  { href: '#/settings', label: 'الإعدادات', icon: 'info' }
];
const NAV_MORE = NAV.filter((n) => !n.m);

function renderShell() {
  const navHtml = NAV.map((n) => `<a href="${n.href}" data-nav>${icon(n.icon)}<span>${n.label}</span></a>`).join('');
  const tabHtml = NAV.map((n) => `<a href="${n.href}" data-nav class="${n.m ? 'tb-main' : 'tb-extra'}">${icon(n.icon)}<span>${n.label}</span></a>`).join('');
  const moreTab = `<button type="button" class="tb-more" data-more>${icon('more')}<span>المزيد</span></button>`;
  const moreLinks = NAV_MORE.map((n) => `<a href="${n.href}" data-sheet-close>${icon(n.icon)}<span>${n.label}</span></a>`).join('');
  $('#app').innerHTML = `
  <aside class="side">
    <div class="brand">
      <div class="mark">ج</div>
      <div><div class="brand-name">جملة</div><div class="brand-sub">مشتريات وحسابات</div></div>
    </div>
    <nav class="nav">${navHtml}</nav>
    <div class="side-foot">
      <div class="avatar">أ</div>
      <div><div class="who">أحمد عطا</div><div class="role">صاحب المحل</div></div>
      <button class="btn btn-icon btn-ghost" style="margin-inline-start:auto" title="قفل" data-lock>${icon('lock')}</button>
    </div>
  </aside>
  <div class="shell">
    <header class="topbar">
      <div><h1 id="page-title"></h1><div class="sub" id="page-sub"></div></div>
      <div class="topbar-actions" id="top-actions"><span class="sync-badge" id="sync-badge"></span><button class="btn btn-primary" data-new-invoice>${icon('plus')} فاتورة جديدة</button></div>
    </header>
    <main class="view" id="view"></main>
  </div>
  <nav class="tabbar">${tabHtml}${moreTab}</nav>
  <div class="sheet-wrap" id="more-sheet">
    <div class="sheet-bd" data-sheet-close></div>
    <div class="sheet" role="dialog" aria-label="المزيد">
      <div class="sheet-bar"></div>
      <div class="sheet-title">المزيد</div>
      <div class="sheet-grid">${moreLinks}</div>
    </div>
  </div>`;
  $('#app').hidden = false;
}

function setActive(hash) {
  const base = '#/' + hash.split('/')[1];
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === base));
  const moreBtn = $('.tb-more');
  if (moreBtn) moreBtn.classList.toggle('active', NAV_MORE.some((n) => n.href === base));
}

/* ---------- المزيد (bottom sheet on phones) ---------- */
function setMoreSheet(open) {
  const w = $('#more-sheet');
  if (!w) return;
  w.classList.toggle('on', !!open);
  document.body.style.overflow = open ? 'hidden' : '';
}
function closeMoreSheet() { setMoreSheet(false); }

/* ---------- views ---------- */
function viewHome() {
  const sups = S.db.suppliers.filter((s) => !s.review);
  const custs = S.db.customers;
  const totBal = Math.round(sups.reduce((a, s) => a + summary(s).balance, 0) * 100) / 100;
  const cBal = Math.round(custs.reduce((a, c) => a + custSummary(c).balance, 0) * 100) / 100;
  const net = Math.round((cBal - totBal) * 100) / 100;

  const latestOf = (rows) => rows.filter((r) => r.n != null).sort((a, b) => String(b.date || '0000').localeCompare(String(a.date || '0000')))[0] || null;
  const lastSaleOne = latestOf(lastInvoiceRows(custs, 'sale'));
  const lastPurOne = latestOf(lastInvoiceRows(sups, 'purchase'));
  const rawLastInv = (row) => (row && row.inv ? row.inv : null);
  const paidOf = (inv) => {
    if (!inv) return null;
    if (typeof inv.paid === 'number') return inv.paid;
    if (typeof inv.paidRaw === 'number') return inv.paidRaw;
    return null;
  };
  const salePaid = paidOf(rawLastInv(lastSaleOne, 'sale'));
  const purPaid = paidOf(rawLastInv(lastPurOne, 'purchase'));
  const saleAcctBal = lastSaleOne ? custSummary(custs.find((x) => x.id === lastSaleOne.id)).balance : null;
  const purAcctBal = lastPurOne ? summary(sups.find((x) => x.id === lastPurOne.id)).balance : null;

  const money = (v) => (v == null ? '—' : nf(Math.abs(v)));
  const who = (row) => (row ? `${esc(row.name)} · فاتورة ${esc(row.n)}${row.date ? ' · ' + dateAr(row.date) : ''}` : 'مفيش فواتير لسه');

  const tile = (label, val, foot, color) => `<div class="hv-tile">
    <div class="hv-lbl">${label}</div>
    <div class="hv-big num" style="color:${color}">${money(val)}<small>ج.م</small></div>
    <div class="hv-foot">${foot}</div>
  </div>`;
  const row = (kind) => {
    const sale = kind === 'sale';
    const r = sale ? lastSaleOne : lastPurOne;
    const paid = sale ? salePaid : purPaid;
    const bal = sale ? saleAcctBal : purAcctBal;
    return `<div class="hv-row">
      <div class="hv-row-main" ${r && r.idx != null ? `data-open-inv="${sale ? 'sale' : 'purchase'}|${esc(r.id)}|${r.idx}" style="cursor:pointer"` : ''}>
        <div class="hv-row-k">${sale ? 'آخر فاتورة بيع' : 'آخر فاتورة شراء'}</div>
        <div class="hv-row-who">${who(r)}</div>
        <div class="hv-row-acct">باقي الحساب ${sale ? 'عليه' : 'علينا'} <b class="num" style="color:${bal > 0.004 ? 'var(--red)' : 'var(--brandink)'}">${money(bal)}</b> ج.م</div>
      </div>
      <div class="hv-row-nums">
        <div><span>إجمالي الفاتورة</span><b class="num">${r ? nf(r.total) : '—'}</b></div>
        <div><span>مدفوع منها</span><b class="num">${money(paid)}</b></div>
        <div><span>باقي الفاتورة</span><b class="num">${paid == null || !r ? '—' : money(r.total - paid)}</b></div>
      </div>
      ${r && r.idx != null ? `<div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn btn-sm" data-print-inv="${sale ? 'sale' : 'purchase'}|${r.id}|${r.idx}">${icon('doc')} طباعة</button><a class="btn btn-sm" href="#/invoice/${sale ? 'sale' : 'purchase'}/${esc(r.id)}/${r.idx}">فتح</a></div>` : ''}
    </div>`;
  };
  return `
  <div class="toolbar" style="margin:0 0 12px;gap:8px;flex-wrap:wrap">
    <span class="count">ملخص المحل</span>
    <button class="btn btn-sm" style="margin-inline-start:auto" data-print-home>${icon('doc')} طباعة / PDF</button>
  </div>
  <div class="quick-row">
    <button class="btn btn-primary" data-new-invoice="sale">${icon('plus')} فاتورة بيع</button>
    <button class="btn" data-new-invoice="purchase">${icon('plus')} فاتورة مشتريات</button>
    <button class="btn" data-pay="sale">${icon('cash')} تسجيل دفعة</button>
  </div>
  <div class="hv-tiles">
    ${tile('لينا', cBal, 'فاضل على العملاء', 'var(--brandink)')}
    ${tile('علينا', totBal, 'فاضل للمستوردين', totBal > 0 ? 'var(--red)' : 'var(--brandink)')}
    ${tile('الصافي', net, net > 0 ? 'لينا' : net < 0 ? 'علينا' : 'متساوي', 'var(--ink)')}
  </div>
  <div class="hv-rows">${row('sale')}${row('purchase')}</div>`;
}

function viewSuppliers() {
  const sups = S.db.suppliers;
  const main = sups;
  return `
  <div class="toolbar" style="margin:0 0 12px;gap:8px;flex-wrap:wrap">
    <span class="count">${sups.length} مستورد</span>
    <button class="btn btn-sm" style="margin-inline-start:auto" data-print-suppliers>${icon('doc')} طباعة / PDF</button>
    <button class="btn btn-sm" data-xls="suppliers">إكسيل</button>
  </div>
  <div class="grid sups">
  ${main.map((s) => {
    const sm = summary(s);
    const pct = sm.invoicesTotal ? Math.min(100, Math.round((sm.paid / sm.invoicesTotal) * 100)) : 0;
    return `<div class="card sup-card">
      <div class="sup-top">
        <div class="sup-ava">${esc(s.name.slice(0, 1))}</div>
        <div style="flex:1"><div class="sup-name">${esc(s.name)}</div><div class="sup-meta">${sm.count} فاتورة · ${sm.returns ? 'فيه مرتجعات' : 'مفيش مرتجعات'}</div></div>
        <button class="btn btn-sm" data-pay="purchase" data-pay-party="${s.id}">تسجيل دفعة</button>
        <a class="btn btn-sm" href="#/supplier/${s.id}">كشف الحساب</a>
        <button class="btn btn-sm" data-print-supstmt="${s.id}">${icon('doc')} طباعة</button>
      </div>
      ${sm.invoicesTotal ? `<div class="bar"><i style="width:${pct}%"></i><i class="rest" style="width:${100 - pct}%"></i></div>`
        : `<div style="font-size:12px;color:var(--muted)">${(s.opening && s.opening.amount) ? BOOK_NOTE + ' · ' + dateAr(s.opening.date) : 'مفيش فواتير لسه'}</div>`}
      <div class="sup-nums">
        <div><div class="k">المشتريات</div><div class="v num">${nf(sm.invoicesTotal)}</div></div>
        <div><div class="k">المدفوع</div><div class="v num">${nf(sm.paid)}</div></div>
        <div><div class="k">المرتجعات</div><div class="v num">${nf(sm.returns)}</div></div>
        <div><div class="k">${balInfo(sm.balance, 'supplier').text}</div><div class="v num" style="color:${sm.balance > 0 ? 'var(--red)' : 'var(--brandink)'}">${nf(Math.abs(sm.balance))}</div></div>
      </div>
    </div>`;
  }).join('')}
  </div>
  `;
}

function ledgerRows(s) {
  // Sheet order, exactly as recorded - no re-sorting, so the ledger can be audited line by line.
  const rows = [];
  const op = (s.opening && s.opening.amount) || 0;
  if (op) rows.push({ date: s.opening.date, dateLabel: '', label: s.opening.note || BOOK_NOTE, invoice: null, paid: null, balance: op, kind: 'opening' });
  for (const p of s.payments) {
    rows.push({ date: p.date, dateLabel: p.dateLabel, label: p.paid ? 'دفعة' : 'فاتورة', invoice: p.invoice, paid: p.paid, balance: p.balance, method: p.method, kind: 'sheet' });
  }
  for (const r of addedReturnsFor('purchase', s.id)) {
    if (r.method === 'swap') continue;
    rows.push({ date: r.date, dateLabel: '', label: `مرتجع ${r.n} (فلوس رجعت)${r.note ? ' · ' + r.note : ''}`, invoice: null, paid: null, ret: r.total, balance: null, kind: 'return' });
  }
  for (const a of addedFor(s.id)) {
    rows.push({ date: a.date, dateLabel: '', label: `فاتورة ${a.n} (جديدة)`, invoice: a.total, paid: a.paid || null, balance: null, kind: 'added' });
  }
  for (const p of paymentsFor('purchase', s.id)) {
    rows.push({ date: p.date, dateLabel: '', label: 'دفعة' + (p.method ? ' · ' + p.method : '') + (p.note ? ' · ' + p.note : ''), invoice: null, paid: p.amount, balance: null, method: p.method || 'من التطبيق', kind: 'pay' });
  }
  // Running balance: a row keeps the balance recorded in his sheet; any row without one continues from the last known balance.
  let run = 0;
  for (const r of rows) {
    if (r.balance !== null && r.balance !== undefined) { run = r.balance; continue; }
    run = Math.round((run + (r.invoice || 0) - (r.paid || 0) - (r.ret || 0)) * 100) / 100;
    r.balance = run;
  }
  return rows;
}

// سطر الشيت مالوش رقم فاتورة، فبنربطه بالفاتورة لو التاريخ والإجمالي مطابقين لواحد بس
function supplierLedgerIdx(s, r) {
  if (!r || r.invoice == null || !r.date) return null;
  let hit = null, n = 0;
  s.invoices.forEach((inv, i) => {
    if (String(inv.date) === String(r.date) && Math.abs((+inv.total || 0) - (+r.invoice || 0)) < 0.51) { hit = i; n++; }
  });
  return n === 1 ? hit : null;
}

function viewSupplier(id) {
  const s = S.db.suppliers.find((x) => x.id === id);
  if (!s) return `<div class="empty">المستورد مش موجود</div>`;
  const sm = summary(s);
  const rows = ledgerRows(s);
  const tab = S.tab;
  const tabs = [['ledger', 'كشف الحساب'], ['invoices', `الفواتير (${sm.count})`], ['returns', `المرتجعات (${addedReturnsFor('purchase', s.id).length})`]];

  const head = `
  <div class="breadcrumb"><a href="#/suppliers">المستوردين</a><span>›</span><span>${esc(s.name)}</span></div>
  <div class="card card-pad" style="margin-bottom:16px">
    <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">
      <div class="sup-ava" style="width:52px;height:52px;font-size:19px">${esc(s.name.slice(0, 1))}</div>
      <div style="flex:1;min-width:160px">
        <div class="sup-name" style="font-size:19px">${esc(s.name)}</div>
        <div class="sup-meta">${sm.count} فاتورة${s.sheet && s.sheet !== '—' ? ' · من شيت «' + esc(s.sheet) + '»' : ''}</div>
      </div>
      <button class="btn btn-primary" data-add-invoice="${s.id}">${icon('plus')} فاتورة جديدة</button>
      <button class="btn" data-pay="purchase" data-pay-party="${s.id}">${icon('plus')} تسجيل دفعة</button>
      <button class="btn" data-new-return="purchase" data-return-party="${s.id}">${icon('back')} مرتجع</button>
      <button class="btn" data-print-supstmt="${s.id}">${icon('doc')} طباعة كشف الحساب</button>
    </div>
    <div class="grid mini-kpis" style="margin-top:18px">
      <div><div style="font-size:12px;color:var(--muted)">إجمالي المشتريات</div><div class="num" style="font-size:19px;font-weight:800">${nf(sm.invoicesTotal)}</div></div>
      <div><div style="font-size:12px;color:var(--muted)">المدفوع</div><div class="num" style="font-size:19px;font-weight:800">${nf(sm.paid)}</div></div>
      <div><div style="font-size:12px;color:var(--muted)">المرتجعات (من ${dateAr(RET_RESET_DATE)})</div><div class="num" style="font-size:19px;font-weight:800">${nf(sm.returns)}</div>${sm.returnsArchive ? `<div style="font-size:11px;color:var(--faint)">أرشيف قبل التصفية ${nf(sm.returnsArchive)}</div>` : ''}</div>
      <div><div style="font-size:12px;color:var(--muted)">الباقي</div><div class="num" style="font-size:19px;font-weight:800;color:${sm.balance > 0 ? 'var(--red)' : 'var(--brandink)'}">${nf(Math.abs(sm.balance))}</div><div style="font-size:11px;color:var(--muted)">${balInfo(sm.balance, 'supplier').text}</div></div>
    </div>
  </div>`;

  let body = '';
  if (tab === 'ledger') {
    body = rows.length ? `
      <div class="card table-wrap">
        <table class="ledger">
          <thead><tr><th>التاريخ</th><th>البيان</th><th class="n">فاتورة</th><th class="n">مدفوع</th><th class="n">مرتجع</th><th class="n">الرصيد بعدها</th><th class="hide-sm">طريقة الدفع</th></tr></thead>
          <tbody>
          ${rows.map((r) => {
            const sidx = r.kind === 'sheet' && r.invoice ? supplierLedgerIdx(s, r) : null;
            const key = sidx != null ? 'purchase|' + s.id + '|' + sidx : '';
            const open = key && S.openStmt === key;
            return `<tr${key ? ` class="stmt-row${open ? ' open' : ''}" data-stmt-row="${key}" style="cursor:pointer"` : ''}>
            <td>${r.date ? dateAr(r.date) : `<span class="t-sub">${esc(r.dateLabel || '—')}</span>`}</td>
            <td class="t-main">${esc(r.label)}</td>
            <td class="n">${r.invoice ? nf(r.invoice) : '—'}</td>
            <td class="n pos">${r.paid ? nf(r.paid) : '—'}</td>
            <td class="n neg">${r.ret ? nf(r.ret) : '—'}</td>
            <td class="n bal" style="white-space:nowrap">${nf(r.balance)}${stmtPrintBtn('purchase', s.id, sidx)}</td>
            <td class="hide-sm">${r.method ? `<span class="pill">${esc(r.method)}</span>` : '—'}</td>
          </tr>` + (open ? `<tr class="stmt-open"><td colspan="7" style="background:var(--bg2, #F8FAFC);padding:10px 14px">${stmtLinesHtml('purchase', s.id, sidx)}</td></tr>` : '');
          }).join('')}
          </tbody>
          <tfoot><tr class="t-total"><td colspan="2">الإجمالي</td><td class="n">${nf(sm.invoicesTotal)}</td><td class="n">${nf(sm.paid)}</td><td class="n">${nf(sm.cashReturns)}</td><td class="n">${nf(sm.balance)}</td><td class="hide-sm"></td></tr></tfoot>
        </table>
      </div>
      <div class="callout info" style="margin-top:12px">${icon('info')}
        <div>كل سطر محفوظ بتاريخه ومش بيتمسح — ده كشف الحساب اللي تراجع منه أي وقت. مرتجع الفلوس بينزل هنا كسطر وبيتخصم من الرصيد، والاستبدال بيتسجل في تاب «المرتجعات» بس ومش بيحرك الرصيد.</div>
      </div>`
      : `<div class="card"><div class="empty">مفيش حركات دفع مسجلة في الشيت للمستورد ده.<br>الباقي محسوب كده: المشتريات ناقص المدفوع ناقص مرتجع الفلوس، والناتج <b class="num">${nf(sm.balance)}</b> ج.م</div></div>`;
  } else if (tab === 'invoices') {
    const list = [...s.invoices];
    body = list.length ? list.map((inv, ii) => `
      <div class="inv" data-inv>
        <div class="inv-head" data-toggle>
          <div class="inv-no">فاتورة ${inv.n}</div>
          <div class="inv-date">${dateAr(inv.date)}</div>
          <div class="inv-amt">${nf(inv.total)} <span style="font-size:11px;color:var(--faint);font-weight:600">ج.م</span></div>
          ${icon('chev', 'chev')}
        </div>
        <div class="inv-body">
          <table>
            <thead><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">السعر</th><th class="n">الإجمالي</th></tr></thead>
            <tbody>${inv.lines.map((l) => `<tr><td>${esc(l.item)}</td><td class="n">${nf(l.qty)}</td><td class="n">${nf(l.price)}</td><td class="n">${nf(l.total)}</td></tr>`).join('')}</tbody>
          </table>
          <div style="display:flex;gap:18px;padding:10px 16px;border-top:1px solid var(--line2);font-size:12.5px;color:var(--muted)">
            <span>إجمالي الفاتورة: <b class="num" style="color:var(--ink)">${nf(inv.total)}</b></span>
            <button class="btn btn-sm" data-print-inv="purchase|${esc(s.id)}|${ii}" style="margin-inline-start:auto">${icon('doc')} طباعة الفاتورة</button>
          </div>
        </div>
      </div>`).join('') : `<div class="card"><div class="empty">مفيش فواتير</div></div>`;
    if (addedFor(s.id).length) {
      body = addedFor(s.id).map((a) => `<div class="inv open" data-inv>
        <div class="inv-head" data-toggle>
          <div class="inv-no">فاتورة ${a.n} <span class="pill info">مضافة من التطبيق</span></div>
          <div class="inv-date">${dateAr(a.date)}</div>
          <div class="inv-amt">${nf(a.total)} <span style="font-size:11px;color:var(--faint);font-weight:600">ج.م</span></div>
          ${icon('chev', 'chev')}
        </div>
        <div class="inv-body">
          <table>
            <thead><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">السعر</th><th class="n">الإجمالي</th></tr></thead>
            <tbody>${a.lines.map((l) => `<tr><td>${esc(l.item)}</td><td class="n">${nf(l.qty)}</td><td class="n">${nf(l.price)}</td><td class="n">${nf(l.total)}</td></tr>`).join('')}</tbody>
          </table>
        </div>
      </div>`).join('') + body;
    }
  } else {
    const adds = addedReturnsFor('purchase', s.id);
    const arch = archiveReturns(s);
    const newTotal = adds.reduce((a, r) => a + r.total, 0);
    const recRows = [{ date: RET_RESET_DATE, label: 'تصفية المرتجعات (البداية من 0)', n: null, total: null, bal: 0 }]
      .concat(adds.map((r) => ({ date: r.date, label: `مرتجع${r.note ? ' · ' + r.note : ''}`, n: r.lines.length, total: r.total, bal: null, rec: r })));
    let run = 0;
    for (const row of recRows) { if (row.bal === null) { run = Math.round((run + (row.total || 0)) * 100) / 100; row.bal = run; } else run = row.bal; }
    const record = `<div class="card table-wrap">
      <table class="ledger">
        <thead><tr><th>التاريخ</th><th>البيان</th><th>الطريقة</th><th class="n">أصناف</th><th class="n">قيمة المرتجع</th><th class="n hide-sm">الفرق</th><th class="n">الرصيد بعدها</th></tr></thead>
        <tbody>${recRows.map((r) => `<tr>
          <td>${dateAr(r.date)}</td>
          <td class="t-main">${esc(r.label)}</td>
          <td>${r.rec ? retKindPill(r.rec) : '—'}</td>
          <td class="n">${r.n === null ? '—' : nf(r.n)}</td>
          <td class="n neg">${r.total === null ? '—' : nf(r.total)}</td>
          <td class="n hide-sm">${r.rec ? retDiffLabel(r.rec) : '—'}</td>
          <td class="n bal">${nf(r.bal)}</td>
        </tr>`).join('')}</tbody>
        <tfoot><tr class="t-total"><td colspan="4">إجمالي المرتجعات من التصفية</td><td class="n">${nf(newTotal)}</td><td class="n hide-sm"></td><td class="n">${nf(newTotal)}</td></tr></tfoot>
      </table>
    </div>`;
    const addCards = adds.slice().reverse().map((r) => retCardHtml(r, true, s.name)).join('');
    const archCards = arch.groups.map((grp) => `
      <div class="inv">
        <div class="inv-head" data-toggle>
          <div class="inv-no">مرتجع ${grp.n}</div>
          <div class="inv-date">${dateAr(grp.date)}</div>
          <div class="inv-amt">${nf(grp.total)}</div>
          ${icon('chev', 'chev')}
        </div>
        <div class="inv-body">
          <table>
            <thead><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">السعر</th><th class="n">إجمالي المرتجع</th><th>ملاحظات</th></tr></thead>
            <tbody>${grp.lines.map((l) => `<tr><td>${esc(l.item)}</td><td class="n">${nf(l.qty)}</td><td class="n">${nf(l.price)}</td><td class="n">${nf(l.total)}</td><td class="t-sub">${esc(l.note || '')}</td></tr>`).join('')}</tbody>
          </table>
        </div>
      </div>`).join('');
    body = `
      <div class="card card-pad" style="display:flex;gap:18px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
        <div style="flex:1;min-width:220px">
          <div style="font-size:13px;color:var(--muted)">سجل المرتجعات — منفصل عن حساب الباقي</div>
          <div style="font-size:15px;font-weight:800;margin-top:3px">تصفية المرتجعات · ${dateAr(RET_RESET_DATE)}</div>
          <div class="t-sub" style="margin-top:4px">من التاريخ ده المرتجعات سجل منفصل: فلوس رجعت بتتخصم من الباقي، والاستبدال بيتسجل من غير خصم. الأرشيف القديم محفوظ تحت للمراجعة.</div>
        </div>
        <div style="text-align:center"><div style="font-size:12px;color:var(--muted)">من التصفية</div><div class="num" style="font-size:20px;font-weight:800;color:var(--red)">${nf(newTotal)}</div></div>
        <div style="text-align:center"><div style="font-size:12px;color:var(--muted)">أرشيف قبل التصفية</div><div class="num" style="font-size:16px;font-weight:700;color:var(--muted)">${nf(arch.total)}</div></div>
      </div>
      ${record}
      <div class="toolbar" style="margin:16px 0 6px"><span class="count">تفاصيل مرتجعات من التصفية</span>
        <button class="btn btn-sm btn-primary" data-new-return="purchase" data-return-party="${s.id}" style="margin-inline-start:auto">${icon('plus')} مرتجع جديد</button></div>
      ${addCards || `<div class="card"><div class="empty">مفيش مرتجعات جديدة من تاريخ التصفية.</div></div>`}
      <div class="toolbar" style="margin:20px 0 6px"><span class="count">أرشيف المرتجعات قبل ${dateAr(RET_RESET_DATE)} (محفوظ للمراجعة)</span></div>
      ${archCards || `<div class="card"><div class="empty">مفيش أرشيف مرتجعات للمستورد ده.</div></div>`}
      <div class="card card-pad" style="display:flex;justify-content:space-between;align-items:center;margin-top:10px">
        <b>إجمالي الأرشيف قبل التصفية</b><b class="num" style="font-size:16px;color:var(--muted)">${nf(arch.total)} ج.م</b>
      </div>`;
  }

  return head + `<div class="toolbar"><div class="seg">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>` + body;
}

function itemList() {
  const base = S.db.items.map((it, i) => {
    const e = S.itemEdits[i];
    return e ? Object.assign({}, it, e, { _i: i, edited: true }) : Object.assign({}, it, { _i: i });
  });
  const fresh = S.newItems.map((it, i) => Object.assign({}, it, { _n: i, fresh: true }));
  return fresh.concat(base);
}

function priceFor(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return null;
  let best = null;
  for (const it of itemList()) if (it.item.toLowerCase() === n && it.price) best = it.price;
  return best;
}

function viewPurchases() {
  const sms = S.db.suppliers.map(summary);
  const invTot = Math.round(sms.reduce((a, s) => a + s.invoicesTotal, 0) * 100) / 100;
  const paidTot = Math.round(sms.reduce((a, s) => a + s.paid, 0) * 100) / 100;
  const balTot = Math.round(sms.reduce((a, s) => a + s.balance, 0) * 100) / 100;
  const rows = [];
  for (const s of S.db.suppliers) {
    s.invoices.forEach((i, idx) => rows.push({ s, inv: i, idx, added: false }));
    addedFor(s.id).forEach((a, k) => rows.push({ s, inv: a, idx: s.invoices.length + k, added: true }));
  }
  rows.sort((a, b) => String(b.inv.date || '').localeCompare(String(a.inv.date || '')));
  const pq = String(S.purQ || '').trim().toLowerCase();
  const shown0 = pq ? rows.filter((r) => (r.s.name + ' ' + (r.inv.n == null ? '' : r.inv.n)).toLowerCase().indexOf(pq) >= 0) : rows;
  const shown = shown0.slice(0, S.purShown || 20);
  const rest = shown0.length - shown.length;
  const openingSum = Math.round(S.db.suppliers.reduce((a, x) => a + ((x.opening && x.opening.amount) || 0), 0) * 100) / 100;
  const retSum = Math.round(S.db.suppliers.reduce((a, x) => a + cashReturnsFor('purchase', x.id), 0) * 100) / 100;
  const rowActions = (r) => `${r.added ? `<button class="btn btn-sm" data-edit-inv="purchase|${r.s.id}|${r.idx}">تعديل</button><button class="btn btn-sm" data-del-inv="purchase|${r.s.id}|${r.idx}">حذف</button>` : ''}<a class="btn btn-sm" href="#/invoice/purchase/${r.s.id}/${r.idx}">فتح</a><button class="btn btn-sm" data-print-inv="purchase|${r.s.id}|${r.idx}">طباعة</button>`;
  const isPhone = (typeof window !== 'undefined') && window.innerWidth <= 720;
  const phoneList = `<div class="plist">${shown.map((r) => `<div class="card card-pad" style="margin-bottom:8px">
      <div style="display:flex;align-items:flex-start;gap:10px">
        <div style="min-width:0">
          <div style="font-weight:800;font-size:14px">فاتورة ${esc(r.inv.n)}${r.added ? ' <span class="pill info">مضافة من التطبيق</span>' : ''}</div>
          <div class="t-sub" style="margin-top:2px">${esc(r.s.name)} · ${r.inv.date ? dateAr(r.inv.date) : 'من غير تاريخ'} · ${nf((r.inv.lines || []).length)} صنف</div>
        </div>
        <div class="num" style="margin-inline-start:auto;font-weight:800;font-size:16px;white-space:nowrap">${nf(r.inv.total)} <small style="font-size:10.5px;color:var(--faint)">ج.م</small></div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">${rowActions(r)}</div>
    </div>`).join('')}</div>`;
  return `
  <div class="grid kpis" style="grid-template-columns:repeat(${closedGap(invTot, paidTot, balTot) > 0 ? 4 : 3},minmax(0,1fr));margin-bottom:16px">
    <div class="kpi accent">
      <div class="lbl">إجمالي المشتريات</div>
      <div class="val num">${nf(invTot)}<small>ج.م</small></div>
      <div class="foot">${S.db.suppliers.length} مستوردين · ${nf(rows.length)} فاتورة</div>
    </div>
    <div class="kpi">
      <div class="lbl">المدفوع</div>
      <div class="val num">${nf(paidTot)}<small>ج.م</small></div>
      <div class="foot">${invTot ? Math.round((paidTot / invTot) * 100) : 0}% من المشتريات</div>
    </div>
    ${closedGap(invTot, paidTot, balTot) > 0 ? `<div class="kpi">
      <div class="lbl">اتقفل بدون دفعة</div>
      <div class="val num">${nf(closedGap(invTot, paidTot, balTot))}<small>ج.م</small></div>
      <div class="foot">فواتير اتقفلت من غير ما تتدفع</div>
    </div>` : ''}
    <div class="kpi">
      <div class="lbl">الباقي</div>
      <div class="val num">${nf(Math.abs(balTot))}<small>ج.م</small></div>
      <div class="foot">${balTot > 0 ? 'علينا للمستوردين' : (balTot < 0 ? 'لينا عندهم' : 'مسدد')}</div>
    </div>
  </div>

  <div class="t-sub" style="margin:-6px 0 12px">الباقي = رصيد افتتاحي ${nf(openingSum)} + مشتريات ${nf(invTot)} − مدفوع ${nf(paidTot)}${retSum ? ' − مرتجعات ' + nf(retSum) : ''} = <b class="num">${nf(balTot)}</b> ج.م</div>

  <div class="toolbar" style="margin:0 0 10px;gap:8px;flex-wrap:wrap">
    <input id="pur-q" type="search" placeholder="دوّر برقم الفاتورة أو اسم المستورد" value="${esc(S.purQ || '')}" style="flex:1;min-width:180px;height:38px;border:1px solid var(--line);border-radius:10px;padding:0 12px;font:inherit;font-size:13px;background:#fff">
  </div>
  <div class="toolbar" style="margin:0 0 10px;gap:8px;flex-wrap:wrap">
    <span class="count">تقرير مشتريات بفترة</span>
    <input type="date" data-pur-from style="padding:8px 11px;border:1px solid var(--line);border-radius:10px;background:#fff;font:inherit;font-size:13px">
    <input type="date" data-pur-to style="padding:8px 11px;border:1px solid var(--line);border-radius:10px;background:#fff;font:inherit;font-size:13px">
    <button class="btn btn-sm btn-primary" style="margin-inline-start:auto" data-print-purrep>${icon('doc')} طباعة تقرير الفترة</button>
  </div>

  <div class="sec"><h2>فواتير الشراء</h2>
    <button class="btn btn-sm" data-print-purchases>${icon('doc')} طباعة / PDF</button>
    <button class="btn btn-sm" data-xls="purchases">إكسيل</button>
    <button class="btn btn-primary" style="margin-inline-start:auto" data-new-invoice="purchase">${icon('plus')} فاتورة مشتريات جديدة</button>
  </div>
  ${shown0.length ? (isPhone ? phoneList : `<div class="card table-wrap">
    <table class="ledger">
      <thead><tr><th>التاريخ</th><th>المستورد</th><th>الفاتورة</th><th class="n">أصناف</th><th class="n">الإجمالي</th><th></th></tr></thead>
      <tbody>${shown.map((r) => `<tr>
        <td>${r.inv.date ? dateAr(r.inv.date) : '<span class="t-sub">—</span>'}</td>
        <td class="t-main"><a href="#/supplier/${r.s.id}">${esc(r.s.name)}</a></td>
        <td>فاتورة ${esc(r.inv.n)}${r.added ? ' <span class="pill info">مضافة من التطبيق</span>' : ''}</td>
        <td class="n">${nf((r.inv.lines || []).length)}</td>
        <td class="n">${nf(r.inv.total)}</td>
        <td style="white-space:nowrap">
          ${r.added ? `<button class="btn btn-sm" data-edit-inv="purchase|${r.s.id}|${r.idx}">تعديل</button>
          <button class="btn btn-sm" data-del-inv="purchase|${r.s.id}|${r.idx}">حذف</button>` : ''}
          <a class="btn btn-sm" href="#/invoice/purchase/${r.s.id}/${r.idx}">فتح</a>
          <button class="btn btn-sm" data-print-inv="purchase|${r.s.id}|${r.idx}">طباعة</button>
        </td>
      </tr>`).join('')}</tbody>
    </table>
  </div>
  ${rest > 0 ? `<div style="text-align:center;margin-top:12px"><button class="btn" id="pur-more">عرض المزيد (${nf(rest)} فاتورة كمان)</button></div>` : ''}`)
  : `<div class="card"><div class="empty">${pq ? 'مفيش فاتورة بالبحث ده' : 'مفيش فواتير شراء لسه.'}</div></div>`}
  <div class="callout info" style="margin-top:12px">${icon('info')}<div>أي فاتورة شراء بتتحفظ هنا بتنزل على حساب المستورد على طول: بتزيد المشتريات، والمدفوع اللي بتكتبه بيتخصم من الباقي، وبتظهر في كشف حسابه.</div></div>`;
}

function viewPayments() {
  const rows = (S.payments || []).map((p) => {
    const list = p.type === 'sale' ? S.db.customers : S.db.suppliers;
    const party = list.find((x) => x.id === p.party);
    return Object.assign({}, p, { partyName: party ? party.name : String(p.party || '') });
  });
  rows.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const inSum = Math.round(rows.filter((r) => r.type === 'sale').reduce((a, r) => a + (r.amount || 0), 0) * 100) / 100;
  const outSum = Math.round(rows.filter((r) => r.type === 'purchase').reduce((a, r) => a + (r.amount || 0), 0) * 100) / 100;
  const net = Math.round((inSum - outSum) * 100) / 100;
  return `
  <div class="grid kpis" style="grid-template-columns:repeat(3,minmax(0,1fr));margin-bottom:16px">
    <div class="kpi accent">
      <div class="lbl">إجمالي الوارد</div>
      <div class="val num">${nf(inSum)}<small>ج.م</small></div>
      <div class="foot">دفعات جات من العملاء</div>
    </div>
    <div class="kpi">
      <div class="lbl">إجمالي الصادر</div>
      <div class="val num">${nf(outSum)}<small>ج.م</small></div>
      <div class="foot">دفعات اتدفعت للمستوردين</div>
    </div>
    <div class="kpi">
      <div class="lbl">الصافي</div>
      <div class="val num">${nf(Math.abs(net))}<small>ج.م</small></div>
      <div class="foot">${net > 0 ? 'الوارد أكتر' : net < 0 ? 'الصادر أكتر' : 'الوارد والصادر متساويين'}</div>
    </div>
  </div>

  <div class="toolbar" style="margin:0 0 10px;gap:8px;flex-wrap:wrap">
    <span class="count">طباعة الدفعات في فترة</span>
    <input type="date" data-pay-from style="padding:8px 11px;border:1px solid var(--line);border-radius:10px;background:#fff;font:inherit;font-size:13px">
    <input type="date" data-pay-to style="padding:8px 11px;border:1px solid var(--line);border-radius:10px;background:#fff;font:inherit;font-size:13px">
    <button class="btn btn-sm btn-primary" style="margin-inline-start:auto" data-print-paylist>${icon('doc')} طباعة قايمة الدفعات</button>
    <button class="btn btn-sm" data-xls="payments">إكسيل</button>
  </div>

  <div class="sec"><h2>سجل الدفعات</h2>
    <div style="margin-inline-start:auto;display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn btn-sm" data-pay="sale">${icon('plus')} دفعة من عميل</button>
      <button class="btn btn-sm btn-primary" data-pay="purchase">${icon('plus')} دفعة لمستورد</button>
    </div>
  </div>
  ${rows.length ? `<div class="card table-wrap">
    <table class="ledger">
      <thead><tr><th>التاريخ</th><th>النوع</th><th>الاسم</th><th class="n">المبلغ</th><th>طريقة الدفع</th><th>ملاحظة</th><th></th></tr></thead>
      <tbody>${rows.map((r) => `<tr>
        <td>${r.date ? dateAr(r.date) : '<span class="t-sub">—</span>'}</td>
        <td>${r.type === 'sale' ? '<span class="pill ok">وارد من عميل</span>' : '<span class="pill warn">صادر لمستورد</span>'}</td>
        <td class="t-main">${esc(r.partyName)}</td>
        <td class="n pos">${nf(r.amount)}</td>
        <td>${esc(r.method || '—')}</td>
        <td class="t-sub">${esc(r.note || '—')}</td>
        <td style="white-space:nowrap"><button class="btn btn-sm" data-print-pay="${esc(payId(r))}">${icon('doc')} سند استلام</button> <a class="btn btn-sm" href="#/${r.type === 'sale' ? 'customer' : 'supplier'}/${esc(r.party)}">كشف الحساب</a></td>
      </tr>`).join('')}</tbody>
      <tfoot><tr class="t-total"><td colspan="3">الإجمالي</td><td class="n">${nf(inSum)} وارد · ${nf(outSum)} صادر</td><td colspan="3"></td></tr></tfoot>
    </table>
  </div>` : `<div class="card"><div class="empty">مفيش دفعات مسجلة لسه.<br>اضغط «دفعة من عميل» أو «دفعة لمستورد» فوق، والمبلغ هيتخصم من حسابه على طول.</div></div>`}
  <div class="callout info" style="margin-top:12px">${icon('info')}<div>كل دفعة بتنزل على حساب صاحبها في نفس اللحظة: دفعة العميل بتقلل اللي عليه، ودفعة المستورد بتقلل اللي علينا، وكل واحدة بتظهر كسطر بتاريخه وطريقة دفعه في كشف حسابه.<br>الدفعات القديمة اللي جاية من الشيت مسجلة كإجمالي على حساب كل طرف، مش كسطور هنا — عشان كده السجل ده بيوريك الدفعات اللي اتسجلت من التطبيق، والمبلغ المدفوع الكلي في تاب المستوردين والحسابات.</div></div>`;
}

function viewReturns() {
  const all = [];
  for (const s of S.db.suppliers) {
    for (const r of addedReturnsFor('purchase', s.id)) all.push(Object.assign({}, r, { side: 'supplier', partyName: s.name }));
  }
  for (const c of S.db.customers) {
    for (const r of addedReturnsFor('sale', c.id)) all.push(Object.assign({}, r, { side: 'customer', partyName: c.name }));
  }
  const fParty = S.retParty || '';
  const fKind = S.retKind || '';
  const list = all
    .filter((r) => (!fParty || r.party === fParty) && (!fKind || (fKind === 'cash' ? r.method !== 'swap' : r.method === 'swap')))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || (b.n || 0) - (a.n || 0));

  const count = list.length;
  const lines = list.reduce((a, r) => a + (r.lines ? r.lines.length : 0) + (r.method === 'swap' && r.swapLines ? r.swapLines.length : 0), 0);
  const total = list.reduce((a, r) => a + (r.total || 0), 0);
  const cashTotal = list.filter((r) => r.method !== 'swap').reduce((a, r) => a + r.total, 0);
  const swapCount = list.filter((r) => r.method === 'swap').length;

  const balFor = (r) => {
    if (r.side === 'supplier') { const s = S.db.suppliers.find((x) => x.id === r.party); return s ? summary(s).balance : 0; }
    const c = S.db.customers.find((x) => x.id === r.party); return c ? custSummary(c).balance : 0;
  };

  const card = (r) => {
    const bi = balFor(r);
    const bside = r.side === 'supplier' ? 'supplier' : 'customer';
    const note = r.method === 'swap'
      ? `مفيش خصم من الباقي${r.swapTotal ? ' · البديل ' + nf(r.swapTotal) : ''}${retDiffNum(r) ? ' · ' + retDiffLabel(r) : ''}`
      : `خصم من الباقي ${nf(r.total)} · ` + (Math.abs(bi) < 0.005 ? 'الحساب بقى مسدد' : `${balInfo(bi, bside).text} ${nf(Math.abs(bi))}`);
    const tbl = (ls, cls) => `<table>
        <thead><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">السعر</th><th class="n">الإجمالي</th></tr></thead>
        <tbody>${ls.map((l) => `<tr><td class="t-main">${esc(l.item)}</td><td class="n">${nf(l.qty)}</td><td class="n">${nf(l.price)}</td><td class="n ${cls}">${nf(l.total)}</td></tr>`).join('')}</tbody>
      </table>`;
    return `<div class="inv" data-ret-card>
      <div class="inv-head" data-toggle>
        <div class="inv-no">${retTitle(r)} <span class="pill info">${r.side === 'supplier' ? 'مستورد' : 'عميل'}</span> ${retKindPill(r)}</div>
        <div class="inv-date">${esc(r.partyName)}</div>
        <div class="inv-amt">${nf(r.total)} <span style="font-size:11px;color:var(--faint);font-weight:600">ج.م</span></div>
        ${icon('chev', 'chev')}
      </div>
      <div class="inv-body">
        <div class="t-sub" style="padding:10px 16px 4px;display:flex;gap:8px;flex-wrap:wrap">
          <b style="color:var(--ink)">${esc(r.partyName)}</b><span>·</span><span>${esc(note)}</span>${r.note ? `<span>· ${esc(r.note)}</span>` : ''}
        </div>
        ${tbl(r.lines, 'neg')}
        ${r.method === 'swap' && r.swapLines && r.swapLines.length ? `<div class="t-sub" style="padding:10px 16px 0;font-weight:700">القطع البديلة اللي خدها</div>${tbl(r.swapLines, '')}` : ''}
        <div style="display:flex;gap:14px;flex-wrap:wrap;padding:10px 16px;border-top:1px solid var(--line2);font-size:12.5px;color:var(--muted);align-items:center">
          <span>إجمالي المرتجع: <b class="num" style="color:var(--red)">${nf(r.total)}</b></span>
          ${r.method === 'swap' ? `<span>إجمالي البديل: <b class="num">${nf(r.swapTotal || 0)}</b></span><span>${retDiffLabel(r)}</span>` : ''}
          <button class="btn btn-sm" style="margin-inline-start:auto" data-print-ret="${esc(retId(r))}">${icon('doc')} طباعة / PDF</button>
          <button class="btn btn-sm" data-del-return="${esc(retId(r))}">حذف</button>
        </div>
      </div>
    </div>`;
  };

  const archCards = [];
  for (const s of S.db.suppliers) {
    if (fParty && s.id !== fParty) continue;
    const a = archiveReturns(s);
    for (const g of a.groups) archCards.push({ name: s.name, sid: s.id, g: g });
  }
  const archTotalSum = archCards.reduce((a, x) => a + (x.g.total || 0), 0);
  const archLinesSum = archCards.reduce((a, x) => a + (x.g.lines ? x.g.lines.length : 0), 0);

  const archCard = (x) => `<div class="inv">
      <div class="inv-head" data-toggle>
        <div class="inv-no">أرشيف · مرتجع ${esc(x.g.n)} <span class="pill">قبل التصفية</span></div>
        <div class="inv-date">${dateAr(x.g.date)}</div>
        <div class="inv-amt">${nf(x.g.total)} <span style="font-size:11px;color:var(--faint);font-weight:600">ج.م</span></div>
        ${icon('chev', 'chev')}
      </div>
      <div class="inv-body">
        <div class="t-sub" style="padding:10px 16px 4px"><b style="color:var(--ink)">${esc(x.name)}</b></div>
        <table>
          <thead><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">السعر</th><th class="n">الإجمالي</th><th>ملاحظات</th></tr></thead>
          <tbody>${x.g.lines.map((l) => `<tr><td class="t-main">${esc(l.item)}</td><td class="n">${nf(l.qty)}</td><td class="n">${nf(l.price)}</td><td class="n">${nf(l.total)}</td><td class="t-sub">${esc(l.note || '')}</td></tr>`).join('')}</tbody>
        </table>
        <div style="display:flex;gap:14px;flex-wrap:wrap;padding:10px 16px;border-top:1px solid var(--line2);font-size:12.5px;color:var(--muted);align-items:center">
          <span>إجمالي المرتجع: <b class="num" style="color:var(--red)">${nf(x.g.total)}</b></span>
          <button class="btn btn-sm" style="margin-inline-start:auto" data-print-arch="${esc(x.sid)}|${esc(x.g.n)}">${icon('doc')} طباعة / PDF</button>
        </div>
      </div>
    </div>`;

  const partyOptions = `
      <option value="">كل المستوردين والعملاء</option>
      <optgroup label="المستوردين">
        ${S.db.suppliers.map((s) => `<option value="${s.id}"${fParty === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}
      </optgroup>
      <optgroup label="العملاء">
        ${S.db.customers.map((c) => `<option value="${c.id}"${fParty === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}
      </optgroup>`;

  return `
  <div class="grid kpis" style="margin-bottom:10px">
    <div class="kpi">
      <div class="lbl">عدد المرتجعات</div>
      <div class="val num">${nf(count)}</div>
      <div class="foot">${fParty || fKind ? 'حسب الفلتر' : 'من ' + dateAr(RET_RESET_DATE)}</div>
    </div>
    <div class="kpi">
      <div class="lbl">عدد الأصناف</div>
      <div class="val num">${nf(lines)}</div>
      <div class="foot">سطر مرتجع</div>
    </div>
    <div class="kpi accent">
      <div class="lbl">إجمالي المرتجعات</div>
      <div class="val num">${nf(total)}<small>ج.م</small></div>
      <div class="foot">فلوس + استبدال</div>
    </div>
    <div class="kpi">
      <div class="lbl">فلوس رجعت</div>
      <div class="val num">${nf(cashTotal)}<small>ج.م</small></div>
      <div class="foot">${nf(swapCount)} استبدال بقطع</div>
    </div>
  </div>

  <div class="toolbar" style="margin:0 0 12px;gap:8px;flex-wrap:wrap">
    <select id="ret-party-filter" style="max-width:210px;padding:8px 11px;border:1px solid var(--line);border-radius:10px;background:#fff;font:inherit;font-size:13px">${partyOptions}</select>
    <select id="ret-kind-filter" style="max-width:170px;padding:8px 11px;border:1px solid var(--line);border-radius:10px;background:#fff;font:inherit;font-size:13px">
      <option value="">كل الأنواع</option>
      <option value="cash"${fKind === 'cash' ? ' selected' : ''}>فلوس رجعت</option>
      <option value="swap"${fKind === 'swap' ? ' selected' : ''}>استبدال بقطع</option>
    </select>
    <input type="date" data-ret-from title="من تاريخ" style="padding:8px 11px;border:1px solid var(--line);border-radius:10px;background:#fff;font:inherit;font-size:13px">
    <input type="date" data-ret-to title="إلى تاريخ" style="padding:8px 11px;border:1px solid var(--line);border-radius:10px;background:#fff;font:inherit;font-size:13px">
    <button class="btn btn-sm" data-print-retlist>${icon('doc')} طباعة قايمة المرتجعات</button>
    <button class="btn btn-sm" data-xls="returns">إكسيل</button>
    <button class="btn btn-sm btn-primary" data-new-return="purchase" style="margin-inline-start:auto">${icon('plus')} مرتجع لمستورد</button>
    <button class="btn btn-sm" data-new-return="sale">${icon('plus')} مرتجع من عميل</button>
  </div>

  ${list.length ? list.map(card).join('') : `<div class="card"><div class="empty">مفيش مرتجعات مطابقة للفلتر. اضغط «مرتجع لمستورد» أو «مرتجع من عميل» وهو هيتسجل هنا وفي حساب الطرف.</div></div>`}

  <div class="callout info" style="margin-top:14px">${icon('info')}<div>«فلوس رجعت» بتتخصم من حساب الطرف، و«استبدال بقطع» بيتسجل من غير ما يحرك الباقي. كل مرتجع بطاقة لوحدها بتاريخها وأصنافها، ومفيش سطر قديم بيتمسح.</div></div>

  <div class="sec" style="margin-top:24px"><h2>أرشيف المرتجعات قبل ${dateAr(RET_RESET_DATE)}</h2>
    <span class="count" style="margin-inline-start:auto">${nf(archCards.length)} مرتجع · ${nf(archLinesSum)} صنف · <b class="num">${nf(archTotalSum)} ج.م</b></span></div>
  <div class="callout info" style="margin-bottom:10px">${icon('lock')}<div>الأرشيف محفوظ زي ما هو للمراجعة، ومش بيأثر على الباقي ولا على عدّاد المرتجعات.</div></div>
  ${archCards.length ? archCards.map(archCard).join('') : `<div class="card"><div class="empty">مفيش أرشيف مرتجعات للفلتر ده.</div></div>`}`;
}

/* ---------- الفواتير: قايمة كل الفواتير + تفاصيل كل فاتورة ---------- */
function invDateKey(v) {
  if (!v) return '';
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${String(+m[2]).padStart(2, '0')}-${String(+m[3]).padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  if (m) {
    let d = +m[1], mo = +m[2], y = +m[3];
    if (y < 100) y += 2000;
    if (mo > 12 && d <= 12) { const t = d; d = mo; mo = t; }
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return '';
}

function allInvoices() {
  const out = [];
  for (const s of S.db.suppliers) {
    s.invoices.forEach((inv, i) => out.push({ kind: 'purchase', party: s, idx: i, inv, added: false }));
    addedFor(s.id).forEach((inv, i) => out.push({ kind: 'purchase', party: s, idx: s.invoices.length + i, inv, added: true }));
  }
  for (const c of S.db.customers) {
    c.invoices.forEach((inv, i) => out.push({ kind: 'sale', party: c, idx: i, inv, added: false }));
    addedSalesFor(c.id).forEach((inv, i) => out.push({ kind: 'sale', party: c, idx: c.invoices.length + i, inv, added: true }));
  }
  return out;
}

function invFilters() {
  if (!S.invf) S.invf = { type: 'all', party: '', from: '', to: '' };
  if (typeof S.invq !== 'string') S.invq = '';
  return S.invf;
}

function invoiceFiltered() {
  const f = invFilters();
  const q = (S.invq || '').trim().toLowerCase();
  return allInvoices().filter((r) => {
    if (f.type !== 'all' && r.kind !== f.type) return false;
    if (f.party && (r.kind + ':' + r.party.id) !== f.party) return false;
    const k = invDateKey(r.inv.date);
    if (f.from && (!k || k < f.from)) return false;
    if (f.to && (!k || k > f.to)) return false;
    if (q) {
      const hay = (r.party.name + ' ' + (r.inv.n || '')).toLowerCase();
      if (hay.indexOf(q) < 0) return false;
    }
    return true;
  }).sort((a, b) => {
    const ka = invDateKey(a.inv.date), kb = invDateKey(b.inv.date);
    if (ka && kb && ka !== kb) return kb.localeCompare(ka);
    if (ka && !kb) return -1;
    if (!ka && kb) return 1;
    return String(b.inv.n).localeCompare(String(a.inv.n), 'ar', { numeric: true });
  });
}

function invNote(inv) {
  const raw = inv.paidRaw ? String(inv.paidRaw).trim() : '';
  return raw ? 'طريقة الدفع: ' + raw : '';
}

function mbiRow(r, showParty) {
  const inv = r.inv;
  const kind = r.kind;
  const total = inv.total || 0;
  let nums = '';
  if (kind === 'sale') {
    const paid = inv.paid || 0;
    const acc = inv.acc || total;
    const bal = typeof inv.bal === 'number' ? inv.bal : (acc - paid);
    nums = `<div class="mbi-nums">
      <span>مدفوع <b class="num">${nf(paid)}</b></span>
      <span>باقي <b class="num" style="color:${bal > 0 ? 'var(--red)' : 'var(--brandink)'}">${nf(bal)}</b></span>
    </div>`;
  }
  const href = '#/invoice/' + kind + '/' + r.party.id + '/' + r.idx;
  return `<div class="mbi-row">
    <a class="mbi-main" href="${href}" style="text-decoration:none;color:inherit">
      <div class="t1">${showParty ? esc(r.party.name) + ' · ' : ''}فاتورة ${esc(inv.n)}${r.added ? ' <span class="pill info">مضافة من التطبيق</span>' : ''}</div>
      <div class="t2">${inv.date ? dateAr(inv.date) : 'من غير تاريخ'} · ${(inv.lines || []).length} صنف${kind === 'purchase' && invNote(inv) ? ' · ' + esc(invNote(inv)) : ''}</div>
    </a>
    ${nums}
    <div class="mbi-amt num">${nf(total)} <small>ج.م</small></div>
    ${r.added ? `<div class="mbi-acts"><button class="btn btn-sm" data-edit-inv="${kind}|${r.party.id}|${r.idx}">تعديل</button><button class="btn btn-sm" data-del-inv="${kind}|${r.party.id}|${r.idx}">حذف</button></div>` : ''}
    <a href="${href}" style="text-decoration:none;color:inherit">${icon('chev', 'chev')}</a>
  </div>`;
}

function filteredInvoices() {
  const f = invFilters();
  const q = (S.invq || '').trim().toLowerCase();
  return allInvoices().filter((r) => {
    if (f.type && f.type !== 'all' && r.kind !== f.type) return false;
    if (f.party && (r.kind + ':' + r.party.id) !== f.party) return false;
    const k = invDateKey(r.inv.date);
    if (f.from && (!k || k < f.from)) return false;
    if (f.to && (!k || k > f.to)) return false;
    if (q && (r.party.name + ' ' + (r.inv.n || '')).toLowerCase().indexOf(q) < 0) return false;
    return true;
  }).sort((a, b) => {
    if (!!a.added !== !!b.added) return a.added ? -1 : 1;
    const ka = invDateKey(a.inv.date), kb = invDateKey(b.inv.date);
    if (ka && kb && ka !== kb) return kb.localeCompare(ka);
    if (ka && !kb) return -1;
    if (!ka && kb) return 1;
    return String(b.inv.n).localeCompare(String(a.inv.n), 'ar', { numeric: true });
  });
}

function invoicesListDocSpec() {
  const f = invFilters();
  const q = (S.invq || '').trim();
  const party = S.db.suppliers.find((x) => 'purchase:' + x.id === f.party) || S.db.customers.find((x) => 'sale:' + x.id === f.party);
  const bits = [];
  if (party) bits.push(party.name);
  if (f.from) bits.push('من ' + dateAr(f.from));
  if (f.to) bits.push('إلى ' + dateAr(f.to));
  if (q) bits.push('بحث: ' + q);
  const rows = filteredInvoices();
  const sales = rows.filter((r) => r.kind === 'sale');
  const purs = rows.filter((r) => r.kind === 'purchase');
  const sumOf = (list) => r2(list.reduce((a, r) => a + (r.inv.total || 0), 0));
  return {
    title: 'قايمة الفواتير',
    subtitle: bits.join(' · ') || 'كل الفترات · كل المستوردين والعملاء',
    dateLine: 'تاريخ الطباعة: ' + dateAr(todayISO()),
    phone: shopPhone(),
    blocks: [
      {
        type: 'table',
        columns: [
          { label: 'التاريخ', w: 1.25 },
          { label: 'النوع', w: 0.8 },
          { label: 'الطرف', w: 1.5 },
          { label: 'الفاتورة', w: 1.0 },
          { label: 'أصناف', w: 0.6, align: 'center' },
          { label: 'الإجمالي', w: 1.0, bold: true }
        ],
        rows: rows.map((r) => [
          r.inv.date ? dateAr(r.inv.date) : '—',
          r.kind === 'purchase' ? 'شراء' : 'بيع',
          r.party.name,
          'فاتورة ' + r.inv.n,
          pdfMoney((r.inv.lines || []).length),
          pdfMoney(r.inv.total)
        ]),
        empty: 'مفيش فواتير مطابقة للفلاتر دي'
      },
      {
        type: 'totals',
        items: [
          { label: 'عدد الفواتير', value: rows.length, unit: '' },
          { label: 'فواتير بيع', value: sales.length, unit: '' },
          { label: 'فواتير شراء', value: purs.length, unit: '' },
          { label: 'إجمالي البيع', value: sumOf(sales), color: '#0F766E' },
          { label: 'إجمالي الشراء', value: sumOf(purs), color: '#B91C1C', big: true }
        ]
      },
      { type: 'note', text: 'الفلاتر اللي على الشاشة هي اللي بتتطبع: النوع، الطرف، من تاريخ، لتاريخ، والبحث. نفس الأرقام اللي في القايمة.' }
    ],
    filename: 'MezoBook-Invoices.pdf'
  };
}

function invoiceBody() {
  const all = filteredInvoices();
  const purchases = all.filter((r) => r.kind === 'purchase');
  const sales = all.filter((r) => r.kind === 'sale');
  const cap = S.invShown || 40;
  const pShow = purchases.slice(0, cap);
  const sShow = sales.slice(0, cap);
  const pRest = purchases.length - pShow.length;
  const sRest = sales.length - sShow.length;

  const pTotal = purchases.reduce((a, r) => a + (r.inv.total || 0), 0);
  const sTotal = sales.reduce((a, r) => a + (r.inv.total || 0), 0);
  const saleParties = [...new Set(sales.map((r) => r.party.id))].map((id) => S.db.customers.find((c) => c.id === id)).filter(Boolean);
  const sPaid = saleParties.reduce((a, c) => a + custSummary(c).paid, 0);
  const sBal = saleParties.reduce((a, c) => a + custSummary(c).balance, 0);

  const groups = [];
  const gidx = new Map();
  for (const r of pShow) {
    if (!gidx.has(r.party.id)) { gidx.set(r.party.id, groups.length); groups.push({ party: r.party, items: [] }); }
    groups[gidx.get(r.party.id)].items.push(r);
  }

  return `
  <div class="mbi-sec">
    <div class="mbi-sec-head">
      <h3>فواتير المستوردين <span class="pill warn">مشتريات</span></h3>
      <span class="mbi-sec-sum">${nf(purchases.length)} فاتورة · ${nf(pTotal)} ج.م</span>
    </div>
    ${purchases.length ? groups.map((g) => {
      const sm = summary(g.party);
      return `<div class="mbi-group">
        <div class="mbi-group-head">
          <div class="t1">${esc(g.party.name)}</div>
          <div class="mbi-group-nums">
            <span>المشتريات <b class="num">${nf(sm.invoicesTotal)}</b></span>
            <span>المدفوع <b class="num" style="color:var(--brandink)">${nf(sm.paid)}</b></span>
            ${closedGap(sm.invoicesTotal, sm.paid, sm.balance) > 0 ? `<span>اتقفل بدون دفعة <b class="num">${nf(closedGap(sm.invoicesTotal, sm.paid, sm.balance))}</b></span>` : ''}
            <span>الباقي <b class="num" style="color:${sm.balance > 0 ? 'var(--red)' : 'var(--brandink)'}">${nf(sm.balance)}</b></span>
          </div>
        </div>
        ${g.items.map((r) => mbiRow(r, false)).join('')}
      </div>`;
    }).join('') : `<div class="card"><div class="empty">مفيش فواتير شراء بالفلتر ده</div></div>`}
    <div class="mbi-hint">المدفوع اللي بتكتبه في فاتورة من التطبيق بيتسجل على الفاتورة نفسها. دفعات الشيت القديمة مسجلة على حساب المستورد كله، فالباقي الحقيقي في هيدر كل مستورد.</div>
  </div>

  <div class="mbi-sec">
    <div class="mbi-sec-head">
      <h3>فواتير المبيعات <span class="pill info">مبيعات</span></h3>
      <span class="mbi-sec-sum">${nf(sales.length)} فاتورة · ${nf(sTotal)} ج.م · المحصّل ${nf(sPaid)}${closedGap(sTotal, sPaid, sBal) > 0 ? ' · اتقفل بدون دفعة ' + nf(closedGap(sTotal, sPaid, sBal)) : ''} · الباقي على العملاء ${nf(sBal)}</span>
    </div>
    <div class="mbi-hint" style="margin:-4px 0 10px">المحصّل والباقي هنا على مستوى العميل بالكامل (زي تاب المبيعات). الأرقام جنب كل فاتورة هي مدفوع وباقي الفاتورة نفسها زي ما هي مسجلة في الشيت.</div>
    <div class="mbi-list">
      ${sales.length ? sShow.map((r) => mbiRow(r, true)).join('') : `<div class="card"><div class="empty">مفيش فواتير مبيعات بالفلتر ده</div></div>`}
    </div>
  </div>

  ${(pRest > 0 || sRest > 0) ? `<div style="text-align:center;margin-top:16px"><button class="btn" id="mbi-more">عرض المزيد</button></div>` : ''}
  <div class="callout info" style="margin-top:18px">${icon('doc')}<div>بتدوّر على فاتورة قديمة من قبل التطبيق؟ كلها محفوظة في <a href="archive/" target="_blank" rel="noopener"><b>الدفتر القديم (أرشيف)</b></a> — أرقام قديمة للقراءة والطباعة بس، مش الدفتر الحالي. بيدخل بنفس بياناتك، وفيه بحث بالاسم أو رقم الفاتورة أو الصنف أو التاريخ.</div></div>`;
}

function viewInvoices() {
  const f = invFilters();
  const parties = [
    ...S.db.suppliers.map((s) => ({ v: 'purchase:' + s.id, label: 'مستورد · ' + s.name })),
    ...S.db.customers.map((c) => ({ v: 'sale:' + c.id, label: 'عميل · ' + c.name }))
  ];
  return `
  <style>
    .mbi-bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:16px}
    .mbi-bar select,.mbi-bar input{height:40px;border:1px solid var(--line);border-radius:11px;padding:0 12px;font-family:inherit;font-size:13.5px;background:#fff;color:var(--ink)}
    .mbi-bar input[type=date]{padding:0 8px}
    .mbi-bar .grow{flex:1;min-width:180px}
    .mbi-sec{margin-bottom:26px}
    .mbi-sec-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}
    .mbi-sec-head h3{margin:0;font-size:16px}
    .mbi-sec-sum{font-size:12.5px;color:var(--muted);font-weight:700}
    .mbi-group{border:1px solid var(--line);border-radius:var(--r);overflow:hidden;margin-bottom:10px;background:#fff}
    .mbi-group-head{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:11px 14px;background:#F8FAFC;border-bottom:1px solid var(--line)}
    .mbi-group-head .t1{font-weight:800;font-size:14px}
    .mbi-group-nums{display:flex;gap:14px;margin-inline-start:auto;font-size:12px;color:var(--muted);flex-wrap:wrap}
    .mbi-group-nums b{font-size:13px;color:var(--ink);font-weight:800}
    .mbi-group .mbi-row{border:0;border-bottom:1px solid var(--line2);border-radius:0}
    .mbi-group .mbi-row:last-child{border-bottom:0}
    .mbi-hint{font-size:12px;color:var(--muted);margin-top:8px;line-height:1.8}
    .mbi-list{display:flex;flex-direction:column;gap:8px}
    .mbi-row{display:flex;align-items:center;gap:12px;background:#fff;border:1px solid var(--line);border-radius:var(--r);padding:12px 14px;text-decoration:none;color:inherit;transition:.15s}
    .mbi-row:hover{background:#FBFCFE}
    .mbi-main{flex:1;min-width:0}
    .mbi-main .t1{font-weight:700;font-size:14px}
    .mbi-main .t2{font-size:12px;color:var(--muted);margin-top:2px}
    .mbi-nums{display:flex;gap:12px;font-size:11.5px;color:var(--muted);white-space:nowrap}
    .mbi-nums b{font-size:13px;color:var(--ink);font-weight:800}
    .mbi-amt{font-weight:800;font-size:15px;white-space:nowrap}
    .mbi-amt small{font-size:10.5px;color:var(--faint);font-weight:600;margin-inline-start:3px}
    .mbi-row .chev{width:16px;height:16px;color:var(--faint);transform:rotate(-90deg)}
    .mbi-acts{display:flex;gap:6px;flex-wrap:nowrap}
    @media(max-width:720px){.mbi-acts .btn{padding:6px 8px;font-size:12px}}
    @media(max-width:720px){.mbi-nums{display:none}}
  </style>
  <div class="mbi-bar">
    <select data-invf="party" class="grow">
      <option value="">كل المستوردين والعملاء</option>
      ${parties.map((p) => `<option value="${p.v}" ${f.party === p.v ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}
    </select>
    <input type="date" data-invf="from" value="${f.from}" title="من تاريخ">
    <input type="date" data-invf="to" value="${f.to}" title="إلى تاريخ">
    <input id="mbi-q" type="search" class="grow" placeholder="دوّر برقم الفاتورة أو الاسم" value="${esc(S.invq || '')}">
    <button class="btn btn-sm" data-print-invoices>طباعة / PDF</button>
    <button class="btn btn-sm" data-xls="invoices">إكسيل</button>
  </div>
  <div id="mbi-body">${invoiceBody()}</div>`;
}

function findInvoice(kind, partyId, idx) {
  const list = kind === 'purchase' ? S.db.suppliers : S.db.customers;
  const party = list.find((x) => x.id === partyId);
  if (!party) return null;
  const invoices = kind === 'purchase'
    ? [...party.invoices, ...addedFor(party.id)]
    : [...party.invoices, ...addedSalesFor(party.id)];
  const inv = invoices[+idx];
  if (!inv) return null;
  return { kind, party, inv };
}

function viewInvoice(kind, partyId, idx) {
  const f = findInvoice(kind, partyId, idx);
  if (!f) return `<div class="card"><div class="empty">الفاتورة مش موجودة</div></div>`;
  const inv = f.inv;
  const lines = inv.lines || [];
  const total = inv.total || lines.reduce((a, l) => a + (l.total || 0), 0);
  const editable = !!(inv.id || inv.savedAt);
  const key = invKeyOf(inv);
  const linkedReturns = (S.addedReturns || []).filter((r) => r && r.invId === key);
  const NA = '<b style="font-size:13px;font-weight:700;color:var(--muted)">مش مسجل في الشيت</b>';
  let kpis = '';
  let hint = '';
  if (kind === 'sale') {
    const acc = typeof inv.acc === 'number' ? inv.acc : null;
    const paid = typeof inv.paid === 'number' ? inv.paid : null;
    const base = acc != null ? acc : total;
    const bal = typeof inv.bal === 'number' ? inv.bal : (paid != null ? Math.round((base - paid) * 100) / 100 : null);
    kpis = `<div class="mbi-kpi"><span class="k">إجمالي الفاتورة</span><b class="num">${nf(total)} ج.م</b></div>
      <div class="mbi-kpi"><span class="k">مدفوع الفاتورة</span>${paid == null ? NA : `<b class="num" style="color:var(--brandink)">${nf(paid)} ج.م</b>`}</div>
      <div class="mbi-kpi"><span class="k">باقي الفاتورة</span>${bal == null ? NA : `<b class="num" style="color:${bal > 0 ? 'var(--red)' : 'var(--brandink)'}">${nf(bal)} ج.م</b>`}</div>`;
    if (acc != null && Math.abs(acc - total) > 0.5) {
      hint = `<div class="mbi-hint">الأرقام زي ما هي في الشيت. «إجمالي الحساب» وقت الفاتورة دي كان ${nf(acc)} ج.م (الفاتورة + اللي قبلها)، والمدفوع والباقي محسوبين على الحساب كله.</div>`;
    }
  } else {
    const paid = typeof inv.paid === 'number' ? inv.paid : 0;
    kpis = `<div class="mbi-kpi"><span class="k">إجمالي الفاتورة</span><b class="num">${nf(total)} ج.م</b></div>
      <div class="mbi-kpi"><span class="k">مدفوع منها</span><b class="num" style="color:var(--brandink)">${nf(paid)} ج.م</b></div>
      <div class="mbi-kpi"><span class="k">مرتجعات على الفاتورة</span><b class="num" style="color:${linkedReturns.length ? 'var(--red)' : 'var(--ink)'}">${nf(linkedReturns.reduce((a, r) => a + (r.total || 0), 0))} ج.م</b></div>`;
    hint = `<div class="mbi-hint">الباقي الحقيقي على حساب المستورد كله (مش على الفاتورة لوحدها) في <a href="#/supplier/${f.party.id}">كشف حساب ${esc(f.party.name)}</a>.</div>`;
  }
  return `
  <style>
    .mbi-lines{width:100%;border-collapse:collapse;font-size:13.5px}
    .mbi-lines th{text-align:right;font-size:11.5px;color:var(--muted);font-weight:700;padding:8px 10px;border-bottom:1px solid var(--line)}
    .mbi-lines td{padding:9px 10px;border-bottom:1px solid var(--line2)}
    .mbi-lines .n{text-align:left}
    .mbi-lines tfoot td{font-weight:800;border-bottom:0;padding-top:12px}
    .mbi-lines .ln-act{white-space:nowrap;text-align:left}
    .mbi-lines .ln-act .btn{margin-inline-start:6px}
    .mbi-kpis{display:flex;flex-wrap:wrap;gap:12px;margin-top:12px}
    .mbi-kpi{flex:1;min-width:150px;background:#fff;border:1px solid var(--line);border-radius:var(--r);padding:12px 14px}
    .mbi-kpi .k{font-size:11.5px;color:var(--muted)}
    .mbi-kpi b{display:block;font-size:17px;font-weight:800;margin-top:2px}
    .mbi-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
    .mbi-head h3{margin:0;font-size:16px}
    @media(max-width:560px){
      .mbi-lines thead{display:none}
      .mbi-lines,.mbi-lines tbody,.mbi-lines tfoot{display:block;width:100%}
      .mbi-lines tbody tr{display:block;border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-bottom:8px;background:#fff}
      .mbi-lines tbody td{display:inline-block;border:0;padding:3px 0 3px 10px;font-size:13px;vertical-align:middle}
      .mbi-lines tbody td.ln-name{display:block;font-weight:700;font-size:13.5px;padding:0 0 6px;border-bottom:1px solid var(--line2);margin-bottom:6px}
      .mbi-lines tbody td[data-l]::before{content:attr(data-l) ' · ';color:var(--muted);font-size:11px}
      .mbi-lines tbody td.ln-act{display:block;text-align:left;padding:6px 0 0}
      .mbi-lines tfoot tr{display:block}
      .mbi-lines tfoot td{display:inline-block;border:0;padding:4px 0}
    }
  </style>
  <a class="btn btn-sm" href="#/invoices" style="margin-bottom:12px">→ رجوع للفواتير</a>
  <div class="card card-pad">
    <div class="mbi-head">
      <span class="pill ${kind === 'purchase' ? 'warn' : 'info'}">${kind === 'purchase' ? 'فاتورة شراء' : 'فاتورة بيع'}</span>
      <h3>فاتورة ${esc(inv.n)}</h3>
      <span class="count">${inv.date ? dateAr(inv.date) : 'من غير تاريخ'}</span>
      ${inv.note ? `<span class="pill info">${esc(inv.note)}</span>` : ''}
      ${editable ? `<button class="btn btn-sm" data-edit-inv="${kind}|${f.party.id}|${idx}">${icon('edit') || ''} تعديل الفاتورة</button>
      <button class="btn btn-sm" data-del-inv="${kind}|${f.party.id}|${idx}">حذف الفاتورة</button>` : ''}
      ${kind === 'purchase' && editable ? `<button class="btn btn-sm" data-inv-return="${f.party.id}|${idx}">${icon('rotate') || ''} مرتجع من الفاتورة</button>` : ''}
      <button class="btn btn-sm btn-primary" style="margin-inline-start:auto" data-print-inv="${kind}|${f.party.id}|${idx}">${icon('doc')} طباعة / PDF</button>
      <a class="btn btn-sm" href="#/${kind === 'purchase' ? 'supplier' : 'customer'}/${f.party.id}">كشف حساب ${esc(f.party.name)}</a>
      ${kind === 'purchase' ? `<button class="btn btn-sm" data-copy-inv="${f.party.id}|${idx}">نسخ لفاتورة مبيعات</button>` : ''}
    </div>
    <div style="margin-top:14px">
      <table class="mbi-lines">
        <thead><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">السعر</th><th class="n">الإجمالي</th>${editable ? '<th class="n">تعديل</th>' : ''}</tr></thead>
        <tbody>${lines.length ? lines.map((l, li) => `<tr>
          <td class="ln-name">${esc(l.item)}</td>
          <td class="n num" data-l="الكمية">${nf(l.qty)}</td>
          <td class="n num" data-l="السعر">${nf(l.price)}</td>
          <td class="n num" data-l="الإجمالي">${nf(l.total)}</td>
          ${editable ? `<td class="ln-act"><button class="btn btn-sm" data-edit-line="${kind}|${f.party.id}|${idx}|${li}">تعديل</button><button class="btn btn-sm" data-del-line="${kind}|${f.party.id}|${idx}|${li}">حذف</button></td>` : ''}
        </tr>`).join('') : `<tr><td colspan="${editable ? 5 : 4}" style="color:var(--muted)">الفاتورة من غير سطور أصناف في الشيت</td></tr>`}</tbody>
        <tfoot><tr><td colspan="3">إجمالي الفاتورة</td><td class="n num">${nf(total)} ج.م</td>${editable ? '<td></td>' : ''}</tr></tfoot>
      </table>
    </div>
    ${editable ? `<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn btn-sm" data-add-line-inv="${kind}|${f.party.id}|${idx}">${icon('plus')} ضيف بند للفاتورة</button></div>` : ''}
    <div class="mbi-kpis">${kpis}</div>
    ${hint}
    <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
      <button class="btn" data-print-inv="${kind}|${f.party.id}|${idx}">${icon('doc')} طباعة / PDF</button>
      ${editable ? `<button class="btn btn-primary" data-inv-pay="${kind}|${f.party.id}|${idx}">${icon('cash')} تسجيل دفعة</button>` : ''}
    </div>
  </div>
  ${linkedReturns.length ? `<div class="card card-pad" style="margin-top:12px">
    <div class="mbi-head"><h3 style="font-size:15px">مرتجعات على الفاتورة</h3><span class="count">${linkedReturns.length}</span></div>
    <table class="mbi-lines" style="margin-top:8px">
      <thead><tr><th>التاريخ</th><th>الأصناف</th><th>الطريقة</th><th class="n">القيمة</th><th></th></tr></thead>
      <tbody>${linkedReturns.map((r) => `<tr>
        <td>${r.date ? dateAr(r.date) : '—'}</td>
        <td>${esc((r.lines || []).map((l) => l.item).join('، '))}</td>
        <td>${r.method === 'swap' ? 'استبدال بقطع' : 'فلوس رجعت'}</td>
        <td class="n num">${nf(r.total)}</td>
        <td class="ln-act"><button class="btn btn-sm" data-del-return="${esc(retId(r))}">حذف</button></td>
      </tr>`).join('')}</tbody>
    </table>
    <div class="mbi-hint">المرتجع اللي فلوسه رجعت بيتخصم من حساب المستورد تلقائيًا.</div>
  </div>` : ''}`;
}


function viewItems() {
  const q = S.q.trim().toLowerCase();
  const all = itemList();
  const filtered = q ? all.filter((i) => i.item.toLowerCase().includes(q)) : all;
  const slice = filtered.slice(0, S.shown);
  return `
  <div class="toolbar">
    <div class="search">${icon('search')}<input id="q" type="search" placeholder="دوّر على صنف… مثال: a51" value="${esc(S.q)}"></div>
    <span class="count">${nf(filtered.length)} صنف</span>
    <button class="btn btn-sm" data-print-items>${icon('doc')} طباعة / PDF</button>
    <button class="btn btn-sm" data-xls="items">إكسيل</button>
    <button class="btn btn-primary" data-new-item>${icon('plus')} صنف جديد</button>
  </div>
  <div class="card table-wrap">
    <table>
      <thead><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">سعر الشراء</th><th class="n">الإجمالي</th><th>التاريخ</th><th></th></tr></thead>
      <tbody>
      ${slice.map((i) => {
        const ik = i.fresh ? 'n' + i._n : 'b' + i._i;
        const open = S.openItem === ik;
        return `<tr class="stmt-row${open ? ' open' : ''}" data-item-row="${ik}" style="cursor:pointer">
        <td class="t-main">${esc(i.item)}${i.fresh ? ' <span class="pill info">جديد</span>' : i.edited ? ' <span class="pill">معدّل</span>' : ''}</td>
        <td class="n">${nf(i.qty)}</td>
        <td class="n">${nf(i.price)}</td>
        <td class="n">${nf(i.total)}</td>
        <td class="t-sub">${i.date ? dateAr(i.date) : '—'}</td>
        <td style="white-space:nowrap"><button class="btn btn-sm" data-print-item="${ik}">طباعة</button> <button class="btn btn-sm" data-edit-item="${ik}">تعديل</button></td>
      </tr>` + (open ? `<tr class="stmt-open"><td colspan="6" style="background:var(--bg2, #F8FAFC);padding:10px 14px">${itemUsesHtml(i.item, ik)}</td></tr>` : '');
      }).join('')}
      </tbody>
    </table>
    ${filtered.length > slice.length ? `<div style="padding:14px;text-align:center"><button class="btn btn-sm" id="more">عرض ${Math.min(60, filtered.length - slice.length)} كمان</button></div>` : ''}
  </div>
  <div class="callout info" style="margin-top:12px">${icon('info')}<div>دي قائمة الأصناف وأسعار الشراء (${nf(all.length)} سطر شراء) من شيت «price». البحث فوري، وتقدر تعدّل أي صنف أو تضيف صنف جديد من هنا. التعديلات بتتحفظ على الجهاز اللي بتفتح منه.</div></div>`;
}

function itemUsesHtml(name, key) {
  const u = itemUses(name);
  const printBtn = key ? `<button class="btn btn-sm" data-print-item="${esc(key)}">${icon('doc')} طباعة الصنف ده</button>` : '';
  const shown = u.uses.slice(0, 14);
  const sum = u.uses.reduce((a, x) => a + (x.total || 0), 0);
  if (!u.uses.length) return `<div class="t-sub" style="font-size:12.5px;margin-bottom:8px">الصنف ده مش ظاهر في أي فاتورة مسجلة — دي بيانات سطر الشراء بس.</div>` + printBtn;
  return `<div style="display:flex;align-items:center;gap:10px;margin:0 0 6px;flex-wrap:wrap">
      <b style="font-size:12.5px">سطور الفواتير اللي فيها الصنف</b>
      <span class="t-sub" style="font-size:11.5px">${u.approx ? 'مطابقة بأول كلمة (' + esc(u.head) + ') · ' : ''}${u.uses.length} سطر${u.uses.length > shown.length ? ' · دي أحدث ' + shown.length : ''}</span>
    </div>
    <table class="ledger" style="font-size:12.5px">
      <thead><tr><th>التاريخ</th><th>الطرف</th><th>النوع</th><th>الفاتورة</th><th class="n">الكمية</th><th class="n">السعر</th><th class="n">الإجمالي</th></tr></thead>
      <tbody>${shown.map((x) => `<tr>
        <td>${x.date ? dateAr(x.date) : '—'}</td>
        <td class="t-main">${esc(x.party)}</td>
        <td>${x.kind === 'purchase' ? 'شراء' : 'بيع'}</td>
        <td>فاتورة ${esc(x.n)}</td>
        <td class="n">${nf(x.qty)}</td>
        <td class="n">${nf(x.price)}</td>
        <td class="n">${nf(x.total)}</td>
      </tr>`).join('')}</tbody>
    </table>
    <div style="display:flex;gap:18px;flex-wrap:wrap;padding-top:8px;font-size:12px;color:var(--muted)">
      <span>إجمالي السطور: <b class="num" style="color:var(--ink)">${nf(sum)}</b></span>
      <span>الكمية في الفواتير: <b class="num" style="color:var(--ink)">${nf(u.uses.reduce((a, x) => a + (+x.qty || 0), 0))}</b></span>
      ${printBtn}
    </div>`;
}

function openItemModal(key) {
  document.querySelectorAll('.modal').forEach((m) => m.remove());

  const isNew = !key;
  let rec = { item: '', qty: '', price: '', date: new Date().toISOString().slice(0, 10) };
  if (key && key[0] === 'n') { const it = S.newItems[+key.slice(1)]; if (it) rec = { item: it.item, qty: it.qty, price: it.price, date: it.date || '' }; }
  else if (key) { const idx = +key.slice(1); const it = S.db.items[idx]; if (it) rec = Object.assign({}, it, S.itemEdits[idx] || {}); }
  const host = document.createElement('div');
  host.className = 'modal';
  host.innerHTML = `
    <div class="modal-card">
      <div class="modal-head"><h3 style="font-size:17px">${isNew ? 'صنف جديد' : 'تعديل الصنف'}</h3>
        <button class="btn btn-icon btn-ghost" style="margin-inline-start:auto" data-close>✕</button></div>
      <div class="modal-body">
        <div class="field"><label>اسم الصنف</label><input id="it-name" dir="auto" value="${esc(rec.item)}" placeholder="مثال: شاشة a51"></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <div class="field"><label>الكمية</label><input id="it-qty" inputmode="decimal" value="${rec.qty === null || rec.qty === undefined ? '' : rec.qty}"></div>
          <div class="field"><label>سعر الشراء</label><input id="it-price" inputmode="decimal" value="${rec.price === null || rec.price === undefined ? '' : rec.price}"></div>
        </div>
        <div class="field"><label>التاريخ</label><input type="date" id="it-date" value="${rec.date && /^\d{4}-\d{2}-\d{2}$/.test(rec.date) ? rec.date : ''}"></div>
        <div class="card card-pad" style="display:flex;justify-content:space-between;align-items:center;background:#F8FAFC">
          <span style="font-size:13px;color:var(--muted)">الإجمالي</span><b class="num" id="it-total" style="font-size:19px">0</b>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-primary" id="save-item">${isNew ? 'إضافة الصنف' : 'حفظ التعديل'}</button>
        <button class="btn" data-close>إلغاء</button>
      </div>
    </div>`;
  document.body.appendChild(host);
  const qtyEl = host.querySelector('#it-qty'), prEl = host.querySelector('#it-price');
  const recalc = () => { const t = Math.round((parseFloat(qtyEl.value) || 0) * (parseFloat(prEl.value) || 0) * 100) / 100; host.querySelector('#it-total').textContent = nf(t); return t; };
  host.addEventListener('input', recalc);
  recalc();
  host.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) { host.remove(); return; }
    if (e.target.closest('#save-item')) {
      const name = host.querySelector('#it-name').value.trim();
      if (!name) { toast('اكتب اسم الصنف الأول'); return; }
      const qty = parseFloat(qtyEl.value) || 0, price = parseFloat(prEl.value) || 0;
      const dt = host.querySelector('#it-date').value || null;
      const row = { item: name, qty, price, total: Math.round(qty * price * 100) / 100, date: dt };
      if (isNew) { row._id = JomlaSync.uid(); JomlaSync.commit('item.new', { row: row }); }
      else if (key[0] === 'n') JomlaSync.commit('item.new.edit', { id: (S.newItems[+key.slice(1)] || {})._id, row: row });
      else JomlaSync.commit('item.edit', { key: key, row: row });
      host.remove();
      route();
      toast(isNew ? 'اتضاف الصنف للقائمة' : 'اتحفظ تعديل الصنف');
    }
  });
}

function viewSales() {
  const sq = String(S.salesQ || '').trim().toLowerCase();
  const allCusts = S.db.customers;
  const custs = sq ? allCusts.filter((c) => c.name.toLowerCase().indexOf(sq) >= 0) : allCusts;
  const midos = custs.filter((c) => c.name.indexOf('ميدو') === 0);
  const others = custs.filter((c) => c.name.indexOf('ميدو') !== 0);
  const sums = custs.map(custSummary);
  const tot = sums.reduce((a, s) => ({ total: a.total + s.total, paid: a.paid + s.paid, bal: a.bal + s.balance }), { total: 0, paid: 0, bal: 0 });
  const invPaid = Math.round(S.addedSales.reduce((a, r) => a + (r.paid || 0), 0) * 100) / 100;
  const payPaid = Math.round((S.payments || []).filter((p) => p && p.type === 'sale').reduce((a, p) => a + (p.amount || 0), 0) * 100) / 100;
  const adds = S.addedSales.slice().reverse();

  const card = (c) => {
    const cm = custSummary(c);
    const pct = cm.total ? Math.min(100, Math.round((cm.paid / cm.total) * 100)) : 0;
    return `<div class="card sup-card">
      <div class="sup-top">
        <div class="sup-ava">${esc(c.name.slice(0, 1))}</div>
        <div style="flex:1">
          <div class="sup-name">${esc(c.name)}</div>
          <div class="sup-meta">${cm.count} فاتورة${cm.add.length ? ' · ' + cm.add.length + ' مضافة من التطبيق' : ''}</div>
        </div>
        <span class="pill ${balInfo(cm.balance, 'customer').kind}">${balInfo(cm.balance, 'customer').text}</span>
      </div>
      <div>
        ${cm.total ? `<div style="display:flex;justify-content:space-between;font-size:12px;color:var(--muted);margin-bottom:6px">
          <span>مدفوع ${pct}%</span><span class="num">${nf(cm.paid)} من ${nf(cm.total)}</span>
        </div>
        <div class="bar"><i style="width:${pct}%"></i><i class="rest" style="width:${100 - pct}%"></i></div>`
        : `<div style="font-size:12px;color:var(--muted)">${(c.opening && c.opening.amount) ? BOOK_NOTE + ' · ' + dateAr(c.opening.date) : 'مفيش فواتير لسه'}</div>`}
      </div>
      <div class="sup-nums">
        <div><div class="k">${balInfo(cm.balance, 'customer').text}</div><div class="v num" style="color:${cm.balance > 0 ? 'var(--red)' : 'var(--brandink)'}">${nf(balInfo(cm.balance, 'customer').amount)} ج.م</div></div>
        <div><div class="k">المدفوع</div><div class="v num">${nf(cm.paid)} ج.م</div></div>
        ${closedGap(cm.total, cm.paid, cm.balance) > 0 ? `<div><div class="k">اتقفل بدون دفعة</div><div class="v num">${nf(closedGap(cm.total, cm.paid, cm.balance))} ج.م</div></div>` : ''}
      </div>
      <div class="sup-actions">
        <a class="btn btn-sm" href="#/customer/${c.id}">كشف الحساب</a>
        <button class="btn btn-sm btn-primary" data-sale-invoice="${c.id}">${icon('plus')} فاتورة بيع</button>
        <button class="btn btn-sm" data-pay="sale" data-pay-party="${c.id}">تسجيل دفعة</button>
      </div>
    </div>`;
  };

  return `
  <div class="grid kpis${closedGap(tot.total, tot.paid, tot.bal) > 0 ? ' k5' : ''}" style="margin-bottom:6px">
    <div class="kpi accent">
      <div class="lbl">إجمالي المبيعات</div>
      <div class="val num">${nf(tot.total)}<small>ج.م</small></div>
      <div class="foot">${custs.length} عملاء · ${sums.reduce((a, s) => a + s.count, 0)} فاتورة</div>
    </div>
    <div class="kpi">
      <div class="lbl">محصّل من الفواتير</div>
      <div class="val num">${nf(invPaid)}<small>ج.م</small></div>
      <div class="foot">${tot.total ? Math.round(Math.min(100, (invPaid / tot.total) * 100)) : 0}% من المبيعات</div>
    </div>
    <div class="kpi">
      <div class="lbl">دفعات على الحساب</div>
      <div class="val num">${nf(payPaid)}<small>ج.م</small></div>
      <div class="foot">دفعات مسجلة مش على فاتورة</div>
    </div>
    ${closedGap(tot.total, tot.paid, tot.bal) > 0 ? `<div class="kpi">
      <div class="lbl">اتقفل بدون دفعة</div>
      <div class="val num">${nf(closedGap(tot.total, tot.paid, tot.bal))}<small>ج.م</small></div>
      <div class="foot">فواتير اتقفلت من غير ما تتحصّل</div>
    </div>` : ''}
    <div class="kpi">
      <div class="lbl">الباقي عند العملاء</div>
      <div class="val num">${nf(tot.bal)}<small>ج.م</small></div>
      <div class="foot">اللي لسه ما اتحصّلش</div>
    </div>
    <div class="kpi">
      <div class="lbl">فواتير بيع مضافة</div>
      <div class="val num">${nf(adds.length)}</div>
      <div class="foot">من التطبيق على الجهاز ده</div>
    </div>
  </div>

  <div class="toolbar" style="margin:0 0 10px;gap:8px;flex-wrap:wrap">
    <span class="count">تقرير مبيعات بفترة</span>
    <input type="date" data-srep-from style="padding:8px 11px;border:1px solid var(--line);border-radius:10px;background:#fff;font:inherit;font-size:13px">
    <input type="date" data-srep-to style="padding:8px 11px;border:1px solid var(--line);border-radius:10px;background:#fff;font:inherit;font-size:13px">
    <button class="btn btn-sm btn-primary" style="margin-inline-start:auto" data-print-salesrep>${icon('doc')} طباعة تقرير الفترة</button>
    <button class="btn btn-sm" data-xls="sales">إكسيل</button>
  </div>

  <div class="toolbar" style="margin:0 0 10px;gap:8px;flex-wrap:wrap">
    <input id="sales-q" type="search" placeholder="دوّر باسم العميل أو رقم الفاتورة" value="${esc(S.salesQ || '')}" style="flex:1;min-width:180px;height:38px;border:1px solid var(--line);border-radius:10px;padding:0 12px;font:inherit;font-size:13px;background:#fff">
  </div>
  <div class="sec"><h2>حساب العملاء</h2><span class="count">ميدو دهب · ميدو اللواء</span><button class="btn btn-sm" style="margin-inline-start:auto" data-print-sales>${icon('doc')} طباعة / PDF</button></div>
  <div class="grid sups">
    ${midos.map(card).join('')}
  </div>

  ${others.length ? `<div class="sec"><h2>أرشيف 2024</h2></div>
  <div class="grid sups">${others.map(card).join('')}</div>` : ''}

  <div class="sec"><h2>آخر فواتير البيع المضافة</h2><button class="btn btn-sm btn-primary" data-new-invoice="sale">${icon('plus')} فاتورة بيع جديدة</button></div>
  ${adds.length ? `<div class="card table-wrap">
    <table>
      <thead><tr><th>العميل</th><th>رقم الفاتورة</th><th>التاريخ</th><th class="n">الإجمالي</th><th class="n">مدفوع</th><th class="n">الباقي</th><th></th></tr></thead>
      <tbody>
      ${adds.map((a) => {
        const c = S.db.customers.find((x) => x.id === a.customer);
        const mine = addedSalesFor(a.customer);
        const k2 = mine.findIndex((x) => String(x.n) === String(a.n) && String(x.date) === String(a.date));
        const idx = (c ? c.invoices.length : 0) + (k2 >= 0 ? k2 : 0);
        return `<tr>
          <td class="t-main"><a href="#/customer/${esc(a.customer)}">${esc(c ? c.name : a.customer)}</a></td>
          <td>${esc(a.n)}</td>
          <td class="t-sub">${dateAr(a.date)}</td>
          <td class="n">${nf(a.total)}</td>
          <td class="n pos">${nf(a.paid || 0)}</td>
          <td class="n bal">${nf(a.total - (a.paid || 0))}</td>
          <td style="white-space:nowrap"><button class="btn btn-sm" data-print-inv="sale|${esc(a.customer)}|${idx}">طباعة</button> <a class="btn btn-sm" href="#/invoice/sale/${esc(a.customer)}/${idx}">فتح</a></td>
        </tr>`;
      }).join('')}
      </tbody>
    </table>
  </div>` : `<div class="card"><div class="empty">لسه مفيش فواتير بيع مضافة من التطبيق. اضغط «فاتورة بيع جديدة» وهي هتنزل هنا وعلى حساب العميل في نفس الوقت.</div></div>`}

  <div class="callout info" style="margin-top:14px">${icon('info')}<div>المبيعات هنا منفصلة تمامًا عن المستوردين: كل فاتورة بيع بتنزل على حساب العميل اللي تختاره، والكشف بيوريك كل فاتورة بسطورها والباقي بعدها.</div></div>`;
}

function closedGap(total, paid, balance) {
  return Math.round(((total || 0) - (paid || 0) - (balance || 0)) * 100) / 100;
}

function accEquation(label, total, paid, balance, balLabel, opening) {
  // المعادلة بالكلام مش بالرموز: الرموز بتتلخبط في العربي على الموبايل
  const t = Math.round((total || 0) * 100) / 100;
  const p = Math.round((paid || 0) * 100) / 100;
  const b = Math.round((balance || 0) * 100) / 100;
  const g = closedGap(t, p, b);
  const bLbl = balLabel || 'الباقي';
  const terms = ['ناقص المدفوع المسجل <b class="num">' + nf(p) + '</b>'];
  let proof = nf(t) + ' \u2212 ' + nf(p);
  if (g > 0) {
    terms.push('ناقص اتقفل بدون دفعة <b class="num">' + nf(g) + '</b>');
    proof += ' \u2212 ' + nf(g);
  } else if (g < 0) {
    const isOpening = opening && Math.abs(opening + g) < 0.005;
    terms.push((isOpening ? 'زائد رصيد افتتاحي ' : 'زايد رصيد قديم ') + '<b class="num">' + nf(-g) + '</b>');
    proof += ' + ' + nf(-g);
  }
  if (b < 0) {
    return `<div class="acc-eq"><div class="acc-eq-line">${label} <b class="num">${nf(t)}</b> ${terms.join(' ')} — المدفوع أكبر من الإجمالي بـ <b class="num eq-res">${nf(-b)}</b></div></div>`;
  }
  proof += ' = ' + nf(b);
  return `<div class="acc-eq">
    <div class="acc-eq-line">${label} <b class="num">${nf(t)}</b> ${terms.join(' ')} يساوي ${bLbl} <b class="num eq-res">${nf(b)}</b></div>
    <div class="acc-eq-proof" dir="ltr">${proof}</div>
  </div>`;
}

function viewAccounts() {
  const sups = S.db.suppliers;
  const custs = S.db.customers;
  const sms = sups.map(summary);
  const cms = custs.map(custSummary);
  const supInv = Math.round(sms.reduce((a, s) => a + s.invoicesTotal, 0) * 100) / 100;
  const supCount = sms.reduce((a, s) => a + s.count, 0);
  const supBal = Math.round(sms.reduce((a, s) => a + s.balance, 0) * 100) / 100;
  const supPaid = Math.round(sms.reduce((a, s) => a + s.paid, 0) * 100) / 100;

  const cusTot = Math.round(cms.reduce((a, c) => a + c.total, 0) * 100) / 100;
  const cusCount = cms.reduce((a, c) => a + c.count, 0);
  const cusBal = Math.round(cms.reduce((a, c) => a + c.balance, 0) * 100) / 100;
  const cusPaid = Math.round(cms.reduce((a, c) => a + c.paid, 0) * 100) / 100;
  const supOpen = Math.round(S.db.suppliers.reduce((a, x) => a + ((x.opening && x.opening.amount) || 0), 0) * 100) / 100;
  const cusOpen = Math.round(S.db.customers.reduce((a, c) => a + ((c.opening && c.opening.amount) || 0), 0) * 100) / 100;

  return `
  <div class="kpi-2">
    <div class="kpi accent">
      <div class="lbl">إجمالي المشتريات</div>
      <div class="val num">${nf(supInv)}<small>ج.م</small></div>
      <div class="foot">${sups.length} مستوردين · ${nf(supCount)} فاتورة</div>
      ${accEquation('إجمالي المشتريات', supInv, supPaid, supBal, supBal >= 0 ? 'الباقي علينا' : 'الباقي لينا', supOpen)}
    </div>
    <div class="kpi accent">
      <div class="lbl">إجمالي المبيعات</div>
      <div class="val num">${nf(cusTot)}<small>ج.م</small></div>
      <div class="foot">${custs.length} عملاء · ${nf(cusCount)} فاتورة</div>
      ${accEquation('إجمالي الفواتير', cusTot, cusPaid, cusBal, cusBal >= 0 ? 'الباقي لينا' : 'الباقي علينا', cusOpen)}
    </div>
  </div>

  <div style="display:flex;justify-content:flex-end;margin:-2px 0 12px">
    <button class="btn btn-sm" data-print-acc>${icon('doc')} طباعة / PDF</button>
    <button class="btn btn-sm" data-xls="accounts">إكسيل</button>
  </div>

  <div class="sec" style="margin-top:4px"><h2>المستوردين</h2></div>
  <div class="card table-wrap">
    <table class="acc-tbl">
      <thead><tr><th>المستورد</th><th class="n">إجمالي المشتريات</th><th class="n">المدفوع المسجل</th><th class="n">المرتجعات</th><th class="n">الباقي</th><th></th></tr></thead>
      <tbody>
      ${sups.map((s) => { const sm = summary(s); return `<tr data-acc-toggle>
        <td class="t-main">${esc(s.name)}</td>
        <td class="n" data-label="إجمالي المشتريات">${nf(sm.invoicesTotal)}</td><td class="n" data-label="المدفوع المسجل">${nf(sm.paid)}</td><td class="n col-ret ${sm.returns ? '' : 'col-ret-off'}" data-label="المرتجعات">${nf(sm.returns)}${sm.returnsArchive ? `<div style="font-size:11px;color:var(--faint)">أرشيف ${nf(sm.returnsArchive)}</div>` : ''}</td>
        <td class="n acc-bal ${sm.balance > 0 ? 'neg' : 'pos'}" data-label="الباقي"><b class="num-big">${nf(Math.abs(sm.balance))}</b> <span class="t-sub">${balInfo(sm.balance, 'supplier').text}</span></td>
        <td class="acc-act" style="white-space:nowrap"><button class="btn btn-sm" data-print-supstmt="${s.id}">طباعة</button> <button class="btn btn-sm" data-pay="purchase" data-pay-party="${s.id}">تسجيل دفعة</button> <a class="btn btn-sm" href="#/supplier/${s.id}">فتح</a></td></tr>
        <tr class="acc-detail" hidden><td colspan="6">${accEquation('إجمالي المشتريات', sm.invoicesTotal, sm.paid, sm.balance, null, (s.opening && s.opening.amount) || 0)}<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-sm" data-print-supstmt="${s.id}">طباعة كشف الحساب</button><a class="btn btn-sm" href="#/supplier/${s.id}">فتح الحساب كامل</a></div></td></tr>`; }).join('')}
      </tbody>
    </table>
  </div>

  <div class="sec"><h2>العملاء</h2><span class="count" style="margin-inline-start:auto">حسابات منفصلة زي ما طلبت</span></div>
  <div class="card table-wrap">
    <table class="acc-tbl">
      <thead><tr><th>العميل</th><th class="n">إجمالي الفواتير</th><th class="n">المدفوع المسجل</th><th class="n">الباقي</th><th></th></tr></thead>
      <tbody>
      ${custs.map((c) => { const cm = custSummary(c); return `<tr data-acc-toggle>
        <td class="t-main">${esc(c.name)}</td><td class="n" data-label="إجمالي الفواتير">${nf(cm.total)}</td><td class="n" data-label="المدفوع المسجل">${nf(cm.paid)}</td>
        <td class="n acc-bal ${cm.balance > 0 ? 'neg' : 'pos'}" data-label="الباقي"><b class="num-big">${nf(Math.abs(cm.balance))}</b> <span class="t-sub">${balInfo(cm.balance, 'customer').text}</span>${cm.paid > cm.total ? ' <span class="pill info">دفع زيادة</span>' : ''}</td>
        <td class="acc-act" style="white-space:nowrap"><button class="btn btn-sm" data-print-stmt="${c.id}">طباعة</button> <button class="btn btn-sm" data-pay="sale" data-pay-party="${c.id}">تسجيل دفعة</button> <a class="btn btn-sm" href="#/customer/${c.id}">فتح</a></td></tr>
        <tr class="acc-detail" hidden><td colspan="5">${accEquation('إجمالي الفواتير', cm.total, cm.paid, cm.balance, null, (c.opening && c.opening.amount) || 0)}<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-sm" data-print-stmt="${c.id}">طباعة كشف الحساب</button><button class="btn btn-sm" data-print-cust="${c.id}">بطاقة العميل</button><a class="btn btn-sm" href="#/customer/${c.id}">فتح الحساب كامل</a></div></td></tr>`; }).join('')}
      </tbody>
    </table>
  </div>
  <div class="callout info" style="margin-top:14px">${icon('info')}<div><b>دوس على أي صف</b> يوريك المعادلة كاملة بالكلام: إجمالي الفواتير ناقص المدفوع المسجل ناقص اتقفل بدون دفعة يساوي الباقي. «اتقفل بدون دفعة» هو اللي اتقفل في الشيت من غير ما يتسجل كدفعة (خصم أو رصيد قديم اتشال)، ومش مستحق على حد.</div></div>`;
}

function customerReturns(c) { return addedReturnsFor('sale', c.id).reduce((a, r) => a + r.total, 0); }

// كشف حساب العميل: فاتورة ورا فاتورة، وكل سطر بتاريخه، والرصيد بيتنقل للسطر اللي بعده
function customerStatementRows(c) {
  const rows = [];
  let run = 0;
  const op = (c.opening && c.opening.amount) || 0;
  if (op) {
    run = op;
    rows.push({ date: c.opening.date, label: c.opening.note || BOOK_NOTE, inv: null, acc: null, paid: null, bal: op, kind: 'opening' });
  }
  c.invoices.forEach((inv, invIdx) => {
    const acc = typeof inv.acc === 'number' ? inv.acc : Math.round((run + (inv.total || 0)) * 100) / 100;
    const paid = typeof inv.paid === 'number' ? inv.paid : 0;
    const bal = typeof inv.bal === 'number' ? inv.bal : Math.round((acc - paid) * 100) / 100;
    rows.push({ date: inv.date, label: 'فاتورة ' + inv.n, inv: inv.total, acc, paid, bal, idx: invIdx, kind: 'sheet' });
    run = bal;
  });
  if (c.settlement) {
    rows.push({ date: c.settlement.date, label: c.settlement.label || 'تصفية الحساب', inv: null, acc: null, paid: c.settlement.paid || 0, bal: 0, kind: 'settle' });
    run = 0;
  }
  addedSalesFor(c.id).forEach((a, k) => {
    const acc = Math.round((run + (a.total || 0)) * 100) / 100;
    const paid = a.paid || 0;
    const bal = Math.round((acc - paid) * 100) / 100;
    rows.push({ date: a.date, label: 'فاتورة ' + a.n + ' (من التطبيق)', inv: a.total, acc, paid, bal, idx: c.invoices.length + k, kind: 'added' });
    run = bal;
  });
  for (const p of paymentsFor('sale', c.id)) {
    const bal = Math.round((run - (p.amount || 0)) * 100) / 100;
    rows.push({ date: p.date, label: 'دفعة' + (p.method ? ' · ' + p.method : '') + (p.note ? ' · ' + p.note : ''), inv: null, acc: null, paid: p.amount, bal, kind: 'pay' });
    run = bal;
  }
  for (const r of addedReturnsFor('sale', c.id)) {
    if (r.method === 'swap') continue;
    const bal = Math.round((run - (r.total || 0)) * 100) / 100;
    rows.push({ date: r.date, label: 'مرتجع ' + r.n + ' (فلوس رجعت)', inv: null, acc: null, paid: null, ret: r.total, bal, kind: 'ret' });
    run = bal;
  }
  return rows;
}

function lastMovement(c) {
  const rows = customerStatementRows(c);
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i] && rows[i].date) return rows[i];
  }
  return null;
}

// الكشف المطبوع القصير: بنمشي على الفواتير من الآخر للأول ونحمّل الباقي الحالي
// على أحدث فاتورة لسه عليها فلوس. كل سطر بيقفل: إجمالي − مدفوع = الباقي،
// ومجموع الباقي في الورقة = الباقي اللي فوق بالظبط.
function shortStatement(c) {
  const cm = custSummary(c);
  const invs = customerStatementRows(c).filter((r) => r.inv != null);
  let left = Math.round(Math.max(0, cm.balance) * 100) / 100;
  const out = [];
  for (let i = invs.length - 1; i >= 0 && left > 0.004; i--) {
    const r = invs[i];
    const own = Math.round(Math.max(0, (r.inv || 0) - (r.paid || 0) - (r.ret || 0)) * 100) / 100;
    if (own <= 0.004) continue;
    const bal = Math.round(Math.min(own, left) * 100) / 100;
    out.unshift({
      date: r.date,
      label: r.label,
      total: r.inv,
      paid: Math.round(((r.inv || 0) - bal) * 100) / 100,
      remaining: bal,
      extra: false
    });
    left = Math.round((left - bal) * 100) / 100;
  }
  if (left > 0.004) out.unshift({ date: (c.opening && c.opening.date) || null, label: (c.opening && c.opening.amount ? BOOK_NOTE : 'رصيد سابق'), total: left, paid: 0, remaining: left, extra: true });
  const openInvoices = out.filter((e) => !e.extra).length;
  return {
    open: out,
    settled: invs.length - openInvoices,
    count: invs.length,
    openTotal: Math.round(out.reduce((a, e) => a + e.remaining, 0) * 100) / 100
  };
}

/* سطر كشف الحساب بيتفتح في مكانه: بنود الفاتورة + طباعة الفاتورة لوحدها */
function stmtLinesHtml(kind, partyId, idx) {
  const f = findInvoice(kind, partyId, idx);
  if (!f) return '<div class="t-sub">الفاتورة مش موجودة</div>';
  const inv = f.inv;
  const lines = inv.lines || [];
  const total = typeof inv.total === 'number' ? inv.total : lines.reduce((a, l) => a + (+l.total || 0), 0);
  return `<div style="display:flex;align-items:center;gap:10px;margin:0 0 6px">
      <b style="font-size:12.5px">بنود فاتورة ${esc(inv.n == null ? '' : inv.n)}</b>
      <span class="t-sub" style="font-size:11.5px">${lines.length} صنف · ${dateAr(inv.date)}</span>
      <button class="btn btn-sm" data-print-inv="${kind}|${esc(partyId)}|${idx}" style="margin-inline-start:auto">طباعة الفاتورة</button>
    </div>
    <table class="ledger" style="font-size:12.5px">
      <thead><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">السعر</th><th class="n">الإجمالي</th></tr></thead>
      <tbody>${lines.map((l) => `<tr><td class="t-main">${esc(l.item)}</td><td class="n">${nf(l.qty)}</td><td class="n">${nf(l.price)}</td><td class="n">${nf(l.total)}</td></tr>`).join('')}</tbody>
    </table>
    <div style="display:flex;gap:18px;flex-wrap:wrap;padding-top:8px;font-size:12px;color:var(--muted)">
      <span>إجمالي الفاتورة: <b class="num" style="color:var(--ink)">${nf(total)}</b></span>
      ${typeof inv.paid === 'number' ? `<span>مدفوع: <b class="num" style="color:var(--brandink)">${nf(inv.paid)}</b></span>` : ''}
      ${typeof inv.bal === 'number' ? `<span>باقي الفاتورة: <b class="num" style="color:var(--red)">${nf(inv.bal)}</b></span>` : ''}
    </div>`;
}

function stmtPrintBtn(kind, partyId, idx) {
  if (idx == null || idx === '' || isNaN(+idx)) return '';
  return `<button class="btn btn-sm" data-print-inv="${kind}|${esc(partyId)}|${idx}" title="طباعة الفاتورة لوحدها" style="margin-inline-start:8px;padding:2px 8px;font-size:11px;line-height:1.5">طباعة</button>`;
}

function customerStatement(c) {
  const rows = customerStatementRows(c);
  return `<div class="card table-wrap stmt-card" style="margin-bottom:16px">
    <table class="ledger">
      <thead><tr><th>التاريخ</th><th>البيان</th><th class="n">إجمالي الفاتورة</th><th class="n">الحساب</th><th class="n">مدفوع</th><th class="n">مرتجع</th><th class="n">الباقي</th></tr></thead>
      <tbody>${rows.map((r) => {
        const key = r.idx != null ? 'sale|' + c.id + '|' + r.idx : '';
        const open = key && S.openStmt === key;
        return `<tr${key ? ` class="stmt-row${open ? ' open' : ''}" data-stmt-row="${key}" style="cursor:pointer"` : ''}>
        <td data-label="التاريخ">${r.date ? dateAr(r.date) : '<span class="t-sub">—</span>'}</td>
        <td class="t-main" data-label="البيان">${esc(r.label)}</td>
        <td class="n" data-label="إجمالي الفاتورة">${r.inv != null ? nf(r.inv) : '—'}</td>
        <td class="n" data-label="الحساب">${r.acc != null ? nf(r.acc) : '—'}</td>
        <td class="n pos" data-label="مدفوع">${r.paid ? nf(r.paid) : '—'}</td>
        <td class="n neg" data-label="مرتجع">${r.ret ? nf(r.ret) : '—'}</td>
        <td class="n bal" data-label="الباقي" style="color:${r.bal > 0 ? 'var(--red)' : 'var(--brandink)'};white-space:nowrap">${nf(r.bal)}${stmtPrintBtn('sale', c.id, r.idx)}</td>
      </tr>` + (open ? `<tr class="stmt-open"><td colspan="7" style="background:var(--bg2, #F8FAFC);padding:10px 14px">${stmtLinesHtml('sale', c.id, r.idx)}</td></tr>` : '');
      }).join('')}</tbody>
    </table>
  </div>`;
}

function customerLedger(c) {
  const setPaid = c.settlement ? c.settlement.paid : 0;
  const basePaid = Math.round((c.paid - setPaid) * 100) / 100;
  const rows = [
    { label: 'إجمالي الفواتير المسجلة', sub: c.invoices.length + ' فاتورة', inv: c.total, paid: null, bal: c.total },
    { label: 'المدفوع المسجل', inv: null, paid: basePaid, bal: null },
  ];
  const cashRet = cashReturnsFor('sale', c.id);
  if (cashRet) rows.push({ label: 'مرتجعات فلوس رجعت (من التطبيق)', sub: addedReturnsFor('sale', c.id).filter((r) => r.method !== 'swap').length + ' مرتجع', inv: null, paid: null, ret: cashRet, bal: null });
  if (c.settlement) rows.push({ label: c.settlement.label, inv: null, paid: setPaid, bal: 0 });
  else rows.push({ label: 'الباقي المسجل في الشيت', inv: null, paid: null, bal: c.balance, note: c.paid > c.total ? 'دفع زيادة' : '' });
  return `<div class="card table-wrap" style="margin-bottom:16px">
    <table class="ledger">
      <thead><tr><th>البيان</th><th class="n">فاتورة</th><th class="n">مدفوع</th><th class="n">مرتجع</th><th class="n">الرصيد</th></tr></thead>
      <tbody>${rows.map((r) => `<tr>
        <td class="t-main">${esc(r.label)}${r.sub ? ' <span class="t-sub">(' + esc(r.sub) + ')</span>' : ''}</td>
        <td class="n">${r.inv !== null && r.inv !== undefined ? nf(r.inv) : '—'}</td>
        <td class="n pos">${r.paid !== null && r.paid !== undefined ? nf(r.paid) : '—'}</td>
        <td class="n neg">${r.ret !== null && r.ret !== undefined ? nf(r.ret) : '—'}</td>
        <td class="n bal">${r.bal !== null && r.bal !== undefined ? nf(r.bal) : '—'}${r.note ? ' <span class="pill info">' + esc(r.note) + '</span>' : ''}</td>
      </tr>`).join('')}</tbody>
      <tfoot><tr class="t-total"><td>الباقي النهائي</td><td class="n">${nf(c.total)}</td><td class="n">${nf(c.paid)}</td><td class="n">${nf(cashReturnsFor('sale', c.id))}</td><td class="n">${nf(c.balance - cashReturnsFor('sale', c.id))}</td></tr></tfoot>
    </table>
  </div>`;
}

function viewCustomer(id) {
  const c = S.db.customers.find((x) => x.id === id);
  if (!c) return `<div class="empty">العميل مش موجود</div>`;
  const cm = custSummary(c);
  const lm = lastMovement(c);
  const lastMoveHtml = lm
    ? `آخر حركة: <b>${esc(lm.label)}</b>${lm.date ? ' · ' + dateAr(lm.date) : ''}${lm.paid ? ' · مدفوع ' + nf(lm.paid) + ' ج.م' : (lm.inv ? ' · ' + nf(lm.inv) + ' ج.م' : '')}`
    : 'مفيش حركات مسجلة لسه';
  const addRows = addedSalesFor(c.id).slice().reverse();
  const list = [...c.invoices];
  return `
  <div class="breadcrumb"><a href="#/accounts">الحسابات</a><span>›</span><span>${esc(c.name)}</span></div>
  <div class="card card-pad" style="margin-bottom:16px">
    <div class="cust-head">
      <div class="sup-ava" style="width:52px;height:52px;font-size:19px">${esc(c.name.slice(0, 1))}</div>
      <div style="flex:1"><div class="sup-name" style="font-size:19px">${esc(c.name)}</div><div class="sup-meta">${cm.count} فاتورة${c.sheet && c.sheet !== '—' ? ' · من شيت «' + esc(c.sheet) + '»' : ''}</div></div>
      <span class="pill ${balInfo(cm.balance, 'customer').kind}">${balInfo(cm.balance, 'customer').text}</span>
    </div>
    <div style="margin-top:18px;display:flex;align-items:flex-end;gap:24px;flex-wrap:wrap">
      <div>
        <div style="font-size:12.5px;color:var(--muted)">الباقي على العميل</div>
        <div class="num" style="font-size:36px;font-weight:800;line-height:1.15;color:${cm.balance > 0 ? 'var(--red)' : 'var(--brandink)'}">${nf(Math.abs(cm.balance))} <small style="font-size:14px;font-weight:600;color:var(--faint)">ج.م</small></div>
      </div>
      <div style="font-size:12.5px;color:var(--muted);padding-bottom:8px;line-height:1.7">${lastMoveHtml}</div>
    </div>
    <div class="cust-actions">
      <button class="btn btn-primary" data-pay="sale" data-pay-party="${c.id}">${icon('plus')} تسجيل دفعة</button>
      <button class="btn" data-sale-invoice="${c.id}">${icon('plus')} فاتورة بيع</button>
      <button class="btn" data-new-return="sale" data-return-party="${c.id}">${icon('back')} مرتجع</button>
      <button class="btn" data-print-stmt="${c.id}">${icon('doc')} كشف الحساب PDF</button>
      <button class="btn" data-print-cust="${c.id}">${icon('doc')} بطاقة العميل</button>
    </div>
  </div>
  <div class="sec" style="margin-top:6px"><h2>كشف الحساب</h2><span class="count" style="margin-inline-start:auto">فاتورة ورا فاتورة · الرصيد بيتنقل للسطر اللي بعده</span></div>
  ${customerStatement(c)}
  <div class="sec" style="margin-top:6px"><h2>سجل المرتجعات</h2><span class="count" style="margin-inline-start:auto">من ${dateAr(RET_RESET_DATE)} · البداية من 0 · منفصل عن الباقي</span></div>
  ${cm.rets.length ? cm.rets.slice().reverse().map((r) => retCardHtml(r, true, c.name)).join('') : `<div class="card"><div class="empty">مفيش مرتجعات من تاريخ التصفية.</div></div>`}
  ${addRows.length ? addRows.map((a) => `<div class="inv open">
    <div class="inv-head" data-toggle>
      <div class="inv-no">فاتورة بيع ${a.n} <span class="pill info">مضافة من التطبيق</span></div>
      <div class="inv-date">${dateAr(a.date)}</div>
      <div class="inv-amt">${nf(a.total)} <span style="font-size:11px;color:var(--faint);font-weight:600">ج.م</span></div>
      ${icon('chev', 'chev')}
    </div>
    <div class="inv-body">
      <table>
        <thead><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">السعر</th><th class="n">الإجمالي</th></tr></thead>
        <tbody>${a.lines.map((l) => `<tr><td>${esc(l.item)}</td><td class="n">${nf(l.qty)}</td><td class="n">${nf(l.price)}</td><td class="n">${nf(l.total)}</td></tr>`).join('')}</tbody>
      </table>
      <div style="display:flex;gap:20px;padding:10px 16px;border-top:1px solid var(--line2);font-size:12.5px;color:var(--muted)">
        <span>إجمالي الفاتورة: <b class="num" style="color:var(--ink)">${nf(a.total)}</b></span>
        <span>مدفوع: <b class="num" style="color:var(--brandink)">${nf(a.paid || 0)}</b></span>
        <span>الباقي بعدها: <b class="num" style="color:var(--red)">${nf(a.total - (a.paid || 0))}</b></span>
      </div>
    </div>
  </div>`).join('') : ''}
  ${list.map((inv, ii) => `<div class="inv" data-inv>
    <div class="inv-head" data-toggle>
      <div class="inv-no">فاتورة ${inv.n}</div>
      <div class="inv-date">${dateAr(inv.date)}</div>
      <div class="inv-amt">${nf(inv.total)}</div>
      ${icon('chev', 'chev')}
    </div>
    <div class="inv-body">
      <table>
        <thead><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">السعر</th><th class="n">الإجمالي</th></tr></thead>
        <tbody>${inv.lines.map((l) => `<tr><td>${esc(l.item)}</td><td class="n">${nf(l.qty)}</td><td class="n">${nf(l.price)}</td><td class="n">${nf(l.total)}</td></tr>`).join('')}</tbody>
      </table>
      <div style="display:flex;gap:20px;padding:10px 16px;border-top:1px solid var(--line2);font-size:12.5px;color:var(--muted)">
        <span>إجمالي الحساب: <b class="num" style="color:var(--ink)">${nf(inv.acc)}</b></span>
        <span>مدفوع: <b class="num" style="color:var(--brandink)">${nf(inv.paid)}</b></span>
        <span>باقي: <b class="num" style="color:var(--red)">${nf(inv.bal)}</b></span>
        <button class="btn btn-sm" data-print-inv="sale|${esc(c.id)}|${ii}" style="margin-inline-start:auto">${icon('doc')} طباعة الفاتورة</button>
      </div>
    </div>
  </div>`).join('')}`;
}

/* ================= فاتورة للطباعة / PDF =================
   بتترسم على canvas بالمقاس A4 وبعدين بتتحول لملف PDF حقيقي،
   فبتشتغل من غير نت ومن غير أي مكتبة بره. */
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

function pdfPages(model) {
  const W = PDF_A4.w, H = PDF_A4.h, M = PDF_A4.m;
  const lines = model.lines || [];
  const per = 18;
  const chunks = [];
  if (!lines.length) chunks.push([]);
  for (let i = 0; i < lines.length; i += per) chunks.push(lines.slice(i, i + per));
  const pages = [];
  for (let p = 0; p < chunks.length; p++) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, W, H);
    g.direction = 'rtl';
    g.textBaseline = 'alphabetic';
    const ph = String(model.phone || '').trim();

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
    g.fillText((model.title || 'فاتورة') + (p ? ' (تابع)' : ''), W - M, 258);
    g.font = '500 23px Cairo, Tahoma, sans-serif'; g.fillStyle = '#33415C';
    g.fillText('رقم الفاتورة: ' + (model.number || '—'), W - M, 300);
    if (model.date) g.fillText('التاريخ: ' + model.date, W - M, 336);

    g.textAlign = 'left'; g.fillStyle = '#0B1220';
    g.font = '700 26px Cairo, Tahoma, sans-serif';
    g.fillText((model.partyLabel || 'العميل') + ': ' + (model.partyName || '—'), M, 300);
    if (model.sub) { g.font = '500 21px Cairo, Tahoma, sans-serif'; g.fillStyle = '#6B7A90'; g.fillText(model.sub, M, 336); }

    const tTop = 384, rowH = 52;
    const cItem = W - M, cQty = 640, cPrice = 470, cTotal = 250;
    g.fillStyle = '#F1F5F9'; g.fillRect(M, tTop, W - M * 2, rowH);
    g.fillStyle = '#33415C'; g.font = '700 22px Cairo, Tahoma, sans-serif';
    g.textAlign = 'right';
    g.fillText('الصنف', cItem - 16, tTop + 34);
    g.fillText('الكمية', cQty, tTop + 34);
    g.fillText('السعر', cPrice, tTop + 34);
    g.fillText('الإجمالي', cTotal, tTop + 34);
    let y = tTop + rowH;
    for (const l of chunks[p]) {
      g.strokeStyle = '#EFF3F8'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(M, y); g.lineTo(W - M, y); g.stroke();
      g.font = '500 22px Cairo, Tahoma, sans-serif'; g.fillStyle = '#0B1220'; g.textAlign = 'right';
      const nm = pdfWrap(g, l.name, cItem - cQty - 24);
      g.fillText(nm[0] + (nm.length > 1 ? '…' : ''), cItem - 16, y + 34);
      g.fillStyle = '#33415C';
      g.fillText(pdfMoney(l.qty), cQty, y + 34);
      g.fillText(pdfMoney(l.price), cPrice, y + 34);
      g.font = '600 22px Cairo, Tahoma, sans-serif'; g.fillStyle = '#0B1220';
      g.fillText(pdfMoney(l.total), cTotal, y + 34);
      y += rowH;
    }
    if (!chunks[p].length) {
      g.font = '500 22px Cairo, Tahoma, sans-serif'; g.fillStyle = '#6B7A90'; g.textAlign = 'right';
      g.fillText('مفيش سطور أصناف مسجلة على الفاتورة دي', cItem - 16, y + 34);
      y += rowH;
    }
    g.strokeStyle = '#CBD5E1'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(M, y); g.lineTo(W - M, y); g.stroke();

    if (p === chunks.length - 1) {
      let ty = y + 56;
      const tot = (label, val, color, big) => {
        g.textAlign = 'right';
        g.font = big ? '800 30px Cairo, Tahoma, sans-serif' : '600 24px Cairo, Tahoma, sans-serif';
        g.fillStyle = '#6B7A90'; g.fillText(label, W - M - 300, ty);
        const num = pdfMoney(val);
        g.fillStyle = color || '#0B1220'; g.fillText(num, W - M, ty);
        const nw = g.measureText(num).width;
        g.font = (big ? '700 20px' : '600 17px') + ' Cairo, Tahoma, sans-serif';
        g.fillStyle = '#6B7A90';
        g.fillText('ج.م', W - M - nw - 10, ty);
        ty += big ? 54 : 42;
      };
      tot('إجمالي الفاتورة', model.total, '#0B1220', true);
      if (model.paid !== null && model.paid !== undefined) tot('المدفوع', model.paid, '#0F766E');
      if (model.remain !== null && model.remain !== undefined) tot('باقي الفاتورة', model.remain, (+model.remain > 0 ? '#B91C1C' : '#0F766E'));
      const accRemain = model.accountRemain;
      if (accRemain !== null && accRemain !== undefined && (model.remain === null || model.remain === undefined || Math.abs(accRemain - model.remain) > 0.5)) {
        tot('المتبقي على الحساب', accRemain, '#33415C');
      }
    }

    g.textAlign = 'center'; g.fillStyle = '#93A0B4'; g.font = '500 20px Cairo, Tahoma, sans-serif';
    g.fillText('شكراً لتعاملكم معنا', W / 2, H - 96);
    g.font = '500 18px Cairo, Tahoma, sans-serif';
    g.fillText(SHOP_INFO.name + ' · ' + SHOP_INFO.kind + ' · ' + SHOP_INFO.addr, W / 2, H - 66);
    if (chunks.length > 1) g.fillText('صفحة ' + (p + 1) + ' من ' + chunks.length, W / 2, H - 38);

    pages.push(c);
  }
  return pages;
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

async function invoicePdfBlob(model) {
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
  try { await document.fonts.load('800 56px Cairo'); await document.fonts.load('500 22px Cairo'); } catch (e) {}
  return buildPdf(pdfPages(model).map(pdfImage));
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

function todayISO() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function statementDocSpec(id) {
  const c = S.db.customers.find((x) => x.id === id);
  if (!c) return null;
  const cm = custSummary(c);
  const sh = shortStatement(c);
  const lm = lastMovement(c);
  const owed = cm.balance > 0.004;
  const credit = cm.balance < -0.004;
  const lastLine = lm
    ? 'آخر حركة: ' + lm.label
      + (lm.paid ? ' · ' + pdfMoney(lm.paid) + ' ج.م' : (lm.inv ? ' · ' + pdfMoney(lm.inv) + ' ج.م' : ''))
      + (lm.date ? ' · ' + dateAr(lm.date) : '')
    : 'مفيش حركات مسجلة لسه';
  const blocks = [{
    type: 'summary',
    label: credit ? 'رصيد لصالح العميل (دفع زيادة)' : 'الباقي على العميل',
    value: Math.abs(cm.balance),
    color: owed ? '#B91C1C' : '#0F766E',
    line: lastLine,
    badge: owed ? '' : 'الحساب مسدد'
  }];
  if (sh.open.length) {
    blocks.push({
      type: 'table',
      columns: [
        { label: 'التاريخ', w: 1.6 },
        { label: 'البيان', w: 2.1 },
        { label: 'إجمالي الفاتورة', w: 1.2 },
        { label: 'مدفوع', w: 1.0 },
        { label: 'الباقي', w: 1.1 }
      ],
      rows: sh.open.map((e) => [
        e.date ? dateAr(e.date) : '—',
        e.label,
        pdfMoney(e.total),
        e.paid ? pdfMoney(e.paid) : '—',
        { t: pdfMoney(e.remaining), color: '#B91C1C', bold: true }
      ]),
      empty: ''
    });
    if (sh.count) blocks.push({ type: 'note', text: 'فيه ' + sh.settled + ' فاتورة مسددة بالكامل من إجمالي ' + sh.count + ' — الكشف الكامل بكل الحركات موجود على التطبيق.' });
    else blocks.push({ type: 'note', text: 'الحساب مفتوح برصيد افتتاحي — مفيش فواتير لسه في الدفتر الجديد.' });
  } else {
    blocks.push({ type: 'note', text: 'كل الفواتير مسددة بالكامل (' + sh.count + ' فاتورة) — مفيش أي مبلغ مستحق على العميل.' });
  }
  return {
    title: 'كشف حساب',
    subtitle: cm.count + ' فاتورة',
    partyLabel: 'العميل',
    partyName: c.name,
    dateLine: 'تاريخ الطباعة: ' + dateAr(todayISO()),
    phone: shopPhone(),
    blocks: blocks,
    filename: 'MezoBook-Statement-' + c.id + '.pdf'
  };
}

function accountsDocSpec() {
  const sups = S.db.suppliers.map((s) => ({ s: s, sm: summary(s) }));
  const custs = S.db.customers.map((c) => ({ c: c, cm: custSummary(c) }));
  const supBal = Math.round(sups.reduce((a, x) => a + x.sm.balance, 0) * 100) / 100;
  const cusBal = Math.round(custs.reduce((a, x) => a + x.cm.balance, 0) * 100) / 100;
  return {
    title: 'كشف الحسابات',
    subtitle: 'المستوردين والعملاء · كل حساب مقفول لوحده',
    dateLine: 'تاريخ الطباعة: ' + dateAr(todayISO()),
    phone: shopPhone(),
    blocks: [
      { type: 'section', title: 'المستوردين' },
      {
        type: 'table',
        columns: [
          { label: 'المستورد', w: 1.9 },
          { label: 'إجمالي المشتريات', w: 1.25 },
          { label: 'المدفوع المسجل', w: 1.25 },
          { label: 'المرتجعات', w: 0.95 },
          { label: 'اتقفل بدون دفعة', w: 1.45 },
          { label: 'الباقي', w: 1.1, bold: true }
        ],
        rows: sups.map((x) => [
          x.s.name,
          pdfMoney(x.sm.invoicesTotal),
          pdfMoney(x.sm.paid),
          pdfMoney(x.sm.returns),
          pdfMoney(closedGap(x.sm.invoicesTotal, x.sm.paid, x.sm.balance)),
          { t: pdfMoney(Math.abs(x.sm.balance)), color: x.sm.balance > 0 ? '#B91C1C' : '#0F766E', bold: true }
        ]),
        empty: 'مفيش مستوردين'
      },
      { type: 'section', title: 'العملاء' },
      {
        type: 'table',
        columns: [
          { label: 'العميل', w: 2.1 },
          { label: 'إجمالي الفواتير', w: 1.25 },
          { label: 'المدفوع المسجل', w: 1.25 },
          { label: 'اتقفل بدون دفعة', w: 1.45 },
          { label: 'الباقي', w: 1.1, bold: true }
        ],
        rows: custs.map((x) => [
          x.c.name,
          pdfMoney(x.cm.total),
          pdfMoney(x.cm.paid),
          pdfMoney(closedGap(x.cm.total, x.cm.paid, x.cm.balance)),
          { t: pdfMoney(Math.abs(x.cm.balance)), color: x.cm.balance > 0 ? '#B91C1C' : '#0F766E', bold: true }
        ]),
        empty: 'مفيش عملاء'
      },
      {
        type: 'totals',
        items: [
          { label: 'لينا عند العملاء', value: Math.abs(cusBal), color: '#0F766E' },
          { label: 'علينا للمستوردين', value: Math.abs(supBal), color: supBal > 0 ? '#B91C1C' : '#0F766E' },
          { label: 'الصافي', value: Math.abs(Math.round((cusBal - supBal) * 100) / 100), big: true }
        ]
      },
      { type: 'note', text: 'كل صف بيقفل بالمعادلة: إجمالي الفواتير ناقص المدفوع المسجل ناقص اتقفل بدون دفعة يساوي الباقي. «اتقفل بدون دفعة» هو اللي اتقفل في الشيت من غير ما يتسجل كدفعة، ومش مستحق على حد.' }
    ],
    filename: 'MezoBook-Accounts.pdf'
  };
}

/* ================= مستندات باقي الشاشات: الرئيسية · المبيعات · المشتريات · المستوردين · الأصناف · المرتجعات · المدفوعات =================
   كلها بتطلع من نفس محرك كشف الحساب (docPages): ورقة A4، هيدر المحل، أرقام من التطبيق لحظة الطباعة، وشير شيت. */
function docPartyOf(type, id) {
  const list = type === 'sale' ? S.db.customers : S.db.suppliers;
  return (list || []).find((x) => x.id === id) || null;
}
function docPartyName(type, id) {
  const p = docPartyOf(type, id);
  return p ? p.name : String(id || '');
}
function docPartyBalance(type, id) {
  const p = docPartyOf(type, id);
  if (!p) return 0;
  return type === 'sale' ? custSummary(p).balance : summary(p).balance;
}
function payId(p) { return String((p && (p.id || p.savedAt)) || ''); }
function r2(v) { return Math.round((v || 0) * 100) / 100; }
function inPeriod(date, from, to) {
  const d = String(date || '').slice(0, 10);
  if (!d) return !from && !to;
  if (from && d < from) return false;
  if (to && d > to) return false;
  return true;
}
function periodLabel(from, to, allText) {
  if (!from && !to) return allText;
  return 'من ' + (from ? dateAr(from) : 'أول حركة') + ' إلى ' + (to ? dateAr(to) : 'النهارده');
}
function allReturnsList() {
  const out = [];
  for (const s of S.db.suppliers) for (const r of addedReturnsFor('purchase', s.id)) out.push(Object.assign({}, r, { side: 'supplier', partyName: s.name }));
  for (const c of S.db.customers) for (const r of addedReturnsFor('sale', c.id)) out.push(Object.assign({}, r, { side: 'customer', partyName: c.name }));
  return out.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || (b.n || 0) - (a.n || 0));
}
function allPaymentsList() {
  return (S.payments || []).map((p) => Object.assign({}, p, { partyName: docPartyName(p.type, p.party) }))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}
// الباقي بعد الدفعة = الباقي الحالي + الدفعات اللي بعدها + المرتجعات اللي بعدها
function docPayAfter(type, id, pid) {
  const pays = paymentsFor(type, id);
  const i = pays.findIndex((p) => payId(p) === String(pid));
  const bal = docPartyBalance(type, id);
  if (i < 0) return { amount: 0, after: bal, before: bal };
  const amount = r2(pays[i].amount || 0);
  const date = String(pays[i].date || '').slice(0, 10);
  const laterPays = pays.slice(i + 1).reduce((a, p) => a + (p.amount || 0), 0);
  const laterRets = addedReturnsFor(type, id)
    .filter((r) => r.method !== 'swap' && String(r.date || '').slice(0, 10) > date)
    .reduce((a, r) => a + (r.total || 0), 0);
  const after = r2(bal + laterPays + laterRets);
  return { amount: amount, after: after, before: r2(after + amount) };
}

// ---------- مرتجع واحد: ورقة تتسلّم للمستورد أو للعميل ----------
function findReturnDoc(arg) {
  const raw = String(arg || '');
  if (raw.indexOf('|') > 0) {
    const bits = raw.split('|');
    const s = S.db.suppliers.find((x) => x.id === bits[0]);
    if (!s) return null;
    const g = (archiveReturns(s).groups || []).find((x) => String(x.n) === String(bits[1]));
    if (!g) return null;
    return {
      type: 'purchase', party: s.id, partyName: s.name, n: g.n, date: g.date, total: g.total,
      method: 'cash', swapTotal: 0, lines: g.lines || [], swapLines: [], note: g.note || '', archived: true
    };
  }
  for (const s of S.db.suppliers) {
    const r = addedReturnsFor('purchase', s.id).find((x) => String(retId(x)) === raw);
    if (r) return Object.assign({}, r, { type: 'purchase', party: s.id, partyName: s.name });
  }
  for (const c of S.db.customers) {
    const r = addedReturnsFor('sale', c.id).find((x) => String(retId(x)) === raw);
    if (r) return Object.assign({}, r, { type: 'sale', party: c.id, partyName: c.name });
  }
  return null;
}
function returnDocSpec(arg) {
  const r = findReturnDoc(arg);
  if (!r) return null;
  const sale = r.type === 'sale';
  const swap = r.method === 'swap';
  const bal = docPartyBalance(r.type, r.party);
  const cols = [
    { label: 'الصنف', w: 2.5 },
    { label: 'الكمية', w: 0.8, align: 'center' },
    { label: 'السعر', w: 1.0 },
    { label: 'الإجمالي', w: 1.1, bold: true }
  ];
  const lineRows = (ls) => (ls || []).map((l) => [l.item, pdfMoney(l.qty), pdfMoney(l.price), { t: pdfMoney(l.total), bold: true }]);
  const blocks = [{
    type: 'summary',
    label: swap ? 'قيمة المرتجع' : 'إجمالي المرتجع',
    value: r.total || 0,
    color: '#B91C1C',
    line: swap
      ? 'استبدال بقطع' + (r.swapTotal ? ' · البديل ' + pdfMoney(r.swapTotal) + ' ج.م' : '') + (retDiffNum(r) ? ' · ' + retDiffLabel(r) : '') + ' · مفيش خصم من الباقي'
      : 'اتخصم من الحساب · الباقي على الحساب: ' + pdfMoney(Math.abs(bal)) + ' ج.م',
    badge: ''
  }, { type: 'table', columns: cols, rows: lineRows(r.lines), empty: 'مفيش أصناف مسجلة على المرتجع' }];
  if (swap && r.swapLines && r.swapLines.length) {
    blocks.push({ type: 'section', title: 'القطع البديلة اللي خدها' });
    blocks.push({ type: 'table', columns: cols, rows: lineRows(r.swapLines), empty: '' });
  }
  blocks.push({ type: 'note', text: (r.archived ? 'المرتجع ده محفوظ من أرشيف الشيت قبل ' + dateAr(RET_RESET_DATE) + '. ' : '') + (r.note ? 'ملاحظة: ' + r.note + ' · ' : '') + 'المرتجع مسجل على حساب ' + r.partyName + '، وكشف الحساب فيه كل الحركات.' });
  return {
    title: sale ? 'مرتجع من عميل' : 'مرتجع لمستورد',
    subtitle: r.archived ? 'أرشيف' : (swap ? 'استبدال بقطع' : 'فلوس رجعت'),
    partyLabel: sale ? 'العميل' : 'المستورد',
    partyName: r.partyName,
    dateLine: 'التاريخ: ' + (r.date ? dateAr(r.date) : '—'),
    phone: shopPhone(),
    blocks: blocks,
    filename: 'MezoBook-Return-' + String(arg).replace(/[^\w-]/g, '') + '.pdf'
  };
}

// ---------- قايمة المرتجعات في فترة ----------
function returnsListDocSpec(from, to) {
  const all = allReturnsList().filter((r) => inPeriod(r.date, from, to));
  const rows = [];
  for (const r of all) {
    const ls = (r.lines || []);
    if (!ls.length) rows.push([r.date ? dateAr(r.date) : '—', r.partyName, '—', '—', '—', pdfMoney(r.total)]);
    for (const l of ls) rows.push([r.date ? dateAr(r.date) : '—', r.partyName, l.item, pdfMoney(l.qty), pdfMoney(l.price), pdfMoney(l.total)]);
  }
  const total = r2(all.reduce((a, r) => a + (r.total || 0), 0));
  const cash = r2(all.filter((r) => r.method !== 'swap').reduce((a, r) => a + (r.total || 0), 0));
  const swaps = all.filter((r) => r.method === 'swap').length;
  return {
    title: 'المرتجعات',
    subtitle: periodLabel(from, to, 'كل المرتجعات المسجلة'),
    dateLine: 'تاريخ الطباعة: ' + dateAr(todayISO()),
    phone: shopPhone(),
    blocks: [
      {
        type: 'table',
        columns: [
          { label: 'التاريخ', w: 1.3 },
          { label: 'المستورد / العميل', w: 1.7 },
          { label: 'الصنف', w: 2.1 },
          { label: 'الكمية', w: 0.75, align: 'center' },
          { label: 'السعر', w: 0.95 },
          { label: 'الإجمالي', w: 1.05, bold: true }
        ],
        rows: rows,
        empty: 'مفيش مرتجعات في الفترة دي'
      },
      {
        type: 'totals',
        items: [
          { label: 'فلوس رجعت (خصم من الحسابات)', value: cash, color: '#0F766E' },
          { label: 'إجمالي المرتجعات', value: total, color: '#B91C1C', big: true }
        ]
      },
      { type: 'note', text: 'عدد المرتجعات ' + all.length + ' · منها ' + swaps + ' استبدال بقطع (مش بيخصم من الباقي). كل مرتجع ليه ورقة لوحده من صفحة المرتجعات.' }
    ],
    filename: 'MezoBook-Returns.pdf'
  };
}

// ---------- سند دفعة واحدة ----------
function paymentDocSpec(pid) {
  const p = (S.payments || []).find((x) => payId(x) === String(pid));
  if (!p) return null;
  const sale = p.type === 'sale';
  const name = docPartyName(p.type, p.party);
  const b = docPayAfter(p.type, p.party, payId(p));
  const settled = Math.abs(b.after) < 0.005;
  const side = (v) => (Math.abs(v) < 0.005 ? 'الحساب مسدد' : (v > 0 ? (sale ? 'فاضل على العميل' : 'فاضل علينا') : (sale ? 'علينا للعميل' : 'لينا عنده')));
  return {
    title: sale ? 'سند استلام' : 'سند دفع',
    subtitle: sale ? 'دفعة من عميل' : 'دفعة لمستورد',
    partyLabel: sale ? 'استلمنا من' : 'دفعنا لـ',
    partyName: name,
    dateLine: 'التاريخ: ' + (p.date ? dateAr(p.date) : '—'),
    phone: shopPhone(),
    blocks: [
      {
        type: 'summary',
        label: sale ? 'المبلغ المستلم' : 'المبلغ المدفوع',
        value: b.amount,
        color: '#0F766E',
        line: 'طريقة الدفع: ' + (p.method || '—') + ' · ' + side(b.after) + ' ' + pdfMoney(Math.abs(b.after)) + ' ج.م',
        badge: settled ? 'الحساب مسدد' : ''
      },
      {
        type: 'table',
        columns: [{ label: 'البيان', w: 2.2 }, { label: 'المبلغ', w: 1.2 }],
        rows: [
          ['الباقي قبل الدفعة', { t: pdfMoney(Math.abs(b.before)) + ' ج.م' }],
          [sale ? 'المبلغ المستلم' : 'المبلغ المدفوع', { t: pdfMoney(b.amount) + ' ج.م', color: '#0F766E', bold: true }],
          [{ t: 'الباقي بعد الدفعة', bold: true }, { t: pdfMoney(Math.abs(b.after)) + ' ج.م', bold: true, color: b.after > 0 ? '#B91C1C' : '#0F766E' }]
        ],
        empty: ''
      },
      { type: 'note', text: (p.note ? 'ملاحظة: ' + p.note + ' · ' : '') + 'الدفعة مسجلة على حساب ' + name + ' في التطبيق. أي حركة بعد الدفعة دي بتظهر في كشف الحساب.' }
    ],
    filename: 'MezoBook-Receipt-' + String(pid).replace(/[^\w-]/g, '') + '.pdf'
  };
}

// ---------- قايمة الدفعات في فترة ----------
function paymentsListDocSpec(from, to) {
  const all = allPaymentsList().filter((p) => inPeriod(p.date, from, to));
  const inSum = r2(all.filter((p) => p.type === 'sale').reduce((a, p) => a + (p.amount || 0), 0));
  const outSum = r2(all.filter((p) => p.type === 'purchase').reduce((a, p) => a + (p.amount || 0), 0));
  return {
    title: 'المدفوعات',
    subtitle: periodLabel(from, to, 'كل الدفعات المسجلة'),
    dateLine: 'تاريخ الطباعة: ' + dateAr(todayISO()),
    phone: shopPhone(),
    blocks: [
      {
        type: 'table',
        columns: [
          { label: 'التاريخ', w: 1.3 },
          { label: 'النوع', w: 1.3 },
          { label: 'الاسم', w: 1.9 },
          { label: 'المبلغ', w: 1.1, bold: true },
          { label: 'طريقة الدفع', w: 1.3 }
        ],
        rows: all.map((p) => [
          p.date ? dateAr(p.date) : '—',
          p.type === 'sale' ? 'وارد من عميل' : 'صادر لمستورد',
          p.partyName,
          { t: pdfMoney(p.amount), color: p.type === 'sale' ? '#0F766E' : '#B91C1C', bold: true },
          p.method || '—'
        ]),
        empty: 'مفيش دفعات في الفترة دي'
      },
      {
        type: 'totals',
        items: [
          { label: 'الوارد من العملاء', value: inSum, color: '#0F766E' },
          { label: 'الصادر للمستوردين', value: outSum, color: '#B91C1C' },
          { label: 'الصافي', value: Math.abs(r2(inSum - outSum)), big: true }
        ]
      },
      { type: 'note', text: 'عدد الدفعات ' + all.length + ' · كل دفعة ليها سند لوحده من صفحة المدفوعات، وكل واحدة نزلت على حساب صاحبها في نفس اللحظة.' }
    ],
    filename: 'MezoBook-Payments.pdf'
  };
}

// ---------- الرئيسية: ملخص المحل ----------
function homeDocSpec() {
  const sups = S.db.suppliers.filter((s) => !s.review);
  const custs = S.db.customers;
  const oweUs = r2(custs.reduce((a, c) => a + custSummary(c).balance, 0));
  const weOwe = r2(sups.reduce((a, s) => a + summary(s).balance, 0));
  const net = r2(oweUs - weOwe);
  const latest = (rows) => rows.filter((x) => x.n != null).sort((a, b) => String(b.date || '0000').localeCompare(String(a.date || '0000')))[0] || null;
  const lastSale = latest(lastInvoiceRows(custs, 'sale'));
  const lastPur = latest(lastInvoiceRows(sups, 'purchase'));
  const lastRows = [];
  if (lastSale) lastRows.push(['آخر فاتورة بيع', lastSale.name + ' · فاتورة ' + lastSale.n, lastSale.date ? dateAr(lastSale.date) : '—', pdfMoney(lastSale.total), { t: pdfMoney(Math.abs(lastSale.bal)), color: lastSale.bal > 0 ? '#B91C1C' : '#0F766E', bold: true }]);
  if (lastPur) lastRows.push(['آخر فاتورة شراء', lastPur.name + ' · فاتورة ' + lastPur.n, lastPur.date ? dateAr(lastPur.date) : '—', pdfMoney(lastPur.total), { t: pdfMoney(Math.abs(lastPur.bal)), color: lastPur.bal > 0 ? '#B91C1C' : '#0F766E', bold: true }]);
  return {
    title: 'ملخص المحل',
    subtitle: custs.length + ' عميل · ' + sups.length + ' مستورد',
    dateLine: 'تاريخ الطباعة: ' + dateAr(todayISO()),
    phone: shopPhone(),
    blocks: [
      {
        type: 'summary',
        label: net >= 0 ? 'الصافي لينا' : 'الصافي علينا',
        value: Math.abs(net),
        color: net >= 0 ? '#0F766E' : '#B91C1C',
        line: 'لينا عند العملاء ' + pdfMoney(oweUs) + ' ج.م · علينا للمستوردين ' + pdfMoney(weOwe) + ' ج.م',
        badge: ''
      },
      {
        type: 'table',
        columns: [{ label: 'الحساب', w: 2.2 }, { label: 'المبلغ', w: 1.2 }],
        rows: [
          ['لينا عند العملاء', { t: pdfMoney(oweUs) + ' ج.م', color: '#0F766E' }],
          ['علينا للمستوردين', { t: pdfMoney(weOwe) + ' ج.م', color: weOwe > 0 ? '#B91C1C' : '#0F766E' }],
          [{ t: 'الصافي', bold: true }, { t: pdfMoney(Math.abs(net)) + ' ج.م', bold: true }]
        ],
        empty: ''
      },
      { type: 'section', title: 'آخر الحركات' },
      {
        type: 'table',
        columns: [
          { label: 'البيان', w: 1.4 },
          { label: 'الحساب', w: 2.2 },
          { label: 'التاريخ', w: 1.1 },
          { label: 'الإجمالي', w: 1.0 },
          { label: 'الباقي', w: 1.0, bold: true }
        ],
        rows: lastRows,
        empty: 'مفيش فواتير لسه'
      },
      { type: 'note', text: 'الأرقام دي من التطبيق لحظة الطباعة. التفاصيل الكاملة في كشف حساب كل عميل وكل مستورد، وكشف الحسابات فيه الصورة كلها.' }
    ],
    filename: 'MezoBook-Today.pdf'
  };
}

// ---------- المبيعات: حساب كل عميل ----------
function salesDocSpec() {
  const custs = S.db.customers;
  const sums = custs.map((c) => ({ c: c, cm: custSummary(c) }));
  const tot = sums.reduce((a, x) => ({ total: a.total + (x.cm.total || 0), paid: a.paid + (x.cm.paid || 0), bal: a.bal + (x.cm.balance || 0) }), { total: 0, paid: 0, bal: 0 });
  return {
    title: 'المبيعات',
    subtitle: custs.length + ' عميل · ' + sums.reduce((a, x) => a + (x.cm.count || 0), 0) + ' فاتورة',
    dateLine: 'تاريخ الطباعة: ' + dateAr(todayISO()),
    phone: shopPhone(),
    blocks: [
      {
        type: 'table',
        columns: [
          { label: 'العميل', w: 1.9 },
          { label: 'فواتير', w: 0.7, align: 'center' },
          { label: 'إجمالي المبيعات', w: 1.35 },
          { label: 'المحصّل', w: 1.2 },
          { label: 'الباقي', w: 1.1, bold: true }
        ],
        rows: sums.map((x) => [
          x.c.name,
          pdfMoney(x.cm.count),
          pdfMoney(x.cm.total),
          pdfMoney(x.cm.paid),
          { t: pdfMoney(Math.abs(x.cm.balance)), color: x.cm.balance > 0 ? '#B91C1C' : '#0F766E', bold: true }
        ]),
        empty: 'مفيش عملاء'
      },
      {
        type: 'totals',
        items: [
          { label: 'إجمالي المبيعات', value: r2(tot.total) },
          { label: 'المحصّل', value: r2(tot.paid), color: '#0F766E' },
          { label: 'الباقي عند العملاء', value: Math.abs(r2(tot.bal)), color: '#B91C1C', big: true }
        ]
      },
      { type: 'note', text: 'الباقي هنا هو اللي لسه على العملاء بعد الدفعات والمرتجعات. كشف حساب كل عميل فيه الفواتير والحركات بالتفصيل.' }
    ],
    filename: 'MezoBook-Sales.pdf'
  };
}

// ---------- المشتريات: كل فواتير الشراء ----------
function purchasesDocSpec() {
  const sms = S.db.suppliers.map((s) => ({ s: s, sm: summary(s) }));
  const rows = [];
  for (const s of S.db.suppliers) {
    s.invoices.forEach((i) => rows.push({ s: s, inv: i }));
    addedFor(s.id).forEach((a) => rows.push({ s: s, inv: a }));
  }
  rows.sort((a, b) => String(b.inv.date || '').localeCompare(String(a.inv.date || '')));
  const invTot = r2(sms.reduce((a, x) => a + (x.sm.invoicesTotal || 0), 0));
  const paidTot = r2(sms.reduce((a, x) => a + (x.sm.paid || 0), 0));
  const balTot = r2(sms.reduce((a, x) => a + (x.sm.balance || 0), 0));
  return {
    title: 'المشتريات',
    subtitle: rows.length + ' فاتورة · ' + S.db.suppliers.length + ' مستورد',
    dateLine: 'تاريخ الطباعة: ' + dateAr(todayISO()),
    phone: shopPhone(),
    blocks: [
      {
        type: 'table',
        columns: [
          { label: 'التاريخ', w: 1.3 },
          { label: 'المستورد', w: 1.7 },
          { label: 'الفاتورة', w: 1.2 },
          { label: 'أصناف', w: 0.7, align: 'center' },
          { label: 'الإجمالي', w: 1.1, bold: true }
        ],
        rows: rows.map((x) => [
          x.inv.date ? dateAr(x.inv.date) : '—',
          x.s.name,
          'فاتورة ' + x.inv.n,
          pdfMoney((x.inv.lines || []).length),
          pdfMoney(x.inv.total)
        ]),
        empty: 'مفيش فواتير شراء لسه'
      },
      {
        type: 'totals',
        items: [
          { label: 'إجمالي المشتريات', value: invTot },
          { label: 'المدفوع', value: paidTot, color: '#0F766E' },
          { label: 'الباقي للمستوردين', value: Math.abs(balTot), color: '#B91C1C', big: true }
        ]
      },
      { type: 'note', text: 'كل فاتورة شراء نزلت على حساب المستورد في نفس اللحظة. المرتجعات اللي رجعت فلوس مخصومة من الباقي، وكشف حساب كل مستورد فيه الحركات كلها.' }
    ],
    filename: 'MezoBook-Purchases.pdf'
  };
}

// ---------- المستوردين: قايمة بالأرصدة ----------
function suppliersDocSpec() {
  const sms = S.db.suppliers.map((s) => ({ s: s, sm: summary(s) }));
  const bal = r2(sms.reduce((a, x) => a + (x.sm.balance || 0), 0));
  const invTot = r2(sms.reduce((a, x) => a + (x.sm.invoicesTotal || 0), 0));
  const paidTot = r2(sms.reduce((a, x) => a + (x.sm.paid || 0), 0));
  return {
    title: 'المستوردين',
    subtitle: sms.length + ' مستورد',
    dateLine: 'تاريخ الطباعة: ' + dateAr(todayISO()),
    phone: shopPhone(),
    blocks: [
      {
        type: 'table',
        columns: [
          { label: 'المستورد', w: 1.7 },
          { label: 'فواتير', w: 0.65, align: 'center' },
          { label: 'المشتريات', w: 1.2 },
          { label: 'المدفوع', w: 1.15 },
          { label: 'المرتجعات', w: 1.0 },
          { label: 'الباقي', w: 1.05, bold: true }
        ],
        rows: sms.map((x) => [
          x.s.name,
          pdfMoney(x.sm.count),
          pdfMoney(x.sm.invoicesTotal),
          pdfMoney(x.sm.paid),
          pdfMoney(x.sm.returns),
          { t: pdfMoney(Math.abs(x.sm.balance)), color: x.sm.balance > 0 ? '#B91C1C' : '#0F766E', bold: true }
        ]),
        empty: 'مفيش مستوردين'
      },
      {
        type: 'totals',
        items: [
          { label: 'إجمالي المشتريات', value: invTot },
          { label: 'المدفوع', value: paidTot, color: '#0F766E' },
          { label: 'الباقي للمستوردين', value: Math.abs(bal), color: '#B91C1C', big: true }
        ]
      },
      { type: 'note', text: 'الباقي لكل مستورد بعد الفواتير والدفعات والمرتجعات. كشف حساب المستورد فيه كل سطر بتاريخه.' }
    ],
    filename: 'MezoBook-Suppliers.pdf'
  };
}

// ---------- الأصناف: قايمة الأسعار ----------
function itemsDocSpec() {
  const q = (S.q || '').trim().toLowerCase();
  const all = itemList();
  const filtered = q ? all.filter((i) => String(i.item || '').toLowerCase().indexOf(q) >= 0) : all;
  const CAP = 150;
  const list = filtered.slice(0, CAP);
  const more = filtered.length - list.length;
  const qty = r2(list.reduce((a, i) => a + (i.qty || 0), 0));
  const val = r2(list.reduce((a, i) => a + (i.total || 0), 0));
  return {
    title: 'الأصناف',
    subtitle: list.length + ' صنف' + (more > 0 ? ' من ' + filtered.length : '') + (q ? ' · بحث: ' + S.q.trim() : ''),
    dateLine: 'تاريخ الطباعة: ' + dateAr(todayISO()),
    phone: shopPhone(),
    blocks: [
      {
        type: 'table',
        columns: [
          { label: 'الصنف', w: 2.4 },
          { label: 'الكمية', w: 0.8, align: 'center' },
          { label: 'سعر الشراء', w: 1.1 },
          { label: 'الإجمالي', w: 1.1, bold: true },
          { label: 'التاريخ', w: 1.1 }
        ],
        rows: list.map((i) => [
          i.item,
          pdfMoney(i.qty),
          pdfMoney(i.price),
          pdfMoney(i.total),
          i.date ? dateAr(i.date) : '—'
        ]),
        empty: 'مفيش أصناف'
      },
      {
        type: 'totals',
        items: [
          { label: 'إجمالي قيمة الشراء', value: val, big: true }
        ]
      },
      { type: 'note', text: 'عدد الأسطر ' + list.length + ' · إجمالي الكميات ' + pdfMoney(qty) + (more > 0 ? ' · فاضل ' + more + ' سطر في التطبيق: استخدم البحث في شاشة الأصناف واطبع اللي محتاجه.' : '') + ' دي أسعار الشراء المسجلة على الأصناف، وأي تعديل بيظهر في الطبعة اللي بعدها.' }
    ],
    filename: 'MezoBook-Items.pdf'
  };
}

/* ================= مستندات تفصيلية: كشف حساب المستورد · بطاقة العميل · صنف واحد · تقارير بفترة =================
   نفس محرك docPages: ورقة A4، هيدر المحل، وأرقام من التطبيق لحظة الطباعة. */

function lastSupplierMovement(s) {
  const rows = ledgerRows(s);
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i] && rows[i].date) return rows[i];
  }
  return null;
}

// كشف المستورد القصير: نمشي على فواتير الشراء من الأحدث للأقدم ونحمّل الباقي الحالي
// على أحدث الفواتير، والمرتجع بيتحمّل على نفس السطور. كل سطر بيقفل:
// إجمالي − مدفوع − مرتجع = الباقي، ومجموع عمود الباقي = الباقي اللي فوق.
function shortSupplierStatement(s) {
  const sm = summary(s);
  const invs = [];
  for (const inv of (s.invoices || [])) invs.push({ date: inv.date, label: 'فاتورة ' + inv.n, total: inv.total || 0 });
  for (const a of addedFor(s.id)) invs.push({ date: a.date, label: 'فاتورة ' + a.n, total: a.total || 0 });
  let left = r2(Math.max(0, sm.balance));
  let retPool = r2(sm.cashReturns || 0);
  const out = [];
  for (let i = invs.length - 1; i >= 0 && left > 0.004; i--) {
    const total = r2(invs[i].total);
    if (total <= 0.004) continue;
    const bal = r2(Math.min(total, left));
    const room = r2(total - bal);
    const ret = r2(Math.min(room, retPool));
    retPool = r2(retPool - ret);
    out.unshift({ date: invs[i].date, label: invs[i].label, total: total, paid: r2(room - ret), ret: ret, remaining: bal, extra: false });
    left = r2(left - bal);
  }
  if (left > 0.004) out.unshift({ date: (s.opening && s.opening.date) || null, label: (s.opening && s.opening.amount ? BOOK_NOTE : 'رصيد سابق'), total: left, paid: 0, ret: 0, remaining: left, extra: true });
  const openInvoices = out.filter((e) => !e.extra).length;
  return { open: out, settled: invs.length - openInvoices, count: invs.length, retLeft: retPool };
}

function supplierStatementDocSpec(id) {
  const s = S.db.suppliers.find((x) => x.id === id);
  if (!s) return null;
  const sm = summary(s);
  const sh = shortSupplierStatement(s);
  const lm = lastSupplierMovement(s);
  const owe = sm.balance > 0.004;
  const credit = sm.balance < -0.004;
  const moveAmount = lm ? (lm.paid ? lm.paid : (lm.invoice ? lm.invoice : (lm.ret ? lm.ret : 0))) : 0;
  const lastLine = lm
    ? 'آخر حركة: ' + lm.label + (moveAmount ? ' · ' + pdfMoney(moveAmount) + ' ج.م' : '') + (lm.date ? ' · ' + dateAr(lm.date) : '')
    : 'مفيش حركات مسجلة لسه';
  const blocks = [{
    type: 'summary',
    label: credit ? 'رصيد لصالحنا عنده' : 'الباقي علينا للمستورد',
    value: Math.abs(sm.balance),
    color: owe ? '#B91C1C' : '#0F766E',
    line: lastLine,
    badge: owe ? '' : 'الحساب مسدد'
  }];
  if (sh.open.length) {
    blocks.push({
      type: 'table',
      columns: [
        { label: 'التاريخ', w: 1.4 },
        { label: 'البيان', w: 1.9 },
        { label: 'إجمالي الفاتورة', w: 1.2 },
        { label: 'مدفوع', w: 0.95 },
        { label: 'مرتجع', w: 0.85 },
        { label: 'الباقي', w: 1.0 }
      ],
      rows: sh.open.map((e) => [
        e.date ? dateAr(e.date) : '—',
        e.label,
        pdfMoney(e.total),
        e.paid ? pdfMoney(e.paid) : '—',
        e.ret ? pdfMoney(e.ret) : '—',
        { t: pdfMoney(e.remaining), color: '#B91C1C', bold: true }
      ]),
      empty: ''
    });
    blocks.push({ type: 'note', text: 'فيه ' + sh.settled + ' فاتورة مقفولة من إجمالي ' + sh.count + ' — كشف الحساب الكامل بكل الحركات موجود على التطبيق.' });
  } else {
    blocks.push({ type: 'note', text: 'كل الفواتير مقفولة (' + sh.count + ' فاتورة) — مفيش أي مبلغ مستحق للمستورد.' });
  }
  return {
    title: 'كشف حساب',
    subtitle: sm.count + ' فاتورة',
    partyLabel: 'المستورد',
    partyName: s.name,
    dateLine: 'تاريخ الطباعة: ' + dateAr(todayISO()),
    phone: shopPhone(),
    blocks: blocks,
    filename: 'MezoBook-Supplier-Statement-' + s.id + '.pdf'
  };
}

// بطاقة العميل: صفحة واحدة بأرقامه وآخر حركاته (الكشف الكامل ورقة تانية)
function customerCardDocSpec(id) {
  const c = S.db.customers.find((x) => x.id === id);
  if (!c) return null;
  const cm = custSummary(c);
  const sh = shortStatement(c);
  const lm = lastMovement(c);
  const owed = cm.balance > 0.004;
  const rows = customerStatementRows(c).filter((r) => r.date).slice(-6).reverse();
  const moveAmount = lm ? (lm.paid ? lm.paid : (lm.inv ? lm.inv : (lm.ret ? lm.ret : 0))) : 0;
  return {
    title: 'بطاقة حساب عميل',
    subtitle: cm.count + ' فاتورة',
    partyLabel: 'العميل',
    partyName: c.name,
    dateLine: 'تاريخ الطباعة: ' + dateAr(todayISO()),
    phone: shopPhone(),
    blocks: [
      {
        type: 'summary',
        label: owed ? 'الباقي على العميل' : (cm.balance < -0.004 ? 'رصيد لصالح العميل' : 'الحساب مسدد'),
        value: Math.abs(cm.balance),
        color: owed ? '#B91C1C' : '#0F766E',
        line: lm ? 'آخر حركة: ' + lm.label + (moveAmount ? ' · ' + pdfMoney(moveAmount) + ' ج.م' : '') + (lm.date ? ' · ' + dateAr(lm.date) : '') : 'مفيش حركات مسجلة لسه',
        badge: owed ? '' : 'الحساب مسدد'
      },
      {
        type: 'table',
        columns: [{ label: 'البيان', w: 2.0 }, { label: 'المبلغ', w: 1.2 }],
        rows: [
          ['عدد الفواتير', pdfMoney(cm.count)],
          ['فواتير عليها باقي', pdfMoney(sh.open.filter((e) => !e.extra).length)],
          ['مرتجعات مسجلة', { t: pdfMoney(cm.returns) + ' ج.م' }],
          [{ t: 'الباقي', bold: true }, { t: pdfMoney(Math.abs(cm.balance)) + ' ج.م', bold: true, color: owed ? '#B91C1C' : '#0F766E' }]
        ],
        empty: ''
      },
      { type: 'section', title: 'آخر الحركات' },
      {
        type: 'table',
        columns: [
          { label: 'التاريخ', w: 1.3 },
          { label: 'البيان', w: 2.2 },
          { label: 'مدفوع', w: 0.95 },
          { label: 'الباقي', w: 1.0 }
        ],
        rows: rows.map((r) => [
          r.date ? dateAr(r.date) : '—',
          r.label,
          r.paid ? pdfMoney(r.paid) : '—',
          { t: pdfMoney(r.bal), color: r.bal > 0 ? '#B91C1C' : '#0F766E', bold: true }
        ]),
        empty: 'مفيش حركات مسجلة'
      },
      { type: 'note', text: 'دي بطاقة سريعة. كشف الحساب الكامل — فاتورة ورا فاتورة بالمعادلة — موجود على صفحة العميل في التطبيق.' }
    ],
    filename: 'MezoBook-Customer-Card-' + c.id + '.pdf'
  };
}

// صنف واحد: أرقامه + الفواتير اللي ظهر فيها
/* سطور الفواتير اللي ظهر فيها الصنف — نفس الحساب للورقة وللتفاصيل على الشاشة */
function itemUses(name) {
  const norm = (v) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const head = norm(name).split(' ')[0];
  const collect = (test) => {
    const out = [];
    for (const r of allInvoices()) {
      for (const l of (r.inv.lines || [])) {
        if (test(l)) out.push({ date: r.inv.date, party: r.party.name, n: r.inv.n, kind: r.kind, qty: l.qty, price: l.price, total: l.total, partyId: r.party.id });
      }
    }
    return out;
  };
  let uses = collect((l) => norm(l.item) === norm(name));
  let approx = false;
  if (!uses.length && head.length >= 2) {
    uses = collect((l) => norm(l.item).split(' ')[0] === head);
    approx = uses.length > 0;
  }
  uses.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  return { uses, approx, head };
}

function itemDocSpec(key) {
  const k = String(key || '');
  const list = itemList();
  const it = list.find((x) => (x.fresh ? 'n' + x._n : 'b' + x._i) === k);
  if (!it) return null;
  const name = String(it.item || '').trim();
  const u = itemUses(name);
  const uses = u.uses;
  const approx = u.approx;
  const head = u.head;
  const CAP = 14;
  const shown = uses.slice(0, CAP);
  return {
    title: 'صنف',
    subtitle: (it.qty || 0) + ' قطعة · ' + pdfMoney(it.price) + ' ج.م للقطعة',
    partyLabel: 'الصنف',
    partyName: it.item,
    dateLine: 'تاريخ الطباعة: ' + dateAr(todayISO()),
    phone: shopPhone(),
    blocks: [
      {
        type: 'summary',
        label: 'قيمة الشراء',
        value: it.total || 0,
        color: '#0F766E',
        line: 'الكمية ' + pdfMoney(it.qty) + ' × ' + pdfMoney(it.price) + ' ج.م' + (it.date ? ' · تاريخ الشراء ' + dateAr(it.date) : ''),
        badge: ''
      },
      {
        type: 'table',
        columns: [
          { label: 'التاريخ', w: 1.4 },
          { label: 'الطرف', w: 1.7 },
          { label: 'الفاتورة', w: 1.2 },
          { label: 'الكمية', w: 0.7, align: 'center' },
          { label: 'السعر', w: 0.95 },
          { label: 'الإجمالي', w: 1.0, bold: true }
        ],
        rows: shown.map((u) => [
          u.date ? dateAr(u.date) : '—',
          u.party,
          'فاتورة ' + u.n,
          pdfMoney(u.qty),
          pdfMoney(u.price),
          pdfMoney(u.total)
        ]),
        empty: 'الصنف ده مش ظاهر في أي فاتورة مسجلة'
      },
      { type: 'note', text: (uses.length ? (approx ? 'مفيش مطابقة بالاسم الكامل، دي أسطر فواتير بنفس أول كلمة من اسم الصنف (' + head + '): ' + uses.length + ' سطر' + (uses.length > shown.length ? '، دي أحدث ' + shown.length + ' منهم' : '') + '. ' : 'الصنف ظهر في ' + uses.length + ' سطر فاتورة' + (uses.length > shown.length ? '، دي أحدث ' + shown.length + ' منهم' : '') + '. ') : '') + 'الأرقام من سطور الفواتير المسجلة على التطبيق.' }
    ],
    filename: 'MezoBook-Item-' + String(k).replace(/[^\w-]/g, '') + '.pdf'
  };
}

// فواتير البيع في فترة
function salesPeriodRows(from, to) {
  const rows = [];
  for (const c of S.db.customers) {
    for (const inv of (c.invoices || [])) rows.push({ party: c.name, inv: inv });
    for (const a of addedSalesFor(c.id)) rows.push({ party: c.name, inv: a });
  }
  return rows.filter((r) => inPeriod(r.inv.date, from, to))
    .sort((a, b) => String(b.inv.date || '').localeCompare(String(a.inv.date || '')));
}
function salesPeriodDocSpec(from, to) {
  const rows = salesPeriodRows(from, to);
  const paidOf = (inv) => (typeof inv.paid === 'number' ? inv.paid : (typeof inv.acc === 'number' && typeof inv.bal === 'number' ? r2(inv.acc - inv.bal) : null));
  const balOf = (inv) => (paidOf(inv) == null ? null : r2(Math.max(0, (inv.total || 0) - paidOf(inv))));
  const total = r2(rows.reduce((a, r) => a + (r.inv.total || 0), 0));
  const invPaid = r2(rows.reduce((a, r) => a + (paidOf(r.inv) || 0), 0));
  /* دفعات الحساب والتصفيات المسجلة في الفترة — عشان المحصّل هنا يطابق اللي في شاشة المبيعات */
  const accPaid = r2(S.db.customers.reduce((a, c) => {
    let sum = 0;
    for (const pay of paymentsFor('sale', c.id)) if (inPeriod(pay.date, from, to)) sum += (pay.amount || 0);
    if (c.settlement && inPeriod(c.settlement.date, from, to)) sum += (c.settlement.paid || 0);
    return a + sum;
  }, 0));
  const paid = r2(invPaid + accPaid);
  const missing = rows.filter((r) => paidOf(r.inv) == null).length;
  const nowBal = r2(S.db.customers.reduce((a, c) => a + Math.max(0, custSummary(c).balance || 0), 0));
  return {
    title: 'تقرير مبيعات',
    subtitle: periodLabel(from, to, 'كل الفترات'),
    dateLine: 'تاريخ الطباعة: ' + dateAr(todayISO()),
    phone: shopPhone(),
    blocks: [
      {
        type: 'table',
        columns: [
          { label: 'التاريخ', w: 1.3 },
          { label: 'العميل', w: 1.6 },
          { label: 'الفاتورة', w: 1.1 },
          { label: 'الإجمالي', w: 1.1 },
          { label: 'مدفوع', w: 1.0 },
          { label: 'الباقي على الفاتورة', w: 1.15, bold: true }
        ],
        rows: rows.map((r) => [
          r.inv.date ? dateAr(r.inv.date) : '—',
          r.party,
          'فاتورة ' + r.inv.n,
          pdfMoney(r.inv.total),
          paidOf(r.inv) == null ? '—' : pdfMoney(paidOf(r.inv)),
          { t: pdfMoney(Math.max(0, balOf(r.inv) || 0)), color: (balOf(r.inv) || 0) > 0 ? '#B91C1C' : '#0F766E', bold: true }
        ]),
        empty: 'مفيش فواتير بيع في الفترة دي'
      },
      {
        type: 'totals',
        items: [
          { label: 'عدد الفواتير', value: rows.length, unit: '' },
          { label: 'إجمالي المبيعات', value: total },
          { label: 'المحصّل في الفترة', value: paid, color: '#0F766E' },
          { label: 'الباقي على العملاء دلوقتي', value: nowBal, color: '#B91C1C', big: true }
        ]
      },
      { type: 'note', text: (missing ? missing + ' فاتورة من غير مدفوع مسجل في الشيت، ومدفوعها محسوب صفر. ' : '') + 'المحصّل = المدفوع المسجل على الفواتير + الدفعات والتصفيات المسجلة على الحساب في الفترة. الباقي على العملاء دلوقتي هو الرقم النهائي بعد كل الدفعات والخصومات — نفس الرقم اللي في الرئيسية وفي كشف حساب كل عميل، مش مجموع عمود الباقي.' }
    ],
    filename: 'MezoBook-Sales-Period.pdf'
  };
}

// فواتير الشراء + الدفعات في فترة
function purchasesPeriodRows(from, to) {
  const rows = [];
  for (const s of S.db.suppliers) {
    for (const inv of (s.invoices || [])) rows.push({ party: s.name, inv: inv });
    for (const a of addedFor(s.id)) rows.push({ party: s.name, inv: a });
  }
  return rows.filter((r) => inPeriod(r.inv.date, from, to))
    .sort((a, b) => String(b.inv.date || '').localeCompare(String(a.inv.date || '')));
}
function periodPayments(type, from, to) {
  const out = [];
  for (const p of (S.payments || [])) {
    if (p.type !== type || !inPeriod(p.date, from, to)) continue;
    out.push({ date: p.date, party: docPartyName(type, p.party), amount: p.amount || 0, method: p.method || 'من التطبيق' });
  }
  if (type === 'purchase') {
    for (const s of S.db.suppliers) {
      for (const row of (s.payments || [])) {
        if (!row.paid || !inPeriod(row.date, from, to)) continue;
        out.push({ date: row.date, party: s.name, amount: row.paid || 0, method: row.method || '' });
      }
    }
  }
  return out.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}
function purchasesPeriodDocSpec(from, to) {
  const rows = purchasesPeriodRows(from, to);
  const pays = periodPayments('purchase', from, to);
  const total = r2(rows.reduce((a, r) => a + (r.inv.total || 0), 0));
  const paid = r2(pays.reduce((a, p) => a + (p.amount || 0), 0));
  const CAP = 20;
  const shown = pays.slice(0, CAP);
  return {
    title: 'تقرير مشتريات',
    subtitle: periodLabel(from, to, 'كل الفترات'),
    dateLine: 'تاريخ الطباعة: ' + dateAr(todayISO()),
    phone: shopPhone(),
    blocks: [
      {
        type: 'table',
        columns: [
          { label: 'التاريخ', w: 1.3 },
          { label: 'المستورد', w: 1.7 },
          { label: 'الفاتورة', w: 1.2 },
          { label: 'أصناف', w: 0.7, align: 'center' },
          { label: 'الإجمالي', w: 1.1, bold: true }
        ],
        rows: rows.map((r) => [
          r.inv.date ? dateAr(r.inv.date) : '—',
          r.party,
          'فاتورة ' + r.inv.n,
          pdfMoney((r.inv.lines || []).length),
          pdfMoney(r.inv.total)
        ]),
        empty: 'مفيش فواتير شراء في الفترة دي'
      },
      { type: 'section', title: 'الدفعات في الفترة' },
      {
        type: 'table',
        columns: [
          { label: 'التاريخ', w: 1.3 },
          { label: 'المستورد', w: 2.0 },
          { label: 'المبلغ', w: 1.1, bold: true },
          { label: 'طريقة الدفع', w: 1.3 }
        ],
        rows: shown.map((p) => [
          p.date ? dateAr(p.date) : '—',
          p.party,
          pdfMoney(p.amount),
          p.method || '—'
        ]),
        empty: 'مفيش دفعات في الفترة دي'
      },
      {
        type: 'totals',
        items: [
          { label: 'عدد الفواتير', value: rows.length, unit: '' },
          { label: 'إجمالي المشتريات', value: total },
          { label: 'المدفوع في الفترة', value: paid, color: '#0F766E' },
          { label: 'الباقي علينا للمستوردين دلوقتي', value: r2(S.db.suppliers.reduce((a, x) => a + Math.max(0, summary(x).balance || 0), 0)), color: '#B91C1C', big: true }
        ]
      },
      { type: 'note', text: (pays.length > shown.length ? 'دي أحدث ' + shown.length + ' دفعة من ' + pays.length + '. ' : '') + 'المدفوع في الفترة هو الدفعات المسجلة في الفترة (الشيت + التطبيق)، لأن الشيت مابيسجلش مدفوع على كل فاتورة شراء لوحدها. الباقي علينا للمستوردين دلوقتي هو الرقم النهائي على حسابات المستوردين — نفس الرقم اللي في المستوردين.' }
    ],
    filename: 'MezoBook-Purchases-Period.pdf'
  };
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
  const v = (sel) => { const el = document.querySelector(sel); return el ? String(el.value || '') : ''; };
  const map = {
    sales: () => [salesPeriodDocSpec(v('[data-srep-from]'), v('[data-srep-to]')), 'MezoBook-Sales.xlsx'],
    purchases: () => [purchasesPeriodDocSpec(v('[data-pur-from]'), v('[data-pur-to]')), 'MezoBook-Purchases.xlsx'],
    suppliers: () => [suppliersDocSpec(), 'MezoBook-Suppliers.xlsx'],
    items: () => [itemsDocSpec(), 'MezoBook-Items.xlsx'],
    returns: () => [returnsListDocSpec(v('[data-ret-from]'), v('[data-ret-to]')), 'MezoBook-Returns.xlsx'],
    payments: () => [paymentsListDocSpec(v('[data-pay-from]'), v('[data-pay-to]')), 'MezoBook-Payments.xlsx'],
    accounts: () => [accountsDocSpec(), 'MezoBook-Accounts.xlsx'],
    invoices: () => [invoicesListDocSpec(), 'MezoBook-Invoices.xlsx']
  };
  const fn = map[kind];
  if (!fn) return;
  const label = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = 'بجهّز الملف…'; }
  try {
    const pair = fn();
    const spec = pair[0];
    if (!spec) { toast('مفيش بيانات للتصدير'); }
    else {
      const rows = xlsxRowsFromSpec(spec);
      if (rows.length < 4) { toast('مفيش بيانات للتصدير'); }
      else {
        const blob = xlsxFromRows(rows, (spec.title || 'Sheet').replace(/[\\\/\?\*\[\]:]/g, ' '));
        const how = await sharePdf(blob, pair[1]);
        if (how === 'retry') { saveBlob(blob, pair[1]); toast('الملف اتحفظ — تقدر تبعته على واتساب'); }
        else if (how === 'saved') toast('الملف اتحفظ — تقدر تبعته على واتساب');
      }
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
/* رقم تليفون المحل: بيتحفظ على الجهاز وبيتزامن مع البيانات */
function shopPhone() {
  let v = '';
  try { v = (JSON.parse(localStorage.getItem('jomla-shop-info-v1') || '{}') || {}).phone || ''; } catch (e) {}
  try {
    const evs = (window.JomlaSync && JomlaSync.events ? JomlaSync.events() : []).filter((e) => e && e.kind === 'shop.info');
    if (evs.length) v = (evs[evs.length - 1].data || {}).phone || '';
  } catch (e) {}
  return String(v || '').trim();
}

function saveShopPhone(v) {
  const phone = String(v || '').trim();
  try { localStorage.setItem('jomla-shop-info-v1', JSON.stringify({ phone: phone })); } catch (e) {}
  try { if (window.JomlaSync) JomlaSync.commit('shop.info', { phone: phone }); } catch (e) {}
  toast(phone ? 'اتحفظ رقم التليفون' : 'اتشال رقم التليفون');
}

function viewSettings() {
  return `<div class="card card-pad">
    <h3 style="margin:0 0 6px;font-size:16px">بيانات المحل على الفاتورة</h3>
    <p style="margin:0 0 16px;color:var(--muted);font-size:13px">الاسم والعنوان ثابتين. رقم التليفون اختياري — لو سيبته فاضي مش هيظهر على الفاتورة خالص.</p>
    <div class="field"><label>رقم التليفون</label><input id="shop-phone" inputmode="tel" dir="ltr" placeholder="اختياري" value="${esc(shopPhone())}"></div>
    <div style="margin-top:14px"><button class="btn btn-primary" id="save-shop-phone">حفظ</button></div>
    <div class="callout info" style="margin-top:16px">${icon('info')}<div>الفاتورة بتطلع بالاسم ده: <b>${esc(SHOP_INFO.name)}</b> · ${esc(SHOP_INFO.kind)} · ${esc(SHOP_INFO.addr)}</div></div>
  </div>
  <div class="card card-pad" style="margin-top:16px">
    <h3 style="margin:0 0 6px;font-size:16px">الدفتر القديم (أرشيف) — <span style="color:var(--muted)">مش الدفتر الحالي</span></h3>
    <p style="margin:0 0 6px;color:var(--muted);font-size:13px">دي كل الفواتير والدفعات والمرتجعات القديمة اللي قبل 9 ديسمبر 2026. أرقامها قديمة ومش هي أرقام الدفتر اللي بتشتغل عليه دلوقتي.</p>
    <p style="margin:0 0 14px;color:var(--muted);font-size:13px">للقراءة والطباعة بس — مفيش حاجة فيها بتتعدل. تدوّر فيها بالاسم أو رقم الفاتورة أو الصنف أو التاريخ.</p>
    <a class="btn" href="archive/" target="_blank" rel="noopener">${icon('doc')} افتح الأرشيف (قراءة وطباعة)</a>
  </div>
  ${(window.mezobook && window.mezobook.openLog) ? `<div class="card card-pad" style="margin-top:16px">
    <h3 style="margin:0 0 6px;font-size:16px">ملف السجل</h3>
    <p style="margin:0 0 12px;color:var(--muted);font-size:13px">لو حصلت مشكلة، الملف ده بيوضّح إيه اللي حصل. بيتحفظ في مجلد بيانات البرنامج، وآخر ٥ ملفات بحد أقصى ٢ ميجا للملف.</p>
    <button class="btn" id="open-log">افتح ملف السجل</button>
  </div>` : ''}
  ${(window.mezobook && window.mezobook.updateInfo) ? `<div class="card card-pad" style="margin-top:16px">
    <h3 style="margin:0 0 6px;font-size:16px">النسخة والتحديث</h3>
    <p style="margin:0;color:var(--muted);font-size:13px" id="upd-line">بيقرا حالة التحديث…</p>
  </div>` : ''}`;
}

function invoiceModel(kind, partyId, idx) {
  const f = findInvoice(kind, partyId, idx);
  if (!f) return null;
  const inv = f.inv;
  const lines = (inv.lines || []).map((l) => ({ name: l.item, qty: l.qty, price: l.price, total: l.total }));
  const total = typeof inv.total === 'number' ? inv.total : lines.reduce((a, l) => a + (+l.total || 0), 0);
  return {
    title: kind === 'purchase' ? 'فاتورة شراء' : 'فاتورة بيع',
    number: inv.n == null ? '' : String(inv.n),
    date: inv.date ? dateAr(inv.date) : '',
    partyLabel: kind === 'purchase' ? 'المستورد' : 'العميل',
    partyName: f.party.name || '',
    lines: lines,
    total: total,
    paid: typeof inv.paid === 'number' ? inv.paid : null,
    remain: typeof inv.bal === 'number' ? inv.bal : null,
    /* المتبقي على الحساب كله (بعد كل الدفعات والمرتجعات) — مش على الفاتورة لوحدها */
    accountRemain: (function () {
      try {
        const sm = kind === 'purchase' ? summary(f.party) : custSummary(f.party);
        return sm && typeof sm.balance === 'number' ? sm.balance : null;
      } catch (e) { return null; }
    })(),
    phone: shopPhone()
  };
}

let pendingPrintShare = null;

async function printInvoice(spec, btn) {
  const parts = String(spec || '').split('|');
  if (pendingPrintShare && pendingPrintShare.spec === spec) {
    const p = pendingPrintShare;
    pendingPrintShare = null;
    if (btn) { btn.disabled = true; btn.innerHTML = 'بجهّز الفاتورة…'; }
    let ok = false;
    try {
      const file = new File([p.blob], p.filename, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: p.filename });
        ok = true;
      }
    } catch (e) { if (e && e.name === 'AbortError') ok = true; }
    if (!ok) saveBlob(p.blob, p.filename);
    if (btn) { btn.disabled = false; btn.innerHTML = 'طباعة / PDF'; }
    return;
  }
  const model = invoiceModel(parts[0], parts[1], parts[2]);
  if (!model) { toast('الفاتورة مش موجودة'); return; }
  const label = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = 'بجهّز الفاتورة…'; }
  try {
    const blob = await invoicePdfBlob(model);
    const filename = 'MezoBook-Invoice-' + (model.number || 'x') + '.pdf';
    const how = await sharePdf(blob, filename);
    if (how === 'retry') {
      pendingPrintShare = { spec: spec, blob: blob, filename: filename };
      toast('الفاتورة جاهزة — دوس «مشاركة الفاتورة»');
      if (btn) { btn.disabled = false; btn.innerHTML = 'مشاركة الفاتورة'; return; }
    }
    if (how === 'saved') toast('الفاتورة اتحفظت — تقدر تبعتها على واتساب');
  } catch (e) {
    toast('مقدرتش أطلع الفاتورة');
  }
  if (btn) { btn.disabled = false; btn.innerHTML = label; }
}
/* ================= فاتورة بصورة — فاتورة شراء من صورة/نص ================= */
/* بتصوّر فاتورة المستورد الورقية، تقرا البنود، تطابق الأسماء مع أصنافه وبنود فواتيره السابقة،
   وبالحفظ بتتسجل فاتورة مشتريات واحدة على حساب المستورد اللي تختاره (زي أي فاتورة شراء بيده) */
const PHOTO_MAP_KEY = 'jomla-photo-map-v1';
const PHOTO_TAG = 'فاتورة بصورة';
const INVP = {
  stage: 'idle', img: '', text: '', rows: [], busy: false, msg: '', unread: [], pages: [], page: 0,
  no: '', party: '', date: localToday(), paid: '', paperNo: '', totalFound: null, done: null, pick: '', q: ''
};
const PHO_MAX_PAGES = 5;

/* ---- ذاكرة الربط: نفس الاسم ما يسألش عنه تاني ---- */
function phoMapAll() { try { return JSON.parse(localStorage.getItem(PHOTO_MAP_KEY) || '{}') || {}; } catch (e) { return {}; } }
function phoMapGet(name) { const k = phoNorm(name); return k ? (phoMapAll()[k] || '') : ''; }
function phoMapPut(name, v) {
  const k = phoNorm(name); if (!k) return;
  const m = phoMapAll();
  if (v) m[k] = v; else delete m[k];
  try { localStorage.setItem(PHOTO_MAP_KEY, JSON.stringify(m)); } catch (e) {}
}

function phoNorm(s) {
  return String(s == null ? '' : s)
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[^0-9a-z\u0621-\u064A]+/g, ' ')
    .trim().replace(/\s+/g, ' ');
}
function phoTokens(s) { return phoNorm(s).split(' ').filter(Boolean); }

/* ---- قراءة النص وتحويله لبنود ---- */
/* PHO-PARSER-START */
function phoDigits(s) {
  return String(s == null ? '' : s)
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0));
}
function phoCleanName(s) {
  let t = String(s || '');
  t = t.replace(/[|\[\]{}_~`]+/g, ' ');
  if (/[a-z]{2,}/i.test(t)) t = t.replace(/[\u0621-\u064A\u064B-\u0652]+/g, ' ');
  t = t.replace(/[·•*]+/g, ' ');
  t = t.replace(/\s{2,}/g, ' ').trim();
  t = t.replace(/^[-–—:.,;'"\/\\]+/, '').replace(/[-–—:.,;'"\/\\]+$/, '');
  return t.trim();
}
const PHO_CONF = { '0': '089', '1': '174', '2': '273', '3': '358', '4': '147', '5': '563', '6': '568', '7': '172', '8': '380', '9': '908' };
function phoVariant(str, subs) {
  if (!subs) return [str];
  const out = [str];
  for (let i = 0; i < str.length; i++) {
    const alts = PHO_CONF[str[i]];
    if (!alts) continue;
    for (let j = 0; j < alts.length; j++) {
      if (alts[j] === str[i]) continue;
      out.push(str.slice(0, i) + alts[j] + str.slice(i + 1));
    }
  }
  return out;
}
/* الكمية × السعر = الإجمالي، والأرقام على طرف السطر (أول السطر زي الفاتورة المطبوعة، أو آخره لو النص ملزوق) */
function phoTriple(nums) {
  const n = nums.length;
  const cands = [];
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) for (let c = 0; c < n; c++) {
    if (a === b || a === c || b === c) continue;
    const q = nums[a].v, p = nums[b].v, t = nums[c].v;
    if (!(q > 0 && p > 0 && t > 0)) continue;
    if (Math.abs(q * p - t) > 0.02) continue;
    if (q > 2000 || p > 500000) continue;
    const idx = [a, b, c].sort((x, y) => x - y);
    const edge = (idx[0] === 0 || idx[2] === n - 1) ? 1 : 0;
    const sc = edge * 100 - (idx[2] - idx[0]) * 3 + (q <= p ? 2 : 0) - (a + b + c) * 0.01;
    cands.push({ q, p, t, a, b, c, sc, exact: true });
  }
  cands.sort((x, y) => y.sc - x.sc);
  if (cands.length) return cands[0];
  const wins = [];
  if (n >= 3) { wins.push([0, 1, 2]); wins.push([n - 3, n - 2, n - 1]); }
  let best = null;
  wins.forEach((w) => {
    const vs = w.map((k) => phoVariant(nums[k].s, 1));
    [0, 1].forEach((order) => {
      for (let x = 0; x < vs[0].length; x++) for (let y = 0; y < vs[1].length; y++) for (let z = 0; z < vs[2].length; z++) {
        const v0 = parseFloat(vs[0][x]), v1 = parseFloat(vs[1][y]), v2 = parseFloat(vs[2][z]);
        const q = order ? v0 : v2, p = v1, t = order ? v2 : v0;
        if (!(q > 0 && p > 0 && t > 0)) continue;
        if (Math.abs(q * p - t) > 0.02) continue;
        if (q > 2000 || p > 500000) continue;
        const sc = 50 + (q <= p ? 2 : 0) - (x + y + z) * 0.5 - (order ? 0 : 1);
        if (!best || sc > best.sc) best = { q, p, t, a: w[order ? 0 : 2], b: w[1], c: w[order ? 2 : 0], sc, exact: false };
      }
    });
  });
  if (best) return best;
  const pairs = [];
  for (let i = 0; i + 1 < n; i++) pairs.push([i, i + 1]);
  pairs.sort((x, y) => (x[0] === 0 || x[1] === n - 1 ? 0 : 1) - (y[0] === 0 || y[1] === n - 1 ? 0 : 1));
  for (let i = 0; i < pairs.length; i++) {
    const A = nums[pairs[i][0]], B = nums[pairs[i][1]];
    const t = A.v, p = B.v;
    if (!(p > 0) || !(t > p)) continue;
    const q = t / p;
    if (q < 1 || q > 100 || p < 20 || Math.abs(q - Math.round(q)) > 0.001) continue;
    return { q: Math.round(q), p, t, a: -1, b: pairs[i][1], c: pairs[i][0], exact: false };
  }
  return best;
}
function phoParse(text) {
  const out = [], unread = [];
  const lines = phoDigits(text).split(/\r?\n/);
  lines.forEach((raw) => {
    const line = String(raw).replace(/\s{2,}/g, '  ').trim();
    if (!line || line.length < 5) return;
    const nums = [];
    const re = /\d+(?:[.,]\d{1,2})?/g;
    let m;
    while ((m = re.exec(line)) !== null) {
      const v = parseFloat(m[0].replace(',', '.'));
      if (!isNaN(v)) nums.push({ v, s: m[0], i: m.index });
    }
    if (nums.length < 3) return;
    const tr = phoTriple(nums);
    if (!tr) { if (/[a-z]{2,}/i.test(line)) unread.push(line); return; }
    const maxNum = nums.reduce((a, x) => Math.max(a, x.v), 0);
    if (maxNum >= 500 && tr.t < 100) { unread.push(line); return; }
    if (!(tr.q > 0) || !(tr.p > 0) || !(tr.t > 0)) return;
    if (tr.q > 2000 || tr.p > 500000 || tr.t > 5000000) return;
    const used = [tr.a, tr.b, tr.c].filter((k) => k >= 0).map((k) => nums[k]).sort((x, y) => y.i - x.i);
    let nameSrc = line;
    used.forEach((u) => { nameSrc = nameSrc.slice(0, u.i) + ' ' + nameSrc.slice(u.i + u.s.length); });
    let name = phoCleanName(nameSrc);
    const tail = name.match(/^(.*\S)\s+(\d{1,2})$/);
    if (tail && +tail[2] <= 60 && tail[1].length >= 4) name = tail[1].trim();
    const head = name.match(/^(\d{1,2})\s+(\S.*)$/);
    if (head && +head[1] <= 60 && head[2].length >= 4) name = head[2].trim();
    if (name.length < 3) { unread.push(line); return; }
    out.push({ raw: line, name, qty: tr.q, price: tr.p, total: tr.t, low: !tr.exact });
  });
  return { rows: out, unread };
}
function phoMeta(text) {
  const t = phoDigits(text || '');
  const out = { ref: '', date: '', total: null, sup: '' };
  const d = t.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (d) {
    let y = +d[3]; if (y < 100) y += 2000;
    const mo = +d[2], da = +d[1];
    if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) out.date = y + '-' + String(mo).padStart(2, '0') + '-' + String(da).padStart(2, '0');
  }
  const r = t.match(/(?:invoice|فاتورة|فاتوره)\D{0,24}(\d{3,8})/i);
  if (r) out.ref = r[1];
  const tot = t.match(/(?:صافي|اجمالي|إجمالي|total)\D{0,24}([\d.,]{3,12})/i);
  if (tot) { const v = parseFloat(tot[1].replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')); if (v > 0) out.total = v; }
  /* اسم المستورد: لو اسمه مكتوب في الفاتورة نختاره لوحده */
  const nt = phoNorm(t);
  const sup = (S.db.suppliers || []).find((s) => phoNorm(s.name).length >= 4 && nt.indexOf(phoNorm(s.name)) >= 0);
  if (sup) out.sup = sup.id;
  return out;
}
/* PHO-PARSER-END */

/* ---- المطابقة: الأصناف اللي عنده + بنود فواتير الشراء السابقة ---- */
let phoPoolCache = null, phoPoolCacheKey = '';
function phoPoolKey() {
  return [(S.added || []).length, (S.newItems || []).length, Object.keys(S.itemEdits || {}).length, (S.db && S.db.items ? S.db.items.length : 0)].join('|');
}
function phoPool() {
  const ck = phoPoolKey();
  if (phoPoolCache && phoPoolCacheKey === ck) return phoPoolCache;
  const map = new Map();
  const add = (name, price, qty, date, sup) => {
    const k = phoNorm(name);
    if (!k || k.length < 2) return;
    const cur = map.get(k);
    if (!cur) { map.set(k, { name: String(name).trim(), price: price || null, qty: qty == null ? null : qty, date: date || '', sup: sup || '' }); return; }
    if (price && !cur.price) cur.price = price;
    if (qty != null && cur.qty == null) cur.qty = qty;
    if (String(date || '') > String(cur.date || '')) { cur.date = date || ''; if (price) cur.price = price; if (sup) cur.sup = sup; }
  };
  try {
    itemList().forEach((it) => add(it.item, it.price, it.qty, it.date, ''));
  } catch (e) {}
  const fromInv = (inv, supName) => ((inv && inv.lines) || []).forEach((l) => add(l.item, l.price, null, inv.date, supName));
  (S.db.suppliers || []).forEach((s) => (s.invoices || []).forEach((inv) => fromInv(inv, s.name)));
  (S.added || []).forEach((r) => {
    const s = (S.db.suppliers || []).find((x) => x.id === r.supplier);
    fromInv(r, s ? s.name : '');
  });
  phoPoolCache = Array.from(map.values());
  phoPoolCacheKey = ck;
  return phoPoolCache;
}
function phoBigrams(s) { const o = {}; for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); o[k] = (o[k] || 0) + 1; } return o; }
function phoSim(a, b) {
  const x = phoNorm(a), y = phoNorm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.length >= 4 && y.length >= 4 && (x.indexOf(y) >= 0 || y.indexOf(x) >= 0)) return 0.9;
  const A = phoBigrams(x), B = phoBigrams(y);
  let inter = 0, tot = 0;
  Object.keys(A).forEach((k) => { tot += A[k]; if (B[k]) inter += Math.min(A[k], B[k]); });
  Object.keys(B).forEach((k) => { tot += B[k]; });
  return tot ? (2 * inter) / tot : 0;
}
function phoScore(name, it) {
  const itn = phoNorm(it.name);
  let sc = phoSim(name, itn) * 58;
  const nm = phoNorm(name);
  if (itn.length >= 4 && nm.indexOf(itn) >= 0) sc += 18;
  const tk = phoTokens(name);
  let hit = 0;
  tk.forEach((w) => { if (w.length >= 2 && itn.indexOf(w) >= 0) hit++; });
  if (tk.length) sc += (hit / tk.length) * 34;
  return Math.round(sc);
}
function phoCandidates(name, n) {
  return phoPool()
    .map((it) => ({ it, sc: phoScore(name, it) }))
    .filter((c) => c.sc >= 26)
    .sort((a, b) => b.sc - a.sc)
    .slice(0, n || 6);
}
function phoAssignRow(r) {
  r.cands = phoCandidates(r.name, 6);
  const m = phoMapGet(r.name);
  if (m === '__new__') { r.mode = 'new'; r.itemName = ''; return; }
  if (m) {
    const hit = phoPool().find((x) => phoNorm(x.name) === phoNorm(m));
    if (hit) { r.mode = 'auto'; r.itemName = hit.name; return; }
  }
  const c = r.cands;
  if (c.length && c[0].sc >= 80 && (!c[1] || c[0].sc - c[1].sc >= 14)) { r.mode = 'auto'; r.itemName = c[0].it.name; return; }
  r.mode = 'pick'; r.itemName = '';
}

/* ---- الصورة → نص (قارئ صور بيشتغل جوه التطبيق) ---- */
function phoLoadLib() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
    s.onload = () => { window.Tesseract ? res(window.Tesseract) : rej(new Error('قارئ الصور مش راضي يشتغل')); };
    s.onerror = () => rej(new Error('مش قادر أحمّل قارئ الصور — اتأكد من النت وجرّب تاني'));
    document.head.appendChild(s);
    setTimeout(() => { if (!window.Tesseract) rej(new Error('قارئ الصور اتأخر — جرّب تاني')); }, 25000);
  });
}
/* بنجهّز الصورة قبل القراءة: تكبير لو صغيرة، رمادي، وأبيض وأسود — ده اللي بيفرق في قراءة الفاتورة */
function phoPrepImage(file) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onerror = () => rej(new Error('مش قادر أقرا الصورة'));
    fr.onload = () => {
      const im = new Image();
      im.onerror = () => rej(new Error('الصورة مش مقروءة — جرّب صورة تانية'));
      im.onload = () => {
        try {
          const w = im.width || 1;
          const sc = w < 1500 ? 2 : (w > 3000 ? 3000 / w : 1);
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(im.width * sc));
          c.height = Math.max(1, Math.round(im.height * sc));
          const x = c.getContext('2d');
          x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
          x.drawImage(im, 0, 0, c.width, c.height);
          const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
          const g = new Uint8Array(p.length / 4);
          const hist = new Uint32Array(256);
          for (let i = 0, j = 0; i < p.length; i += 4, j++) {
            const v = Math.round(p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114);
            g[j] = v; hist[v]++;
          }
          const total = g.length;
          let acc = 0, p10 = 0, p50 = 128, p92 = 255;
          for (let v = 0; v < 256; v++) {
            acc += hist[v];
            if (!p10 && acc >= total * 0.10) p10 = v;
            if (acc >= total * 0.50) { p50 = v; break; }
          }
          acc = 0;
          for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= total * 0.08) { p92 = v; break; } }
          let t1 = Math.min(p50, p10 + (p50 - p10) * 0.45);
          let t2 = Math.max(t1 + 18, p50 + (p92 - p50) * 0.35);
          /* ورقة بيضاء نضيفة (زي صفحة PDF أو سكانر): مفيش ظل ولا تدرّج، فالحدود فوق بتخلي كل حاجة سودة —
             بنرجع لخد ثابت 160/220 بيسيب النص أسود والخلفية بيضا */
          if (p50 - p10 < 12 || t1 > 235) { t1 = 160; t2 = 220; }
          for (let i = 0, j = 0; i < p.length; i += 4, j++) {
            const v = g[j];
            let o;
            if (v <= t1) o = 0;
            else if (v >= t2) o = 255;
            else o = Math.round((v - t1) * 255 / (t2 - t1));
            p[i] = p[i + 1] = p[i + 2] = o; p[i + 3] = 255;
          }
          x.putImageData(d, 0, 0);
          res({ url: c.toDataURL('image/png'), thumb: c.toDataURL('image/jpeg', 0.6) });
        } catch (e) { rej(e); }
      };
      im.src = String(fr.result);
    };
    fr.readAsDataURL(file);
  });
}
/* ---- PDF: بنحوّل الصفحات لصور الأول، وبعدها نفس مسار القراءة ---- */
function phoIsPdf(file) {
  return /pdf/i.test((file && file.type) || '') || /\.pdf$/i.test((file && file.name) || '');
}
function phoLoadPdf() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'assets/vendor/pdf/pdf.min.js?v=209';
    s.onload = () => {
      if (!window.pdfjsLib) return rej(new Error('قارئ الـ PDF مش راضي يشتغل'));
      try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'assets/vendor/pdf/pdf.worker.min.js?v=209'; } catch (e) {}
      res(window.pdfjsLib);
    };
    s.onerror = () => rej(new Error('قارئ الـ PDF مش موجود في النسخة دي — نزّل آخر نسخة من البرنامج'));
    document.head.appendChild(s);
  });
}
async function phoPdfPages(file, onProg) {
  const lib = await phoLoadPdf();
  let doc;
  try {
    const buf = new Uint8Array(await file.arrayBuffer());
    doc = await lib.getDocument({ data: buf, isEvalSupported: false }).promise;
  } catch (e) {
    throw new Error('ملف الـ PDF مش مقروء — لو عليه كلمة سر شيلها وجرّب تاني');
  }
  const total = doc.numPages || 0;
  if (!total) throw new Error('الـ PDF مفيهوش صفحات');
  const n = Math.min(total, PHO_MAX_PAGES);
  const out = [];
  for (let i = 1; i <= n; i++) {
    if (onProg) onProg(i, n);
    const page = await doc.getPage(i);
    const v0 = page.getViewport({ scale: 1 });
    const scale = Math.min(3, Math.max(1, 1700 / (v0.width || 1)));
    const vp = page.getViewport({ scale });
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(vp.width));
    c.height = Math.max(1, Math.round(vp.height));
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: x, viewport: vp }).promise;
    out.push({ url: c.toDataURL('image/png'), thumb: c.toDataURL('image/jpeg', 0.6) });
  }
  return { pages: out, total };
}
function phoDataUrlFile(url) {
  const parts = String(url).split(',');
  const mime = (parts[0].match(/data:([^;]+)/) || [])[1] || 'image/png';
  const bin = atob(parts[1] || '');
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new File([arr], 'page.png', { type: mime });
}
async function phoReadFile(file) {
  const isPdf = phoIsPdf(file);
  INVP.stage = 'reading'; INVP.busy = true; INVP.pages = []; INVP.page = 0;
  INVP.msg = isPdf ? 'بجهّز صفحات الـ PDF…' : 'بجهّز الصورة…'; phoPaint();
  try {
    let srcs = [], extra = '';
    if (isPdf) {
      const r = await phoPdfPages(file, (i, n) => { INVP.msg = 'بجهّز صفحة ' + i + ' من ' + n + '…'; phoPaint(); });
      srcs = r.pages;
      if (r.total > srcs.length) extra = 'الملف ' + r.total + ' صفحات — قريت أول ' + srcs.length + '.';
    } else {
      srcs = [await phoPrepImage(file)];
    }
    INVP.pages = srcs.map((s) => ({ thumb: s.thumb }));
    INVP.page = 0; INVP.img = srcs[0].thumb;
    const T = await phoLoadLib();
    const worker = await T.createWorker('eng', 1, {
      logger: (m) => {
        if (m && m.status === 'recognizing text') {
          const base = srcs.length > 1 ? 'صفحة ' + (INVP.page + 1) + ' من ' + srcs.length + ' — ' : '';
          INVP.msg = base + 'بقرا الفاتورة… ' + Math.round((m.progress || 0) * 100) + '%'; phoPaint();
        }
      }
    });
    const texts = [];
    try {
      await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
      for (let i = 0; i < srcs.length; i++) {
        INVP.page = i; INVP.img = srcs[i].thumb;
        if (srcs.length > 1) { INVP.msg = 'بقرا صفحة ' + (i + 1) + ' من ' + srcs.length + '…'; phoPaint(); }
        const prep = await phoPrepImage(phoDataUrlFile(srcs[i].url));
        const out = await worker.recognize(prep.url);
        texts.push((out && out.data && out.data.text) || '');
      }
    } finally { try { await worker.terminate(); } catch (e) {} }
    phoFromText(texts[0] || '', 'ocr', texts, extra);
  } catch (e) {
    INVP.stage = 'idle'; INVP.busy = false; INVP.msg = '';
    toast((e && e.message) || 'مش قادر أقرا الملف');
    phoPaint();
    return;
  }
  INVP.busy = false;
}

/* ---- نص → شاشة المراجعة ---- */
function phoFromText(txt, src, pageTexts, extraNote) {
  const texts = (pageTexts && pageTexts.length) ? pageTexts : [txt];
  const many = texts.length > 1;
  let meta = { ref: '', date: '', total: null, sup: '' };
  const rowsAll = [];
  const unreadAll = [];
  texts.forEach((t, pi) => {
    const m = phoMeta(t);
    if (!pi) meta = m;
    else {
      if (!meta.ref && m.ref) meta.ref = m.ref;
      if (!meta.date && m.date) meta.date = m.date;
      if (!meta.total && m.total) meta.total = m.total;
      if (!meta.sup && m.sup) meta.sup = m.sup;
    }
    const parsed = phoParse(t);
    (parsed.rows || []).forEach((r) => { r.pg = pi + 1; rowsAll.push(r); });
    (parsed.unread || []).forEach((u) => unreadAll.push(many ? 'ص' + (pi + 1) + ': ' + u : u));
  });
  const parsed = { rows: rowsAll };
  INVP.unread = unreadAll;
  if (!rowsAll.length) {
    INVP.stage = src === 'ocr' ? 'text' : 'paste';
    INVP.text = txt; INVP.busy = false;
    toast(extraNote ? extraNote + ' ومفيش بنود واضحة — تقدر تلصق نص الفاتورة وتعدّله' : 'مفيش بنود واضحة — تقدر تلصق نص الفاتورة وتعدّله');
    phoPaint();
    return;
  }
  INVP.rows = parsed.rows.map((r, n) => {
    const row = { id: 'p' + n + '_' + Math.random().toString(36).slice(2, 6), name: r.name, qty: r.qty, price: r.price, low: r.low, pg: r.pg || 1, mode: 'pick', itemName: '', cands: [] };
    phoAssignRow(row);
    return row;
  });
  /* السطور اللي مش اتقريت بقت صفوف في نفس الجدول: خانات فاضية يكتب فيها بنفسه */
  unreadAll.forEach((line, k) => {
    const pg = many ? (parseInt(String(line).replace(/^ص(\d+):.*$/, '$1'), 10) || 1) : 1;
    INVP.rows.push({ id: 'u' + k + '_' + Math.random().toString(36).slice(2, 6), name: '', qty: '', price: '', low: false, pg: pg, unread: true, raw: String(line).replace(/^ص\d+: /, ''), mode: 'new', itemName: '', cands: [] });
  });
  if (meta.ref) { INVP.no = meta.ref; INVP.paperNo = meta.ref; }
  if (meta.date) INVP.date = meta.date;
  if (meta.total) INVP.totalFound = meta.total;
  if (meta.sup && !INVP.party) INVP.party = meta.sup;
  if (!INVP.no && INVP.party) INVP.no = invoiceNoFor('purchase', INVP.party);
  if (src === 'paste') INVP.text = txt;
  if (extraNote) toast(extraNote);
  INVP.stage = 'review';
  INVP.busy = false;
  phoPaint();
}

/* ---- الشاشة ---- */
function viewPhoto() { return '<div id="pho-root">' + phoBody() + '</div>'; }
function phoPaint() { const r = $('#pho-root'); if (r) r.innerHTML = phoBody(); }
function phoTotals() {
  const rows = INVP.rows || [];
  const pieces = rows.reduce((a, r) => a + (+r.qty || 0), 0);
  const sum = rows.reduce((a, r) => a + (+r.qty || 0) * (+r.price || 0), 0);
  return { count: rows.length, pieces, sum: r2(sum), pending: rows.filter((r) => r.mode === 'pick' && (+r.qty || 0) > 0).length };
}
function phoBadge(r) {
  if (r.unread) {
    return `<div class="pho-match"><span class="pill warn">مش مقروء</span><span class="pho-note-in" dir="ltr">${esc(r.raw || '')}</span></div>`;
  }
  if (r.mode === 'auto' && r.itemName) {
    return `<div class="pho-match ok"><span class="pill ok">✓</span><button class="pho-link" data-pho-choose="${r.id}" dir="auto">${esc(r.itemName)}</button></div>`;
  }
  if (r.mode === 'new') {
    return `<div class="pho-match new"><span class="pill info">+ صنف جديد</span><span class="pho-note-in">هيتسجل باسمه زي ما هو في الورقة</span></div>`;
  }
  return `<div class="pho-match pick"><span class="pill warn">؟</span><button class="btn btn-sm" data-pho-choose="${r.id}">اختار الصنف</button></div>`;
}
function phoRowHtml(r, n) {
  const badge = phoBadge(r);
  const pgN = (INVP.pages || []).length;
  const pgTag = pgN > 1 ? `<span class="pho-pg">ص${r.pg || 1}</span>` : '';
  return `<div class="pho-row" data-pho-row="${r.id}">
    <div class="pho-row-top">
      <span class="pho-idx">${n + 1}</span>${pgTag}
      <input class="pho-in pho-name" data-pho-f="name" data-row="${r.id}" value="${esc(r.name)}" dir="auto" placeholder="${r.unread ? 'اكتب اسم الصنف' : ''}">
      <button class="btn btn-sm pho-del" data-pho-del="${r.id}">حذف</button>
    </div>
    ${badge}
    <div class="pho-row-nums">
      <label><span>الكمية</span><input class="pho-in" type="number" inputmode="decimal" min="0" data-pho-f="qty" data-row="${r.id}" value="${r.qty}"></label>
      <label><span>السعر</span><input class="pho-in" type="number" inputmode="decimal" min="0" data-pho-f="price" data-row="${r.id}" value="${r.price}"></label>
      <div class="pho-tot"><span>الإجمالي</span><b class="pho-line-total">${nf((+r.qty || 0) * (+r.price || 0))}</b></div>
    </div>
  </div>`;
}
function phoPartyOptions() {
  const list = (S.db.suppliers || []).filter((s) => !s.review);
  return list.map((s) => `<option value="${esc(s.id)}"${INVP.party === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
}
function phoBody() {
  if (INVP.stage === 'reading') {
    return `<div class="card card-pad pho-center">
      <div class="pho-spin"></div>
      <div class="t-main" style="margin-top:12px">${esc(INVP.msg || 'بقرا الفاتورة…')}</div>
      <div class="t-sub" style="margin-top:6px">الصورة بتتقري على الجهاز — مفيش حاجة بتطلع بره</div>
    </div>`;
  }
  if (INVP.stage === 'paste' || INVP.stage === 'text') {
    return `<div class="card card-pad">
      <div class="pho-sec"><h2>الصق نص الفاتورة</h2><span class="count">البنود سطر سطر</span></div>
      <textarea id="pho-text" class="pho-text" rows="10" placeholder="RL-C3 - 61 - A5 2020 LCD JT   6   355   2130">${esc(INVP.text || '')}</textarea>
      <div class="toolbar" style="margin-top:10px">
        <button class="btn btn-primary" data-pho-readtext="1">اقرا البنود</button>
        <button class="btn" data-pho-reset="1">رجوع</button>
      </div>
      <div class="pho-note">لو الصورة مش واضحة: الصق سطور الفاتورة زي ما هي — اسم الصنف والكمية والسعر — والبرنامج هيطلّع الجدول.</div>
    </div>`;
  }
  if (INVP.stage === 'done' && INVP.done) {
    const d = INVP.done;
    return `<div class="card card-pad pho-center">
      <div class="pho-ok">✓</div>
      <h2 style="margin:6px 0">اتسجلت فاتورة مشتريات</h2>
      <div class="t-sub">${esc(d.sup)} · فاتورة ${esc(d.no)} · ${nf(d.count)} بند · ${nf(d.pieces)} قطعة · ${nf(d.sum)} ج.م</div>
      <div class="t-sub" style="margin-top:6px">نزلت على حساب ${esc(d.sup)} — الباقي عليه زاد ${nf(d.sum - (d.paid || 0))} ج.م</div>
      <div class="toolbar" style="justify-content:center;margin-top:16px">
        <button class="btn btn-primary" data-pho-reset="1">فاتورة تانية</button>
        <button class="btn" data-pho-goto-inv="1">شوف الفاتورة</button>
      </div>
    </div>`;
  }
  if (INVP.stage !== 'review') {
    return `<div class="card card-pad pho-center">
      <div class="pho-ico"><svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#0E6F5C" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2h9l4 4v16H6z"/><path d="M15 2v4h4"/><path d="M9 11h7M9 15h7M9 7h3"/></svg></div>
      <h2 style="margin:8px 0 4px">صوّر فاتورة الشراء</h2>
      <div class="t-sub">البرنامج بيقرا البنود ويطلّعلك جدول — تراجعه وتعدّل أي سطر قبل الحفظ</div>
      <div class="toolbar" style="justify-content:center;margin-top:16px">
        <button class="btn btn-primary pho-big" data-pho-cam="1">صوّر الفاتورة</button>
        <button class="btn" data-pho-lib="1">صورة من المعرض</button>
        <button class="btn" data-pho-pdf="1">ملف PDF</button>
      </div>
      <div style="margin-top:10px"><button class="btn btn-sm" data-pho-paste="1">الصق نص الفاتورة</button></div>
      <input type="file" accept="image/*" capture="environment" id="pho-cam" hidden>
      <input type="file" accept="image/*" id="pho-lib" hidden>
      <input type="file" accept="application/pdf,.pdf" id="pho-pdf" hidden>
      <div class="pho-note" style="margin-top:14px">صوّر الورقة على ضوء كويس وخليها مليانة الكادر — أو دوس «ملف PDF» واختار الفاتورة — البرنامج بيحوّل صفحاتها لصور ويقراها. كل اسم بتأكده بيتحفظ، والمرة الجاية بيتعرف عليه لوحده.<br>بالحفظ بتتسجل <b>فاتورة مشتريات</b> على حساب المستورد اللي تختاره — زي أي فاتورة شراء بتعملها بإيدك.</div>
    </div>`;
  }
  const T = phoTotals();
  const diff = INVP.totalFound ? r2(INVP.totalFound - T.sum) : 0;
  const pgN = (INVP.pages || []).length;
  const pgIdx = Math.min(Math.max(INVP.page || 0, 0), Math.max(pgN - 1, 0));
  const thumb = pgN ? (INVP.pages[pgIdx] || {}).thumb || INVP.img : INVP.img;
  const pgNav = pgN > 1 ? `<div class="pho-pgnav">
      <button class="btn btn-sm" data-pho-pg="-1"${pgIdx <= 0 ? ' disabled' : ''}>‹</button>
      <span class="pho-pgcount">صفحة ${pgIdx + 1} من ${pgN}</span>
      <button class="btn btn-sm" data-pho-pg="1"${pgIdx >= pgN - 1 ? ' disabled' : ''}>›</button>
    </div>` : '';
  return `
  <div class="card pho-head">
    <div class="pho-thumbwrap"><div class="pho-thumb">${thumb ? `<img src="${thumb}" alt="الفاتورة">` : '<div class="pho-noimg">نص</div>'}</div>${pgNav}</div>
    <div class="pho-head-fields">
      <label class="pho-f"><span>المستورد</span><select class="pho-in" id="pho-party"><option value="">اختار المستورد</option>${phoPartyOptions()}</select></label>
      <label class="pho-f"><span>رقم الفاتورة</span><input class="pho-in" id="pho-ref" type="text" inputmode="numeric" value="${esc(INVP.no)}"></label>
      <label class="pho-f"><span>التاريخ</span><input class="pho-in" id="pho-date" type="date" value="${esc(INVP.date)}"></label>
      <label class="pho-f"><span>مدفوع منها</span><input class="pho-in" id="pho-paid" type="number" inputmode="decimal" min="0" value="${esc(INVP.paid)}" placeholder="0"></label>
    </div>
    <button class="btn btn-sm" data-pho-reset="1">صورة تانية</button>
  </div>
  <div class="pho-list">${INVP.rows.map((r, n) => phoRowHtml(r, n)).join('')}</div>
  <div class="pho-foot card">
    <div class="pho-sums">
      <div><span class="t-sub">عدد البنود</span><b>${nf(T.count)}</b></div>
      <div><span class="t-sub">القطع</span><b>${nf(T.pieces)}</b></div>
      <div><span class="t-sub">الإجمالي</span><b>${nf(T.sum)} ج.م</b></div>
      ${INVP.totalFound ? `<div><span class="t-sub">مكتوب في الورقة</span><b class="${diff ? 'pho-diff' : ''}">${nf(INVP.totalFound)}${diff ? ' (فرق ' + nf(diff) + ')' : ''}</b></div>` : ''}
    </div>
    <div class="pho-actions">
      ${T.pending ? `<div class="pho-warn">فيه ${nf(T.pending)} سطر لسه محتاج تأكيد — دوس على «؟» واختار الصنف</div>` : ''}
      <button class="btn btn-primary" id="pho-save" data-pho-save="1" ${T.pending ? 'disabled' : ''}>حفظ فاتورة المشتريات</button>
      <button class="btn" data-pho-addrow="1">ضيف سطر</button>
      <button class="btn btn-sm" data-print-photo="1">${icon('doc')} طباعة / PDF</button>
      <button class="btn" data-pho-reset="1">إلغاء</button>
    </div>
  </div>`;
}

/* ---- اختيار الصنف ---- */
function phoPickList() {
  const q = String(INVP.q || '').trim();
  const pool = phoPool();
  if (q) {
    const nq = phoNorm(q);
    return pool.filter((i) => phoNorm(i.name).indexOf(nq) >= 0).slice(0, 40);
  }
  const r = (INVP.rows || []).find((x) => x.id === INVP.pick);
  return r ? (r.cands || []).map((c) => c.it) : [];
}
function phoPickPaint() {
  const r = (INVP.rows || []).find((x) => x.id === INVP.pick);
  if (!r) return;
  document.querySelectorAll('.modal').forEach((m) => m.remove());
  const host = document.createElement('div');
  host.className = 'modal';
  host.innerHTML = `<div class="modal-card">
    <div class="modal-head"><h3 style="font-size:16px">اختار الصنف المطابق</h3><button class="btn btn-sm" style="margin-inline-start:auto" data-pho-pickclose="1">✕</button></div>
    <div class="modal-body">
      <div class="pho-pick-name">في الورقة: <b dir="auto">${esc(r.name)}</b></div>
      <div class="search" style="margin:10px 0">${icon('search')}<input id="pho-pick-q" type="text" placeholder="دوّر باسم الصنف…" value="${esc(INVP.q)}"></div>
      <div class="pho-pick-list" id="pho-pick-list">${phoPickRowsHtml(r.id)}</div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-primary" data-pho-newrow="${r.id}">صنف جديد بالاسم ده</button>
      <button class="btn" data-pho-pickclose="1">إلغاء</button>
    </div>
  </div>`;
  document.body.appendChild(host);
  const qi = host.querySelector('#pho-pick-q');
  if (qi) {
    qi.addEventListener('input', () => { INVP.q = qi.value; const box = host.querySelector('#pho-pick-list'); if (box) box.innerHTML = phoPickRowsHtml(r.id); });
    qi.focus();
  }
}
function phoPickRowsHtml(rowId) {
  const list = phoPickList();
  if (!list.length) return '<div class="empty">مفيش صنف شبيه — اعمله جديد بالاسم اللي في الورقة</div>';
  return list.map((i) => `<button class="pho-pick-row" data-pho-set="${rowId}" data-name="${esc(i.name)}">
      <span class="t-main">${esc(i.name)}</span>
      <span class="t-sub">${i.qty != null ? 'المتبقي ' + nf(i.qty) + ' · ' : ''}${i.price ? 'آخر شراء ' + nf(i.price) : 'مفيش سعر مسجل'}${i.date ? ' · ' + dateAr(i.date) : ''}${i.sup ? ' · ' + esc(i.sup) : ''}</span>
    </button>`).join('');
}

/* ---- الحفظ: فاتورة مشتريات واحدة على حساب المستورد ---- */
function phoSave() {
  const rows = (INVP.rows || []).filter((r) => (+r.qty || 0) > 0 && String(r.itemName || r.name || '').trim());
  if (!rows.length) { toast('مفيش بنود'); return; }
  if (rows.some((r) => r.mode === 'pick')) { toast('لسه فيه سطر محتاج تأكيد'); return; }
  const party = INVP.party;
  if (!party) { toast('اختار المستورد الأول'); return; }
  const sup = (S.db.suppliers || []).find((x) => x.id === party);
  const no = parseFloat(INVP.no) || parseFloat(invoiceNoFor('purchase', party)) || 1;
  if (invoiceDuplicateNo('purchase', party, no, null)) { toast('في فاتورة تانية بنفس الرقم على المستورد ده — غيّر الرقم'); return; }
  const lines = rows.map((r) => {
    const qty = +r.qty || 0, price = +r.price || 0;
    return { item: String(r.itemName || r.name || '').trim(), qty: qty, price: price, total: r2(qty * price) };
  }).filter((l) => l.item && l.total);
  if (!lines.length) { toast('مفيش بنود كاملة'); return; }
  const total = r2(lines.reduce((a, l) => a + l.total, 0));
  const paid = parseFloat(INVP.paid) || 0;
  const row = {
    id: JomlaSync.uid(), n: no, date: INVP.date || localToday(), lines: lines,
    total: total, paid: paid, savedAt: new Date().toISOString(), supplier: party,
    note: PHOTO_TAG + (INVP.paperNo && String(INVP.paperNo) !== String(no) ? ' · رقم الورقة ' + INVP.paperNo : '')
  };
  JomlaSync.commit('invoice.add', { type: 'purchase', row: row });
  rows.forEach((r) => phoMapPut(r.name, r.itemName || '__new__'));
  const idx = ((sup && sup.invoices.length) || 0) + Math.max(0, addedFor(party).length - 1);
  INVP.done = { sup: sup ? sup.name : '', no: no, count: lines.length, sum: total, pieces: lines.reduce((a, l) => a + l.qty, 0), paid: paid, party: party, idx: idx };
  INVP.stage = 'done';
  INVP.rows = [];
  phoPaint();
  toast('اتسجلت فاتورة مشتريات ' + no + ' على ' + (sup ? sup.name : '') + ' · ' + nf(total) + ' ج.م');
}

/* ---- طباعة شاشة المراجعة ---- */
function photoDocSpec() {
  const T = phoTotals();
  const sup = (S.db.suppliers || []).find((x) => x.id === INVP.party);
  return {
    title: 'فاتورة شراء — من صورة',
    subtitle: nf(T.count) + ' بند · ' + nf(T.pieces) + ' قطعة',
    partyLabel: 'المستورد', partyName: sup ? sup.name : '—',
    partySub: INVP.no ? 'فاتورة ' + INVP.no : '',
    dateLine: dateAr(INVP.date || localToday()),
    phone: shopPhone(),
    blocks: [
      {
        type: 'table',
        columns: [
          { label: '#', w: 0.35, align: 'center' },
          { label: 'الصنف', w: 3.6 },
          { label: 'الكمية', w: 0.7, align: 'center' },
          { label: 'السعر', w: 0.85 },
          { label: 'الإجمالي', w: 1.0, bold: true }
        ],
        rows: (INVP.rows || []).map((r, n) => [
          pdfMoney(n + 1), (r.itemName || r.name), pdfMoney(r.qty), pdfMoney(r.price), pdfMoney(r2((+r.qty || 0) * (+r.price || 0)))
        ]),
        empty: 'مفيش بنود'
      },
      { type: 'totals', items: [{ label: 'الإجمالي', value: T.sum, big: true }] },
      { type: 'note', text: 'مراجعة قبل الحفظ — دي مش فاتورة مسجلة. بعد الحفظ بتتسجل فاتورة مشتريات على حساب المستورد وتظهر في المشتريات وكشف حسابه.' }
    ],
    filename: 'MezoBook-Purchase-Photo.pdf'
  };
}

/* ---- أزرار الشاشة ---- */
function phoReset() {
  INVP.stage = 'idle'; INVP.rows = []; INVP.img = ''; INVP.text = ''; INVP.unread = []; INVP.pages = []; INVP.page = 0;
  INVP.done = null; INVP.totalFound = null; INVP.no = ''; INVP.paperNo = ''; INVP.date = localToday();
  INVP.paid = ''; INVP.q = ''; INVP.pick = '';
  phoPaint();
}
function phoRowPaint(r) {
  const box = document.querySelector('[data-pho-row="' + r.id + '"]');
  if (box) { const c = box.querySelector('.pho-line-total'); if (c) c.textContent = nf((+r.qty || 0) * (+r.price || 0)); }
  const T = phoTotals();
  const sums = document.querySelector('.pho-sums');
  if (sums) {
    const diff = INVP.totalFound ? r2(INVP.totalFound - T.sum) : 0;
    sums.innerHTML = `<div><span class="t-sub">عدد البنود</span><b>${nf(T.count)}</b></div>
      <div><span class="t-sub">القطع</span><b>${nf(T.pieces)}</b></div>
      <div><span class="t-sub">الإجمالي</span><b>${nf(T.sum)} ج.م</b></div>
      ${INVP.totalFound ? `<div><span class="t-sub">مكتوب في الورقة</span><b class="${diff ? 'pho-diff' : ''}">${nf(INVP.totalFound)}${diff ? ' (فرق ' + nf(diff) + ')' : ''}</b></div>` : ''}`;
  }
  const btn = document.getElementById('pho-save');
  if (btn) btn.disabled = T.pending > 0;
}
document.addEventListener('click', (e) => {
  const t = e.target;
  if (!t || !t.closest) return;
  if (t.closest('[data-pho-cam]')) { const f = document.getElementById('pho-cam'); if (f) f.click(); return; }
  if (t.closest('[data-pho-lib]')) { const f = document.getElementById('pho-lib'); if (f) f.click(); return; }
  if (t.closest('[data-pho-pdf]')) { const f = document.getElementById('pho-pdf'); if (f) f.click(); return; }
  if (t.closest('[data-pho-paste]')) { INVP.stage = 'paste'; phoPaint(); const ta = document.getElementById('pho-text'); if (ta) ta.focus(); return; }
  if (t.closest('[data-pho-readtext]')) { const ta = document.getElementById('pho-text'); INVP.text = ta ? ta.value : ''; phoFromText(INVP.text, 'paste'); return; }
  if (t.closest('[data-pho-pg]')) {
    const d = +t.closest('[data-pho-pg]').dataset.phoPg || 0;
    const n = (INVP.pages || []).length;
    INVP.page = Math.max(0, Math.min(n - 1, (INVP.page || 0) + d));
    INVP.img = (INVP.pages[INVP.page] || {}).thumb || INVP.img;
    phoPaint();
    return;
  }
  if (t.closest('[data-pho-reset]')) { phoReset(); return; }
  if (t.closest('[data-pho-save]')) { phoSave(); return; }
  if (t.closest('[data-print-photo]')) { printDoc(photoDocSpec(), t.closest('[data-print-photo]')); return; }
  if (t.closest('[data-pho-goto-inv]')) {
    const d = INVP.done;
    if (d) location.hash = '#/invoice/purchase/' + d.party + '/' + d.idx;
    return;
  }
  if (t.closest('[data-pho-pickclose]')) { document.querySelectorAll('.modal').forEach((m) => m.remove()); INVP.q = ''; return; }
  if (t.closest('[data-pho-addrow]')) {
    const row = { id: 'p' + INVP.rows.length + '_' + Math.random().toString(36).slice(2, 6), name: '', qty: 1, price: 0, low: true, mode: 'pick', itemName: '', cands: [] };
    INVP.rows.push(row);
    phoPaint();
    const el = document.querySelector('[data-pho-row="' + row.id + '"] .pho-name');
    if (el) el.focus();
    return;
  }
  const ch = t.closest('[data-pho-choose]');
  if (ch) { INVP.pick = ch.getAttribute('data-pho-choose'); INVP.q = ''; phoPickPaint(); return; }
  const del = t.closest('[data-pho-del]');
  if (del) {
    const id = del.getAttribute('data-pho-del');
    INVP.rows = (INVP.rows || []).filter((r) => r.id !== id);
    phoPaint();
    return;
  }
  const set = t.closest('[data-pho-set]');
  if (set) {
    const id = set.getAttribute('data-pho-set'), nm = set.getAttribute('data-name');
    const r = (INVP.rows || []).find((x) => x.id === id);
    if (r) { r.itemName = nm; r.mode = 'auto'; r.manual = true; phoMapPut(r.name, nm); }
    document.querySelectorAll('.modal').forEach((m) => m.remove());
    INVP.q = '';
    phoPaint();
    return;
  }
  const nw = t.closest('[data-pho-newrow]');
  if (nw) {
    const id = nw.getAttribute('data-pho-newrow');
    const r = (INVP.rows || []).find((x) => x.id === id);
    if (r) { r.mode = 'new'; r.itemName = ''; r.manual = true; phoMapPut(r.name, '__new__'); }
    document.querySelectorAll('.modal').forEach((m) => m.remove());
    INVP.q = '';
    phoPaint();
    return;
  }
});
document.addEventListener('change', (e) => {
  const id = e.target && e.target.id;
  if (id === 'pho-cam' || id === 'pho-lib' || id === 'pho-pdf') {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) phoReadFile(f);
    return;
  }
  if (id === 'pho-date') { INVP.date = e.target.value || localToday(); return; }
  if (id === 'pho-party') {
    INVP.party = e.target.value || '';
    if (!INVP.party) return;
    if (!INVP.no || INVP.no === INVP.autoNo) { INVP.no = invoiceNoFor('purchase', INVP.party); INVP.autoNo = INVP.no; }
    const ref = document.getElementById('pho-ref');
    if (ref) ref.value = INVP.no;
    return;
  }
});
document.addEventListener('input', (e) => {
  const id = e.target && e.target.id;
  if (id === 'pho-ref') { INVP.no = e.target.value; return; }
  if (id === 'pho-paid') { INVP.paid = e.target.value; return; }
  const f = e.target && e.target.getAttribute && e.target.getAttribute('data-pho-f');
  const rid = e.target && e.target.getAttribute && e.target.getAttribute('data-row');
  if (!f || !rid) return;
  const r = (INVP.rows || []).find((x) => x.id === rid);
  if (!r) return;
  if (f === 'name') {
    r.name = e.target.value;
    /* الاسم اتغيّر → نعيد المطابقة عليه (إلا لو هو اختار الصنف بنفسه) */
    if (!r.manual) { phoAssignRow(r); }
    const row = document.querySelector('[data-pho-row="' + r.id + '"] .pho-match');
    if (row) row.outerHTML = phoBadge(r);
    phoRowPaint(r);
    return;
  }
  if (f === 'qty') { r.qty = parseFloat(e.target.value) || 0; phoRowPaint(r); return; }
  if (f === 'price') { r.price = parseFloat(e.target.value) || 0; phoRowPaint(r); return; }
});

/* ---------- router ---------- */
function route() {
  const h = location.hash || '#/home';
  const samePage = S.lastHash === h;
  const keepY = window.scrollY || window.pageYOffset || 0;
  S.lastHash = h;
  const parts = h.replace(/^#\//, '').split('/');
  const page = parts[0] || 'home';
  setActive(h);
  const view = $('#view');
  const title = $('#page-title');
  const sub = $('#page-sub');
  let html = '';
  if (page === 'home') { title.textContent = 'الرئيسية'; sub.textContent = 'نظرة سريعة على المشتريات والحسابات'; html = viewHome(); }
  else if (page === 'suppliers') { title.textContent = 'المستوردين'; sub.textContent = 'حساب كل مستورد بالتفصيل'; html = viewSuppliers(); }
  else if (page === 'invoices') { title.textContent = 'الفواتير'; sub.textContent = 'كل فواتير الشراء والبيع في مكان واحد'; html = viewInvoices(); }
  else if (page === 'invoice') { const fi = findInvoice(parts[1], parts[2], parts[3]); title.textContent = fi ? ('فاتورة ' + fi.inv.n) : 'فاتورة'; sub.textContent = fi ? fi.party.name : ''; html = viewInvoice(parts[1], parts[2], parts[3]); }
  else if (page === 'supplier') { const s = S.db.suppliers.find((x) => x.id === parts[1]); title.textContent = s ? s.name : 'مستورد'; sub.textContent = 'كشف حساب وفواتير ومرتجعات'; html = viewSupplier(parts[1]); }
  else if (page === 'sales') { title.textContent = 'المبيعات'; sub.textContent = 'حسابات العملاء وفواتير البيع'; html = viewSales(); }
  else if (page === 'returns') { title.textContent = 'المرتجعات'; sub.textContent = 'مرتجعات كل مستورد بالصنف والكمية والإجمالي'; html = viewReturns(); }
  else if (page === 'payments') { title.textContent = 'المدفوعات'; sub.textContent = 'كل الدفعات — وارد من العملاء وصادر للمستوردين'; html = viewPayments(); }
  else if (page === 'purchases') { title.textContent = 'المشتريات'; sub.textContent = 'فاتورة شراء جديدة تنزل على حساب المستورد على طول'; html = viewPurchases(); }
  else if (page === 'items') { title.textContent = 'الأصناف'; sub.textContent = 'قائمة الأصناف وأسعار الشراء'; html = viewItems(); }
  else if (page === 'accounts') { title.textContent = 'الحسابات'; sub.textContent = 'المستوردين والعملاء في مكان واحد'; html = viewAccounts(); }
  else if (page === 'photo') { title.textContent = 'فاتورة بصورة'; sub.textContent = 'فاتورة المستورد الورقية — بتتقري وتراجعها قبل الحفظ'; html = viewPhoto(); }
  else if (page === 'settings') { title.textContent = 'الإعدادات'; sub.textContent = 'بيانات المحل اللي بتطبع على الفاتورة'; html = viewSettings(); }
  else if (page === 'customer') { const c = S.db.customers.find((x) => x.id === parts[1]); title.textContent = c ? c.name : 'عميل'; sub.textContent = 'كشف حساب العميل'; html = viewCustomer(parts[1]); }
  else html = `<div class="empty">الصفحة مش موجودة</div>`;
  view.innerHTML = html;
  const newBtn = document.querySelector('#top-actions [data-new-invoice]');
  if (newBtn) {
    const showNew = page === 'sales' || page === 'purchases';
    newBtn.style.display = showNew ? '' : 'none';
    if (showNew) newBtn.setAttribute('data-new-invoice', page === 'sales' ? 'sale' : 'purchase');
  }
  window.scrollTo({ top: samePage ? keepY : 0 });
}

/* ---------- events ---------- */
function bind() {
  document.addEventListener('input', (e) => {
    const pid = e.target && e.target.id;
    if (pid === 'pur-q' || pid === 'sales-q') {
      const val = e.target.value;
      if (pid === 'pur-q') { S.purQ = val; S.purShown = 20; } else { S.salesQ = val; }
      route();
      const again = document.getElementById(pid);
      if (again) { again.focus(); try { again.setSelectionRange(again.value.length, again.value.length); } catch (x) {} }
      return;
    }
    if (e.target && e.target.id === 'mbi-q') {
      S.invq = e.target.value;
      S.invShown = 60;
      const body = document.getElementById('mbi-body');
      if (body) body.innerHTML = invoiceBody();
    }
  });
  document.addEventListener('change', (e) => {
    const k = e.target && e.target.getAttribute && e.target.getAttribute('data-invf');
    if (k) {
      invFilters()[k] = e.target.value;
      S.invShown = 60;
      const body = document.getElementById('mbi-body');
      if (body) body.innerHTML = invoiceBody();
    }
  });
  document.addEventListener('click', (e) => {
    const accRow = e.target.closest('[data-acc-toggle]');
    if (accRow && !e.target.closest('a') && !e.target.closest('button')) {
      const next = accRow.nextElementSibling;
      if (next && next.classList.contains('acc-detail')) {
        next.hidden = !next.hidden;
        accRow.classList.toggle('open', !next.hidden);
      }
      return;
    }
    const prinv = e.target.closest('[data-print-inv]');
    if (prinv) { printInvoice(prinv.getAttribute('data-print-inv'), prinv); return; }
    const itemRow = e.target.closest('[data-item-row]');
    if (itemRow && !e.target.closest('button,a')) {
      const key = itemRow.getAttribute('data-item-row');
      const top = itemRow.getBoundingClientRect().top;
      S.openItem = S.openItem === key ? null : key;
      route();
      const again = document.querySelector('[data-item-row="' + key + '"]');
      if (again) { const d = again.getBoundingClientRect().top - top; if (Math.abs(d) > 0.5) window.scrollBy(0, d); }
      return;
    }
    const stmtRow = e.target.closest('[data-stmt-row]');
    if (stmtRow && !e.target.closest('a')) {
      const key = stmtRow.getAttribute('data-stmt-row');
      const top = stmtRow.getBoundingClientRect().top;
      S.openStmt = S.openStmt === key ? null : key;
      route();
      const again = document.querySelector('[data-stmt-row="' + key + '"]');
      if (again) { const d = again.getBoundingClientRect().top - top; if (Math.abs(d) > 0.5) window.scrollBy(0, d); }
      return;
    }
    const pst = e.target.closest('[data-print-stmt]');
    if (pst) { printDoc(statementDocSpec(pst.getAttribute('data-print-stmt')), pst); return; }
    const pacc = e.target.closest('[data-print-acc]');
    if (pacc) { printDoc(accountsDocSpec(), pacc); return; }
    const valOf = (sel) => { const el = document.querySelector(sel); return el ? String(el.value || '') : ''; };
    const phome = e.target.closest('[data-print-home]');
    if (phome) { printDoc(homeDocSpec(), phome); return; }
    const psales = e.target.closest('[data-print-sales]');
    if (psales) { printDoc(salesDocSpec(), psales); return; }
    const ppurch = e.target.closest('[data-print-purchases]');
    if (ppurch) { printDoc(purchasesDocSpec(), ppurch); return; }
    const psups = e.target.closest('[data-print-suppliers]');
    if (psups) { printDoc(suppliersDocSpec(), psups); return; }
    const pitems = e.target.closest('[data-print-items]');
    if (pitems) { printDoc(itemsDocSpec(), pitems); return; }
    const pret = e.target.closest('[data-print-ret]');
    if (pret) { printDoc(returnDocSpec(pret.getAttribute('data-print-ret')), pret); return; }
    const parch = e.target.closest('[data-print-arch]');
    if (parch) { printDoc(returnDocSpec(parch.getAttribute('data-print-arch')), parch); return; }
    const pretlist = e.target.closest('[data-print-retlist]');
    if (pretlist) { printDoc(returnsListDocSpec(valOf('[data-ret-from]'), valOf('[data-ret-to]')), pretlist); return; }
    const ppay = e.target.closest('[data-print-pay]');
    if (ppay) { printDoc(paymentDocSpec(ppay.getAttribute('data-print-pay')), ppay); return; }
    const ppaylist = e.target.closest('[data-print-paylist]');
    if (ppaylist) { printDoc(paymentsListDocSpec(valOf('[data-pay-from]'), valOf('[data-pay-to]')), ppaylist); return; }
    const psup = e.target.closest('[data-print-supstmt]');
    if (psup) { printDoc(supplierStatementDocSpec(psup.getAttribute('data-print-supstmt')), psup); return; }
    const pcust = e.target.closest('[data-print-cust]');
    if (pcust) { printDoc(customerCardDocSpec(pcust.getAttribute('data-print-cust')), pcust); return; }
    const pitem = e.target.closest('[data-print-item]');
    if (pitem) { printDoc(itemDocSpec(pitem.getAttribute('data-print-item')), pitem); return; }
    const pinvlist = e.target.closest('[data-print-invoices]');
    if (pinvlist) { printDoc(invoicesListDocSpec(), pinvlist); return; }
    const xls = e.target.closest('[data-xls]');
    if (xls) { exportXlsx(xls.getAttribute('data-xls'), xls); return; }
    const psrep = e.target.closest('[data-print-salesrep]');
    if (psrep) { printDoc(salesPeriodDocSpec(valOf('[data-srep-from]'), valOf('[data-srep-to]')), psrep); return; }
    const ppurrep = e.target.closest('[data-print-purrep]');
    if (ppurrep) { printDoc(purchasesPeriodDocSpec(valOf('[data-pur-from]'), valOf('[data-pur-to]')), ppurrep); return; }
    if (e.target.closest('#open-log')) { try { window.mezobook.openLog(); } catch (err) {} return; }
    const savph = e.target.closest('#save-shop-phone');
    if (savph) { const el = $('#shop-phone'); saveShopPhone(el ? el.value : ''); route(); return; }
    const t = e.target.closest('[data-toggle]');
    if (t) { t.parentElement.classList.toggle('open'); return; }
    const seg = e.target.closest('[data-invtype]');
    if (seg) { invFilters().type = seg.getAttribute('data-invtype'); S.invShown = 60; route(); return; }
    const mbiMore = e.target.closest('#mbi-more');
    if (mbiMore) {
      S.invShown = (S.invShown || 60) + 60;
      const body = document.getElementById('mbi-body');
      if (body) body.innerHTML = invoiceBody();
      return;
    }
    const tab = e.target.closest('[data-tab]');
    if (tab) { S.tab = tab.dataset.tab; route(); return; }
    const add = e.target.closest('[data-add-invoice]');
    if (add) { openInvoiceModal({ type: 'purchase', party: add.dataset.addInvoice }); return; }
    const globalInv = e.target.closest('[data-new-invoice]');
    if (globalInv) {
      const raw = globalInv.getAttribute('data-new-invoice');
      const h = location.hash || '';
      const isSale = raw === 'sale' || (!raw && (h.startsWith('#/sales') || h.startsWith('#/customer')));
      openInvoiceModal(isSale ? { type: 'sale' } : {});
      return;
    }
    const saleInv = e.target.closest('[data-sale-invoice]');
    if (saleInv) { openInvoiceModal({ type: 'sale', party: saleInv.dataset.saleInvoice }); return; }
    const newRet = e.target.closest('[data-new-return]');
    if (newRet) { openReturnModal({ type: newRet.getAttribute('data-new-return'), party: newRet.getAttribute('data-return-party') }); return; }
    const payBtn = e.target.closest('[data-pay]');
    if (payBtn) { openPaymentModal({ type: payBtn.getAttribute('data-pay'), party: payBtn.getAttribute('data-pay-party') }); return; }
    const editInvBtn = e.target.closest('[data-edit-inv]');
    if (editInvBtn) {
      const bits = editInvBtn.getAttribute('data-edit-inv').split('|');
      const f = findInvoice(bits[0], bits[1], +bits[2]);
      if (!f) { toast('الفاتورة مش موجودة'); return; }
      openInvoiceModal({ edit: { kind: bits[0], party: f.party, inv: f.inv } });
      return;
    }
    const addLineInv = e.target.closest('[data-add-line-inv]');
    if (addLineInv) {
      const bits = addLineInv.getAttribute('data-add-line-inv').split('|');
      const f = findInvoice(bits[0], bits[1], +bits[2]);
      if (!f) { toast('الفاتورة مش موجودة'); return; }
      openInvoiceModal({ edit: { kind: bits[0], party: f.party, inv: f.inv } });
      return;
    }
    const delInvBtn = e.target.closest('[data-del-inv]');
    if (delInvBtn) {
      const bits = delInvBtn.getAttribute('data-del-inv').split('|');
      const f = findInvoice(bits[0], bits[1], +bits[2]);
      if (!f) { toast('الفاتورة مش موجودة'); return; }
      const side = bits[0] === 'sale' ? 'العميل ' : 'المستورد ';
      const linkedRets = (S.addedReturns || []).filter((r) => r && r.invId === invKeyOf(f.inv));
      const extra = linkedRets.length ? ('\nومعاها ' + linkedRets.length + ' مرتجع متسجل على الفاتورة هيتشال كمان.') : '';
      if (!confirm('تحذف فاتورة ' + f.inv.n + ' (' + nf(f.inv.total) + ' ج.م) من حساب ' + side + f.party.name + '؟ البنود اللي جواها هتتشال والرصيد هيتظبط على طول.' + extra)) return;
      JomlaSync.commit('invoice.delete', { type: bits[0], id: invKeyOf(f.inv) });
      linkedRets.forEach((r) => JomlaSync.commit('return.delete', { id: retId(r) }));
      location.hash = bits[0] === 'sale' ? '#/sales' : '#/purchases';
      route();
      toast('اتحذفت الفاتورة وحساب ' + side + 'رجع زي ما كان');
      return;
    }
    const editLineBtn = e.target.closest('[data-edit-line]');
    if (editLineBtn) {
      const bits = editLineBtn.getAttribute('data-edit-line').split('|');
      openLineModal(bits[0], bits[1], +bits[2], +bits[3]);
      return;
    }
    const delLineBtn = e.target.closest('[data-del-line]');
    if (delLineBtn) {
      const bits = delLineBtn.getAttribute('data-del-line').split('|');
      const f = findInvoice(bits[0], bits[1], +bits[2]);
      if (!f) { toast('الفاتورة مش موجودة'); return; }
      const lines = (f.inv.lines || []).map((l) => Object.assign({}, l));
      const li = +bits[3];
      if (!lines[li]) { toast('البند مش موجود'); return; }
      if (lines.length <= 1) { toast('ده آخر بند في الفاتورة — احذف الفاتورة كلها لو مش محتاجها'); return; }
      if (!confirm('تحذف بند «' + lines[li].item + '» من الفاتورة؟ الإجمالي هيتظبط على طول.')) return;
      lines.splice(li, 1);
      commitInvoiceEdit(bits[0], f.inv, { lines: lines });
      route();
      toast('اتحذف البند والإجمالي اتظبط');
      return;
    }
    const invPayBtn = e.target.closest('[data-inv-pay]');
    if (invPayBtn) {
      const bits = invPayBtn.getAttribute('data-inv-pay').split('|');
      openInvoicePayModal(bits[0], bits[1], +bits[2]);
      return;
    }
    const invRetBtn = e.target.closest('[data-inv-return]');
    if (invRetBtn) {
      const bits = invRetBtn.getAttribute('data-inv-return').split('|');
      const f = findInvoice('purchase', bits[0], +bits[1]);
      if (!f) { toast('الفاتورة مش موجودة'); return; }
      openReturnModal({ type: 'purchase', party: bits[0], invoice: f.inv });
      return;
    }
    const openInv = e.target.closest('[data-open-inv]');
    if (openInv) {
      const bits = openInv.getAttribute('data-open-inv').split('|');
      location.hash = '#/invoice/' + bits[0] + '/' + bits[1] + '/' + bits[2];
      return;
    }
    const copyInv = e.target.closest('[data-copy-inv]');
    if (copyInv) {
      const bits = String(copyInv.getAttribute('data-copy-inv')).split('|');
      const src = findInvoice('purchase', bits[0], +bits[1]);
      if (!src) { toast('الفاتورة مش موجودة'); return; }
      openInvoiceModal({
        type: 'sale',
        copyFrom: 'فاتورة شراء ' + src.inv.n + ' · ' + src.party.name,
        lines: (src.inv.lines || []).map((l) => ({ item: l.item, qty: l.qty, price: l.price })),
      });
      return;
    }
    const purMore = e.target.closest('#pur-more');
    if (purMore) { S.purShown = (S.purShown || 20) + 20; route(); return; }
    const delRet = e.target.closest('[data-del-return]');
    if (delRet) {
      const rid = delRet.getAttribute('data-del-return');
      if (confirm('تحذف المرتجع ده؟ هيتشال من كشف الحساب والباقي هيرجع زي ما كان.')) { deleteReturn(rid); route(); toast('اتحذف المرتجع ورجع الحساب زي ما كان'); }
      return;
    }
    const more = e.target.closest('#more');
    if (more) { S.shown += 60; route(); return; }
    const salesMore = e.target.closest('#sales-more');
    if (salesMore) { S.salesShown = (S.salesShown || 10) + 10; route(); return; }
    const newItem = e.target.closest('[data-new-item]');
    if (newItem) { openItemModal(null); return; }
    const editItem = e.target.closest('[data-edit-item]');
    if (editItem) { openItemModal(editItem.dataset.editItem); return; }
    const lock = e.target.closest('[data-lock]');
    if (lock) { if (window.JomlaSync) JomlaSync.logout(); showGate(true); return; }
    const badge = e.target.closest('#sync-badge');
    if (badge && window.JomlaSync && !JomlaSync.hasSession()) { showGate(true); return; }
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'q') {
      S.q = e.target.value; S.shown = 60;
      clearTimeout(window.__q);
      window.__q = setTimeout(() => { const pos = e.target.selectionStart; route(); const el = $('#q'); if (el) { el.focus(); el.setSelectionRange(pos, pos); } }, 140);
    }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'ret-party-filter') { S.retParty = e.target.value; route(); }
    if (e.target.id === 'ret-kind-filter') { S.retKind = e.target.value; route(); }
  });
  window.addEventListener('hashchange', () => { if (location.hash.startsWith('#/supplier')) S.tab = 'ledger'; route(); });
}

/* ---------- new return: مرتجع شراء (to a supplier) or مرتجع بيع (from a customer) ---------- */
function nextReturnNo(type, partyId) {
  if (type === 'purchase') {
    const s = S.db.suppliers.find((x) => x.id === partyId);
    const gs = s ? archiveReturns(s).groups.concat((s.returns && s.returns.groups) || []) : [];
    const base = gs.reduce((a, g) => Math.max(a, g.n || 0), 0);
    const adds = addedReturnsFor('purchase', partyId).reduce((a, r) => Math.max(a, r.n || 0), 0);
    return Math.max(base, adds) + 1;
  }
  const adds = addedReturnsFor('sale', partyId).reduce((a, r) => Math.max(a, r.n || 0), 0);
  return adds + 1;
}

function retKindPill(r) {
  return r.method === 'swap' ? '<span class="pill warn">استبدال بقطع</span>' : '<span class="pill ok">فلوس رجعت</span>';
}
function retDiffNum(r) {
  if (r.method !== 'swap') return null;
  return Math.round(((r.total || 0) - (r.swapTotal || 0)) * 100) / 100;
}
function retDiffLabel(r) {
  const d = retDiffNum(r);
  if (d === null) return '—';
  if (!d) return 'متساوي';
  return d > 0 ? `فرق ليه ${nf(d)}` : `فرق عليه ${nf(-d)}`;
}
function retTitle(r) {
  const same = addedReturnsFor(r.type, r.party).filter((x) => String(x.date || '') === String(r.date || ''));
  const idx = same.findIndex((x) => retId(x) === retId(r));
  const suffix = same.length > 1 && idx >= 0 ? ` (${idx + 1})` : '';
  return `مرتجع · ${dateAr(r.date)}${suffix}`;
}
function retCardHtml(r, withDelete, partyName) {
  const tbl = (ls, head, cls) => `<table>
      <thead><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">السعر</th><th class="n">${head}</th></tr></thead>
      <tbody>${ls.map((l) => `<tr><td>${esc(l.item)}</td><td class="n">${nf(l.qty)}</td><td class="n">${nf(l.price)}</td><td class="n ${cls}">${nf(l.total)}</td></tr>`).join('')}</tbody>
    </table>`;
  const swap = r.method === 'swap' && r.swapLines && r.swapLines.length
    ? `<div class="t-sub" style="padding:9px 16px 0;font-weight:700">القطع البديلة اللي خدها</div>${tbl(r.swapLines, 'إجمالي البديل', '')}` : '';
  return `<div class="inv open">
    <div class="inv-head" data-toggle>
      <div class="inv-no">${retTitle(r)} ${retKindPill(r)}</div>
      <div class="inv-date">${esc(partyName || '')}</div>
      <div class="inv-amt">${nf(r.total)}</div>
      ${icon('chev', 'chev')}
    </div>
    <div class="inv-body">
      ${tbl(r.lines, 'إجمالي المرتجع', 'neg')}
      ${swap}
      <div style="display:flex;gap:16px;flex-wrap:wrap;padding:10px 16px;border-top:1px solid var(--line2);font-size:12.5px;color:var(--muted);align-items:center">
        <span>إجمالي المرتجع: <b class="num" style="color:var(--red)">${nf(r.total)}</b></span>
        ${r.method === 'swap' ? `<span>إجمالي البديل: <b class="num">${nf(r.swapTotal || 0)}</b></span><span>${retDiffLabel(r)}</span>` : ''}
        ${r.note ? `<span>ملاحظة: <b style="color:var(--ink)">${esc(r.note)}</b></span>` : ''}
        <button class="btn btn-sm" style="margin-inline-start:auto" data-print-ret="${esc(retId(r))}">${icon('doc')} طباعة / PDF</button>
        ${withDelete ? `<button class="btn btn-sm" data-del-return="${esc(retId(r))}">حذف</button>` : ''}
      </div>
    </div>
  </div>`;
}

function partiesFor(type) {
  return type === 'sale'
    ? S.db.customers.map((c) => ({ id: c.id, name: c.name }))
    : S.db.suppliers.map((s) => ({ id: s.id, name: s.name }));
}

function openPaymentModal(opts) {
  document.querySelectorAll('.modal').forEach((m) => m.remove());

  const init = Object.assign({ type: 'purchase', party: null }, opts || {});
  const today = localToday();
  const host = document.createElement('div');
  host.className = 'modal';
  host.innerHTML = `
    <div class="modal-card">
      <div class="modal-head"><h3 style="font-size:17px">تسجيل دفعة</h3>
        <button class="btn btn-icon btn-ghost" style="margin-inline-start:auto" data-close>✕</button></div>
      <div class="modal-body">
        <div class="field"><label>نوع الحساب</label>
          <div class="seg" id="pay-type">
            <button type="button" data-type="purchase">دفعة لمستورد</button>
            <button type="button" data-type="sale">دفعة من عميل</button>
          </div>
        </div>
        <div class="field"><label id="pay-party-label">المستورد</label><select id="pay-party"></select></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <div class="field"><label>المبلغ</label><input id="pay-amount" inputmode="decimal" placeholder="0"></div>
          <div class="field"><label>التاريخ</label><input type="date" id="pay-date" value="${today}"></div>
        </div>
        <div class="field"><label>طريقة الدفع</label>
          <select id="pay-method">
            <option>كاش</option>
            <option>فودافون كاش</option>
            <option>إنستاباي</option>
            <option>تحويل بنكي</option>
            <option>غيرها</option>
          </select>
        </div>
        <div class="field"><label>ملاحظة (اختياري)</label><input id="pay-note" placeholder="أي تفصيل تحبه"></div>
        <div class="card card-pad" style="background:#F8FAFC">
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;color:var(--muted)"><span>الباقي قبل الدفعة</span><b class="num" id="pay-before" style="font-size:16px;color:var(--ink)">0</b></div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;font-size:13px;color:var(--muted)"><span>الباقي بعد الدفعة</span><b class="num" id="pay-after" style="font-size:17px">0</b></div>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-primary" id="save-pay">حفظ الدفعة</button>
        <button class="btn" data-close>إلغاء</button>
        <span class="count" style="margin-inline-start:auto;align-self:center">بتتزامن مع السيرفر</span>
      </div>
    </div>`;
  document.body.appendChild(host);

  const typeEls = host.querySelectorAll('#pay-type [data-type]');
  const partyEl = host.querySelector('#pay-party');
  const amountEl = host.querySelector('#pay-amount');
  let type = init.type === 'sale' ? 'sale' : 'purchase';

  const label = (v) => {
    if (Math.abs(v) < 0.005) return ' (مسدد)';
    if (type === 'sale') return v > 0 ? ' (فاضل عليه)' : ' (علينا له)';
    return v > 0 ? ' (فاضل علينا)' : ' (لينا عنده)';
  };
  const balanceOf = (id) => {
    if (type === 'sale') { const c = S.db.customers.find((x) => x.id === id); return c ? custSummary(c).balance : 0; }
    const s = S.db.suppliers.find((x) => x.id === id);
    return s ? summary(s).balance : 0;
  };
  const recalc = () => {
    if (!partyEl.value) {
      host.querySelector('#pay-before').textContent = '—';
      const el0 = host.querySelector('#pay-after');
      el0.textContent = '—';
      el0.style.color = 'var(--ink)';
      return;
    }
    const before = balanceOf(partyEl.value);
    const amt = Math.round((parseFloat(amountEl.value) || 0) * 100) / 100;
    const after = Math.round((before - amt) * 100) / 100;
    host.querySelector('#pay-before').textContent = nf(Math.abs(before)) + ' ج.م' + label(before);
    const el = host.querySelector('#pay-after');
    el.textContent = nf(Math.abs(after)) + ' ج.م' + label(after);
    el.style.color = after > 0 ? 'var(--red)' : 'var(--brandink)';
  };
  const paint = () => {
    typeEls.forEach((b) => b.classList.toggle('on', b.dataset.type === type));
    host.querySelector('#pay-party-label').textContent = type === 'sale' ? 'العميل' : 'المستورد';
    const list = type === 'sale' ? S.db.customers : S.db.suppliers;
    const blank = !(init.party && type === init.type) && list.length > 1;
    partyEl.innerHTML = (blank ? `<option value="">اختار ${type === 'sale' ? 'العميل' : 'المستورد'}</option>` : '')
      + list.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
    if (init.party && type === init.type && list.some((p) => p.id === init.party)) partyEl.value = init.party;
    recalc();
  };
  paint();
  /* آخر طريقة دفع استخدمها هي اللي بتتحدد — أقل حاجة يفكر فيها */
  const lastPay = (S.payments || []).slice().sort((a, b) => String(b.savedAt || b.date || '').localeCompare(String(a.savedAt || a.date || '')))[0];
  if (lastPay && lastPay.method) {
    const mEl = host.querySelector('#pay-method');
    if ([...mEl.options].some((o) => o.value === lastPay.method || o.textContent === lastPay.method)) mEl.value = lastPay.method;
  }
  if (partyEl.value) amountEl.focus();

  host.addEventListener('click', (e) => {
    const tb = e.target.closest('#pay-type [data-type]');
    if (tb) { type = tb.dataset.type; init.party = null; paint(); return; }
    if (e.target.closest('[data-close]')) { host.remove(); return; }
    if (e.target.closest('#save-pay')) {
      const party = partyEl.value;
      const amount = Math.round((parseFloat(amountEl.value) || 0) * 100) / 100;
      if (!party) { toast('اختار الاسم الأول'); return; }
      if (!amount) { toast('اكتب المبلغ'); return; }
      JomlaSync.commit('payment.add', { pay: {
        id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        type, party, amount,
        method: host.querySelector('#pay-method').value,
        date: host.querySelector('#pay-date').value,
        note: host.querySelector('#pay-note').value.trim(),
        savedAt: new Date().toISOString(),
      } });
      host.remove();
      route();
      toast('اتسجلت الدفعة والباقي اتحدّث');
    }
  });
  host.addEventListener('input', (e) => { if (e.target.id === 'pay-amount') recalc(); });
  host.addEventListener('change', (e) => { if (e.target.id === 'pay-party') recalc(); });
}

function openReturnModal(opts) {
  document.querySelectorAll('.modal').forEach((m) => m.remove());

  const init = Object.assign({ type: 'purchase', party: null, invoice: null }, opts || {});
  const today = localToday();
  const names = [...new Set(itemList().map((i) => i.item))].slice(0, 1200);
  const rowHtml = () => `<div class="line-row"><input placeholder="الصنف" data-f="item" list="item-opts"><input placeholder="كمية" data-f="qty" inputmode="decimal"><input placeholder="سعر" data-f="price" inputmode="decimal"><input placeholder="إجمالي" data-f="total" readonly><button class="x" data-del>✕</button></div>`;
  const host = document.createElement('div');
  host.className = 'modal';
  host.innerHTML = `
    <div class="modal-card">
      <div class="modal-head"><h3 style="font-size:17px">مرتجع جديد</h3>
        <button class="btn btn-icon btn-ghost" style="margin-inline-start:auto" data-close>✕</button></div>
      <div class="modal-body">
        <div class="field"><label>نوع المرتجع</label>
          <div class="seg" id="ret-type">
            <button type="button" data-type="purchase">مرتجع لمستورد</button>
            <button type="button" data-type="sale">مرتجع من عميل</button>
          </div>
        </div>
        <div class="field"><label>طريقة المرتجع</label>
          <div class="seg" id="ret-method">
            <button type="button" data-method="cash">فلوس رجعت</button>
            <button type="button" data-method="swap">استبدال بقطع</button>
          </div>
        </div>
        <div class="field"><label id="ret-party-label">المستورد اللي بترجّع له</label>
          <select id="ret-party"></select>
        </div>
        <div class="field"><label>التاريخ</label><input type="date" id="ret-date" value="${today}"></div>
        <div class="field"><label id="ret-lines-label">الأصناف المرتجعة</label>
          <div class="lines" id="ret-lines">${rowHtml()}</div>
          <button class="btn btn-sm" id="ret-add-line" style="margin-top:8px">${icon('plus')} صنف تاني</button>
        </div>
        <div id="ret-swap-wrap" hidden>
          <div class="field"><label>القطع البديلة اللي خدتها</label>
            <div class="lines" id="ret-swap-lines">${rowHtml()}</div>
            <button class="btn btn-sm" id="ret-add-swap" style="margin-top:8px">${icon('plus')} صنف تاني</button>
          </div>
        </div>
        <div class="field"><label>ملاحظة (اختياري)</label><input id="ret-note" placeholder="سبب الإرجاع أو أي تفصيل"></div>
        <div class="card card-pad" style="background:#F8FAFC">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span style="font-size:13px;color:var(--muted)" id="ret-total-label">إجمالي المرتجع</span><b class="num" id="ret-total" style="font-size:19px">0</b>
          </div>
          <div id="ret-swap-sum" hidden style="margin-top:10px;border-top:1px solid var(--line2);padding-top:10px">
            <div style="display:flex;justify-content:space-between;font-size:13px;color:var(--muted)"><span>إجمالي القطع البديلة</span><b class="num" id="ret-swap-total">0</b></div>
            <div style="display:flex;justify-content:space-between;margin-top:6px;align-items:center"><span style="font-size:13px;color:var(--muted)">الفرق</span><b class="num" id="ret-diff" style="font-size:17px">0</b></div>
            <div class="t-sub" id="ret-diff-note" style="margin-top:4px"></div>
          </div>
        </div>
        <div class="callout info" style="margin-top:10px">${icon('info')}<div id="ret-effect">اختار الطريقة الأول: فلوس رجعت بتتخصم من الباقي، والاستبدال بيتسجل في السجل من غير خصم.</div></div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-primary" id="save-ret">حفظ المرتجع</button>
        <button class="btn" data-close>إلغاء</button>
        <span class="count" style="margin-inline-start:auto;align-self:center">على جهازك</span>
      </div>
      <datalist id="item-opts">${names.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
    </div>`;
  document.body.appendChild(host);

  const typeEls = host.querySelectorAll('#ret-type [data-type]');
  const methodEls = host.querySelectorAll('#ret-method [data-method]');
  const partyEl = host.querySelector('#ret-party');
  const partyLabel = host.querySelector('#ret-party-label');
  const effectEl = host.querySelector('#ret-effect');
  const swapWrap = host.querySelector('#ret-swap-wrap');
  const swapSum = host.querySelector('#ret-swap-sum');
  let type = init.type === 'sale' ? 'sale' : 'purchase';
  let method = 'cash';

  const fillParties = (preset) => {
    const list = partiesFor(type);
    partyEl.innerHTML = list.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
    if (preset && list.some((p) => p.id === preset)) partyEl.value = preset;
    partyLabel.textContent = type === 'sale' ? 'العميل اللي رجّع منه' : 'المستورد اللي بترجّع له';
  };
  const paintType = () => { typeEls.forEach((b) => b.classList.toggle('on', b.dataset.type === type)); };
  const paintMethod = () => {
    methodEls.forEach((b) => b.classList.toggle('on', b.dataset.method === method));
    const isSwap = method === 'swap';
    swapWrap.hidden = !isSwap;
    swapSum.hidden = !isSwap;
    host.querySelector('#ret-lines-label').textContent = isSwap ? 'الأصناف المرتجعة (اللي رجّعتها)' : 'الأصناف المرتجعة';
    effectEl.textContent = isSwap
      ? 'الاستبدال بيتسجل كسطر واحد: قيمة اللي رجّعته مقابل القطع البديلة، والفرق بيبان لو الفلوس اتحركت — ومش بيتخصم من الباقي.'
      : 'الفلوس اللي رجعت بتتخصم من حساب المستورد بنفس القيمة، ولو بقت أكتر من الباقي الحساب بيقلب «لينا عنده».';
  };

  paintType(); paintMethod();
  fillParties(init.party);

  const sumRows = (sel) => {
    let sum = 0;
    host.querySelectorAll(sel + ' .line-row').forEach((r) => {
      const q = parseFloat(r.querySelector('[data-f="qty"]').value) || 0;
      const p = parseFloat(r.querySelector('[data-f="price"]').value) || 0;
      const tot = q * p;
      r.querySelector('[data-f="total"]').value = tot ? NF.format(tot) : '';
      sum += tot;
    });
    return Math.round(sum * 100) / 100;
  };
  const recalc = () => {
    const total = sumRows('#ret-lines');
    host.querySelector('#ret-total').textContent = nf(total);
    const swapTotal = method === 'swap' ? sumRows('#ret-swap-lines') : 0;
    if (method === 'swap') {
      host.querySelector('#ret-swap-total').textContent = nf(swapTotal);
      const d = Math.round((total - swapTotal) * 100) / 100;
      const el = host.querySelector('#ret-diff');
      el.textContent = nf(Math.abs(d));
      el.style.color = d > 0 ? 'var(--brandink)' : (d < 0 ? 'var(--red)' : 'var(--muted)');
      host.querySelector('#ret-diff-note').textContent = !d
        ? 'الاستبدال متساوي — مفيش فلوس اتحركت.'
        : (d > 0 ? `فرق ليه ${nf(d)} ج.م (قيمة اللي رجّعته أكتر من البديل).` : `فرق عليه ${nf(-d)} ج.م (البديل أغلى من اللي رجّعته).`);
    }
    return { total, swapTotal };
  };

  if (init.invoice) {
    const inv = init.invoice;
    const box = host.querySelector('#ret-lines');
    const ls = inv.lines || [];
    if (ls.length) {
      box.innerHTML = '';
      for (const l of ls) {
        const wrap = document.createElement('div');
        wrap.innerHTML = rowHtml();
        const row = wrap.firstElementChild;
        row.querySelector('[data-f="item"]').value = l.item || '';
        row.querySelector('[data-f="qty"]').value = l.qty != null ? l.qty : '';
        row.querySelector('[data-f="price"]').value = l.price != null ? l.price : '';
        box.appendChild(row);
      }
    }
    const note = document.createElement('div');
    note.className = 'callout info';
    note.style.marginBottom = '10px';
    note.innerHTML = icon('info') + '<div>مرتجع على فاتورة ' + esc(inv.n) + ' — الكميات جاهزة من الفاتورة، عدّل اللي رجع بس.</div>';
    const body = host.querySelector('.modal-body');
    body.insertBefore(note, body.firstElementChild);
    const head = host.querySelector('.modal-head h3');
    if (head) head.textContent = 'مرتجع على فاتورة ' + inv.n;
  }
  recalc();
  host.addEventListener('click', (e) => {
    const tb = e.target.closest('#ret-type [data-type]');
    if (tb) { type = tb.dataset.type; paintType(); fillParties(null); return; }
    const mb = e.target.closest('#ret-method [data-method]');
    if (mb) { method = mb.dataset.method; paintMethod(); recalc(); return; }
    if (e.target.closest('[data-close]')) { host.remove(); return; }
    if (e.target.closest('#ret-add-line') || e.target.closest('#ret-add-swap')) {
      const swap = !!e.target.closest('#ret-add-swap');
      const wrap = document.createElement('div');
      wrap.innerHTML = rowHtml();
      const row = wrap.firstElementChild;
      host.querySelector(swap ? '#ret-swap-lines' : '#ret-lines').appendChild(row);
      row.querySelector('[data-f="item"]').focus();
      return;
    }
    if (e.target.closest('[data-del]')) {
      const box = e.target.closest('.lines');
      if (box.querySelectorAll('.line-row').length > 1) e.target.closest('.line-row').remove();
      recalc();
      return;
    }
    if (e.target.closest('#save-ret')) {
      const grab = (sel) => [...host.querySelectorAll(sel + ' .line-row')].map((r) => ({
        item: r.querySelector('[data-f="item"]').value.trim(),
        qty: parseFloat(r.querySelector('[data-f="qty"]').value) || 0,
        price: parseFloat(r.querySelector('[data-f="price"]').value) || 0,
        total: (parseFloat(r.querySelector('[data-f="qty"]').value) || 0) * (parseFloat(r.querySelector('[data-f="price"]').value) || 0),
      })).filter((l) => l.item && l.total);
      const lines = grab('#ret-lines');
      if (!lines.length) { toast('ضيف صنف وكمية وسعر الأول'); return; }
      const swapLines = method === 'swap' ? grab('#ret-swap-lines') : [];
      if (method === 'swap' && !swapLines.length) { toast('ضيف القطع البديلة اللي خدتها'); return; }
      const party = partyEl.value;
      if (!party) { toast('اختار الاسم الأول'); return; }
      const total = Math.round(lines.reduce((a, l) => a + l.total, 0) * 100) / 100;
      const swapTotal = Math.round(swapLines.reduce((a, l) => a + l.total, 0) * 100) / 100;
      const diff = Math.round((total - swapTotal) * 100) / 100;
      const no = nextReturnNo(type, party);   // معرّف داخلي فقط، مش بيتعرض كاسم للسجل
      JomlaSync.commit('return.add', { ret: {
        id: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        type, party, n: no, date: host.querySelector('#ret-date').value, method,
        lines, swapLines, total, swapTotal, diff,
        note: host.querySelector('#ret-note').value.trim(), savedAt: new Date().toISOString(),
        invId: init.invoice ? invKeyOf(init.invoice) : null,
        invNo: init.invoice ? init.invoice.n : null,
      } });
      host.remove();
      S.tab = 'returns';
      location.hash = type === 'sale' ? '#/customer/' + party : '#/supplier/' + party;
      route();
      toast(method === 'swap' ? 'اتحفظ الاستبدال في سجل المرتجعات' : 'اتحفظ المرتجع (فلوس رجعت) في السجل');
    }
  });
  host.addEventListener('input', (e) => {
    const it = e.target.closest('[data-f="item"]');
    if (it) {
      const p = priceFor(it.value);
      const row = it.closest('.line-row');
      const priceEl = row && row.querySelector('[data-f="price"]');
      if (p && priceEl && !priceEl.value) priceEl.value = p;
    }
    recalc();
  });
}

function invoiceNoFor(type, partyId) {
  if (!partyId) return '';
  const list = type === 'sale' ? (S.db.customers || []) : (S.db.suppliers || []);
  const p = list.find((x) => x.id === partyId);
  let max = 0;
  if (p && p.invoices) p.invoices.forEach((i) => { const n = parseFloat(i.n); if (n > max) max = n; });
  const adds = type === 'sale' ? addedSalesFor(partyId) : addedFor(partyId);
  (adds || []).forEach((i) => { const n = parseFloat(i.n); if (n > max) max = n; });
  return String(Math.floor(max) + 1);
}

function invKeyOf(row) {
  if (!row) return '';
  if (row.id) return row.id;
  return 'L' + (row.supplier || row.customer || '') + '|' + (row.savedAt || '') + '|' + (row.n === undefined || row.n === null ? '' : row.n);
}

function invoiceDuplicateNo(type, partyId, no, skipKey) {
  if (!partyId || !no) return null;
  const list = (type === 'sale' ? addedSalesFor(partyId) : addedFor(partyId)).filter((r) => invKeyOf(r) !== skipKey);
  const target = String(parseFloat(no));
  return list.find((r) => String(parseFloat(r.n)) === target) || null;
}

/* تعديل فاتورة موجودة: بنبعت السطر كامل بحالته الجديدة، والحساب بيتحسب من الحوادث */
function commitInvoiceEdit(kind, inv, patch) {
  const row = Object.assign({}, inv, patch, { editedAt: new Date().toISOString() });
  if (patch.lines) row.total = Math.round(patch.lines.reduce((a, l) => a + (l.total || 0), 0) * 100) / 100;
  JomlaSync.commit('invoice.edit', { type: kind, id: invKeyOf(inv), row: row });
  return row;
}

/* ---------- مسودة الفاتورة: بتتحفظ على الجهاز بس، مش على الحساب ولا على السيرفر ---------- */
const DRAFT_KEY = 'jomla2-draft-v1';
function readDraft() {
  try { const v = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); return v && v.at ? v : null; } catch (e) { return null; }
}
function writeDraft(d) { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch (e) {} }
function clearDraft() { try { localStorage.removeItem(DRAFT_KEY); } catch (e) {} }

function draftBanner() {
  const old = document.getElementById('draft-bar');
  if (old) old.remove();
  const d = readDraft();
  if (!d) return;
  const days = Math.floor((Date.now() - Date.parse(d.at)) / 86400000);
  const lines = d.lines || [];
  const tot = Math.round(lines.reduce((a, l) => a + ((l.qty || 0) * (l.price || 0)), 0) * 100) / 100;
  const bar = document.createElement('div');
  bar.id = 'draft-bar';
  bar.className = 'draft-bar';
  bar.innerHTML = `<div class="draft-tx">${icon('info')}<div><b>${d.mode === 'edit' ? 'في تعديل فاتورة مكنتش خلصته' : 'في فاتورة مكنتش خلصت'}</b>
      <span>${lines.length} بند · ${nf(tot)} ج.م${days >= 1 ? ' · من ' + days + ' يوم' : ' · النهارده'}${days > 3 ? ' — قديمة، راجعها الأول' : ''}</span></div></div>
    <div class="draft-acts"><button class="btn btn-sm btn-primary" id="draft-restore">رجّعها</button><button class="btn btn-sm" id="draft-drop">امسحها</button></div>`;
  document.body.appendChild(bar);
  bar.querySelector('#draft-restore').addEventListener('click', () => { bar.remove(); restoreDraft(d); });
  bar.querySelector('#draft-drop').addEventListener('click', () => {
    if (!confirm('تمسح المسودة دي؟ اللي كتبته فيها هيضيع.')) return;
    clearDraft(); bar.remove();
  });
}

function restoreDraft(d) {
  if (d.mode === 'edit' && d.editing) {
    const list = d.editing.kind === 'sale' ? addedSalesFor(d.editing.partyId) : addedFor(d.editing.partyId);
    const idxInList = list.findIndex((r) => invKeyOf(r) === d.editing.invKey);
    if (idxInList < 0) { toast('الفاتورة اللي كنت بتعدلها مش موجودة'); clearDraft(); return; }
    const party = (d.editing.kind === 'sale' ? S.db.customers : S.db.suppliers).find((x) => x.id === d.editing.partyId);
    if (!party) { clearDraft(); return; }
    openInvoiceModal({ edit: { kind: d.editing.kind, party: party, inv: list[idxInList] }, restore: d });
    return;
  }
  openInvoiceModal({ type: d.type, party: d.party, restore: d });
}

function openInvoicePayModal(kind, partyId, idx) {
  document.querySelectorAll('.modal').forEach((m) => m.remove());
  const f = findInvoice(kind, partyId, idx);
  if (!f) { toast('الفاتورة مش موجودة'); return; }
  const inv = f.inv;
  const total = inv.total || 0;
  const paid = typeof inv.paid === 'number' ? inv.paid : 0;
  const remain = Math.max(0, Math.round((total - paid) * 100) / 100);
  const host = document.createElement('div');
  host.className = 'modal';
  host.innerHTML = `
    <div class="modal-card" style="max-width:440px">
      <div class="modal-head"><h3 style="font-size:17px">دفعة على فاتورة ${esc(inv.n)}</h3>
        <button class="btn btn-icon btn-ghost" style="margin-inline-start:auto" data-close>✕</button></div>
      <div class="modal-body">
        <div class="card card-pad" style="background:#F8FAFC;margin-bottom:12px;font-size:13px">
          <div style="display:flex;justify-content:space-between"><span>إجمالي الفاتورة</span><b class="num">${nf(total)}</b></div>
          <div style="display:flex;justify-content:space-between;margin-top:6px"><span>مدفوع منها</span><b class="num">${nf(paid)}</b></div>
          <div style="display:flex;justify-content:space-between;margin-top:6px;color:var(--red)"><span>الباقي</span><b class="num">${nf(remain)}</b></div>
        </div>
        <div class="field"><label>المبلغ المدفوع</label><input id="ipay-amount" inputmode="decimal" value="${remain || ''}"></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <div class="field"><label>التاريخ</label><input type="date" id="ipay-date" value="${localToday()}"></div>
          <div class="field"><label>طريقة الدفع</label><select id="ipay-method"><option>كاش</option><option>فودافون كاش</option><option>إنستاباي</option><option>تحويل بنكي</option></select></div>
        </div>
        <div class="card card-pad" style="display:flex;justify-content:space-between;align-items:center">
          <span style="font-size:13px;color:var(--muted)">باقي الفاتورة بعد الدفعة</span><b class="num" id="ipay-after" style="font-size:18px">${nf(remain)}</b>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-primary" id="ipay-save">تأكيد الدفعة</button>
        <button class="btn" data-close>إلغاء</button>
      </div>
    </div>`;
  document.body.appendChild(host);
  const amtEl = host.querySelector('#ipay-amount');
  const afterEl = host.querySelector('#ipay-after');
  const recalc = () => {
    const a = Math.max(0, parseFloat(amtEl.value) || 0);
    const after = Math.round((total - Math.min(total, paid + a)) * 100) / 100;
    afterEl.textContent = nf(after);
    afterEl.style.color = after > 0 ? 'var(--red)' : 'var(--brandink)';
    return a;
  };
  recalc();
  amtEl.addEventListener('input', recalc);
  host.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) { host.remove(); return; }
    if (e.target.closest('#ipay-save')) {
      const a = recalc();
      if (!a) { toast('اكتب المبلغ'); return; }
      if (a > remain + 0.001) { toast('المبلغ أكبر من الباقي (' + nf(remain) + ')'); return; }
      if (!confirm('تسجيل دفعة ' + nf(a) + ' ج.م على فاتورة ' + inv.n + '؟ الباقي هيبقى ' + nf(Math.round((remain - a) * 100) / 100) + ' ج.م')) return;
      commitInvoiceEdit(kind, inv, { paid: Math.round((paid + a) * 100) / 100 });
      host.remove();
      route();
      toast('اتسجلت الدفعة وباقي الفاتورة اتحدّث');
    }
  });
}

function openLineModal(kind, partyId, idx, lineIdx) {
  document.querySelectorAll('.modal').forEach((m) => m.remove());
  const f = findInvoice(kind, partyId, idx);
  if (!f) { toast('الفاتورة مش موجودة'); return; }
  const lines = (f.inv.lines || []).map((l) => Object.assign({}, l));
  const line = lines[lineIdx];
  if (!line) { toast('البند مش موجود'); return; }
  const names = [...new Set(itemList().map((i) => i.item))].slice(0, 1200);
  const host = document.createElement('div');
  host.className = 'modal';
  host.innerHTML = `
    <div class="modal-card" style="max-width:440px">
      <div class="modal-head"><h3 style="font-size:17px">تعديل بند</h3>
        <button class="btn btn-icon btn-ghost" style="margin-inline-start:auto" data-close>✕</button></div>
      <div class="modal-body">
        <div class="field"><label>الصنف</label><input id="ln-item" list="item-opts" value="${esc(line.item || '')}"></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <div class="field"><label>الكمية</label><input id="ln-qty" inputmode="decimal" value="${line.qty != null ? line.qty : ''}"></div>
          <div class="field"><label>السعر</label><input id="ln-price" inputmode="decimal" value="${line.price != null ? line.price : ''}"></div>
        </div>
        <div class="card card-pad" style="display:flex;justify-content:space-between;align-items:center;background:#F8FAFC">
          <span style="font-size:13px;color:var(--muted)">إجمالي البند</span><b class="num" id="ln-total" style="font-size:19px">0</b>
        </div>
        <div class="t-sub" style="margin-top:10px">الفاتورة كلها هتتحدّث وحساب ${esc(f.party.name)} هيتظبط لوحده.</div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-primary" id="ln-save">حفظ التعديل</button>
        <button class="btn" data-close>إلغاء</button>
      </div>
      <datalist id="item-opts">${names.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
    </div>`;
  document.body.appendChild(host);
  const qEl = host.querySelector('#ln-qty'), pEl = host.querySelector('#ln-price'), tEl = host.querySelector('#ln-total');
  const recalc = () => { const t = (parseFloat(qEl.value) || 0) * (parseFloat(pEl.value) || 0); tEl.textContent = nf(t); return t; };
  recalc();
  host.addEventListener('input', recalc);
  host.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) { host.remove(); return; }
    if (e.target.closest('#ln-save')) {
      const item = host.querySelector('#ln-item').value.trim();
      const qty = parseFloat(qEl.value) || 0;
      const price = parseFloat(pEl.value) || 0;
      if (!item || !qty || !price) { toast('الصنف والكمية والسعر مطلوبين'); return; }
      lines[lineIdx] = { item: item, qty: qty, price: price, total: Math.round(qty * price * 100) / 100 };
      commitInvoiceEdit(kind, f.inv, { lines: lines });
      host.remove();
      route();
      toast('اتعدّل البند والفاتورة اتحدّثت');
    }
  });
}

function openInvoiceModal(opts) {
  document.querySelectorAll('.modal').forEach((m) => m.remove());

  const init = Object.assign({ type: 'purchase', party: null, lines: null, copyFrom: null, edit: null, restore: null }, opts || {});
  const editing = init.edit || null;
  const restore = init.restore || null;
  const today = localToday();
  const names = [...new Set(itemList().map((i) => i.item))].slice(0, 1200);
  let type = editing ? (editing.kind === 'sale' ? 'sale' : 'purchase') : (init.type === 'sale' ? 'sale' : 'purchase');
  const startLines = restore ? (restore.lines || []) : (editing ? (editing.inv.lines || []) : (init.lines || []));
  const lineRowHtml = (l) => `<div class="line-row">
      <span class="ln"></span>
      <input placeholder="الصنف" data-f="item" list="item-opts" value="${l && l.item ? esc(l.item) : ''}">
      <input placeholder="كمية" data-f="qty" inputmode="decimal" value="${l && l.qty != null ? l.qty : ''}">
      <input placeholder="سعر" data-f="price" inputmode="decimal" value="${l && l.price != null ? l.price : ''}">
      <input placeholder="إجمالي" data-f="total" readonly>
      <button class="x" data-del title="احذف البند">✕</button>
    </div>`;
  const host = document.createElement('div');
  host.className = 'modal';
  host.innerHTML = `
    <style>
      .invlines{counter-reset:ln}
      .invlines .line-row{grid-template-columns:22px 1fr 74px 96px 96px 34px}
      .invlines .line-row .ln{font-size:11.5px;color:var(--faint);text-align:center;font-variant-numeric:tabular-nums}
      .invlines .line-row .ln::before{counter-increment:ln;content:counter(ln)}
      .invhead{display:grid;grid-template-columns:22px 1fr 74px 96px 96px 34px;gap:8px;font-size:11px;color:var(--muted);font-weight:700;padding:0 0 6px}
      @media(max-width:560px){
        .invlines .line-row,.invhead{grid-template-columns:18px 1.25fr 40px 56px 56px 26px;gap:5px}
        .invhead{font-size:10px}
        .invlines .line-row input{height:36px;font-size:13px;padding:0 7px}
      }
      .addline-btn{width:100%;margin-top:8px;justify-content:center;border-style:dashed}
      @media(min-width:561px){.addline-btn{width:auto}}
      .invsum{display:flex;justify-content:space-between;align-items:center;background:#F8FAFC;border:1px solid var(--line);border-radius:14px;padding:12px 14px}
      .invwarn{display:none;margin-top:8px;font-size:12.5px;color:var(--red);background:var(--redsoft);border-radius:10px;padding:8px 10px;line-height:1.7}
      .modal-card .modal-foot{position:sticky;bottom:0;z-index:3;background:#FCFDFE}
      @media(max-width:560px){.modal-card .modal-foot .count{display:none}.modal-card .modal-foot #save-inv{flex:1}}
    </style>
    <div class="modal-card">
      <div class="modal-head"><h3 style="font-size:17px">${editing ? 'تعديل فاتورة ' + esc(editing.inv.n) : (init.copyFrom ? 'نسخة لفاتورة مبيعات' : 'فاتورة جديدة')}</h3>
        <button class="btn btn-icon btn-ghost" style="margin-inline-start:auto" data-close>✕</button></div>
      <div class="modal-body">
        ${init.copyFrom ? `<div class="callout info" style="margin-bottom:10px">${icon('info')}<div>الأصناف والكميات متنسخة من ${esc(init.copyFrom)}. الأسعار دي أسعار الشراء — عدّلها لسعر البيع، واختار العميل، وبعدها احفظ.</div></div>` : ''}
        ${editing ? '' : `<div class="field"><label>نوع الفاتورة</label>
          <div class="seg" id="inv-type">
            <button type="button" data-type="purchase">شراء من مستورد</button>
            <button type="button" data-type="sale">بيع لعميل</button>
          </div>
        </div>`}
        <div class="field"><label id="inv-party-label">المستورد اللي جبت منه</label>
          <select id="inv-party"></select>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <div class="field"><label>رقم الفاتورة</label><input id="inv-no" inputmode="numeric"></div>
          <div class="field"><label>التاريخ</label><input type="date" id="inv-date" value="${esc((restore && restore.date) || (editing ? (editing.inv.date || today) : today))}"></div>
        </div>
        <div class="field">
          <label>الأصناف <span class="count" id="inv-count"></span></label>
          <div class="invhead"><span>#</span><span>الصنف</span><span>الكمية</span><span>السعر</span><span>الإجمالي</span><span></span></div>
          <div class="lines invlines" id="lines"></div>
          <button class="btn btn-sm addline-btn" id="add-line">${icon('plus')} بند جديد</button>
          <div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap;align-items:center">
            <span class="count">Enter على آخر بند بيضيف سطر جديد</span>
          </div>
          ${editing ? '' : `<div class="field" style="margin-top:10px"><label>نسخ بنود من فاتورة قديمة (اختياري)</label><select id="inv-copy"><option value="">— من غير نسخ —</option></select></div>`}
          <div class="invwarn" id="inv-warn"></div>
        </div>
        <div class="field"><label>مدفوع من الفاتورة (اختياري)</label><input id="inv-paid" inputmode="decimal" placeholder="0" value="${restore && restore.paid ? restore.paid : (editing && editing.inv.paid ? editing.inv.paid : '')}"></div>
        <div class="invsum">
          <span style="font-size:13px;color:var(--muted)">إجمالي الفاتورة</span><b class="num" id="inv-total" style="font-size:20px">0</b>
        </div>
        <div class="t-sub" style="margin-top:10px">${editing ? 'التعديل بينزل على حساب المستورد على طول: المشتريات والباقي بيتحسبوا من جديد.' : 'كل البنود بتتحفظ مع بعض كفاتورة واحدة — احفظ مرة واحدة في الآخر.'}</div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-primary" id="save-inv">${editing ? 'حفظ التعديل' : 'حفظ الفاتورة'}</button>
        <button class="btn" data-cancel>إلغاء</button>
        <button class="btn" data-draft-drop title="مسح المسودة من غير حفظ">امسح المسودة</button>
        <span class="count" style="margin-inline-start:auto;align-self:center">على جهازك</span>
      </div>
      <datalist id="item-opts">${names.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
    </div>`;
  document.body.appendChild(host);

  const typeEls = host.querySelectorAll('#inv-type [data-type]');
  const partyEl = host.querySelector('#inv-party');
  const partyLabel = host.querySelector('#inv-party-label');
  const noEl = host.querySelector('#inv-no');
  const warnEl = host.querySelector('#inv-warn');
  const linesBox = host.querySelector('#lines');
  let noTouched = false;

  const addRow = (l) => { linesBox.insertAdjacentHTML('beforeend', lineRowHtml(l)); };

  const fillParties = (preset) => {
    const list = partiesFor(type);
    const blank = !preset && list.length > 1;
    partyEl.innerHTML = (blank ? `<option value="">اختار ${type === 'sale' ? 'العميل' : 'المستورد'}</option>` : '')
      + list.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
    if (preset && list.some((p) => p.id === preset)) partyEl.value = preset;
    partyLabel.textContent = type === 'sale' ? 'العميل اللي بعت له' : 'المستورد اللي جبت منه';
    if (!noTouched) noEl.value = invoiceNoFor(type, partyEl.value);
    fillCopy(partyEl.value);
  };
  const fillCopy = (partyId) => {
    const sel = host.querySelector('#inv-copy');
    if (!sel) return;
    const list = partyId ? (type === 'sale' ? addedSalesFor(partyId) : addedFor(partyId)) : [];
    sel.innerHTML = '<option value="">— من غير نسخ —</option>' + list.slice().reverse().map((r) => `<option value="${esc(invKeyOf(r))}">فاتورة ${esc(r.n)} · ${r.date ? dateAr(r.date) : ''} · ${nf(r.total)} ج.م · ${(r.lines || []).length} بند</option>`).join('');
    sel.disabled = !list.length;
  };
  const paintType = () => { typeEls.forEach((b) => b.classList.toggle('on', b.dataset.type === type)); };

  paintType();
  fillParties(editing ? editing.party.id : init.party);
  if (editing) { noEl.value = editing.inv.n; noTouched = true; }
  if (restore && restore.no) { noEl.value = restore.no; noTouched = true; }

  (startLines.length ? startLines : [null]).forEach((l) => addRow(l));

  const recalc = () => {
    let sum = 0, count = 0;
    linesBox.querySelectorAll('.line-row').forEach((r) => {
      const q = parseFloat(r.querySelector('[data-f="qty"]').value) || 0;
      const p = parseFloat(r.querySelector('[data-f="price"]').value) || 0;
      const tot = q * p;
      r.querySelector('[data-f="total"]').value = tot ? NF.format(tot) : '';
      if (r.querySelector('[data-f="item"]').value.trim() && tot) count++;
      sum += tot;
    });
    host.querySelector('#inv-total').textContent = nf(sum);
    host.querySelector('#inv-count').textContent = count ? '(' + count + ' بند)' : '';
    const btn = host.querySelector('#save-inv');
    btn.textContent = (editing ? 'حفظ التعديل' : 'حفظ الفاتورة') + (count ? ' · ' + count + ' بند · ' + nf(sum) + ' ج.م' : '');
    const dup = invoiceDuplicateNo(type, partyEl.value, parseFloat(noEl.value), editing ? invKeyOf(editing.inv) : null);
    warnEl.style.display = dup ? 'block' : 'none';
    if (dup) warnEl.textContent = 'في فاتورة تانية بنفس الرقم (' + nf(dup.n) + ') لنفس ' + (type === 'sale' ? 'العميل' : 'المستورد') + ' — غيّر الرقم، أو سيب الترقيم التلقائي وهو هيكمّل لوحده.';
    return sum;
  };

  const draftNow = () => {
    const lines = [...linesBox.querySelectorAll('.line-row')].map((r) => ({
      item: r.querySelector('[data-f="item"]').value.trim(),
      qty: parseFloat(r.querySelector('[data-f="qty"]').value) || 0,
      price: parseFloat(r.querySelector('[data-f="price"]').value) || 0,
    })).filter((l) => l.item || l.qty || l.price);
    const d = {
      at: new Date().toISOString(),
      mode: editing ? 'edit' : 'new',
      type: type,
      party: partyEl.value || null,
      no: noEl.value || '',
      date: host.querySelector('#inv-date').value || '',
      paid: host.querySelector('#inv-paid').value || '',
      lines: lines,
      editing: editing ? { kind: editing.kind, partyId: editing.party.id, invKey: invKeyOf(editing.inv), n: editing.inv.n } : null,
    };
    if (!lines.length && !d.party) { clearDraft(); return; }
    writeDraft(d);
  };
  partyEl.addEventListener('change', () => { if (!noTouched) noEl.value = invoiceNoFor(type, partyEl.value); fillCopy(partyEl.value); recalc(); draftNow(); });
  const copySel = host.querySelector('#inv-copy');
  if (copySel) {
    copySel.addEventListener('change', () => {
      const key = copySel.value;
      if (!key) return;
      const list = type === 'sale' ? addedSalesFor(partyEl.value) : addedFor(partyEl.value);
      const src = list.find((r) => invKeyOf(r) === key);
      if (!src) return;
      linesBox.innerHTML = '';
      (src.lines || []).forEach((l) => addRow(l));
      if (!(src.lines || []).length) addRow(null);
      recalc();
      toast('اتنسخت بنود فاتورة ' + src.n + ' — عدّل الأسعار والكميات زي ما تحب');
    });
  }
  noEl.addEventListener('input', () => { noTouched = true; recalc(); });
  recalc();

  linesBox.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const row = e.target.closest('.line-row');
    if (!row) return;
    e.preventDefault();
    const rows = [...linesBox.querySelectorAll('.line-row')];
    if (rows[rows.length - 1] === row) {
      addRow(null);
      const fresh = linesBox.querySelector('.line-row:last-child');
      if (fresh) fresh.querySelector('[data-f="item"]').focus();
    } else {
      const next = row.nextElementSibling;
      if (next) next.querySelector('[data-f="item"]').focus();
    }
    recalc();
  });

  host.addEventListener('click', (e) => {
    const tb = e.target.closest('#inv-type [data-type]');
    if (tb) { type = tb.dataset.type; paintType(); fillParties(null); return; }
    if (e.target.closest('[data-cancel]')) {
      if (confirm('تلغي الفاتورة؟ المسودة اللي كتبتها هتتشال.')) { clearDraft(); host.remove(); }
      return;
    }
    if (e.target.closest('[data-draft-drop]')) {
      if (confirm('تمسح المسودة؟ مفيش أي حاجة هتتسجل على حساب حد.')) { clearDraft(); host.remove(); }
      return;
    }
    if (e.target.closest('[data-close]')) { draftNow(); host.remove(); toast('اتحفظت مسودة على الجهاز — هتلاقيها لما ترجع'); return; }
    if (e.target.closest('#add-line')) {
      addRow(null);
      const fresh = linesBox.querySelector('.line-row:last-child');
      if (fresh) fresh.querySelector('[data-f="item"]').focus();
      return;
    }
    if (e.target.closest('[data-del]')) {
      const rows = linesBox.querySelectorAll('.line-row');
      if (rows.length > 1) e.target.closest('.line-row').remove();
      else linesBox.querySelectorAll('input').forEach((i) => { if (!i.readOnly) i.value = ''; });
      recalc();
      draftNow();
      return;
    }
    if (e.target.closest('#save-inv')) {
      const saveBtn = host.querySelector('#save-inv');
      if (saveBtn.disabled) return;
      saveBtn.disabled = true;
      const unlock = () => { saveBtn.disabled = false; };
      const lines = [...linesBox.querySelectorAll('.line-row')].map((r) => ({
        item: r.querySelector('[data-f="item"]').value.trim(),
        qty: parseFloat(r.querySelector('[data-f="qty"]').value) || 0,
        price: parseFloat(r.querySelector('[data-f="price"]').value) || 0,
        total: (parseFloat(r.querySelector('[data-f="qty"]').value) || 0) * (parseFloat(r.querySelector('[data-f="price"]').value) || 0),
      })).filter((l) => l.item && l.total);
      if (!lines.length) { toast('ضيف صنف وكمية وسعر الأول'); unlock(); return; }
      const party = partyEl.value;
      if (!party) { toast('اختار الاسم الأول'); unlock(); return; }
      const total = Math.round(lines.reduce((a, l) => a + l.total, 0) * 100) / 100;
      const paid = parseFloat(host.querySelector('#inv-paid').value) || 0;
      const typedNo = parseFloat(noEl.value);
      const no = typedNo || parseFloat(invoiceNoFor(type, party)) || 1;
      const dup = invoiceDuplicateNo(type, party, no, editing ? invKeyOf(editing.inv) : null);
      if (dup) { toast('في فاتورة تانية بنفس الرقم — غيّر الرقم الأول'); noEl.focus(); unlock(); return; }
      const date = host.querySelector('#inv-date').value || today;
      if (editing) {
        const patch = { lines: lines, total: total, paid: paid, date: date, n: no };
        if (type === 'sale') { patch.customer = party; patch.supplier = null; } else { patch.supplier = party; patch.customer = null; }
        commitInvoiceEdit(type, editing.inv, patch);
        clearDraft();
        host.remove();
        route();
        toast('اتعدلت الفاتورة وحساب المستورد اتظبط');
        return;
      }
      const row = { id: JomlaSync.uid(), n: no, date: date, lines: lines, total: total, paid: paid, savedAt: new Date().toISOString() };
      if (type === 'sale') row.customer = party; else row.supplier = party;
      JomlaSync.commit('invoice.add', { type: type, row: row });
      clearDraft();
      host.remove();
      const prow = (type === 'sale' ? S.db.customers : S.db.suppliers).find((x) => x.id === party);
      const addedList = type === 'sale' ? addedSalesFor(party) : addedFor(party);
      const newIdx = (prow ? prow.invoices.length : 0) + Math.max(0, addedList.length - 1);
      location.hash = '#/invoice/' + type + '/' + party + '/' + newIdx;
      route();
      toast(type === 'sale' ? 'اتحفظت فاتورة البيع، ونزلت على حساب العميل' : 'اتحفظت فاتورة الشراء، ونزلت على حساب المستورد');
    }
  });
  host.addEventListener('input', (e) => {
    const it = e.target.closest('[data-f="item"]');
    if (it) {
      const p = priceFor(it.value);
      const row = it.closest('.line-row');
      const priceEl = row && row.querySelector('[data-f="price"]');
      if (p && priceEl && !priceEl.value) priceEl.value = p;
    }
    recalc();
    draftNow();
  });
  host.addEventListener('change', () => draftNow());
  if (restore) draftNow();
}

function persist() {
  /* الحوادث هي المصدر، والسطور المستخرجة منها بتتخزن ككاش على الجهاز */
  try {
    localStorage.setItem('jomla-cache-added', JSON.stringify(S.added));
    localStorage.setItem('jomla-cache-sales', JSON.stringify(S.addedSales));
    localStorage.setItem('jomla-cache-returns', JSON.stringify(S.addedReturns));
  } catch (e) {}
}
function applySyncState(st) {
  S.added = st.added || [];
  S.addedSales = st.addedSales || [];
  S.addedReturns = st.addedReturns || [];
  S.payments = st.payments || [];
  S.itemEdits = st.itemEdits || {};
  S.newItems = st.newItems || [];
}
function loadState() { applySyncState(JomlaSync.state()); }
function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

/* ---------- crypto gate ---------- */
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function decryptPayload(enc, password) {
  const encd = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey('raw', encd.encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64(enc.salt), iterations: enc.iter, hash: 'SHA-256' },
    keyMaterial, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(enc.iv) }, key, b64(enc.ct));
  return JSON.parse(new TextDecoder().decode(plain));
}

function showGate(allowSkip) {
  const g = document.getElementById('gate');
  if (!g) return;
  if (allowSkip) ensureGateSkip();
  g.style.display = '';
  const un = $('#un');
  if (un) { try { un.focus(); } catch (e) {} }
}

function ensureGateSkip() {
  const card = document.querySelector('#gate .gate-card');
  if (!card || document.getElementById('gate-skip')) return;
  const b = document.createElement('button');
  b.type = 'button'; b.id = 'gate-skip';
  b.textContent = 'بعدين — افتح البيانات اللي على الجهاز';
  b.style.cssText = 'margin-top:10px;width:100%;background:none;border:0;color:#64748B;font-family:inherit;font-size:13px;cursor:pointer;padding:6px';
  b.addEventListener('click', function () {
    const g = document.getElementById('gate');
    if (g) g.style.display = 'none';
    boot();
  });
  card.appendChild(b);
}

async function onGateSubmit(e) {
  e.preventDefault();
  const form = $('#gate-form');
  const un = $('#un'), pw = $('#pw'), err = $('#gate-error');
  if (err) err.hidden = true;
  const btn = form && form.querySelector('button[type="submit"]');
  if (btn) { btn.disabled = true; btn.textContent = 'بفتح…'; }
  try {
    await JomlaSync.login(un.value, pw.value);
    /* البيانات بتيجي من السيرفر بعد الدخول — مفيش نسخة عامة على الموقع */
    S.db = await loadBook();
    if (window.__jomlaBooted) { JomlaSync.start(); location.reload(); return; }
    const g = document.getElementById('gate');
    if (g) g.style.display = 'none';
    boot();
  } catch (ex) {
    const msg = String((ex && ex.message) || '');
    if (err) {
      err.textContent = msg === 'bad_credentials' ? 'اسم المستخدم أو كلمة السر غلط' : (msg === 'مفيش نت' ? 'محتاج نت أول مرة عشان تفتح على الجهاز ده' : ('مش عارف أفتح: ' + msg));
      err.hidden = false;
    }
    if (btn) { btn.disabled = false; btn.textContent = 'فتح الحساب'; }
    if (pw) pw.select();
  }
}

async function start() {
  JomlaSync.init();
  const form = $('#gate-form');
  const un = $('#un');
  const statusEl = $('#gate-status');
  if (!JomlaSync.status().server && statusEl) statusEl.textContent = 'السيرفر لسه مش متظبط';
  if (form) form.addEventListener('submit', onGateSubmit);

  const cached = JomlaSync.cachedDb();
  if (cached) {
    S.db = cached;
    /* الجهاز اللي مش مسجل: الڤورم بتاع الدخول بيتفتح فوق البيانات المحفوظة، وفيه «بعدين» */
    if (JomlaSync.hasSession && JomlaSync.hasSession()) return boot();
    boot();                    /* البيانات تفضل ظاهرة ورا كارت الدخول */
    return showGate(true);
  }

  /* لو الجهاز داخل قبل كده، نجيب البيانات من السيرفر على طول من غير ما نسأل تاني */
  if (JomlaSync.hasSession && JomlaSync.hasSession()) {
    if (statusEl) statusEl.textContent = 'بجدد الدخول…';
    try { await JomlaSync.refreshNow(); } catch (e) {}
    try {
      S.db = await loadBook();
      if (S.db) return boot();
    } catch (ex) {}
  }
  if (statusEl) statusEl.textContent = 'اكتب اسم المستخدم وكلمة السر';
  showGate(false);
}

function boot() {
  if (window.__jomlaBooted) return;
  window.__jomlaBooted = true;
  const g = document.getElementById('gate');
  if (g) g.style.display = 'none';
  loadState();
  applyReturnsReset();
  renderShell();
  draftBanner();
  JomlaSync.onChange(function (st) {
    applySyncState(st);
    applyReturnsReset();
    // متعملش إعادة رسم غير لما البيانات نفسها تتغير (عشان الصفحة متقفزش وانت بتقرا)
    const sigOf = (list) => (list || []).map((r) => (r.total || 0) + ':' + (r.editedAt || '')).join(',');
    const sig = JSON.stringify([
      (st.added || []).length, (st.addedSales || []).length, (st.addedReturns || []).length, (st.payments || []).length,
      Object.keys(st.itemEdits || {}).length, (st.newItems || []).length,
      sigOf(st.added), sigOf(st.addedSales)
    ]);
    if (sig === S.lastSig) return;
    S.lastSig = sig;
    if (document.getElementById('view')) route();
  });
  JomlaSync.start();
  if (!location.hash) location.hash = '#/home';
  route();
  bind();
  if (new URLSearchParams(location.search).get('demo') === 'invoice') openInvoiceModal({ type: 'purchase', party: 'khaled' });
}

start();

/* مخرج آمن من أي مودال: Esc أو دوسة برّه الكارت */
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const ms = document.querySelectorAll('.modal');
  if (ms.length) ms[ms.length - 1].remove();
});
document.addEventListener('click', (e) => {
  if (e.target && e.target.classList && e.target.classList.contains('modal')) e.target.remove();
});
/* المزيد sheet */
document.addEventListener('click', (e) => {
  if (!e.target.closest) return;
  if (e.target.closest('[data-more]')) { setMoreSheet(!$('#more-sheet') || !$('#more-sheet').classList.contains('on')); return; }
  if (e.target.closest('[data-sheet-close]')) { closeMoreSheet(); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMoreSheet();
});
window.addEventListener('hashchange', () => closeMoreSheet());


/* ---- سطر النسخة وحالة التحديث (للاطمئنان بس — التحديث بيحصل لوحده) ---- */
function updWhen(ts) {
  if (!ts) return 'لسه ما اتعملش';
  var d = new Date(ts), now = new Date();
  var hm = d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
  var sameDay = d.toDateString() === now.toDateString();
  var y = new Date(now.getTime() - 86400000);
  if (sameDay) return 'النهاردة ' + hm;
  if (d.toDateString() === y.toDateString()) return 'امبارح ' + hm;
  return d.toLocaleDateString('ar-EG') + ' ' + hm;
}
function updText(info) {
  if (!info) return '';
  var v = info.version ? ('النسخة ' + info.version) : '';
  var when = 'آخر فحص للتحديث: ' + updWhen(info.checkedAt);
  var state;
  if (info.phase === 'downloading') state = 'فيه تحديث ' + (info.latest || '') + ' بينزل دلوقتي…';
  else if (info.phase === 'ready') state = 'تحديث ' + (info.latest || '') + ' نزل وهيتثبت لما تقفل البرنامج';
  else if (info.phase === 'checking') state = 'بيفحص دلوقتي…';
  else if (info.phase === 'error') state = 'آخر فحص مش راضي يوصل للسيرفر';
  else if (info.phase === 'current') state = 'محدّث';
  else state = 'مستني أول فحص';
  return v + ' — ' + when + ' — ' + state;
}
function updPaint() {
  var el = document.getElementById('upd-line');
  if (!el || !window.mezobook || !window.mezobook.updateInfo) return;
  window.mezobook.updateInfo().then(function (info) {
    var e = document.getElementById('upd-line');
    if (e && info) e.textContent = updText(info);
  }).catch(function () {});
}
if (window.mezobook && window.mezobook.updateInfo) {
  setInterval(updPaint, 30000);
  document.addEventListener('click', function () { setTimeout(updPaint, 60); }, true);
}



/* ---- شريط التحديث: يدوي بالكامل — مفيش تثبيت من غير ما يدوس ---- */
function mbUpdBarSet(info) {
  var el = document.getElementById('mb-updbar');
  if (!el) {
    el = document.createElement('div');
    el.id = 'mb-updbar';
    el.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483000;background:#0E6F5C;color:#fff;font:600 12.5px/1.5 system-ui,-apple-system,sans-serif;padding:7px 12px;text-align:center;transform:translateY(120%);transition:transform .25s ease;box-shadow:0 -1px 6px rgba(15,23,42,.12)';
    document.body.appendChild(el);
  }
  var txt = '', show = false, hideAfter = 0, clickable = false;
  if (info) {
    if (info.phase === 'ready') { txt = 'فيه نسخة جديدة — اضغط تحديث'; show = true; clickable = true; }
    else if (info.phase === 'downloading') { txt = 'بينزّل النسخة الجديدة…'; show = true; }
    else if (info.phase === 'failed') { txt = 'التحديث محتاج يتعمل بإيدك — اضغط هنا'; show = true; clickable = true; }
  }
  el.dataset.clickable = clickable ? '1' : '';
  el.style.cursor = clickable ? 'pointer' : 'default';
  el.style.pointerEvents = clickable ? 'auto' : 'none';
  if (show) { el.textContent = txt; el.style.transform = 'translateY(0)'; }
  /* مفيش تحديث = مفيش عنصر خالص (مش مخفي — بيتشال من الصفحة) */
  else if (el.parentNode) { try { el.parentNode.removeChild(el); } catch (e) {} }
  if (hideAfter) setTimeout(function () { try { el.style.transform = 'translateY(120%)'; } catch (e) {} }, hideAfter);
}
function mbUpdClick() {
  var el = document.getElementById('mb-updbar');
  if (!el || el.dataset.clickable !== '1' || !window.mezobook) return;
  var txt = el.textContent || '';
  if (txt.indexOf('بإيدك') >= 0) { try { window.mezobook.openPage(); } catch (e) {} return; }
  el.textContent = 'جاري التحديث… هيفتح لوحده بعد لحظات';
  el.dataset.clickable = '';
  el.style.pointerEvents = 'none';
  try { window.mezobook.applyUpdate(); } catch (e) {}
}
function mbUpdSeen(info) {
  if (!info || !info.version) return;
  try {
    var seen = localStorage.getItem('mb-seen-ver');
    if (seen !== info.version) {
      localStorage.setItem('mb-seen-ver', info.version);
      if (seen) {
        mbUpdBarSet(null);
        var el = document.getElementById('mb-updbar');
        if (el) {
          el.textContent = 'اتحدّث للنسخة ' + info.version;
          el.style.transform = 'translateY(0)';
          setTimeout(function () { try { el.style.transform = 'translateY(120%)'; } catch (e) {} }, 10000);
        }
      }
    }
  } catch (e) {}
}
function mbUpdPaint() {
  if (!window.mezobook || !window.mezobook.updateInfo) return;
  window.mezobook.updateInfo().then(function (info) {
    mbUpdSeen(info);
    if (document.getElementById('mb-updbar') && document.getElementById('mb-updbar').dataset.hold === '1') return;
    mbUpdBarSet(info);
  }).catch(function () {});
}
if (window.mezobook && window.mezobook.updateInfo) {
  try { window.showUpdateBar = function () {}; } catch (e) {}
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('#mb-updbar') : null;
    if (el) { e.preventDefault(); mbUpdClick(); }
  }, true);
  setTimeout(mbUpdPaint, 1500);
  setInterval(mbUpdPaint, 30000);
}
