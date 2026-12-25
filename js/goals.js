// Journal → Goals & Intentions: yearly goals, monthly intentions, weekly focus.
// Stored on this device in the key/value store (so included in backups):
//   goal-cats            [{ id, name }]            your categories, editable
//   goals:YYYY           [{ id, title, desc, cat, done, doneDate, reflection }]
//   intentions:YYYY-MM   [{ id, text, cat, goal, done }]
//   focus:YYYY-MM-DD     [{ id, text, cat, goal, done }]   (the Monday of the week)
// The three timescales are independent. Nothing carries forward on its own,
// and nothing is scored: a checkbox is there if you want it, never required.
import * as store from './store.js';
import { mondayOf, addDays, shortDate, MONTHS, parseKey } from './dates.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const debounce = (fn, ms = 400) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

export const DEFAULT_CATEGORIES = ['Research & Career', 'Athletics & Movement', 'Music & Creativity', 'Financial Independence',
  'Relationships & Community', 'Home & Personal Life', 'Learning & Exploration', 'Other'];

const V = { year: null, month: null, week: null, open: null, openItem: null };

async function categories() {
  let c = await store.kvGet('goal-cats', null);
  if (!c) { c = DEFAULT_CATEGORIES.map((name) => ({ id: newId() + name.length, name })); await store.kvSet('goal-cats', c); }
  return c;
}

