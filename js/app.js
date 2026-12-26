// UI for Cash in hand. All data goes through window.Store (js/store.js).
(function () {
  'use strict';

  var CATS = [
    { id: 'groceries', name: 'Groceries', v: '--c1' },
    { id: 'dining', name: 'Eating out', v: '--c2' },
    { id: 'bills', name: 'Rent & bills', v: '--c3' },
    { id: 'transport', name: 'Transport', v: '--c4' },
    { id: 'health', name: 'Health', v: '--c5' },
    { id: 'fun', name: 'Fun', v: '--c6' },
    { id: 'shopping', name: 'Shopping', v: '--c7' },
    { id: 'other', name: 'Other', v: '--c8' },
  ];
  var CAT = {}; CATS.forEach(function (c) { CAT[c.id] = c; });
  var USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  var USD0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

  /* ---------- helpers ---------- */
  function money(c) { return USD.format(c / 100); }
  function $(id) { return document.getElementById(id); }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function dstr(d) { return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  function todayStr() { return dstr(new Date()); }
  function shiftMonth(k, n) { var a = k.split('-').map(Number); var d = new Date(a[0], a[1] - 1 + n, 1); return d.getFullYear() + '-' + p2(d.getMonth() + 1); }
  function daysIn(k) { var a = k.split('-').map(Number); return new Date(a[0], a[1], 0).getDate(); }
  function monthLabel(k) { var a = k.split('-').map(Number); return new Date(a[0], a[1] - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }); }
  function monthName(k) { var a = k.split('-').map(Number); return new Date(a[0], a[1] - 1, 1).toLocaleDateString('en-US', { month: 'long' }); }
  function dayLabel(s) {
    if (s === todayStr()) return 'Today';
    var y = new Date(); y.setDate(y.getDate() - 1);
    if (s === dstr(y)) return 'Yesterday';
    var a = s.split('-').map(Number);
    return new Date(a[0], a[1] - 1, a[2]).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  }
  function parseCents(s) {
    var t = String(s).replace(/[$,\s]/g, '');
    if (!/^\d*\.?\d{0,2}$/.test(t) || t === '' || t === '.') return null;
    var c = Math.round(parseFloat(t) * 100);
    return isFinite(c) && c <= 1e10 ? c : null;
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function show(screen) {
    ['screen-loading', 'screen-setup', 'screen-signin', 'screen-denied', 'screen-app'].forEach(function (id) { $(id).hidden = id !== screen; });
  }
  function cacheGet(k) { try { var v = localStorage.getItem('cih:' + k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function cacheSet(k, v) { try { localStorage.setItem('cih:' + k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } }

  var S = {
    me: null, members: {}, month: todayStr().slice(0, 7),
    budgets: new Map(), exp: [],
    loaded: false, offlineAt: null, saving: false, editing: null, delArmed: false,
  };
  var unsub = null, reloadT = null, loadSeq = 0;

  /* ---------- category chips ---------- */
  function buildChips(box, prefix) {
    CATS.forEach(function (c, i) {
      var id = prefix + '-cat-' + c.id;
      var inp = el('input'); inp.type = 'radio'; inp.name = prefix + '-cat'; inp.id = id; inp.value = c.id; if (i === 0) inp.checked = true;
      var lab = el('label'); lab.htmlFor = id; lab.style.setProperty('--dot', 'var(' + c.v + ')');
      lab.appendChild(el('i')); lab.appendChild(document.createTextNode(c.name));
      box.appendChild(inp); box.appendChild(lab);
    });
  }
  function getCat(prefix) { var r = document.querySelector('input[name="' + prefix + '-cat"]:checked'); return r ? r.value : 'other'; }
  function setCat(prefix, id) { var r = $(prefix + '-cat-' + (CAT[id] ? id : 'other')); if (r) r.checked = true; }

  /* ---------- toast ---------- */
  var toastT = null;
  function toast(msg, bad) {
    var t = $('toast'); t.textContent = msg; t.className = 'toast on' + (bad ? ' bad' : '');
    clearTimeout(toastT); toastT = setTimeout(function () { t.className = 'toast'; }, 2600);
  }
  function errMsg(e) {
    if (!navigator.onLine) return 'You’re offline. Connect and try again.';
    if (e && (e.code === '42501' || e.status === 401 || e.status === 403)) return 'You don’t have access to change this budget.';
    return 'Couldn’t save. Check your connection and try again.';
  }
  async function run(fn) {
    if (S.saving) return false;
    S.saving = true;
    try { await fn(); return true; }
    catch (e) { console.error(e); toast(errMsg(e), true); return false; }
    finally { S.saving = false; }
  }

  /* ---------- data ---------- */
  function cleanExp(r) {
    return {
      id: r.id,
      date: /^\d{4}-\d{2}-\d{2}$/.test(r.spent_on) ? r.spent_on : S.month + '-01',
      amount: Math.round(Number(r.amount_cents)) || 0,
      cat: CAT[r.category] ? r.category : 'other',
      note: typeof r.note === 'string' ? r.note : '',
      by: typeof r.created_by_email === 'string' ? r.created_by_email : '',
      at: Date.parse(r.created_at) || 0,
    };
  }
  async function loadData() {
    var seq = ++loadSeq, m = S.month;
    try {
      var res = await Promise.all([Store.budgets(), Store.monthExpenses(m)]);
      if (seq !== loadSeq) return;
      S.budgets = new Map(res[0].map(function (b) { return [b.month, Math.round(Number(b.amount_cents))]; }));
      S.exp = res[1].map(cleanExp);
      S.loaded = true; S.offlineAt = null;
      cacheSet('month:' + m, { budgets: res[0], exp: res[1], at: Date.now() });
    } catch (e) {
      if (seq !== loadSeq) return;
      console.error(e);
      var c = cacheGet('month:' + m);
      if (c) {
        S.budgets = new Map(c.budgets.map(function (b) { return [b.month, Math.round(Number(b.amount_cents))]; }));
        S.exp = c.exp.map(cleanExp);
        S.offlineAt = c.at;
      } else {
        S.exp = []; S.offlineAt = -1;
      }
      S.loaded = true;
    }
    render();
  }
  function scheduleReload() { clearTimeout(reloadT); reloadT = setTimeout(loadData, 300); }
  function setMonth(m) { S.month = m; S.loaded = false; S.exp = []; render(); loadData(); }

  // The name shown next to an expense. Everyone sees the same name for the same person,
  // so names that only make sense to one reader ("You", "Partner") fall back to the email's first part.
  function memberName(email, displayName) {
    var n = String(displayName || '').trim();
    return !n || /^(you|me|partner)$/i.test(n) ? email.split('@')[0] : n;
  }
  function whoLabel(email) { return email ? S.members[email] || memberName(email) : ''; }
  // "(A) Added by Alex". The badge style depends on the member's place in the list, so it matches on every phone.
  function addedBy(email) {
    var name = whoLabel(email), box = el('span', 'by');
    if (!name) return box;
    var badge = el('span', 'av', Array.from(name)[0].toUpperCase());
    badge.setAttribute('aria-hidden', 'true');
    if (Object.keys(S.members).sort().indexOf(email) % 2 === 1) badge.classList.add('alt');
    box.appendChild(badge); box.appendChild(el('span', null, 'Added by ' + name));
    return box;
  }

  /* ---------- render ---------- */
  function totals() {
    var spent = 0, by = {};
    S.exp.forEach(function (x) { spent += x.amount; by[x.cat] = (by[x.cat] || 0) + x.amount; });
    return { spent: spent, by: by };
  }

  function renderHero() {
    var b = S.budgets.get(S.month), t = totals();
    var amt = $('hero-amount'), lab = $('hero-label'), pill = $('hero-pill'), bar = $('hero-bar'), foot = $('hero-foot'),
      setup = $('hero-setup'), note = $('hero-note'), edit = $('hero-edit');
    amt.classList.remove('over');
    pill.hidden = true; bar.hidden = true; foot.hidden = true; setup.hidden = true; note.hidden = true; edit.hidden = true;
    lab.textContent = 'Left to spend';

    if (S.offlineAt) {
      note.hidden = false;
      note.textContent = S.offlineAt > 0
        ? 'Offline. Showing what this phone saved at ' + new Date(S.offlineAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + '.'
        : 'Can’t reach your budget. Check your connection.';
    }
    if (!S.loaded || (S.offlineAt === -1)) { amt.textContent = S.loaded ? '—' : '…'; return; }
    if (b == null) {
      amt.textContent = '—';
      lab.textContent = 'No budget for ' + monthName(S.month) + ' yet';
      setup.hidden = false;
      var prevB = S.budgets.get(shiftMonth(S.month, -1));
      $('hero-setup-text').textContent = prevB != null
        ? 'Last month you had ' + money(prevB) + '. Set this month’s amount and the number above will count down as you add expenses.'
        : 'Enter how much money you have for this month. The number above will count down as you add expenses.';
      return;
    }
    var left = b - t.spent;
    if (left < 0) { lab.textContent = 'Over budget by'; amt.textContent = money(-left); amt.classList.add('over'); }
    else amt.textContent = money(left);

    var s = left < 0 ? 'bad' : (b > 0 && left / b <= 0.15) ? 'warn' : (b === 0 && t.spent > 0) ? 'bad' : 'good';
    pill.hidden = false; pill.dataset.s = s;
    pill.lastChild.textContent = s === 'bad' ? 'Over budget' : s === 'warn' ? 'Running low' : 'On track';
    bar.hidden = false; bar.dataset.s = s;
    var frac = b > 0 ? Math.min(1, t.spent / b) : (t.spent > 0 ? 1 : 0);
    $('hero-fill').style.width = (frac * 100).toFixed(1) + '%';
    foot.hidden = false;
    var sub = $('hero-sub'); sub.textContent = '';
    sub.appendChild(el('b', null, money(t.spent))); sub.appendChild(document.createTextNode(' spent of ' + money(b)));
    var pace = $('hero-pace'); pace.textContent = '';
    if (S.month === todayStr().slice(0, 7) && left > 0) {
      var dl = daysIn(S.month) - Number(todayStr().slice(8)) + 1;
      pace.appendChild(document.createTextNode('About '));
      pace.appendChild(el('b', null, USD0.format(Math.floor(left / 100 / dl))));
      pace.appendChild(document.createTextNode(dl === 1 ? ' left for today' : ' a day for ' + dl + ' days'));
    }
    edit.hidden = false;
  }

  function renderBreakdown() {
    var t = totals(), ul = $('cats'); ul.textContent = '';
    var rows = CATS.map(function (c) { return { c: c, v: t.by[c.id] || 0 }; })
      .filter(function (r) { return r.v > 0; }).sort(function (a, b) { return b.v - a.v; });
    $('cats-empty').hidden = rows.length > 0 || !S.loaded;
    $('cat-total').textContent = rows.length ? money(t.spent) + ' total' : '';
    rows.forEach(function (r) {
      var li = el('li', 'cat'); li.style.setProperty('--dot', 'var(' + r.c.v + ')');
      var row = el('div', 'cat-row');
      row.appendChild(el('i')); row.appendChild(el('b', null, r.c.name));
      row.appendChild(el('span', null, money(r.v)));
      row.appendChild(el('em', null, Math.round(r.v / t.spent * 100) + '%'));
      var tr = el('div', 'track'), f = el('div'); f.style.width = (r.v / t.spent * 100).toFixed(1) + '%'; tr.appendChild(f);
      li.appendChild(row); li.appendChild(tr); ul.appendChild(li);
    });
  }

  function sortItems(a) { return a.slice().sort(function (x, y) { return x.date < y.date ? 1 : x.date > y.date ? -1 : y.at - x.at; }); }

  function renderList() {
    var box = $('list'); box.textContent = '';
    var items = sortItems(S.exp);
    $('list-empty').hidden = items.length > 0 || !S.loaded;
    $('list-count').textContent = items.length ? items.length + (items.length === 1 ? ' expense' : ' expenses') : '';
    var groups = [], cur = null;
    items.forEach(function (x) {
      if (!cur || cur.date !== x.date) { cur = { date: x.date, sum: 0, items: [] }; groups.push(cur); }
      cur.sum += x.amount; cur.items.push(x);
    });
    groups.forEach(function (g) {
      var day = el('div', 'day');
      var h = el('div', 'day-head'); h.appendChild(el('span', null, dayLabel(g.date))); h.appendChild(el('span', 'num', money(g.sum)));
      day.appendChild(h);
      g.items.forEach(function (x) {
        var b = el('button', 'exp'); b.type = 'button';
        b.style.setProperty('--dot', 'var(' + CAT[x.cat].v + ')');
        b.appendChild(el('span', 'dot'));
        var t = el('span', 't');
        t.appendChild(el('b', null, x.note || CAT[x.cat].name));
        if (x.note) t.appendChild(el('small', null, CAT[x.cat].name)); // without a note the title already is the category
        t.appendChild(addedBy(x.by));
        b.appendChild(t);
        b.appendChild(el('span', 'amt', money(x.amount)));
        b.addEventListener('click', function () { openEdit(x.id); });
        day.appendChild(b);
      });
      box.appendChild(day);
    });
  }

  function render() {
    $('m-label').textContent = monthLabel(S.month);
    $('ex-month').textContent = 'Download ' + monthName(S.month);
    $('ex-copy-month').textContent = monthName(S.month);
    $('who').textContent = S.me ? 'Signed in as ' + (S.members[S.me] || S.me) : '';
    renderHero(); renderBreakdown(); renderList();
  }

  /* ---------- sheets ---------- */
  var lastFocus = null;
  function openSheet(id, focusId) {
    lastFocus = document.activeElement;
    $(id).hidden = false;
    var f = $(focusId); if (f) { f.focus(); if (f.select) f.select(); }
  }
  function closeSheet(id) { $(id).hidden = true; if (lastFocus && lastFocus.focus) lastFocus.focus(); }
  ['sheet-budget', 'sheet-edit'].forEach(function (id) {
    $(id).addEventListener('mousedown', function (e) { if (e.target === $(id)) closeSheet(id); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!$('sheet-budget').hidden) closeSheet('sheet-budget');
    else if (!$('sheet-edit').hidden) closeSheet('sheet-edit');
  });

  /* budget */
  function openBudget() {
    var b = S.budgets.get(S.month);
    $('sb-title').textContent = monthName(S.month) + ' budget';
    $('budget-amount').value = b != null ? (b / 100).toFixed(2) : '';
    $('sb-err').textContent = '';
    var prev = S.budgets.get(shiftMonth(S.month, -1)), hint = $('sb-hint'); hint.textContent = '';
    if (b == null && prev != null) {
      hint.hidden = false;
      hint.appendChild(document.createTextNode('Last month: ' + money(prev) + '. '));
      var u = el('button', 'linkbtn', 'Use the same amount'); u.type = 'button';
      u.addEventListener('click', function () { $('budget-amount').value = (prev / 100).toFixed(2); $('budget-amount').focus(); });
      hint.appendChild(u);
    } else hint.hidden = true;
    openSheet('sheet-budget', 'budget-amount');
  }
  async function saveBudget() {
    var c = parseCents($('budget-amount').value);
    if (c == null) { $('sb-err').textContent = 'Enter an amount like 2500 or 2500.00.'; $('budget-amount').focus(); return; }
    var m = S.month;
    var ok = await run(function () { return Store.setBudget(m, c, S.me); });
    if (ok) { closeSheet('sheet-budget'); toast(monthName(m) + ' budget saved'); loadData(); }
  }
  $('hero-set').addEventListener('click', openBudget);
  $('hero-edit').addEventListener('click', openBudget);
  $('sb-cancel').addEventListener('click', function () { closeSheet('sheet-budget'); });
  $('sb-save').addEventListener('click', saveBudget);
  $('budget-amount').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); saveBudget(); } });

  /* edit expense */
  function openEdit(id) {
    var x = S.exp.filter(function (e) { return e.id === id; })[0];
    if (!x) return;
    S.editing = id; S.delArmed = false;
    $('es-amount').value = (x.amount / 100).toFixed(2);
    $('es-note').value = x.note;
    $('es-date').value = x.date;
    setCat('es', x.cat);
    $('es-err').textContent = '';
    $('es-delete').textContent = 'Delete';
    $('es-by').textContent = ''; $('es-by').appendChild(addedBy(x.by));
    openSheet('sheet-edit', 'es-amount');
  }
  $('es-cancel').addEventListener('click', function () { closeSheet('sheet-edit'); });
  $('es-save').addEventListener('click', async function () {
    var c = parseCents($('es-amount').value);
    if (!c) { $('es-err').textContent = 'Enter an amount like 12.50.'; $('es-amount').focus(); return; }
    var date = $('es-date').value || todayStr(), id = S.editing;
    var ok = await run(function () {
      return Store.updateExpense(id, { amount_cents: c, spent_on: date, category: getCat('es'), note: $('es-note').value.trim().slice(0, 120) });
    });
    if (ok) {
      closeSheet('sheet-edit');
      toast(date.slice(0, 7) === S.month ? 'Changes saved' : 'Moved to ' + monthName(date.slice(0, 7)));
      loadData();
    }
  });
  $('es-delete').addEventListener('click', async function () {
    if (!S.delArmed) { S.delArmed = true; this.textContent = 'Tap again to delete'; return; }
    var id = S.editing;
    var ok = await run(function () { return Store.deleteExpense(id); });
    if (ok) { closeSheet('sheet-edit'); toast('Expense deleted'); loadData(); }
  });

  /* add expense */
  $('add-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var err = $('add-err'); err.textContent = '';
    var c = parseCents($('amount').value);
    if (!c) { err.textContent = 'Enter an amount greater than zero, like 12.50.'; $('amount').focus(); return; }
    var date = $('date').value || todayStr();
    var row = { spent_on: date, amount_cents: c, category: getCat('add'), note: $('note').value.trim().slice(0, 120) };
    var btn = $('add-btn'); btn.disabled = true;
    var ok = await run(function () { return Store.addExpense(row); });
    btn.disabled = false;
    if (ok) {
      $('amount').value = ''; $('note').value = '';
      if (date.slice(0, 7) !== S.month) { setMonth(date.slice(0, 7)); toast('Added to ' + monthName(date.slice(0, 7))); }
      else { toast('Added ' + money(c)); loadData(); }
    }
  });

  $('m-prev').addEventListener('click', function () { setMonth(shiftMonth(S.month, -1)); });
  $('m-next').addEventListener('click', function () { setMonth(shiftMonth(S.month, 1)); });

  /* ---------- export ---------- */
  function exportName(email) { return S.members[email] || email || ''; }
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheets reading a note as a formula
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCSV(items) {
    var rows = [['Date', 'Category', 'Note', 'Amount (USD)', 'Added by']];
    sortItems(items).forEach(function (x) { rows.push([x.date, CAT[x.cat].name, x.note, (x.amount / 100).toFixed(2), exportName(x.by)]); });
    return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n';
  }
  function exStatus(t) { $('ex-status').textContent = t; }
  async function doExport(scope, mode) {
    var label = scope === 'month' ? monthName(S.month) : 'all months', items;
    try { items = scope === 'month' ? S.exp : (await Store.allExpenses()).map(cleanExp); }
    catch (e) { exStatus('Couldn’t load your expenses. Check your connection and try again.'); return; }
    if (!items.length) { exStatus('No expenses to export for ' + label + '.'); return; }
    var csv = toCSV(items), n = items.length + (items.length === 1 ? ' expense' : ' expenses');
    if (mode === 'copy') {
      try { await navigator.clipboard.writeText(csv); exStatus('Copied ' + n + ' for ' + label + '. Paste into a spreadsheet.'); }
      catch (e) { exStatus('Copying didn’t work here. Try the download instead.'); }
      return;
    }
    var file = scope === 'month' ? 'cash-in-hand-' + S.month + '.csv' : 'cash-in-hand-all-' + todayStr() + '.csv';
    var url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    var a = el('a'); a.href = url; a.download = file; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    exStatus('Downloaded ' + file + ' (' + n + ').');
  }
  $('ex-month').addEventListener('click', function () { doExport('month', 'download'); });
  $('ex-all').addEventListener('click', function () { doExport('all', 'download'); });
  $('ex-copy-month').addEventListener('click', function () { doExport('month', 'copy'); });
  $('ex-copy-all').addEventListener('click', function () { doExport('all', 'copy'); });

  /* ---------- import ---------- */
  function parseCSV(text) {
    var rows = [], row = [], f = '', q = false;
    text = text.replace(/^\uFEFF/, '');
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(f); f = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(f); f = ''; rows.push(row); row = [];
      } else f += ch;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return c.trim() !== ''; }); });
  }
  function matchMember(name) {
    var n = String(name || '').trim().toLowerCase();
    if (!n || n === 'me' || n === 'you') return S.me;
    var emails = Object.keys(S.members);
    for (var i = 0; i < emails.length; i++) {
      var dn = (S.members[emails[i]] || '').toLowerCase();
      if (n === emails[i] || n === dn || (dn && n.split(/\s+/)[0] === dn) || (dn && dn.split(/\s+/)[0] === n.split(/\s+/)[0])) return emails[i];
    }
    return null;
  }
  // Turns CSV text into rows for Store.importExpenses. Pure, so it can be tested on its own.
  function csvToRows(text) {
    var rows = parseCSV(text);
    if (!rows.length) return { rows: [], bad: 0, unmatched: 0, error: 'The file is empty.' };
    var head = rows[0].map(function (h) { return h.trim().toLowerCase(); });
    var col = function (start) { return head.findIndex(function (h) { return h.indexOf(start) === 0; }); };
    var iD = col('date'), iC = col('category'), iN = col('note'), iA = col('amount'), iB = col('added by');
    if (iD < 0 || iA < 0) return { rows: [], bad: 0, unmatched: 0, error: 'This file doesn’t look like an export from this app. It needs Date and Amount columns.' };
    var byName = {}; CATS.forEach(function (c) { byName[c.name.toLowerCase()] = c.id; byName[c.id] = c.id; });
    var seen = {}, out = [], bad = 0, unmatched = 0;
    rows.slice(1).forEach(function (r) {
      var date = (r[iD] || '').trim(), cents = parseCents(r[iA] || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !cents) { bad++; return; }
      var cat = byName[(iC >= 0 ? r[iC] : '').trim().toLowerCase()] || 'other';
      var note = (iN >= 0 ? r[iN] : '').trim();
      if (/^'[=+\-@]/.test(note)) note = note.slice(1); // undo the export's formula guard
      note = note.slice(0, 120);
      var who = iB >= 0 ? matchMember(r[iB]) : S.me;
      if (!who) { who = S.me; unmatched++; }
      var base = [date, cat, cents, note].join('|');
      seen[base] = (seen[base] || 0) + 1;
      out.push({ spent_on: date, amount_cents: cents, category: cat, note: note, created_by_email: who, import_key: base + '|' + seen[base] });
    });
    return { rows: out, bad: bad, unmatched: unmatched, error: null };
  }
  $('import-file').addEventListener('change', async function () {
    var file = this.files && this.files[0]; this.value = '';
    if (!file) return;
    if (file.size > 5e6) { exStatus('That file is too large to import (over 5 MB).'); return; }
    exStatus('Importing ' + file.name + '…');
    var parsed = csvToRows(await file.text());
    if (parsed.error) { exStatus(parsed.error); return; }
    if (!parsed.rows.length) { exStatus('No expenses found in ' + file.name + '.'); return; }
    var added = 0;
    var ok = await run(async function () { added = await Store.importExpenses(parsed.rows); });
    if (!ok) { exStatus('The import didn’t finish. Nothing is lost: run it again and rows already added are skipped.'); return; }
    var rowsWord = function (n) { return n === 1 ? '1 row was' : n + ' rows were'; };
    var dup = parsed.rows.length - added;
    var msg = 'Imported ' + added + ' of ' + parsed.rows.length + ' expenses.';
    if (dup) msg += ' ' + (dup === 1 ? '1 was' : dup + ' were') + ' already here.';
    if (parsed.bad) msg += ' ' + rowsWord(parsed.bad) + ' skipped because the date or amount was unreadable.';
    if (parsed.unmatched) msg += ' ' + (parsed.unmatched === 1 ? '1 row has' : parsed.unmatched + ' rows have') + ' a name that didn’t match anyone, so ' + (parsed.unmatched === 1 ? 'it shows' : 'they show') + ' as added by you.';
    exStatus(msg);
    loadData();
  });
  window.__cashTest = { csvToRows: csvToRows, toCSV: toCSV, parseCents: parseCents, S: S };

  /* ---------- sign-in ---------- */
  $('signin-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var email = $('signin-email').value.trim().toLowerCase(), pw = $('signin-password').value, err = $('signin-err');
    err.textContent = '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = 'Enter your email address, like you@example.com.'; return; }
    if (!pw) { err.textContent = 'Enter your password.'; $('signin-password').focus(); return; }
    var btn = $('signin-btn'); btn.disabled = true; btn.textContent = 'Signing in…';
    try {
      await Store.signIn(email, pw);
      $('signin-password').value = '';
    } catch (x) {
      err.textContent = x.status === 429 ? 'Too many tries. Wait a few minutes, then try again.'
        : (x.status === 400 || x.status === 401) ? 'That email and password don’t match. Check them and try again.'
        : 'Couldn’t sign in. Check your connection and try again.';
    } finally { btn.disabled = false; btn.textContent = 'Sign in'; }
  });
  function clearDeviceData() {
    try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('cih:') === 0) localStorage.removeItem(k); }); } catch (e) { /* blocked */ }
    S.exp = []; S.budgets = new Map(); S.members = {}; S.loaded = false;
  }
  async function signOut() {
    if (unsub) { unsub(); unsub = null; }
    clearDeviceData();
    try { await Store.signOut(); } catch (e) { /* offline: the local session is still removed */ }
  }
  $('sign-out').addEventListener('click', signOut);
  $('denied-out').addEventListener('click', signOut);

  var openedFor = null;
  async function onSignedIn(email) {
    if (!email) { openedFor = null; S.me = null; show('screen-signin'); return; }
    if (openedFor === email) return;
    openedFor = email; S.me = email;
    var list;
    try { list = await Store.members(); }
    catch (e) {
      var cached = cacheGet('members');
      if (!cached) { show('screen-app'); S.loaded = true; S.offlineAt = -1; render(); return; }
      list = cached;
    }
    S.members = {};
    list.forEach(function (m) { S.members[m.email] = memberName(m.email, m.display_name); });
    if (!S.members[email]) {
      $('denied-text').textContent = email + ' isn’t one of the people on this budget. Sign out and use the email that was added, or ask the person who set it up to add this one.';
      show('screen-denied'); return;
    }
    cacheSet('members', list);
    show('screen-app');
    render();
    loadData();
    if (unsub) unsub();
    unsub = Store.subscribe(scheduleReload);
  }

  document.addEventListener('visibilitychange', function () { if (!document.hidden && S.me && S.members[S.me]) scheduleReload(); });
  addEventListener('online', function () { if (S.me && S.members[S.me]) scheduleReload(); });

  /* ---------- start ---------- */
  buildChips($('add-chips'), 'add');
  buildChips($('es-chips'), 'es');
  $('date').value = todayStr();

  async function start() {
    if (!window.Store || !Store.init(window.CASH_CONFIG)) { show('screen-setup'); return; }
    Store.onAuthChange(function (email) { onSignedIn(email); });
    onSignedIn(await Store.getSessionEmail());
  }
  start();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(function () { /* app still works without it */ });
  }
})();