export async function view(root, topbar, todayKey) {
  const t = parseKey(todayKey);
  V.year ??= t.y;
  V.month ??= `${t.y}-${String(t.m).padStart(2, '0')}`;
  V.week ??= mondayOf(todayKey);
  const cats = await categories();
  const goals = await store.kvGet(`goals:${V.year}`, []);
  const ints = await store.kvGet(`intentions:${V.month}`, []);
  const focus = await store.kvGet(`focus:${V.week}`, []);
  const [my, mm] = V.month.split('-').map(Number);
  const linkGoals = { int: await store.kvGet(`goals:${my}`, []), focus: await store.kvGet(`goals:${parseKey(V.week).y}`, []) };
  const catName = (id) => (cats.find((c) => c.id === id) || {}).name || '';
  const catOpts = (sel) => `<option value="">No category</option>${cats.map((c) => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}`;

  const goalRow = (g, i, list) => {
    const open = V.open === g.id;
    return `<div class="g-item ${g.done ? 'done' : ''}" data-gid="${esc(g.id)}">
      <div class="g-line">
        <button class="g-check" data-gdone aria-pressed="${!!g.done}" aria-label="${g.done ? 'Reopen' : 'Mark complete'}: ${esc(g.title || 'goal')}">${g.done ? '✓' : ''}</button>
        <button class="g-title" data-gopen aria-expanded="${open}"><span>${esc(g.title || 'Untitled goal')}</span>${g.cat && catName(g.cat) ? `<span class="g-cat">${esc(catName(g.cat))}</span>` : ''}${g.done && g.doneDate ? `<span class="g-cat">completed ${esc(shortDate(g.doneDate))}</span>` : ''}</button>
      </div>
      ${!open && g.desc ? `<p class="g-desc">${esc(g.desc)}</p>` : ''}
      ${!open && g.done && g.reflection ? `<p class="g-desc"><i>${esc(g.reflection)}</i></p>` : ''}
      ${open ? `<div class="g-edit">
        <input type="text" data-gf="title" value="${esc(g.title)}" placeholder="Goal" aria-label="Goal title">
        <textarea data-gf="desc" rows="2" placeholder="Description (optional)" aria-label="Description">${esc(g.desc || '')}</textarea>
        <select data-gf="cat" aria-label="Category">${catOpts(g.cat)}</select>
        ${g.done ? `<label class="tiny">Completed on <input type="date" data-gf="doneDate" value="${esc(g.doneDate || '')}"></label>
        <textarea data-gf="reflection" rows="2" placeholder="A reflection on completing it (optional)" aria-label="Reflection">${esc(g.reflection || '')}</textarea>` : ''}
        <div class="g-tools"><button class="b-mini" data-gmove="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button><button class="b-mini" data-gmove="1" ${i === list.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button><button class="b-link" data-gdel>Delete</button><button class="b-link" data-gopen>Done editing</button></div>
      </div>` : ''}
    </div>`;
  };
  const openGoals = goals.filter((g) => !g.done);
  const doneGoals = goals.filter((g) => g.done);

  const itemRow = (it, kind, goalsForLink) => {
    const open = V.openItem === it.id;
    const g = it.goal && goalsForLink.find((x) => x.id === it.goal);
    return `<div class="g-item ${it.done ? 'done' : ''}" data-kind="${kind}" data-iid="${esc(it.id)}">
      <div class="g-line">
        <button class="g-check small" data-idone aria-pressed="${!!it.done}" aria-label="${it.done ? 'Uncheck' : 'Check'}">${it.done ? '✓' : ''}</button>
        <input type="text" class="g-text" data-if="text" value="${esc(it.text)}" aria-label="${kind === 'int' ? 'Intention' : 'Focus'}">
        <button class="b-mini" data-iopen aria-label="More options" aria-expanded="${open}">⋯</button>
      </div>
      ${(it.cat && catName(it.cat)) || g ? `<p class="g-meta">${[catName(it.cat), g ? `toward “${g.title}”` : ''].filter(Boolean).map(esc).join(' · ')}</p>` : ''}
      ${open ? `<div class="g-edit row">
        <select data-if="cat" aria-label="Category">${catOpts(it.cat)}</select>
        <select data-if="goal" aria-label="Linked goal"><option value="">No linked goal</option>${goalsForLink.map((x) => `<option value="${esc(x.id)}" ${x.id === it.goal ? 'selected' : ''}>${esc(x.title || 'Untitled goal')}</option>`).join('')}</select>
        <button class="b-link" data-idel>Delete</button>
      </div>` : ''}
    </div>`;
  };

  root.innerHTML = `${topbar}
    <h1 class="title">Goals <em>& Intentions</em></h1>
    <nav class="seg almanac-switch" aria-label="Journal view"><a href="#/journal">Reflections</a><a href="#/goals" class="on" aria-current="page">Goals & Intentions</a></nav>
    <p class="muted small">What matters to you, and where you want your attention to go. Yearly goals for what you hope to do, monthly intentions for what you want to cultivate, weekly focus for where your attention goes. Nothing here is scored, and nothing carries over on its own.</p>

    <section class="section" id="g-year">
      <div class="week-head"><button class="arrow" data-nav="year:-1" aria-label="Previous year">‹</button><div style="text-align:center"><div class="label" style="margin:0">Goals for</div><h2 style="margin:0">${V.year}</h2></div><button class="arrow" data-nav="year:1" aria-label="Next year">›</button></div>
      <div class="g-list">${openGoals.map((g, i) => goalRow(g, i, openGoals)).join('') || '<p class="muted small">No goals for this year yet.</p>'}</div>
      <div class="g-add"><input type="text" id="addGoal" placeholder="Add a goal…" aria-label="New goal"><button class="btn quiet" id="addGoalBtn">Add</button></div>
      ${doneGoals.length ? `<p class="label" style="margin-top:16px">Completed</p><div class="g-list">${doneGoals.map((g, i) => goalRow(g, i, doneGoals)).join('')}</div>` : ''}
      <details class="more g-cats"><summary>Categories</summary>
        <div class="g-catlist">${cats.map((c, i) => `<div class="g-cat-row" data-cid="${esc(c.id)}"><input type="text" value="${esc(c.name)}" aria-label="Category name"><button class="b-mini" data-cmove="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button><button class="b-mini" data-cmove="1" ${i === cats.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button><button class="b-mini" data-cdel aria-label="Remove ${esc(c.name)}">×</button></div>`).join('')}</div>
        <div class="g-add"><input type="text" id="addCat" placeholder="New category" aria-label="New category"><button class="btn quiet" id="addCatBtn">Add</button></div>
        <p class="tiny">Removing a category leaves its goals in place, uncategorized.</p>
      </details>
    </section>

    <section class="section" id="g-month">
      <div class="week-head"><button class="arrow" data-nav="month:-1" aria-label="Previous month">‹</button><div style="text-align:center"><div class="label" style="margin:0">Intentions for</div><h2 style="margin:0">${MONTHS[mm - 1]} ${my}</h2></div><button class="arrow" data-nav="month:1" aria-label="Next month">›</button></div>
      <div class="g-list">${ints.map((it) => itemRow(it, 'int', linkGoals.int)).join('') || '<p class="muted small">A quality, a practice, an experience you want to cultivate this month.</p>'}</div>
      <div class="g-add"><input type="text" id="addInt" placeholder="Add an intention…" aria-label="New intention"><button class="btn quiet" id="addIntBtn">Add</button></div>
    </section>

    <section class="section" id="g-week">
      <div class="week-head"><button class="arrow" data-nav="week:-1" aria-label="Previous week">‹</button><div style="text-align:center"><div class="label" style="margin:0">Focus for the week of</div><h2 style="margin:0">${shortDate(V.week)} – ${shortDate(addDays(V.week, 6))}</h2></div><button class="arrow" data-nav="week:1" aria-label="Next week">›</button></div>
      <div class="g-list">${focus.map((it) => itemRow(it, 'focus', linkGoals.focus)).join('') || '<p class="muted small">A few things you want to give attention to this week.</p>'}</div>
      <div class="g-add"><input type="text" id="addFocus" placeholder="Add a focus…" aria-label="New focus"><button class="btn quiet" id="addFocusBtn">Add</button></div>
    </section>`;

  const redraw = () => { const y = window.scrollY; view(root, topbar, todayKey).then(() => window.scrollTo(0, y)); };
  const $ = (s) => root.querySelector(s);
  const $$ = (s) => root.querySelectorAll(s);

  // navigation
  $$('[data-nav]').forEach((b) => b.addEventListener('click', () => {
    const [k, d] = b.dataset.nav.split(':'); const n = +d;
    if (k === 'year') V.year += n;
    if (k === 'month') { let [y, m] = V.month.split('-').map(Number); m += n; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } V.month = `${y}-${String(m).padStart(2, '0')}`; }
    if (k === 'week') V.week = addDays(V.week, 7 * n);
    V.open = V.openItem = null; redraw();
  }));

  // goals
  const gkey = `goals:${V.year}`;
  const saveGoals = (list) => store.kvSet(gkey, list);
  const updGoal = async (id, fn, again = true) => { const l = await store.kvGet(gkey, []); const i = l.findIndex((g) => g.id === id); if (i < 0) return; fn(l, i); await saveGoals(l); if (again) redraw(); };
  const addGoal = async () => { const v = $('#addGoal').value.trim(); if (!v) return; const l = await store.kvGet(gkey, []); l.push({ id: newId(), title: v, desc: '', cat: '', done: false }); await saveGoals(l); redraw(); };
  $('#addGoalBtn').addEventListener('click', addGoal);
  $('#addGoal').addEventListener('keydown', (e) => { if (e.key === 'Enter') addGoal(); });
  $$('[data-gid]').forEach((row) => {
    const id = row.dataset.gid;
    row.querySelectorAll('[data-gopen]').forEach((b) => b.addEventListener('click', () => { V.open = V.open === id ? null : id; redraw(); }));
    row.querySelector('[data-gdone]').addEventListener('click', () => updGoal(id, (l, i) => {
      const g = l[i]; g.done = !g.done;
      if (g.done && !g.doneDate) g.doneDate = todayKey;
      if (!g.done) g.doneDate = ''; // reopening; any reflection is kept
    }));
    row.querySelectorAll('[data-gf]').forEach((f) => {
      const save = debounce(() => updGoal(id, (l, i) => { l[i][f.dataset.gf] = f.value; }, false));
      f.addEventListener(f.tagName === 'SELECT' || f.type === 'date' ? 'change' : 'input', save);
    });
    row.querySelectorAll('[data-gmove]').forEach((b) => b.addEventListener('click', () => updGoal(id, (l, i) => {
      // move among goals in the same list (open or completed)
      const same = l.map((g, j) => [g, j]).filter(([g]) => !!g.done === !!l[i].done).map(([, j]) => j);
      const pos = same.indexOf(i); const to = same[pos + +b.dataset.gmove];
      if (to !== undefined) [l[i], l[to]] = [l[to], l[i]];
    })));
    row.querySelector('[data-gdel]')?.addEventListener('click', () => { if (confirm('Delete this goal?')) updGoal(id, (l, i) => { l.splice(i, 1); }); });
  });

  // categories
  const updCats = async (fn, again = true) => { const l = await categories(); fn(l); await store.kvSet('goal-cats', l); if (again) redraw(); };
  $$('[data-cid]').forEach((row) => {
    const id = row.dataset.cid;
    const idx = (l) => l.findIndex((c) => c.id === id);
    row.querySelector('input').addEventListener('input', debounce((e) => updCats((l) => { const i = idx(l); if (i >= 0 && e.target.value.trim()) l[i].name = e.target.value.trim(); }, false)));
    row.querySelectorAll('[data-cmove]').forEach((b) => b.addEventListener('click', () => updCats((l) => { const i = idx(l), j = i + +b.dataset.cmove; if (l[j]) [l[i], l[j]] = [l[j], l[i]]; })));
    row.querySelector('[data-cdel]').addEventListener('click', () => { if (confirm('Remove this category? Goals keep their place, uncategorized.')) updCats((l) => { l.splice(idx(l), 1); }); });
  });
  const addCat = () => { const v = $('#addCat').value.trim(); if (v) updCats((l) => l.push({ id: newId(), name: v })); };
  $('#addCatBtn').addEventListener('click', addCat);
  $('#addCat').addEventListener('keydown', (e) => { if (e.key === 'Enter') addCat(); });
  if (V.catsOpen) $('.g-cats').open = true;
  $('.g-cats').addEventListener('toggle', (e) => { V.catsOpen = e.target.open; });

  // intentions and focus
  const keyOf = (kind) => (kind === 'int' ? `intentions:${V.month}` : `focus:${V.week}`);
  const updItem = async (kind, id, fn, again = true) => { const k = keyOf(kind); const l = await store.kvGet(k, []); const i = l.findIndex((x) => x.id === id); if (i < 0) return; fn(l, i); await store.kvSet(k, l); if (again) redraw(); };
  const addItem = async (kind, input) => { const v = input.value.trim(); if (!v) return; const k = keyOf(kind); const l = await store.kvGet(k, []); l.push({ id: newId(), text: v, cat: '', goal: '', done: false }); await store.kvSet(k, l); redraw(); };
  [['int', '#addInt', '#addIntBtn'], ['focus', '#addFocus', '#addFocusBtn']].forEach(([kind, inp, btn]) => {
    $(btn).addEventListener('click', () => addItem(kind, $(inp)));
    $(inp).addEventListener('keydown', (e) => { if (e.key === 'Enter') addItem(kind, $(inp)); });
  });
  $$('[data-iid]').forEach((row) => {
    const id = row.dataset.iid, kind = row.dataset.kind;
    row.querySelector('[data-idone]').addEventListener('click', () => updItem(kind, id, (l, i) => { l[i].done = !l[i].done; }));
    row.querySelector('[data-iopen]').addEventListener('click', () => { V.openItem = V.openItem === id ? null : id; redraw(); });
    row.querySelectorAll('[data-if]').forEach((f) => f.addEventListener(f.tagName === 'SELECT' ? 'change' : 'input', debounce(() => updItem(kind, id, (l, i) => { l[i][f.dataset.if] = f.dataset.if === 'text' ? f.value : f.value; }, f.tagName === 'SELECT'))));
    row.querySelector('[data-idel]')?.addEventListener('click', () => updItem(kind, id, (l, i) => { l.splice(i, 1); }));
  });
}
