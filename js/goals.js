// Journal → Goals: intentions, goals, milestones, your practice library and a
// flexible weekly plan, seen several ways (Day, Weekly, Practices, Monthly,
// Yearly, Calendar, Timeline, Life Wheel). Every view reads
// and writes the same records (goal-model.js), so a change anywhere shows
// everywhere. Nothing here is a score: the wheel shows where your time went.
import * as store from './store.js';
import * as M from './goal-model.js';
import { wheelSVG, animateWheel, timelineSVG } from './goal-viz.js';
import { mondayOf, addDays, shortDate, longDate, MONTHS, parseKey, makeKey, daysInMonth, diffDays, WEEKDAYS } from './dates.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const debounce = (fn, ms = 400) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const kv = { get: store.kvGet, set: store.kvSet, prefix: store.kvPrefix };
export const DEFAULT_CATEGORIES = M.DEFAULT_CATEGORIES;

export const TABS = [['day', 'Day'], ['weekly', 'Weekly'], ['practices', 'Practices'], ['monthly', 'Monthly'], ['yearly', 'Yearly'], ['calendar', 'Calendar'], ['timeline', 'Timeline'], ['wheel', 'Life Wheel']];
const WD_SHORT = ['M', 'T', 'W', 'R', 'F', 'S', 'S'];
const WD_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const ymOf = (k) => k.slice(0, 7);
const addMonths = (ym, n) => { let [y, m] = ym.split('-').map(Number); m += n; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return `${y}-${String(m).padStart(2, '0')}`; };
const monthName = (ym) => { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

const V = {
  tab: 'day', year: null, month: null, week: null, day: null, pxOpen: new Set(), archOpenPx: false,
  f: { cat: '', sub: '', goal: '', state: 'all' },
  open: new Set(), editGoal: null, catsOpen: false, openItem: null,
  cal: { mode: 'month', month: null, week: null, day: null },
  tl: { zoom: 'year', year: null, month: null, by: 'cat', collapsed: new Set(), open: new Set() },
  wh: { mode: 'practice', period: 'month', month: null, year: null, sel: null, drill: null, prev: {} },
};
let CTX = null;
let TODAY = null; // { rerender, today } while the Today page is showing

// ---------- data ----------
async function categories() {
  let c = await store.kvGet('goal-cats', null);
  if (!c) { c = M.DEFAULT_CATEGORIES.map((name) => ({ id: M.newId() + name.length, name, subs: [] })); M.normalizeCats(c); await store.kvSet('goal-cats', c); }
  else if (M.normalizeCats(c)) await store.kvSet('goal-cats', c);
  return c;
}
export async function migrate(todayKey) { return M.migrate(kv, todayKey); }
async function loadAll() { await categories(); return M.load(kv); }

const catById = (D, id) => D.cats.find((c) => c.id === id) || null;
const subById = (cat, id) => (cat && cat.subs.find((s) => s.id === id)) || null;
const colorOf = (D, catId) => { const c = catById(D, catId); return c ? M.CAT_COLORS[c.color % M.CAT_COLORS.length] : '#8a8478'; };
const goalCatLabel = (D, g) => { const c = catById(D, g && g.cat); const s = subById(c, g && g.sub); return [c && c.name, s && s.name].filter(Boolean).join(' · '); };
const dot = (color, shape = 'dot') => `<span class="gx-mark ${shape}" style="--c:${color}" aria-hidden="true"></span>`;
const parentOf = (D, m) => M.goalOf(D, m);

function passes(D, g, f = V.f, { useGoal = false } = {}) {
  if (f.cat && (!g || g.cat !== f.cat)) return false;
  if (f.sub && (!g || g.sub !== f.sub)) return false;
  if (useGoal && f.goal && (!g || g.id !== f.goal)) return false;
  return true;
}
const microPasses = (D, opts) => (m) => passes(D, parentOf(D, m), V.f, opts);

// ---------- rendering entry ----------
export async function view(root, topbar, todayKey, tab) {
  CTX = { root, topbar, today: todayKey };
  const t = parseKey(todayKey);
  if (tab && TABS.some(([id]) => id === tab)) V.tab = tab;
  V.year ??= t.y; V.month ??= ymOf(todayKey); V.week ??= mondayOf(todayKey); V.day ??= todayKey;
  V.cal.month ??= ymOf(todayKey); V.cal.week ??= mondayOf(todayKey); V.cal.day ??= todayKey;
  V.tl.year ??= t.y; V.tl.month ??= ymOf(todayKey);
  V.wh.month ??= ymOf(todayKey); V.wh.year ??= t.y;
  const D = await loadAll();
  if (V.f.cat && !catById(D, V.f.cat)) V.f.cat = V.f.sub = '';
  const body = await ({ day, practices: practicesTab, yearly, monthly, weekly, calendar, timeline, wheel }[V.tab])(D, todayKey);
  root.innerHTML = `${topbar}
    <h1 class="title">Goals <em>& Intentions</em></h1>
    <nav class="seg almanac-switch" aria-label="Journal view"><a href="#/journal">Reflections</a><a href="#/goals" class="on" aria-current="page">Goals & Intentions</a></nav>
    <nav class="gx-tabs" aria-label="Goals views">${TABS.map(([id, l]) => `<a href="#/goals/${id}" class="${V.tab === id ? 'on' : ''}" ${V.tab === id ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>
    ${filterBar(D)}
    <div class="gx-body">${body}</div>`;
  wireCommon(D, todayKey);
  const w = { day: wireDayTab, practices: wirePractices, yearly: wireYearly, monthly: wireMonthly, weekly: wireWeekly, calendar: wireCalendar, timeline: wireTimeline, wheel: wireWheel }[V.tab];
  if (w) w(D, todayKey);
  wireRows(D, todayKey);
  const cur = root.querySelector('.gx-tabs .on');
  if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function redraw() {
  if (!location.hash.startsWith('#/goals')) return TODAY ? TODAY.rerender() : undefined;
  if (!CTX) return;
  const y = window.scrollY;
  return view(CTX.root, CTX.topbar, CTX.today).then(() => window.scrollTo(0, y));
}
async function mutate(fn, parts) {
  const D = await loadAll();
  const r = await fn(D);
  if (r === false) return;
  await M.save(kv, D, parts || ['cats', 'goals', 'micro', 'occ']);
  await redraw();
}

// ---------- filters ----------
function filterBar(D) {
  const cat = catById(D, V.f.cat);
  const extra = V.tab === 'calendar' || V.tab === 'timeline';
  const goals = D.goals.filter((g) => passes(D, g) && g.status !== 'archived');
  return `<div class="gx-filters" role="group" aria-label="Filter">
    <select data-f="cat" aria-label="Category"><option value="">All categories</option>${D.cats.map((c) => `<option value="${esc(c.id)}" ${c.id === V.f.cat ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
    ${cat && cat.subs.length ? `<select data-f="sub" aria-label="Subcategory"><option value="">All of ${esc(cat.name)}</option>${cat.subs.map((s) => `<option value="${esc(s.id)}" ${s.id === V.f.sub ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>` : ''}
    ${extra ? `<select data-f="goal" aria-label="Goal"><option value="">All goals</option>${goals.map((g) => `<option value="${esc(g.id)}" ${g.id === V.f.goal ? 'selected' : ''}>${esc(g.title || 'Untitled goal')}</option>`).join('')}</select>
    <select data-f="state" aria-label="Show"><option value="all">Everything</option><option value="upcoming" ${V.f.state === 'upcoming' ? 'selected' : ''}>${V.tab === 'timeline' ? 'Active' : 'Upcoming'}</option><option value="completed" ${V.f.state === 'completed' ? 'selected' : ''}>Completed</option></select>` : ''}
  </div>`;
}

// ---------- shared pieces ----------
function navHead(kind, label, title) {
  return `<div class="week-head gx-nav"><button class="arrow" data-nav="${kind}:-1" aria-label="Previous">‹</button><div style="text-align:center"><div class="label" style="margin:0">${esc(label)}</div><h2 style="margin:0">${esc(title)}</h2></div><button class="arrow" data-nav="${kind}:1" aria-label="Next">›</button></div>`;
}
const stateGlyph = { done: '●', skipped: '–', open: '○' };
const stateWord = { done: 'done', skipped: 'skipped', open: 'not marked' };

/** One occurrence: checkbox plus title, used in Weekly, Calendar and Today. */
function occRow(D, o, today, { showDate = false, compact = false } = {}) {
  const g = parentOf(D, o.m);
  const color = colorOf(D, g && g.cat);
  const once = M.currentSchedule(o.m).type === 'once' || !M.isRecurring(o.m);
  const label = o.state === 'done' ? 'Mark not done' : 'Mark done';
  return `<div class="gx-occ ${o.state}" data-occ="${esc(o.m.id)}|${o.orig}">
    <button class="g-check small" data-occdone aria-pressed="${o.state === 'done'}" aria-label="${label}: ${esc(o.m.title)}, ${esc(shortDate(o.date))}">${o.state === 'done' ? '✓' : o.state === 'skipped' ? '–' : ''}</button>
    <button class="gx-occ-t" data-occopen>${dot(color, once ? 'tri' : 'dot')}<span>${esc(o.m.title || 'Untitled')}</span>
      <span class="gx-sub">${[showDate ? shortDate(o.date) : '', !compact && g ? g.title : '', o.state === 'skipped' ? 'skipped' : '', o.moved ? `moved from ${shortDate(o.orig)}` : ''].filter(Boolean).map(esc).join(' · ')}</span></button>
  </div>`;
}
function deadlineRow(D, d) {
  const color = colorOf(D, d.g && d.g.cat);
  const title = d.kind === 'goal' ? d.g.title : d.m.title;
  const attr = d.kind === 'goal' ? `data-opengoal="${esc(d.g.id)}"` : `data-openmicro="${esc(d.m.id)}"`;
  return `<div class="gx-occ deadline ${d.done ? 'done' : ''}">
    <span class="gx-dl-ico" aria-hidden="true">${dot(color, 'diamond')}</span>
    <button class="gx-occ-t" ${attr}><span>${esc(title || 'Untitled')}</span><span class="gx-sub">${esc([`due ${shortDate(d.date)}`, d.kind === 'micro' && d.g ? d.g.title : 'goal', d.done ? 'finished' : ''].filter(Boolean).join(' · '))}</span></button>
  </div>`;
}

/** The last few occurrences of a practice, as a gentle row of marks. */
function historyStrip(D, m, today, n = 10) {
  const from = addDays(today, -120);
  const occ = M.occurrences(D, from, addDays(today, 14), (x) => x.id === m.id);
  const past = occ.filter((o) => o.date <= today).slice(-n);
  const next = occ.find((o) => o.date > today);
  if (!past.length && !next) return '';
  return `<span class="gx-strip" role="img" aria-label="Recent sessions: ${past.map((o) => `${shortDate(o.date)} ${stateWord[o.state]}`).join(', ')}${next ? `; next ${shortDate(next.date)}` : ''}">${past.map((o) => `<i class="${o.state}" title="${esc(shortDate(o.date))}: ${stateWord[o.state]}">${stateGlyph[o.state]}</i>`).join('')}${next ? `<span class="gx-next">next ${esc(shortDate(next.date))}</span>` : ''}</span>`;
}

function microRow(D, m, today) {
  const s = M.currentSchedule(m);
  const rec = M.isRecurring(m);
  const done = M.microDone(D, m);
  const meta = [M.describeSchedule(s, shortDate), m.deadline ? `due ${shortDate(m.deadline)}` : '', m.status !== 'active' && m.status !== 'completed' ? m.status : '', m.week && !rec ? `week of ${shortDate(m.week)}` : ''].filter(Boolean);
  return `<div class="gx-micro ${done ? 'done' : ''} ${m.status}" data-mid="${esc(m.id)}">
    ${rec ? `<span class="gx-rec" aria-hidden="true">↻</span>` : `<button class="g-check small" data-mdone aria-pressed="${done}" aria-label="${done ? 'Reopen' : 'Mark done'}: ${esc(m.title)}">${done ? '✓' : ''}</button>`}
    <button class="gx-occ-t" data-openmicro="${esc(m.id)}"><span>${esc(m.title || 'Untitled')}</span><span class="gx-sub">${esc(meta.join(' · '))}</span></button>
    ${rec ? historyStrip(D, m, today) : ''}
  </div>`;
}

function goalSummary(D, g) {
  const ms = D.micro.filter((m) => m.goal === g.id && m.status !== 'archived');
  const pr = ms.filter((m) => M.isRecurring(m) && m.status === 'active');
  const steps = ms.filter((m) => !M.isRecurring(m));
  const open = steps.filter((m) => !M.microDone(D, m));
  const bits = [];
  if (pr.length) bits.push(pr.length <= 2 ? pr.map((m) => `${m.title} (${M.describeSchedule(M.currentSchedule(m), shortDate).replace(/^Every /, '').toLowerCase()})`).join(', ') : plural(pr.length, 'practice'));
  if (steps.length) bits.push(`${plural(open.length, 'open step')}${steps.length > open.length ? `, ${steps.length - open.length} finished` : ''}`);
  return bits.join(' · ');
}

function goalCard(D, g, today) {
  const open = V.open.has(g.id);
  const color = colorOf(D, g.cat);
  const done = g.status === 'completed';
  const ms = D.micro.filter((m) => m.goal === g.id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const live = ms.filter((m) => m.status === 'active' || (m.status === 'completed' && !M.isRecurring(m)));
  const shelved = ms.filter((m) => !live.includes(m));
  const editing = V.editGoal === g.id;
  const cat = catById(D, g.cat);
  return `<article class="gx-card ${g.status}" data-gid="${esc(g.id)}" style="--c:${color}">
    <div class="gx-card-h">
      <button class="g-check" data-gdone aria-pressed="${done}" aria-label="${done ? 'Reopen' : 'Mark achieved'}: ${esc(g.title)}">${done ? '✓' : ''}</button>
      <button class="gx-card-t" data-gtoggle aria-expanded="${open}">
        <span class="gx-title">${esc(g.title || 'Untitled goal')}</span>
        <span class="gx-sub">${dot(color)}${esc([goalCatLabel(D, g) || 'No category', g.deadline ? `◇ ${shortDate(g.deadline)}` : '', g.status !== 'active' && g.status !== 'completed' ? g.status : '', done && g.completed ? `achieved ${shortDate(g.completed)}` : ''].filter(Boolean).join(' · '))}</span>
        ${goalSummary(D, g) ? `<span class="gx-sum">${esc(goalSummary(D, g))}</span>` : ''}
      </button>
    </div>
    ${open ? `<div class="gx-card-b">
      ${g.desc && !editing ? `<p class="g-desc">${esc(g.desc)}</p>` : ''}
      ${done && g.reflection && !editing ? `<p class="g-desc"><i>${esc(g.reflection)}</i></p>` : ''}
      <div class="gx-micros">${live.map((m) => microRow(D, m, today)).join('') || '<p class="tiny">No steps or practices yet.</p>'}</div>
      ${shelved.length ? `<details class="more gx-shelf"><summary>${plural(shelved.length, 'finished or set-aside item')}</summary>${shelved.map((m) => microRow(D, m, today)).join('')}</details>` : ''}
      <div class="g-add"><input type="text" data-addmicro placeholder="Add a step or practice…" aria-label="New step or practice for ${esc(g.title)}"><button class="btn quiet" data-addmicrobtn>Add</button></div>
      ${editing ? `<div class="g-edit gx-gedit">
        <label class="tiny">Goal<input type="text" data-gf="title" value="${esc(g.title)}"></label>
        <label class="tiny">Notes (optional)<textarea data-gf="desc" rows="2">${esc(g.desc || '')}</textarea></label>
        <div class="gx-2">
          <label class="tiny">Category<select data-gf="cat"><option value="">No category</option>${D.cats.map((c) => `<option value="${esc(c.id)}" ${c.id === g.cat ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
          <label class="tiny">Subcategory<select data-gf="sub" ${cat && cat.subs.length ? '' : 'disabled'}><option value="">None</option>${(cat ? cat.subs : []).map((s) => `<option value="${esc(s.id)}" ${s.id === g.sub ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
        </div>
        <div class="gx-3">
          <label class="tiny">Year<input type="number" data-gf="year" value="${g.year}" min="2000" max="2200" inputmode="numeric"></label>
          <label class="tiny">Start (optional)<input type="date" data-gf="start" value="${esc(g.start || '')}"></label>
          <label class="tiny">Deadline (optional)<input type="date" data-gf="deadline" value="${esc(g.deadline || '')}"></label>
        </div>
        <div class="gx-2">
          <label class="tiny">Status<select data-gstatus>${M.STATUSES.map((s) => `<option value="${s}" ${s === g.status ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
          ${done ? `<label class="tiny">Achieved on<input type="date" data-gf="completed" value="${esc(g.completed || '')}"></label>` : '<span></span>'}
        </div>
        ${done ? `<label class="tiny">A reflection on reaching it (optional)<textarea data-gf="reflection" rows="2">${esc(g.reflection || '')}</textarea></label>` : ''}
        <p class="tiny">Added ${g.created ? esc(longDate(g.created)) : 'before this version of Goals'}.${g.status !== 'active' ? ' Pausing or archiving keeps every record; practices stop being planned from today.' : ''}</p>
        <div class="g-tools"><button class="b-mini" data-gmove="-1" aria-label="Move up">↑</button><button class="b-mini" data-gmove="1" aria-label="Move down">↓</button><button class="b-link" data-gdel>Delete</button><button class="b-link" data-gedit>Done editing</button></div>
      </div>` : `<div class="g-tools"><button class="b-link" data-gedit>Edit details</button></div>`}
    </div>` : ''}
  </article>`;
}

/** Group goals by category, then subcategory, in your order. */
function groupedGoals(D, goals, today) {
  const out = [];
  const groups = [...D.cats.map((c) => ({ c, list: goals.filter((g) => g.cat === c.id) })), { c: null, list: goals.filter((g) => !catById(D, g.cat)) }];
  for (const { c, list } of groups) {
    if (!list.length) continue;
    const color = c ? M.CAT_COLORS[c.color % M.CAT_COLORS.length] : '#8a8478';
    const subs = c ? [...c.subs.map((s) => ({ s, l: list.filter((g) => g.sub === s.id) })), { s: null, l: list.filter((g) => !subById(c, g.sub)) }] : [{ s: null, l: list }];
    out.push(`<section class="gx-cat" style="--c:${color}"><h3 class="gx-cat-h">${dot(color)}${esc(c ? c.name : 'No category')}</h3>
      ${subs.filter((x) => x.l.length).map(({ s, l }) => `${s ? `<p class="gx-sub-h">${esc(s.name)}</p>` : ''}${l.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((g) => goalCard(D, g, today)).join('')}`).join('')}
    </section>`);
  }
  return out.join('');
}

function miniWheel(D, from, to, today, link) {
  const st = M.practice(D, from, to, today, (m) => (parentOf(D, m) || {}).cat || '', microPasses(D));
  if (![...st.values()].some((s) => s.due)) return '';
  const cats = D.cats.filter((c) => !V.f.cat || c.id === V.f.cat);
  const groups = cats.map((c, i) => { const s = st.get(c.id); return { id: c.id, name: c.name, short: String(i + 1), color: M.CAT_COLORS[c.color % M.CAT_COLORS.length], value: s && s.share !== null ? s.share : null, label: s && s.due ? `${s.done} of ${s.due - s.skipped} planned sessions` : 'nothing planned' }; });
  return `<a class="gx-mini" href="#/goals/wheel" data-wheellink="${esc(link)}">${wheelSVG({ groups, rings: [{ f: 0.5 }, { f: 1 }], mini: true, title: 'Practice so far', idp: 'mw' })}
    <span><b>Practice so far</b><span class="tiny">How much of what you planned you showed up for, by category. Open the Life Wheel for details.</span>
    <span class="gx-mini-l">${groups.filter((g) => g.value !== null).map((g) => `<span>${dot(g.color)}${esc(g.short)} ${esc(g.name)}: ${esc(g.label)}</span>`).join('')}</span></span></a>`;
}

// ---------- Yearly ----------
async function yearly(D, today) {
  const y = V.year;
  const ints = await store.kvGet(`gx:intent:${y}`, []);
  const earlier = (await store.kvPrefix('gx:intent:')).filter((r) => +r.k.slice(10) < y && (r.v || []).length).sort((a, b) => (a.k < b.k ? 1 : -1));
  const mine = D.goals.filter((g) => +g.year === y && passes(D, g));
  const act = mine.filter((g) => g.status === 'active' || g.status === 'paused');
  const fin = mine.filter((g) => g.status === 'completed');
  const arch = mine.filter((g) => g.status === 'archived');
  const carried = D.goals.filter((g) => +g.year < y && (g.status === 'active' || g.status === 'paused') && passes(D, g));
  const [from, to] = M.yearRange(y);
  const dls = M.deadlines(D, from, to, (m, g) => passes(D, g));
  return `${navHead('year', 'The year', String(y))}
    <section class="section gx-intents">
      <p class="label">Yearly intentions</p>
      <p class="tiny">How you want to approach ${y}. Not tasks: there is nothing to check off here.</p>
      <div class="gx-int-list">${ints.map((it, i) => `<div class="gx-int" data-intid="${esc(it.id)}">
        <textarea rows="2" data-inttext aria-label="Intention ${i + 1}">${esc(it.text)}</textarea>
        <div class="gx-int-tools"><button class="b-mini" data-intmove="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button><button class="b-mini" data-intmove="1" ${i === ints.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button><button class="b-mini" data-intdel aria-label="Delete intention">×</button></div>
      </div>`).join('')}</div>
      <div class="g-add gx-int-add"><textarea id="addInt" rows="2" placeholder="${ints.length ? 'Add another intention…' : 'An intention for the year…'}" aria-label="New yearly intention"></textarea><button class="btn quiet" id="addIntBtn">Add</button></div>
      ${earlier.length ? `<details class="more"><summary>Earlier years</summary>${earlier.map((r) => `<div class="gx-past"><p class="label">${esc(r.k.slice(10))}</p>${r.v.map((it) => `<p class="gx-past-t">${esc(it.text).replace(/\n/g, '<br>')}</p>`).join('')}</div>`).join('')}</details>` : ''}
    </section>

    <section class="section">
      <p class="label">Goals for ${y}</p>
      ${groupedGoals(D, act, today) || '<p class="muted small">No goals for this year yet.</p>'}
      <div class="g-add gx-addgoal"><input type="text" id="addGoal" placeholder="Add a goal…" aria-label="New goal">
        <select id="addGoalCat" aria-label="Category for the new goal"><option value="">No category</option>${D.cats.map((c) => `<option value="${esc(c.id)}" ${c.id === V.f.cat ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        <button class="btn quiet" id="addGoalBtn">Add</button></div>
      ${carried.length ? `<details class="more gx-shelf" ${V.carriedOpen ? 'open' : ''} data-remember="carriedOpen"><summary>Still open from earlier years (${carried.length})</summary>${groupedGoals(D, carried, today)}</details>` : ''}
      ${fin.length ? `<details class="more gx-shelf" ${V.finOpen ? 'open' : ''} data-remember="finOpen"><summary>Achieved in ${y} (${fin.length})</summary>${groupedGoals(D, fin, today)}</details>` : ''}
      ${arch.length ? `<details class="more gx-shelf" ${V.archOpen ? 'open' : ''} data-remember="archOpen"><summary>Archived (${arch.length})</summary>${groupedGoals(D, arch, today)}</details>` : ''}
    </section>

    ${dls.length ? `<section class="section"><p class="label">Deadlines in ${y}</p>${dls.map((d) => deadlineRow(D, d)).join('')}</section>` : ''}

    <section class="section">${miniWheel(D, from, to, today, `year:${y}`) || ''}</section>

    <details class="more g-cats" ${V.catsOpen ? 'open' : ''} data-remember="catsOpen"><summary>Categories and subcategories</summary>
      <div class="g-catlist">${D.cats.map((c, i) => `<div class="gx-catblock" data-cid="${esc(c.id)}">
        <div class="g-cat-row">${dot(M.CAT_COLORS[c.color % M.CAT_COLORS.length])}<input type="text" value="${esc(c.name)}" data-catname aria-label="Category name">
          <button class="b-mini" data-ccolor aria-label="Change color for ${esc(c.name)}">◐</button>
          <button class="b-mini" data-cmove="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button><button class="b-mini" data-cmove="1" ${i === D.cats.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button><button class="b-mini" data-cdel aria-label="Remove ${esc(c.name)}">×</button></div>
        <div class="gx-subs">${c.subs.map((s, j) => `<div class="g-cat-row sub" data-sid="${esc(s.id)}"><input type="text" value="${esc(s.name)}" data-subname aria-label="Subcategory name"><button class="b-mini" data-smove="-1" ${j === 0 ? 'disabled' : ''} aria-label="Move up">↑</button><button class="b-mini" data-smove="1" ${j === c.subs.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button><button class="b-mini" data-sdel aria-label="Remove ${esc(s.name)}">×</button></div>`).join('')}
          <div class="g-add sub"><input type="text" data-addsub placeholder="Add a subcategory…" aria-label="New subcategory in ${esc(c.name)}"><button class="btn quiet" data-addsubbtn>Add</button></div></div>
      </div>`).join('')}</div>
      <div class="g-add"><input type="text" id="addCat" placeholder="New category" aria-label="New category"><button class="btn quiet" id="addCatBtn">Add</button></div>
      <p class="tiny">Removing a category or subcategory leaves its goals in place, without one.</p>
    </details>`;
}

function wireYearly(D, today) {
  const root = CTX.root;
  const $ = (s) => root.querySelector(s);
  // intentions
  const ik = `gx:intent:${V.year}`;
  const updInts = async (fn, again = true) => { const l = await store.kvGet(ik, []); fn(l); await store.kvSet(ik, l); if (again) redraw(); };
  const grow = (t) => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; };
  root.querySelectorAll('[data-intid]').forEach((row) => {
    const id = row.dataset.intid;
    const ta = row.querySelector('textarea'); grow(ta);
    ta.addEventListener('input', () => grow(ta));
    ta.addEventListener('input', debounce(() => updInts((l) => { const it = l.find((x) => x.id === id); if (it) it.text = ta.value; }, false)));
    row.querySelectorAll('[data-intmove]').forEach((b) => b.addEventListener('click', () => updInts((l) => { const i = l.findIndex((x) => x.id === id), j = i + +b.dataset.intmove; if (l[j]) [l[i], l[j]] = [l[j], l[i]]; })));
    row.querySelector('[data-intdel]').addEventListener('click', () => { if (confirm('Delete this intention?')) updInts((l) => { l.splice(l.findIndex((x) => x.id === id), 1); }); });
  });
  const addInt = () => { const v = $('#addInt').value.trim(); if (v) updInts((l) => l.push({ id: M.newId(), text: v })); };
  $('#addIntBtn').addEventListener('click', addInt);
  // goals
  const addGoal = () => {
    const v = $('#addGoal').value.trim(); if (!v) return;
    const cat = $('#addGoalCat').value;
    mutate((D2) => { const g = { id: M.newId(), title: v, desc: '', cat, sub: cat && cat === V.f.cat ? V.f.sub : '', year: V.year, start: '', deadline: '', status: 'active', statusLog: [], created: today, completed: '', reflection: '', order: D2.goals.length }; D2.goals.push(g); V.open.add(g.id); }, ['goals']);
  };
  $('#addGoalBtn').addEventListener('click', addGoal);
  $('#addGoal').addEventListener('keydown', (e) => { if (e.key === 'Enter') addGoal(); });
  root.querySelectorAll('details[data-remember]').forEach((d) => d.addEventListener('toggle', () => { V[d.dataset.remember] = d.open; }));
  // categories
  const updCats = (fn, again = true) => mutate((D2) => { fn(D2.cats); if (!again) return undefined; }, ['cats']).then(() => {});
  const saveCatsQuiet = async (fn) => { const c = await categories(); fn(c); await store.kvSet('goal-cats', c); };
  root.querySelectorAll('[data-cid]').forEach((blk) => {
    const id = blk.dataset.cid;
    const cat = (l) => l.find((c) => c.id === id);
    blk.querySelector('[data-catname]').addEventListener('input', debounce((e) => { const v = e.target.value.trim(); if (v) saveCatsQuiet((l) => { cat(l).name = v; }); }));
    blk.querySelector('[data-ccolor]').addEventListener('click', () => updCats((l) => { const c = cat(l); c.color = (c.color + 1) % M.CAT_COLORS.length; }));
    blk.querySelectorAll('[data-cmove]').forEach((b) => b.addEventListener('click', () => updCats((l) => { const i = l.findIndex((c) => c.id === id), j = i + +b.dataset.cmove; if (l[j]) [l[i], l[j]] = [l[j], l[i]]; })));
    blk.querySelector('[data-cdel]').addEventListener('click', () => { if (confirm('Remove this category? Its goals stay, without a category.')) updCats((l) => { l.splice(l.findIndex((c) => c.id === id), 1); }); });
    blk.querySelectorAll('[data-sid]').forEach((row) => {
      const sid = row.dataset.sid;
      row.querySelector('[data-subname]').addEventListener('input', debounce((e) => { const v = e.target.value.trim(); if (v) saveCatsQuiet((l) => { const s = cat(l).subs.find((x) => x.id === sid); if (s) s.name = v; }); }));
      row.querySelectorAll('[data-smove]').forEach((b) => b.addEventListener('click', () => updCats((l) => { const subs = cat(l).subs; const i = subs.findIndex((s) => s.id === sid), j = i + +b.dataset.smove; if (subs[j]) [subs[i], subs[j]] = [subs[j], subs[i]]; })));
      row.querySelector('[data-sdel]').addEventListener('click', () => { if (confirm('Remove this subcategory? Its goals stay in the category.')) updCats((l) => { const subs = cat(l).subs; subs.splice(subs.findIndex((s) => s.id === sid), 1); }); });
    });
    const inp = blk.querySelector('[data-addsub]');
    const add = () => { const v = inp.value.trim(); if (v) updCats((l) => { cat(l).subs.push({ id: M.newId(), name: v }); }); };
    blk.querySelector('[data-addsubbtn]').addEventListener('click', add);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
  });
  const addCat = () => { const v = $('#addCat').value.trim(); if (v) updCats((l) => l.push({ id: M.newId(), name: v, subs: [], color: M.nextColor(l) })); };
  $('#addCatBtn').addEventListener('click', addCat);
  $('#addCat').addEventListener('keydown', (e) => { if (e.key === 'Enter') addCat(); });
}

// ---------- Monthly and weekly goals you enter by hand (kept from before) ----------
function handItems(D, list, kind) {
  return list.filter((it) => !V.f.cat || it.cat === V.f.cat).map((it) => {
    const open = V.openItem === it.id;
    const g = it.goal && D.goals.find((x) => x.id === it.goal);
    const c = catById(D, it.cat);
    return `<div class="g-item ${it.done ? 'done' : ''}" data-kind="${kind}" data-iid="${esc(it.id)}">
      <div class="g-line">
        <button class="g-check small" data-idone aria-pressed="${!!it.done}" aria-label="${it.done ? 'Uncheck' : 'Check'}">${it.done ? '✓' : ''}</button>
        <input type="text" class="g-text" data-if="text" value="${esc(it.text)}" aria-label="${kind === 'int' ? 'Monthly goal' : 'Weekly goal'}">
        <button class="b-mini" data-iopen aria-label="More options" aria-expanded="${open}">⋯</button>
      </div>
      ${c || g ? `<p class="g-meta">${c ? dot(M.CAT_COLORS[c.color % M.CAT_COLORS.length]) : ''}${[c && c.name, g ? `toward “${g.title}”` : ''].filter(Boolean).map(esc).join(' · ')}</p>` : ''}
      ${open ? `<div class="g-edit row">
        <select data-if="cat" aria-label="Category"><option value="">No category</option>${D.cats.map((x) => `<option value="${esc(x.id)}" ${x.id === it.cat ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
        <select data-if="goal" aria-label="Linked goal"><option value="">No linked goal</option>${D.goals.filter((x) => x.status !== 'archived' || x.id === it.goal).map((x) => `<option value="${esc(x.id)}" ${x.id === it.goal ? 'selected' : ''}>${esc(x.title || 'Untitled goal')}</option>`).join('')}</select>
        <button class="b-link" data-idel>Delete</button>
      </div>` : ''}
    </div>`;
  }).join('');
}
function wireHandItems(storeKey) {
  const root = CTX.root;
  const upd = async (id, fn, again = true) => { const l = await store.kvGet(storeKey, []); const i = l.findIndex((x) => x.id === id); if (i < 0) return; fn(l, i); await store.kvSet(storeKey, l); if (again) redraw(); };
  root.querySelectorAll('[data-iid]').forEach((row) => {
    const id = row.dataset.iid;
    row.querySelector('[data-idone]').addEventListener('click', () => upd(id, (l, i) => { l[i].done = !l[i].done; }));
    row.querySelector('[data-iopen]').addEventListener('click', () => { V.openItem = V.openItem === id ? null : id; redraw(); });
    row.querySelectorAll('[data-if]').forEach((f) => f.addEventListener(f.tagName === 'SELECT' ? 'change' : 'input', debounce(() => upd(id, (l, i) => { l[i][f.dataset.if] = f.value; }, f.tagName === 'SELECT'), f.tagName === 'SELECT' ? 0 : 400)));
    row.querySelector('[data-idel]')?.addEventListener('click', () => upd(id, (l, i) => { l.splice(i, 1); }));
  });
  const inp = root.querySelector('#addHand'), btn = root.querySelector('#addHandBtn');
  const add = async () => { const v = inp.value.trim(); if (!v) return; const l = await store.kvGet(storeKey, []); l.push({ id: M.newId(), text: v, cat: V.f.cat || '', goal: '', done: false }); await store.kvSet(storeKey, l); redraw(); };
  btn.addEventListener('click', add);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
}

// ---------- Monthly ----------
async function monthly(D, today) {
  const ym = V.month;
  const [from, to] = M.monthRange(ym);
  const hand = await store.kvGet(`intentions:${ym}`, []);
  const filt = microPasses(D);
  const occ = M.occurrences(D, from, to, filt);
  const once = occ.filter((o) => !M.isRecurring(o.m));
  const recurring = [...new Set(occ.filter((o) => M.isRecurring(o.m)).map((o) => o.m))];
  const dls = M.deadlines(D, from, to, (m, g) => passes(D, g));
  const days = daysInMonth(...ym.split('-').map(Number));
  const practiceRow = (m) => {
    const g = parentOf(D, m);
    const mine = occ.filter((o) => o.m === m);
    const byDate = new Map(mine.map((o) => [o.date, o]));
    const cells = [];
    for (let d = 1; d <= days; d++) {
      const k = `${ym}-${String(d).padStart(2, '0')}`;
      const o = byDate.get(k);
      cells.push(o ? `<button class="gx-dotcell ${o.state} ${k > today ? 'future' : ''} ${k === today ? 'today' : ''}" data-occ="${esc(m.id)}|${o.orig}" data-occopen aria-label="${esc(m.title)}, ${esc(shortDate(k))}: ${k > today && o.state === 'open' ? 'planned' : stateWord[o.state]}">${o.state === 'done' ? '●' : o.state === 'skipped' ? '–' : '○'}</button>` : `<span class="gx-dotcell none ${k === today ? 'today' : ''}" aria-hidden="true"></span>`);
    }
    return `<div class="gx-prac" style="--c:${colorOf(D, g && g.cat)}"><button class="gx-occ-t" data-openmicro="${esc(m.id)}">${dot(colorOf(D, g && g.cat))}<span>${esc(m.title)}</span><span class="gx-sub">${esc([M.describeSchedule(M.currentSchedule(m), shortDate), g && g.title].filter(Boolean).join(' · '))}</span></button>
      <div class="gx-dots" style="--n:${days}">${cells.join('')}</div></div>`;
  };
  return `${navHead('month', 'The month', monthName(ym))}
    <section class="section"><p class="label">Monthly goals</p>
      <p class="tiny">Your own goals and intentions for the month.</p>
      <div class="g-list">${handItems(D, hand, 'int') || '<p class="muted small">A quality, a practice, an experience you want this month.</p>'}</div>
      <div class="g-add"><input type="text" id="addHand" placeholder="Add a monthly goal…" aria-label="New monthly goal"><button class="btn quiet" id="addHandBtn">Add</button></div>
    </section>
    ${dls.length ? `<section class="section"><p class="label">Deadlines this month</p>${dls.map((d) => deadlineRow(D, d)).join('')}</section>` : ''}
    ${once.length ? `<section class="section"><p class="label">Milestones and one-time steps</p>${once.map((o) => occRow(D, o, today, { showDate: true })).join('')}</section>` : ''}
    ${recurring.length ? `<section class="section"><p class="label">Practices this month</p><p class="tiny">● done · – skipped · ○ planned or not marked. Tap a mark to change it.</p>${recurring.map(practiceRow).join('')}</section>` : ''}
    ${!dls.length && !once.length && !recurring.length ? '<p class="muted small">Nothing from your goals is scheduled this month.</p>' : ''}
    <section class="section">${miniWheel(D, from, to, today, `month:${ym}`)}</section>`;
}
function wireMonthly() { wireHandItems(`intentions:${V.month}`); }

// ---------- practice library and weekly plan: storage ----------
const planKey = (monday) => `gx:plan:${monday}`;
const getPlan = (monday) => store.kvGet(planKey(monday), []);
const savePlan = (monday, l) => store.kvSet(planKey(monday), l);
const getPractices = () => store.kvGet('gx:practices', []);
const savePractices = (l) => store.kvSet('gx:practices', l);
const catColorOrNone = (D, cat) => (catById(D, cat) ? colorOf(D, cat) : '#8a8478');

/** Before a practice changes, keep past and completed plan entries as they were. */
async function freezeAll(practice, today) {
  for (const { k, v } of await store.kvPrefix('gx:plan:')) {
    if (Array.isArray(v) && M.freezeEntries(v, practice, today)) await store.kvSet(k, v);
  }
}

/** Items grouped under your categories, in your order. items: [{ cat, html }] */
function byCategory(D, items, { heads = true } = {}) {
  const groups = [...D.cats.map((c) => ({ c, l: items.filter((x) => x.cat === c.id) })), { c: null, l: items.filter((x) => !catById(D, x.cat)) }];
  return groups.filter((g) => g.l.length).map((g) => `<div class="px-group" style="--c:${g.c ? M.CAT_COLORS[g.c.color % M.CAT_COLORS.length] : '#8a8478'}">
    ${heads ? `<p class="px-gh">${dot(g.c ? M.CAT_COLORS[g.c.color % M.CAT_COLORS.length] : '#8a8478')}${esc(g.c ? g.c.name : 'Other')}</p>` : ''}${g.l.map((x) => x.html).join('')}</div>`).join('');
}

const minutesText = (m) => (m ? (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`) : '');

// ---------- Weekly: goals, the plan, milestones ----------
async function weekly(D, today) {
  const wk = V.week;
  const [from, to] = M.weekRange(wk);
  const hand = await store.kvGet(`focus:${wk}`, []);
  const plan = await getPlan(wk);
  const lib = await getPractices();
  const prevPlan = await getPlan(addDays(wk, -7));
  const filtOk = (cat) => !V.f.cat || cat === V.f.cat;
  const once = M.occurrences(D, from, to, (m) => !M.isRecurring(m) && passes(D, parentOf(D, m)));
  const assigned = D.micro.filter((m) => m.week === wk && !M.isRecurring(m) && passes(D, parentOf(D, m)));
  const assignable = D.micro.filter((m) => !M.isRecurring(m) && ['none', 'deadline'].includes(M.currentSchedule(m).type) && m.week !== wk && !M.microDone(D, m) && m.status === 'active' && passes(D, parentOf(D, m)));
  const dls = M.deadlines(D, from, addDays(to, 14), (m, g) => passes(D, g)).filter((d) => !d.done);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const k = addDays(wk, i);
    const entries = plan.filter((e) => e.date === k).map((e) => ({ e, v: M.entryView(e, lib) })).filter((x) => x.v && filtOk(x.v.cat));
    const chips = entries.map(({ e, v }) => ({ cat: v.cat, html: `<button class="px-chip ${e.done ? 'done' : ''}" data-entry="${esc(e.id)}" style="--c:${catColorOrNone(D, v.cat)}" aria-label="${esc(v.name)}${e.done ? ', done' : ''}: move, remove or mark">${e.done ? '✓ ' : ''}${esc(v.name)}</button>` }));
    days.push(`<div class="px-day ${k === today ? 'today' : ''}">
      <div class="px-day-h"><span class="gx-day-h">${WD_NAMES[i]} <span class="tiny">${esc(shortDate(k))}${k === today ? ' · today' : ''}</span></span><button class="b-link" data-addday="${k}" aria-label="Add practices to ${WD_NAMES[i]}">+ Add</button></div>
      ${chips.length ? `<div class="px-chips">${byCategory(D, chips, { heads: false })}</div>` : ''}
    </div>`);
  }
  const withFreq = lib.filter((p) => p.status !== 'archived' && p.freq && filtOk(p.cat));
  return `${navHead('week', 'The week of', `${shortDate(wk)} – ${shortDate(to)}`)}
    <section class="section"><p class="label">Weekly goals</p>
      <div class="g-list">${handItems(D, hand, 'focus') || '<p class="muted small">A few things you want to give attention to this week.</p>'}</div>
      <div class="g-add"><input type="text" id="addHand" placeholder="Add a weekly goal…" aria-label="New weekly goal"><button class="btn quiet" id="addHandBtn">Add</button></div>
    </section>
    <section class="section"><p class="label">This week's plan</p>
      ${!lib.some((p) => p.status !== 'archived') ? '<p class="small muted">Your practice library is empty. Create practices under <a href="#/goals/practices">Practices</a>, then place them on the days that suit this week.</p>' : ''}
      ${!plan.length && prevPlan.length ? '<div class="btn-row"><button class="btn quiet" id="copyPrev">Start from last week’s plan</button></div><p class="tiny">Or start blank: add practices to any day below.</p>' : ''}
      ${days.join('')}
      ${withFreq.length ? `<div class="px-freq"><p class="tiny">Planned this week, next to how often you'd like each one:</p>${withFreq.map((p) => { const n = plan.filter((e) => e.pid === p.id).length; return `<p class="px-freq-r">${dot(catColorOrNone(D, p.cat))}<span>${esc(p.name)}</span><span class="tiny">${n} planned · about ${p.freq} a week</span></p>`; }).join('')}</div>` : ''}
    </section>
    ${once.length ? `<section class="section"><p class="label">Milestones this week</p>${once.map((o) => occRow(D, o, today, { showDate: true })).join('')}</section>` : ''}
    <section class="section"><p class="label">Steps for this week</p>
      ${assigned.map((m) => microRow(D, m, today)).join('') || '<p class="tiny">Unscheduled steps you choose for this week appear here.</p>'}
      ${assignable.length ? `<div class="g-add"><select id="assignStep" aria-label="Choose a step for this week"><option value="">Choose a step for this week…</option>${assignable.map((m) => `<option value="${esc(m.id)}">${esc(m.title)}${parentOf(D, m) ? ` (${esc(parentOf(D, m).title)})` : ''}</option>`).join('')}</select><button class="btn quiet" id="assignBtn">Add</button></div>` : ''}
    </section>
    ${dls.length ? `<section class="section"><p class="label">Coming deadlines</p>${dls.map((d) => deadlineRow(D, d)).join('')}</section>` : ''}`;
}
function wireWeekly(D, today) {
  const root = CTX.root;
  wireHandItems(`focus:${V.week}`);
  root.querySelector('#assignBtn')?.addEventListener('click', () => {
    const id = root.querySelector('#assignStep').value; if (!id) return;
    mutate((D2) => { const m = D2.micro.find((x) => x.id === id); if (m) m.week = V.week; }, ['micro']);
  });
  root.querySelector('#copyPrev')?.addEventListener('click', async () => {
    const prev = await getPlan(addDays(V.week, -7));
    await savePlan(V.week, M.copyWeek(prev, addDays(V.week, -7), V.week, await getPractices()));
    redraw();
  });
  root.querySelectorAll('[data-addday]').forEach((b) => b.addEventListener('click', () => openPicker(D, V.week, b.dataset.addday)));
  root.querySelectorAll('[data-entry]').forEach((b) => b.addEventListener('click', () => openEntrySheet(D, V.week, b.dataset.entry, today)));
}

/** Choose practices from the library and the days to place them on. */
async function openPicker(D, monday, dayKey) {
  const lib = (await getPractices()).filter((p) => p.status !== 'archived');
  if (!lib.length) { location.hash = '#/goals/practices'; return; }
  const rows = lib.map((p) => ({ cat: p.cat, html: `<label class="px-pick"><input type="checkbox" value="${esc(p.id)}"><span>${esc(p.name)}</span>${p.minutes ? `<span class="tiny">${esc(minutesText(p.minutes))}</span>` : ''}</label>` }));
  const { el, close } = sheet('Add to the plan', `
    <div class="px-picklist">${byCategory(D, rows)}</div>
    <p class="label" style="margin-top:12px">On</p>
    <div class="gx-wds" role="group" aria-label="Days">${WD_NAMES.map((n, i) => { const k = addDays(monday, i); return `<label class="gx-wd-t"><input type="checkbox" value="${k}" ${k === dayKey ? 'checked' : ''}><span title="${n}">${n.slice(0, 3)}</span></label>`; }).join('')}</div>
    <div class="m-actions"><span></span><button class="btn solid" id="px-add">Add</button></div>`);
  el.querySelector('#px-add').addEventListener('click', async () => {
    const pids = [...el.querySelectorAll('.px-picklist input:checked')].map((i) => i.value);
    const dayKeys = [...el.querySelectorAll('.gx-wds input:checked')].map((i) => i.value);
    if (!pids.length || !dayKeys.length) { alert('Choose at least one practice and one day.'); return; }
    const plan = await getPlan(monday);
    for (const k of dayKeys) for (const pid of pids) plan.push({ id: M.newId(), pid, date: k });
    await savePlan(monday, plan); close(); redraw();
  });
}

/** One planned practice: move it, remove it from the day, mark it done. */
async function openEntrySheet(D, monday, eid, today) {
  const plan = await getPlan(monday);
  const lib = await getPractices();
  const e = plan.find((x) => x.id === eid); if (!e) return;
  const v = M.entryView(e, lib) || { name: 'A practice no longer in the library', items: [] };
  const { el, close } = sheet(v.name, `
    <p class="tiny">${esc(longDate(e.date))}${v.minutes ? ` · ${esc(minutesText(v.minutes))}` : ''}${v.frozen ? ' · as it was that day' : ''}</p>
    ${v.desc ? `<p class="small">${esc(v.desc)}</p>` : ''}
    ${v.items.length ? `<ol class="px-items">${v.items.map((x) => `<li>${esc(x.text)}${x.note ? `<span class="tiny">${esc(x.note)}</span>` : ''}</li>`).join('')}</ol>` : ''}
    <div class="btn-row gx-sheet-acts"><button class="btn ${e.done ? 'quiet' : 'solid'}" data-a="done">${e.done ? 'Undo done' : 'Mark done'}</button><button class="btn quiet" data-a="rm">Remove from this day</button></div>
    <label class="tiny gx-move">Move to <select data-a="move">${WD_NAMES.map((n, i) => { const k = addDays(monday, i); return `<option value="${k}" ${k === e.date ? 'selected' : ''}>${n}</option>`; }).join('')}</select></label>
    <p class="tiny">Removing it here leaves it in your library.</p>`);
  const apply = async (fn) => { const l = await getPlan(monday); const x = l.find((y) => y.id === eid); if (x) fn(l, x); await savePlan(monday, l); close(); await redraw(); };
  el.querySelector('[data-a="done"]').addEventListener('click', () => apply((l, x) => {
    x.done = !x.done;
    if (x.done && !x.snap) { const p = lib.find((y) => y.id === x.pid); if (p) x.snap = M.snapOf(p); }
    if (!x.done && x.date >= today) delete x.snap;
  }));
  el.querySelector('[data-a="rm"]').addEventListener('click', () => apply((l, x) => { l.splice(l.indexOf(x), 1); }));
  el.querySelector('[data-a="move"]').addEventListener('change', (ev) => apply((l, x) => { x.date = ev.target.value; }));
}

// ---------- Day ----------
async function day(D, today) {
  const k = V.day;
  const monday = mondayOf(k);
  const plan = (await getPlan(monday)).filter((e) => e.date === k);
  const lib = await getPractices();
  const actions = await store.kvGet(`gx:actions:${k}`, []);
  const filtOk = (cat) => !V.f.cat || cat === V.f.cat;
  const occ = M.occurrences(D, k, k, microPasses(D));
  const items = [];
  for (const e of plan) {
    const v = M.entryView(e, lib); if (!v || !filtOk(v.cat)) continue;
    items.push({ cat: v.cat, html: `<div class="px-row ${e.done ? 'done' : ''}" data-dentry="${esc(e.id)}">
      <button class="g-check small" data-edone aria-pressed="${!!e.done}" aria-label="${e.done ? 'Undo done' : 'Mark done'}: ${esc(v.name)}">${e.done ? '✓' : ''}</button>
      ${v.items.length || v.desc ? `<details class="px-det"><summary><span class="px-name">${esc(v.name)}</span>${v.minutes ? `<span class="tiny"> · ${esc(minutesText(v.minutes))}</span>` : ''}</summary>
        ${v.desc ? `<p class="small muted">${esc(v.desc)}</p>` : ''}<ol class="px-items">${v.items.map((x) => `<li>${esc(x.text)}${x.note ? `<span class="tiny">${esc(x.note)}</span>` : ''}</li>`).join('')}</ol></details>`
        : `<span class="px-name">${esc(v.name)}</span>`}
    </div>` });
  }
  for (const o of occ.filter((x) => M.isRecurring(x.m))) {
    const g = parentOf(D, o.m);
    items.push({ cat: (g && g.cat) || '', html: occRow(D, o, today) });
  }
  const steps = occ.filter((x) => !M.isRecurring(x.m));
  const dls = M.deadlines(D, k, k, (m, g) => passes(D, g));
  const slots = [0, 1, 2].map((i) => actions[i] || { id: '', text: '' });
  return `${navHead('day', k === today ? 'Today' : WEEKDAYS[new Date(`${k}T12:00:00Z`).getUTCDay()], longDate(k).split(', ').slice(1).join(', '))}
    <section class="section px-actions">
      <p class="label">Three intentional actions</p>
      <p class="px-q">What three meaningful actions do I want to take ${k === today ? 'today' : 'on this day'}?</p>
      ${slots.map((a, i) => `<div class="px-act"><span class="px-n">${i + 1}</span><input type="text" data-act="${i}" value="${esc(a.text)}" aria-label="Intentional action ${i + 1}"></div>`).join('')}
    </section>
    <section class="section"><p class="label">${k === today ? "Today's" : 'The day’s'} practices</p>
      ${items.length ? byCategory(D, items) : `<p class="small muted">Nothing planned. ${plan.length ? '' : `Place practices on days in <a href="#/goals/weekly" data-goweek>Weekly</a>.`}</p>`}
    </section>
    ${steps.length || dls.length ? `<section class="section"><p class="label">Milestones and deadlines</p>${dls.map((d) => deadlineRow(D, d)).join('')}${steps.map((o) => occRow(D, o, today)).join('')}</section>` : ''}`;
}
function wireDayTab(D, today) {
  const root = CTX.root, k = V.day;
  const saveActs = debounce(async () => {
    const vals = [...root.querySelectorAll('[data-act]')].map((i) => i.value.trim());
    const prev = await store.kvGet(`gx:actions:${k}`, []);
    const list = vals.map((t, i) => ({ id: (prev[i] && prev[i].id) || M.newId(), text: t })).filter((x, i, a) => a.slice(i).some((y) => y.text));
    if (list.some((x) => x.text)) await store.kvSet(`gx:actions:${k}`, list); else await store.kvDelete(`gx:actions:${k}`);
  });
  root.querySelectorAll('[data-act]').forEach((i) => i.addEventListener('input', saveActs));
  root.querySelector('[data-goweek]')?.addEventListener('click', () => { V.week = mondayOf(k); });
  root.querySelectorAll('[data-dentry]').forEach((row) => row.querySelector('[data-edone]').addEventListener('click', async () => {
    const monday = mondayOf(k);
    const l = await getPlan(monday); const lib = await getPractices();
    const x = l.find((y) => y.id === row.dataset.dentry); if (!x) return;
    x.done = !x.done;
    if (x.done && !x.snap) { const p = lib.find((y) => y.id === x.pid); if (p) x.snap = M.snapOf(p); }
    if (!x.done && x.date >= today) delete x.snap;
    await savePlan(monday, l); redraw();
  }));
}

// ---------- Practices: your library ----------
async function practicesTab(D, today) {
  const lib = await getPractices();
  const active = lib.filter((p) => p.status !== 'archived' && (!V.f.cat || p.cat === V.f.cat));
  const arch = lib.filter((p) => p.status === 'archived');
  const card = (p) => {
    const open = V.pxOpen.has(p.id);
    const goals = (p.goals || []).map((id) => D.goals.find((g) => g.id === id)).filter(Boolean);
    const meta = [p.freq ? `about ${p.freq} a week` : '', p.minutes ? minutesText(p.minutes) : '', p.items.length ? plural(p.items.length, 'item') : ''].filter(Boolean).join(' · ');
    return { cat: p.cat, html: `<div class="px-card ${p.status}" data-pid="${esc(p.id)}">
      <button class="gx-card-t" data-ptoggle aria-expanded="${open}"><span class="gx-title">${esc(p.name)}</span>${meta ? `<span class="gx-sub">${esc(meta)}</span>` : ''}</button>
      ${open ? `<div class="px-body">
        ${p.desc ? `<p class="small">${esc(p.desc)}</p>` : ''}
        ${p.items.length ? `<ol class="px-items">${p.items.map((x) => `<li>${esc(x.text)}${x.note ? `<span class="tiny">${esc(x.note)}</span>` : ''}</li>`).join('')}</ol>` : ''}
        ${goals.length ? `<p class="tiny">Supports: ${goals.map((g) => esc(g.title)).join(', ')}</p>` : ''}
        <div class="g-tools"><button class="b-link" data-pedit>Edit</button><button class="b-link" data-pdup>Duplicate</button><button class="b-link" data-parch>${p.status === 'archived' ? 'Restore' : 'Archive'}</button><button class="b-link" data-pdel>Delete</button></div>
      </div>` : ''}</div>` };
  };
  return `<section class="section"><p class="label">Your practices</p>
      <p class="tiny">Named sets of activities you return to. Place them on days in Weekly. Editing a practice changes its future days; days already past keep what they held.</p>
      ${active.length ? byCategory(D, active.map(card)) : '<p class="small muted">No practices yet. Create the first one when you are ready.</p>'}
      <div class="btn-row"><button class="btn" id="px-new">New practice</button></div>
    </section>
    ${arch.length ? `<details class="more gx-shelf" ${V.archOpenPx ? 'open' : ''} data-remember="archOpenPx"><summary>Archived (${arch.length})</summary>${arch.map((p) => card(p).html).join('')}</details>` : ''}`;
}
function wirePractices(D, today) {
  const root = CTX.root;
  root.querySelector('#px-new').addEventListener('click', () => openPracticeEditor(D, null, today));
  root.querySelectorAll('details[data-remember]').forEach((d) => d.addEventListener('toggle', () => { V[d.dataset.remember] = d.open; }));
  root.querySelectorAll('[data-pid]').forEach((c) => {
    const id = c.dataset.pid;
    c.querySelector('[data-ptoggle]').addEventListener('click', () => { if (V.pxOpen.has(id)) V.pxOpen.delete(id); else V.pxOpen.add(id); redraw(); });
    c.querySelector('[data-pedit]')?.addEventListener('click', async () => openPracticeEditor(D, (await getPractices()).find((p) => p.id === id), today));
    c.querySelector('[data-pdup]')?.addEventListener('click', async () => {
      const l = await getPractices(); const p = l.find((x) => x.id === id);
      const copy = { ...structuredClone(p), id: M.newId(), name: `${p.name} (copy)`, status: 'active', created: today, updated: today };
      copy.items = copy.items.map((x) => ({ ...x, id: M.newId() }));
      l.splice(l.indexOf(p) + 1, 0, copy); await savePractices(l); V.pxOpen.add(copy.id); redraw();
    });
    c.querySelector('[data-parch]')?.addEventListener('click', async () => {
      const l = await getPractices(); const p = l.find((x) => x.id === id);
      p.status = p.status === 'archived' ? 'active' : 'archived'; p.updated = today; await savePractices(l); redraw();
    });
    c.querySelector('[data-pdel]')?.addEventListener('click', async () => {
      if (!confirm('Delete this practice? Days already past keep a copy of it; it is removed from today and future days. Archiving keeps it instead.')) return;
      const l = await getPractices(); const p = l.find((x) => x.id === id);
      await freezeAll(p, today);
      for (const { k, v } of await store.kvPrefix('gx:plan:')) {
        const keep = v.filter((e) => !(e.pid === id && !e.snap));
        if (keep.length !== v.length) await store.kvSet(k, keep);
      }
      await savePractices(l.filter((x) => x.id !== id)); redraw();
    });
  });
}

async function openPracticeEditor(D, p, today) {
  const fresh = !p;
  p = p ? structuredClone(p) : { id: M.newId(), name: '', cat: V.f.cat || '', desc: '', items: [], freq: null, minutes: null, goals: [], status: 'active', created: today };
  const goals = D.goals.filter((g) => g.status !== 'archived' || (p.goals || []).includes(g.id));
  const itemRow = (x) => `<div class="px-it" data-iid="${esc(x.id)}"><input type="text" data-it="text" value="${esc(x.text)}" placeholder="Exercise, activity or action" aria-label="Item"><input type="text" data-it="note" value="${esc(x.note || '')}" placeholder="Note (optional)" aria-label="Note"><div class="px-it-t"><button class="b-mini" data-imove="-1" aria-label="Move up">↑</button><button class="b-mini" data-imove="1" aria-label="Move down">↓</button><button class="b-mini" data-idel aria-label="Remove item">×</button></div></div>`;
  const { el, close } = sheet(fresh ? 'New practice' : 'Edit practice', `
    <label class="tiny">Name<input type="text" id="px-name" value="${esc(p.name)}"></label>
    <div class="gx-2">
      <label class="tiny">Category<select id="px-cat"><option value="">No category</option>${D.cats.map((c) => `<option value="${esc(c.id)}" ${c.id === p.cat ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label class="tiny">Usual length, minutes (optional)<input type="number" id="px-min" min="0" inputmode="numeric" value="${p.minutes ?? ''}"></label>
    </div>
    <label class="tiny">Description (optional)<textarea id="px-desc" rows="2">${esc(p.desc || '')}</textarea></label>
    <p class="label" style="margin-top:10px">What it holds</p>
    <div class="px-its">${p.items.map(itemRow).join('')}</div>
    <div class="g-add"><input type="text" id="px-additem" placeholder="Add an item…" aria-label="New item"><button class="btn quiet" id="px-additembtn">Add</button></div>
    <label class="tiny">About how many times a week (optional)<input type="number" id="px-freq" min="0" max="21" inputmode="numeric" value="${p.freq ?? ''}"></label>
    ${goals.length ? `<p class="label" style="margin-top:10px">Supports these goals (optional)</p><div class="px-goals">${goals.map((g) => `<label class="px-pick"><input type="checkbox" value="${esc(g.id)}" ${(p.goals || []).includes(g.id) ? 'checked' : ''}><span>${esc(g.title || 'Untitled goal')}</span></label>`).join('')}</div>` : ''}
    <div class="m-actions"><span></span><button class="btn solid" id="px-save">Save</button></div>`);
  const its = el.querySelector('.px-its');
  const readItems = () => [...its.querySelectorAll('.px-it')].map((r) => ({ id: r.dataset.iid, text: r.querySelector('[data-it="text"]').value.trim(), note: r.querySelector('[data-it="note"]').value.trim() }));
  const drawItems = (list) => { its.innerHTML = list.map(itemRow).join(''); wireItems(); };
  const wireItems = () => its.querySelectorAll('.px-it').forEach((r) => {
    r.querySelector('[data-idel]').addEventListener('click', () => drawItems(readItems().filter((x) => x.id !== r.dataset.iid)));
    r.querySelectorAll('[data-imove]').forEach((b) => b.addEventListener('click', () => { const l = readItems(); const i = l.findIndex((x) => x.id === r.dataset.iid), j = i + +b.dataset.imove; if (l[j]) [l[i], l[j]] = [l[j], l[i]]; drawItems(l); }));
  });
  wireItems();
  const addItem = () => { const inp = el.querySelector('#px-additem'); const t = inp.value.trim(); if (!t) return; drawItems([...readItems(), { id: M.newId(), text: t, note: '' }]); inp.value = ''; inp.focus(); };
  el.querySelector('#px-additembtn').addEventListener('click', addItem);
  el.querySelector('#px-additem').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addItem(); } });
  el.querySelector('#px-save').addEventListener('click', async () => {
    const name = el.querySelector('#px-name').value.trim();
    if (!name) { alert('Give the practice a name.'); return; }
    const num = (id) => { const v = el.querySelector(id).value.trim(); return v === '' ? null : Math.max(0, +v || 0) || null; };
    const l = await getPractices();
    const old = l.find((x) => x.id === p.id);
    if (old) await freezeAll(old, today);
    const next = { ...p, name, cat: el.querySelector('#px-cat').value, desc: el.querySelector('#px-desc').value.trim(), items: readItems().filter((x) => x.text), freq: num('#px-freq'), minutes: num('#px-min'), goals: [...el.querySelectorAll('.px-goals input:checked')].map((i) => i.value), updated: today };
    if (old) l[l.indexOf(old)] = next; else l.push(next);
    await savePractices(l); V.pxOpen.add(next.id); close(); redraw();
  });
}
// ---------- Calendar ----------
function calEntries(D, from, to, today) {
  const f = V.f;
  const occ = M.occurrences(D, from, to, microPasses(D, { useGoal: true }));
  const dls = M.deadlines(D, from, to, (m, g) => passes(D, g, f, { useGoal: true }));
  const keep = (state, date) => f.state === 'all' || (f.state === 'completed' ? state === 'done' : state !== 'done' && state !== 'skipped' && date >= today);
  return {
    occ: occ.filter((o) => keep(o.state, o.date)),
    dls: dls.filter((d) => keep(d.done ? 'done' : 'open', d.date)),
  };
}
async function calendar(D, today) {
  const C = V.cal;
  const legend = `<p class="tiny gx-legend">${dot('var(--text-2)')} practice · ${dot('var(--text-2)', 'tri')} one-time step · ${dot('var(--text-2)', 'diamond')} deadline · ✓ done · – skipped</p>`;
  const modeSeg = `<div class="seg gx-calmode" role="group" aria-label="Calendar view"><button data-calmode="month" class="${C.mode === 'month' ? 'on' : ''}" aria-pressed="${C.mode === 'month'}">Month</button><button data-calmode="week" class="${C.mode === 'week' ? 'on' : ''}" aria-pressed="${C.mode === 'week'}">Week</button></div>`;
  const entryMark = (D2, e) => {
    if (e.kind) { const c = colorOf(D2, e.g && e.g.cat); return `<span class="gx-cm ${e.done ? 'done' : ''}">${dot(c, 'diamond')}</span>`; }
    const g = parentOf(D2, e.m); const c = colorOf(D2, g && g.cat);
    return `<span class="gx-cm ${e.state}">${dot(c, M.isRecurring(e.m) ? 'dot' : 'tri')}</span>`;
  };
  const dayList = (k, E) => {
    const o = E.occ.filter((x) => x.date === k), d = E.dls.filter((x) => x.date === k);
    return `${d.map((x) => deadlineRow(D, x)).join('')}${o.map((x) => occRow(D, x, today)).join('')}` || '<p class="tiny gx-empty">Nothing here.</p>';
  };
  if (C.mode === 'week') {
    const [from, to] = M.weekRange(C.week);
    const E = calEntries(D, from, to, today);
    const days = [];
    for (let i = 0; i < 7; i++) { const k = addDays(from, i); days.push(`<div class="gx-day ${k === today ? 'today' : ''}"><p class="gx-day-h">${WD_NAMES[i]} <span class="tiny">${esc(shortDate(k))}${k === today ? ' · today' : ''}</span></p>${dayList(k, E)}</div>`); }
    return `<div class="gx-calbar">${modeSeg}</div>${navHead('calweek', 'Week of', `${shortDate(from)} – ${shortDate(to)}`)}${legend}${days.join('')}`;
  }
  const [from, to] = M.monthRange(C.month);
  const gridFrom = mondayOf(from);
  const gridTo = addDays(mondayOf(to), 6);
  const E = calEntries(D, gridFrom, gridTo, today);
  if (C.day < from || C.day > to) C.day = today >= from && today <= to ? today : from;
  const cells = [];
  for (let k = gridFrom; k <= gridTo; k = addDays(k, 1)) {
    const inMonth = k >= from && k <= to;
    const items = [...E.dls.filter((x) => x.date === k), ...E.occ.filter((x) => x.date === k)];
    const marks = items.slice(0, 4).map((e) => entryMark(D, e)).join('');
    const n = items.length;
    cells.push(`<button class="gx-cell ${inMonth ? '' : 'out'} ${k === today ? 'today' : ''} ${k === C.day ? 'sel' : ''}" data-calday="${k}" aria-pressed="${k === C.day}" aria-label="${esc(longDate(k))}: ${n ? plural(n, 'item') : 'nothing scheduled'}">
      <span class="gx-cell-d">${parseKey(k).d}</span><span class="gx-cell-m">${marks}${n > 4 ? `<span class="gx-more">+${n - 4}</span>` : ''}</span></button>`);
  }
  return `<div class="gx-calbar">${modeSeg}</div>${navHead('calmonth', 'Goal calendar', monthName(C.month))}${legend}
    <div class="gx-grid" role="group" aria-label="${esc(monthName(C.month))}">${WD_SHORT.map((w, i) => `<span class="gx-wd" aria-hidden="true" title="${WD_NAMES[i]}">${w}</span>`).join('')}${cells.join('')}</div>
    <section class="section gx-dayl"><p class="label">${esc(longDate(C.day))}</p>${dayList(C.day, E)}</section>`;
}
function wireCalendar() {
  const root = CTX.root;
  root.querySelectorAll('[data-calmode]').forEach((b) => b.addEventListener('click', () => {
    V.cal.mode = b.dataset.calmode;
    if (V.cal.mode === 'week') V.cal.week = mondayOf(V.cal.day); else V.cal.month = ymOf(V.cal.week);
    redraw();
  }));
  root.querySelectorAll('[data-calday]').forEach((b) => b.addEventListener('click', () => { V.cal.day = b.dataset.calday; redraw(); }));
}

// ---------- Timeline ----------
function timelineRows(D, from, to, today) {
  const f = V.f;
  const stateOk = (g) => f.state === 'all' || (f.state === 'completed' ? g.status === 'completed' : g.status === 'active' || g.status === 'paused');
  const goals = D.goals.filter((g) => passes(D, g, f, { useGoal: true }) && stateOk(g) && g.status !== 'archived'
    && (+g.year === +from.slice(0, 4) || (g.deadline && g.deadline >= from && g.deadline <= to) || (g.start && g.start <= to && (!g.deadline || g.deadline >= from)) || ((g.status === 'active' || g.status === 'paused') && +g.year <= +from.slice(0, 4))));
  const rows = [], openEnded = [];
  const groupKey = (g) => (V.tl.by === 'sub' ? `${g.cat}/${g.sub || ''}` : g.cat || '');
  const groupName = (g) => { const c = catById(D, g.cat); if (V.tl.by !== 'sub') return c ? c.name : 'No category'; const s = subById(c, g.sub); return `${c ? c.name : 'No category'}${s ? ` · ${s.name}` : ''}`; };
  const order = (g) => { const ci = D.cats.findIndex((c) => c.id === g.cat); const c = catById(D, g.cat); const si = c ? c.subs.findIndex((s) => s.id === g.sub) : -1; return (ci < 0 ? 999 : ci) * 1000 + (si < 0 ? 999 : si); };
  const sorted = goals.slice().sort((a, b) => order(a) - order(b) || (a.order ?? 0) - (b.order ?? 0));
  const occAll = M.occurrences(D, from, to, (m) => sorted.some((g) => g.id === m.goal));
  let lastGroup = null;
  for (const g of sorted) {
    const gk = groupKey(g);
    const color = colorOf(D, g.cat);
    const kids = D.micro.filter((m) => m.goal === g.id && m.status !== 'archived');
    const marks = [];
    const done = g.status === 'completed';
    if (g.start && g.deadline) marks.push({ kind: 'span', a: g.start > from ? g.start : from, b: g.deadline < to ? g.deadline : to, state: done ? 'done' : '' });
    else if (g.start && !g.deadline && g.start <= to) marks.push({ kind: 'open', a: g.start > from ? g.start : from });
    if (g.deadline && g.deadline >= from && g.deadline <= to) marks.push({ kind: 'deadline', a: g.deadline, state: done ? 'done' : '' });
    if (done && g.completed >= from && g.completed <= to) marks.push({ kind: 'done', a: g.completed });
    const kidRows = [];
    for (const m of kids) {
      const km = [];
      const s = M.currentSchedule(m);
      const mo = occAll.filter((o) => o.m === m);
      if (M.isRecurring(m)) {
        const first = mo[0], last = mo[mo.length - 1];
        const ends = s.end || (m.status !== 'active' ? (last && last.date) : null);
        if (first) km.push({ kind: 'band', a: first.date, b: ends && ends < to ? ends : null, open: !ends });
        const ticks = V.tl.zoom === 'month' || s.type === 'monthly';
        if (ticks) for (const o of mo) km.push({ kind: 'tick', a: o.date, state: o.state === 'open' && o.date > today ? 'future' : o.state });
      } else {
        if (m.start && m.deadline) km.push({ kind: 'span', a: m.start > from ? m.start : from, b: m.deadline < to ? m.deadline : to, state: M.microDone(D, m) ? 'done' : '' });
        for (const o of mo) km.push({ kind: 'point', a: o.date, state: o.state });
        if (m.deadline && m.deadline >= from && m.deadline <= to) km.push({ kind: 'deadline', a: m.deadline, state: M.microDone(D, m) ? 'done' : '' });
      }
      if (km.length) kidRows.push({ type: 'micro', id: m.id, label: m.title || 'Untitled', color, marks: km, aria: `${m.title}: ${M.describeSchedule(s, shortDate)}` });
    }
    if (!marks.length && !kidRows.length) { openEnded.push(g); continue; }
    if (gk !== lastGroup) { rows.push({ type: 'group', id: gk, label: groupName(g), color, open: !V.tl.collapsed.has(gk) }); lastGroup = gk; }
    if (V.tl.collapsed.has(gk)) continue;
    const open = V.tl.open.has(g.id);
    rows.push({ type: 'goal', id: g.id, label: g.title || 'Untitled goal', color, marks, open, hasKids: kidRows.length > 0, aria: `${g.title}${g.deadline ? `, deadline ${shortDate(g.deadline)}` : ''}${g.start ? `, from ${shortDate(g.start)}` : ''}` });
    if (open) rows.push(...kidRows);
  }
  return { rows, openEnded };
}
async function timeline(D, today) {
  const T = V.tl;
  const [from, to] = T.zoom === 'year' ? M.yearRange(T.year) : M.monthRange(T.month);
  const { rows, openEnded } = timelineRows(D, from, to, today);
  const width = Math.min(CTX.root.clientWidth || 360, 760);
  return `<div class="gx-calbar">
      <div class="seg" role="group" aria-label="Zoom"><button data-tlzoom="year" class="${T.zoom === 'year' ? 'on' : ''}" aria-pressed="${T.zoom === 'year'}">Year</button><button data-tlzoom="month" class="${T.zoom === 'month' ? 'on' : ''}" aria-pressed="${T.zoom === 'month'}">Month</button></div>
      <div class="seg" role="group" aria-label="Group by"><button data-tlby="cat" class="${T.by === 'cat' ? 'on' : ''}" aria-pressed="${T.by === 'cat'}">Categories</button><button data-tlby="sub" class="${T.by === 'sub' ? 'on' : ''}" aria-pressed="${T.by === 'sub'}">Subcategories</button></div>
    </div>
    ${T.zoom === 'year' ? navHead('tlyear', 'Timeline', String(T.year)) : navHead('tlmonth', 'Timeline', monthName(T.month))}
    <p class="tiny gx-legend"><span class="gx-lg span"></span> goal with start and end · <span class="gx-lg open"></span> open-ended · <span class="gx-lg band"></span> practice · ${dot('var(--text-2)')} one-time · ${dot('var(--text-2)', 'diamond')} deadline · ✓ achieved. Tap a group or goal to open or close it${T.zoom === 'year' ? ', a month name to zoom in' : ''}.</p>
    ${T.zoom === 'year' ? `<div class="gx-months" role="group" aria-label="Zoom into a month">${MONTHS.map((m, i) => `<button data-tlmonth="${T.year}-${String(i + 1).padStart(2, '0')}">${m.slice(0, 3)}</button>`).join('')}</div>` : ''}
    <div class="gx-tl">${rows.length ? timelineSVG({ from, to, rows, today, zoom: T.zoom, width }) : '<p class="muted small">Nothing with dates to place here.</p>'}</div>
    ${openEnded.length ? `<section class="section"><p class="label">Open-ended</p><p class="tiny">Goals with no dates yet. They are not given any here.</p>
      <div class="gx-chips">${openEnded.map((g) => `<button class="gx-chip" data-opengoal="${esc(g.id)}" style="--c:${colorOf(D, g.cat)}">${dot(colorOf(D, g.cat))}${esc(g.title || 'Untitled goal')}</button>`).join('')}</div></section>` : ''}`;
}
function wireTimeline() {
  const root = CTX.root, T = V.tl;
  root.querySelectorAll('[data-tlzoom]').forEach((b) => b.addEventListener('click', () => { T.zoom = b.dataset.tlzoom; if (T.zoom === 'month' && T.month.slice(0, 4) !== String(T.year)) T.month = `${T.year}-01`; if (T.zoom === 'year') T.year = +T.month.slice(0, 4); redraw(); }));
  root.querySelectorAll('[data-tlby]').forEach((b) => b.addEventListener('click', () => { T.by = b.dataset.tlby; redraw(); }));
  root.querySelectorAll('[data-tlmonth]').forEach((b) => b.addEventListener('click', () => { T.month = b.dataset.tlmonth; T.zoom = 'month'; redraw(); }));
  const act = (el, fn) => { el.addEventListener('click', fn); el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } }); };
  root.querySelectorAll('[data-tgroup]').forEach((g) => act(g, () => { const k = g.dataset.tgroup; if (T.collapsed.has(k)) T.collapsed.delete(k); else T.collapsed.add(k); redraw(); }));
  root.querySelectorAll('[data-tgoal]').forEach((g) => act(g, () => { const k = g.dataset.tgoal; if (T.open.has(k)) { T.open.delete(k); redraw(); } else { T.open.add(k); redraw().then(() => openGoalSheet(k)); } }));
  root.querySelectorAll('[data-tmicro]').forEach((g) => act(g, () => openMicroSheet(g.dataset.tmicro)));
}

// ---------- Life Wheel ----------
function wheelData(D, today) {
  const W = V.wh;
  const [from, to] = W.period === 'month' ? M.monthRange(W.month) : M.yearRange(W.year);
  const drill = W.drill && catById(D, W.drill);
  const filt = (m) => { const g = parentOf(D, m); return passes(D, g) && (!drill || (g && g.cat === drill.id)); };
  const groupOfGoal = (g) => (drill ? (subById(drill, g.sub) ? g.sub : '-') : (catById(D, g.cat) ? g.cat : '-'));
  const groupOfMicro = (m) => groupOfGoal(parentOf(D, m) || {});
  const prac = M.practice(D, from, to, today, groupOfMicro, filt);
  const acc = M.accomplishments(D, from, to, (g) => (drill && g.cat !== drill.id ? 'x' : groupOfGoal(g)), (m) => { const g = parentOf(D, m) || {}; return drill && g.cat !== drill.id ? 'x' : groupOfGoal(g); });
  let base = drill ? drill.subs.map((s) => ({ id: s.id, name: s.name, color: M.CAT_COLORS[drill.color % M.CAT_COLORS.length] })) : D.cats.map((c) => ({ id: c.id, name: c.name, color: M.CAT_COLORS[c.color % M.CAT_COLORS.length] }));
  if (!drill && V.f.cat) base = base.filter((b) => b.id === V.f.cat);
  if (prac.has('-') || acc.has('-')) base.push({ id: '-', name: drill ? 'No subcategory' : 'No category', color: drill ? M.CAT_COLORS[drill.color % M.CAT_COLORS.length] : '#8a8478' });
  const maxAcc = Math.max(3, ...base.map((b) => { const a = acc.get(b.id); return a ? a.goals.length + a.milestones.length : 0; }));
  const groups = base.map((b, i) => {
    const p = prac.get(b.id), a = acc.get(b.id);
    const n = a ? a.goals.length + a.milestones.length : 0;
    const value = W.mode === 'practice' ? (p && p.share !== null ? p.share : null) : (n ? n / maxAcc : 0);
    const label = W.mode === 'practice'
      ? (p && p.due ? `${p.done} of ${p.due - p.skipped} planned sessions${p.skipped ? `, ${p.skipped} skipped by choice` : ''}` : 'no practices were planned')
      : (n ? [a.goals.length ? plural(a.goals.length, 'goal') : '', a.milestones.length ? plural(a.milestones.length, 'milestone') : ''].filter(Boolean).join(', ') + ' reached' : 'nothing marked reached');
    return { ...b, short: String(i + 1), value, label, p, a };
  });
  const rings = W.mode === 'practice' ? [{ f: 0.25 }, { f: 0.5, label: '50%' }, { f: 0.75 }, { f: 1, label: '100%' }]
    : Array.from({ length: maxAcc }, (_, i) => ({ f: (i + 1) / maxAcc, label: String(i + 1) }));
  return { from, to, groups, rings, maxAcc, drill };
}
async function wheel(D, today) {
  const W = V.wh;
  const { from, to, groups, rings, maxAcc, drill } = wheelData(D, today);
  const sel = groups.find((g) => g.id === W.sel) || null;
  return `<div class="gx-calbar">
      <div class="seg" role="group" aria-label="Measure"><button data-whmode="practice" class="${W.mode === 'practice' ? 'on' : ''}" aria-pressed="${W.mode === 'practice'}">Practice</button><button data-whmode="acc" class="${W.mode === 'acc' ? 'on' : ''}" aria-pressed="${W.mode === 'acc'}">Accomplishments</button></div>
      <div class="seg" role="group" aria-label="Period"><button data-whper="month" class="${W.period === 'month' ? 'on' : ''}" aria-pressed="${W.period === 'month'}">Month</button><button data-whper="year" class="${W.period === 'year' ? 'on' : ''}" aria-pressed="${W.period === 'year'}">Year</button></div>
    </div>
    ${W.period === 'month' ? navHead('whmonth', drill ? drill.name : 'Life Wheel', monthName(W.month)) : navHead('whyear', drill ? drill.name : 'Life Wheel', String(W.year))}
    ${drill ? `<p class="gx-back"><button class="b-link" data-whback>← All categories</button></p>` : ''}
    <p class="tiny gx-wheel-note">${W.mode === 'practice'
    ? `Each part fills outward with the share of planned sessions you showed up for${to >= today && from <= today ? ', counting sessions that have come due so far' : ''}. Skipped sessions are left out of the share. A hatched part had nothing planned.`
    : `Each ring is one goal or milestone reached in this ${W.period}. The scale is the same for every part (outer ring: ${maxAcc}).`} Parts are not ranked and there is no overall score.</p>
    <div class="gx-wheel" data-wheel>${groups.length ? wheelSVG({ groups, rings, selected: W.sel, title: `Life Wheel, ${W.mode === 'practice' ? 'practice' : 'accomplishments'}` }) : '<p class="muted small">No categories yet.</p>'}</div>
    <ol class="gx-wlegend">${groups.map((g) => `<li><button data-sec="${esc(g.id)}" class="${W.sel === g.id ? 'on' : ''}" aria-pressed="${W.sel === g.id}" style="--c:${g.color}"><span class="gx-wnum">${esc(g.short)}</span>${dot(g.color, g.value === null ? 'hatch' : 'dot')}<span class="gx-wname">${esc(g.name)}</span><span class="gx-sub">${esc(g.label)}</span></button></li>`).join('')}</ol>
    ${sel ? wheelDetail(D, sel, from, to, today, drill) : '<p class="tiny">Tap a part of the wheel for its details.</p>'}`;
}
function wheelDetail(D, g, from, to, today, drill) {
  const inGroup = (goal) => goal && (drill ? (g.id === '-' ? goal.cat === drill.id && !subById(drill, goal.sub) : goal.sub === g.id) : (g.id === '-' ? !catById(D, goal.cat) : goal.cat === g.id));
  const microIn = (m) => inGroup(parentOf(D, m)) && passes(D, parentOf(D, m));
  const all = M.occurrences(D, from, to, microIn);
  const p = g.p || { due: 0, done: 0, skipped: 0 };
  const ahead = all.filter((o) => o.date > today || (o.date === today && o.state === 'open')).length;
  const activeGoals = D.goals.filter((x) => inGroup(x) && x.status === 'active');
  const a = g.a || { goals: [], milestones: [] };
  // history: done sessions per month over the last 12 months up to this period
  const endYm = ymOf(to);
  const hist = [];
  for (let i = 11; i >= 0; i--) {
    const ym = addMonths(endYm, -i);
    const [f, t] = M.monthRange(ym);
    const n = M.occurrences(D, f, t, microIn).filter((o) => o.state === 'done').length;
    hist.push({ ym, n });
  }
  const hmax = Math.max(1, ...hist.map((h) => h.n));
  const cat = !drill && catById(D, g.id);
  return `<section class="section gx-wdetail" style="--c:${g.color}">
    <p class="label">${dot(g.color)}${esc(g.name)}</p>
    <dl class="gx-dl">
      <dt>Practice sessions done</dt><dd>${p.done}${p.due ? ` of ${p.due - p.skipped} due` : ''}</dd>
      ${p.skipped ? `<dt>Skipped by choice</dt><dd>${p.skipped}</dd>` : ''}
      <dt>Still planned in this ${V.wh.period}</dt><dd>${ahead}</dd>
      <dt>Milestones reached</dt><dd>${a.milestones.length ? a.milestones.map((m) => esc(m.title)).join(', ') : '–'}</dd>
      <dt>Goals reached</dt><dd>${a.goals.length ? a.goals.map((x) => esc(x.title)).join(', ') : '–'}</dd>
      <dt>Active goals</dt><dd>${activeGoals.length ? activeGoals.map((x) => esc(x.title)).join(', ') : '–'}</dd>
      ${cat ? `<dt>Subcategories</dt><dd>${cat.subs.length ? cat.subs.map((s) => esc(s.name)).join(', ') : 'none yet'}</dd>` : ''}
    </dl>
    <p class="label" style="margin-top:12px">Sessions done, month by month</p>
    <div class="gx-hist" role="img" aria-label="${hist.map((h) => `${monthName(h.ym)}: ${h.n}`).join(', ')}">${hist.map((h) => `<span class="gx-hbar" title="${esc(monthName(h.ym))}: ${h.n}"><i style="height:${Math.round((h.n / hmax) * 100)}%"></i><b>${h.n || ''}</b><em>${MONTHS[+h.ym.slice(5) - 1][0]}</em></span>`).join('')}</div>
    ${cat && cat.subs.length ? `<div class="btn-row"><button class="btn quiet" data-whdrill="${esc(cat.id)}">See its subcategories</button></div>` : ''}
  </section>`;
}
function wireWheel(D, today) {
  const root = CTX.root, W = V.wh;
  root.querySelectorAll('[data-whmode]').forEach((b) => b.addEventListener('click', () => { W.mode = b.dataset.whmode; redraw(); }));
  root.querySelectorAll('[data-whper]').forEach((b) => b.addEventListener('click', () => { W.period = b.dataset.whper; if (W.period === 'year') W.year = +W.month.slice(0, 4); else if (W.month.slice(0, 4) !== String(W.year)) W.month = `${W.year}-${W.year === +today.slice(0, 4) ? today.slice(5, 7) : '01'}`; redraw(); }));
  root.querySelector('[data-whback]')?.addEventListener('click', () => { W.drill = null; W.sel = null; W.prev = {}; redraw(); });
  root.querySelector('[data-whdrill]')?.addEventListener('click', (e) => { W.drill = e.currentTarget.dataset.whdrill; W.sel = null; W.prev = {}; redraw(); });
  const pick = (id) => { W.sel = W.sel === id ? null : id; redraw(); };
  root.querySelectorAll('[data-sec]').forEach((el) => {
    el.addEventListener('click', () => pick(el.dataset.sec));
    if (el.tagName === 'g') el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(el.dataset.sec); } });
  });
  const svg = root.querySelector('[data-wheel] svg');
  if (svg) W.prev = animateWheel(svg, W.prev);
}

// ---------- shared wiring ----------
function wireCommon(D, today) {
  const root = CTX.root;
  root.querySelectorAll('[data-f]').forEach((s) => s.addEventListener('change', () => {
    V.f[s.dataset.f] = s.value;
    if (s.dataset.f === 'cat') { V.f.sub = ''; V.f.goal = ''; V.wh.sel = null; }
    redraw();
  }));
  root.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => {
    const [k, d] = b.dataset.nav.split(':'); const n = +d;
    if (k === 'year') V.year += n;
    if (k === 'month') V.month = addMonths(V.month, n);
    if (k === 'week') V.week = addDays(V.week, 7 * n);
    if (k === 'day') V.day = addDays(V.day, n);
    if (k === 'calmonth') V.cal.month = addMonths(V.cal.month, n);
    if (k === 'calweek') { V.cal.week = addDays(V.cal.week, 7 * n); V.cal.day = V.cal.week; }
    if (k === 'tlyear') V.tl.year += n;
    if (k === 'tlmonth') V.tl.month = addMonths(V.tl.month, n);
    if (k === 'whmonth') V.wh.month = addMonths(V.wh.month, n);
    if (k === 'whyear') V.wh.year += n;
    V.openItem = null; redraw();
  }));
  root.querySelector('[data-wheellink]')?.addEventListener('click', (e) => {
    const [per, val] = e.currentTarget.dataset.wheellink.split(':');
    V.wh.period = per; if (per === 'year') V.wh.year = +val; else V.wh.month = val; V.wh.mode = 'practice';
  });
}

/** Rows that appear in several views: goal cards, micro rows, occurrences, deadlines. */
function wireRows(D, today) {
  const root = CTX.root;
  root.querySelectorAll('[data-gid]').forEach((card) => {
    const id = card.dataset.gid;
    card.querySelector('[data-gtoggle]')?.addEventListener('click', () => { if (V.open.has(id)) V.open.delete(id); else V.open.add(id); redraw(); });
    card.querySelector('[data-gdone]')?.addEventListener('click', () => mutate((D2) => {
      const g = D2.goals.find((x) => x.id === id); if (!g) return false;
      M.setStatus(g, g.status === 'completed' ? 'active' : 'completed', today);
    }, ['goals']));
    card.querySelectorAll('[data-gedit]').forEach((b) => b.addEventListener('click', () => { V.editGoal = V.editGoal === id ? null : id; V.open.add(id); redraw(); }));
    card.querySelectorAll('[data-gf]').forEach((f) => {
      const k = f.dataset.gf;
      const save = async () => {
        const D2 = await loadAll(); const g = D2.goals.find((x) => x.id === id); if (!g) return;
        g[k] = k === 'year' ? (+f.value || g.year) : f.value;
        if (k === 'cat') g.sub = '';
        await M.save(kv, D2, ['goals']);
        if (f.tagName === 'SELECT' || f.type === 'date' || k === 'year') redraw();
      };
      f.addEventListener(f.tagName === 'SELECT' || f.type === 'date' || f.type === 'number' ? 'change' : 'input', f.tagName === 'SELECT' || f.type === 'date' ? save : debounce(save));
    });
    card.querySelector('[data-gstatus]')?.addEventListener('change', (e) => mutate((D2) => { const g = D2.goals.find((x) => x.id === id); M.setStatus(g, e.target.value, today); }, ['goals']));
    card.querySelectorAll('[data-gmove]').forEach((b) => b.addEventListener('click', () => mutate((D2) => {
      const g = D2.goals.find((x) => x.id === id);
      const peers = D2.goals.filter((x) => x.cat === g.cat && x.sub === g.sub && +x.year === +g.year && x.status === g.status).sort((a, c) => (a.order ?? 0) - (c.order ?? 0));
      peers.forEach((x, i) => { x.order = i; });
      const i = peers.indexOf(g), j = i + +b.dataset.gmove;
      if (!peers[j]) return false;
      [peers[i].order, peers[j].order] = [peers[j].order, peers[i].order];
    }, ['goals'])));
    card.querySelector('[data-gdel]')?.addEventListener('click', () => {
      const n = D.micro.filter((m) => m.goal === id).length;
      if (!confirm(`Delete this goal${n ? ` and its ${plural(n, 'step or practice')}, with their history` : ''}? Archiving keeps everything instead.`)) return;
      mutate((D2) => {
        const mids = new Set(D2.micro.filter((m) => m.goal === id).map((m) => m.id));
        D2.goals = D2.goals.filter((g) => g.id !== id);
        D2.micro = D2.micro.filter((m) => !mids.has(m.id));
        for (const k of Object.keys(D2.occ)) if (mids.has(k.slice(0, k.lastIndexOf('|')))) delete D2.occ[k];
      });
    });
    const inp = card.querySelector('[data-addmicro]');
    if (inp) {
      const add = () => {
        const v = inp.value.trim(); if (!v) return;
        const m = { id: M.newId(), goal: id, title: v, desc: '', start: '', deadline: '', schedules: [{ from: '', type: 'none' }], status: 'active', statusLog: [], created: today, completed: '', week: '', order: D.micro.filter((x) => x.goal === id).length };
        mutate((D2) => { D2.micro.push(m); }, ['micro']).then(() => openMicroSheet(m.id, { fresh: true }));
      };
      card.querySelector('[data-addmicrobtn]').addEventListener('click', add);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    }
  });
  root.querySelectorAll('[data-mid]').forEach((row) => {
    row.querySelector('[data-mdone]')?.addEventListener('click', () => toggleMicroDone(row.dataset.mid, today));
  });
  root.querySelectorAll('[data-openmicro]').forEach((b) => b.addEventListener('click', () => openMicroSheet(b.dataset.openmicro)));
  root.querySelectorAll('[data-opengoal]').forEach((b) => b.addEventListener('click', () => openGoalSheet(b.dataset.opengoal)));
  root.querySelectorAll('[data-occ]').forEach((row) => {
    const [mid, orig] = splitOcc(row.dataset.occ);
    row.querySelector('[data-occdone]')?.addEventListener('click', () => toggleOcc(mid, orig, today));
    const opener = row.matches('[data-occopen]') ? row : row.querySelector('[data-occopen]');
    opener?.addEventListener('click', () => openOccSheet(mid, orig));
  });
}
const splitOcc = (s) => { const i = s.lastIndexOf('|'); return [s.slice(0, i), s.slice(i + 1)]; };

async function toggleOcc(mid, orig, today, after = redraw) {
  const D = await loadAll();
  const r = D.occ[M.occKey(mid, orig)];
  M.setOcc(D, mid, orig, { state: r && r.state === 'done' ? undefined : 'done' }, today);
  await M.save(kv, D, ['occ']);
  await after();
}
async function toggleMicroDone(mid, today) {
  await mutate((D) => {
    const m = D.micro.find((x) => x.id === mid); if (!m) return false;
    const s = M.currentSchedule(m);
    if (s.type === 'once' && s.date) {
      const r = D.occ[M.occKey(mid, s.date)];
      M.setOcc(D, mid, s.date, { state: r && r.state === 'done' ? undefined : 'done' }, today);
    } else M.setStatus(m, m.status === 'completed' ? 'active' : 'completed', today);
  });
}

// ---------- sheets ----------
function sheet(title, html, { sub = '' } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'm-sheet-wrap';
  wrap.innerHTML = `<div class="m-scrim"></div><div class="m-sheet gx-sheet" role="dialog" aria-modal="true" aria-labelledby="gx-st">
    <div class="m-grip" aria-hidden="true"></div>
    <div class="m-head"><h3 id="gx-st">${esc(title)}</h3><button type="button" class="m-close" aria-label="Close">×</button></div>
    ${sub ? `<p class="tiny m-hint">${sub}</p>` : ''}<div class="gx-sheet-b">${html}</div></div>`;
  document.body.appendChild(wrap);
  document.body.classList.add('sheet-open');
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const close = () => { wrap.remove(); document.body.classList.remove('sheet-open'); document.removeEventListener('keydown', onKey); };
  document.addEventListener('keydown', onKey);
  wrap.querySelector('.m-scrim').addEventListener('click', close);
  wrap.querySelector('.m-close').addEventListener('click', close);
  return { el: wrap, close };
}

async function openOccSheet(mid, orig, after = redraw) {
  const D = await loadAll();
  const m = D.micro.find((x) => x.id === mid); if (!m) return;
  const g = parentOf(D, m);
  const today = CTX ? CTX.today : orig;
  const r = D.occ[M.occKey(mid, orig)] || {};
  const date = r.move || orig;
  const st = M.occState(r);
  const { el, close } = sheet(m.title || 'Untitled', `
    <p class="small">${esc(longDate(date))}${r.move ? ` <span class="tiny">(moved from ${esc(shortDate(orig))})</span>` : ''}</p>
    <p class="tiny">${dot(colorOf(D, g && g.cat))}${esc([g && g.title, goalCatLabel(D, g), M.describeSchedule(M.currentSchedule(m), shortDate)].filter(Boolean).join(' · '))}</p>
    ${m.desc ? `<p class="g-desc" style="margin-left:0">${esc(m.desc)}</p>` : ''}
    <p class="small">Marked: <b>${st === 'open' ? (date > today ? 'planned' : 'not marked') : stateWord[st]}</b></p>
    <div class="btn-row gx-sheet-acts">
      <button class="btn ${st === 'done' ? 'quiet' : 'solid'}" data-a="done">${st === 'done' ? 'Undo done' : 'Mark done'}</button>
      <button class="btn quiet" data-a="skip">${st === 'skipped' ? 'Undo skip' : 'Skip this one'}</button>
    </div>
    <label class="tiny gx-move">Move this one to <input type="date" data-a="move" value="${esc(date)}"></label>
    ${r.move ? '<button class="b-link" data-a="unmove">Move it back</button>' : ''}
    <p class="tiny">Only this ${esc(shortDate(orig))} session changes. ${M.isRecurring(m) ? 'The rest of the practice stays as planned.' : ''}</p>
    <div class="btn-row"><button class="b-link" data-a="micro">Edit the practice</button>${g ? '<button class="b-link" data-a="goal">Open the goal</button>' : ''}</div>`);
  const apply = async (patch) => { const D2 = await loadAll(); M.setOcc(D2, mid, orig, patch, today); await M.save(kv, D2, ['occ']); close(); await after(); };
  el.querySelector('[data-a="done"]').addEventListener('click', () => apply({ state: st === 'done' ? undefined : 'done' }));
  el.querySelector('[data-a="skip"]').addEventListener('click', () => apply({ state: st === 'skipped' ? undefined : 'skipped' }));
  el.querySelector('[data-a="move"]').addEventListener('change', (e) => { if (e.target.value) apply({ move: e.target.value }); });
  el.querySelector('[data-a="unmove"]')?.addEventListener('click', () => apply({ move: undefined }));
  el.querySelector('[data-a="micro"]').addEventListener('click', () => { close(); openMicroSheet(mid, { after }); });
  el.querySelector('[data-a="goal"]')?.addEventListener('click', () => { close(); openGoalSheet(g.id); });
}

async function openGoalSheet(gid) {
  const D = await loadAll();
  const g = D.goals.find((x) => x.id === gid); if (!g) return;
  const today = CTX.today;
  const ms = D.micro.filter((m) => m.goal === gid && m.status !== 'archived');
  const { el, close } = sheet(g.title || 'Untitled goal', `
    <p class="tiny">${dot(colorOf(D, g.cat))}${esc([goalCatLabel(D, g) || 'No category', `${g.year}`, g.start ? `from ${shortDate(g.start)}` : '', g.deadline ? `◇ ${shortDate(g.deadline)}` : 'no deadline', g.status].filter(Boolean).join(' · '))}</p>
    ${g.desc ? `<p class="g-desc" style="margin-left:0">${esc(g.desc)}</p>` : ''}
    <div class="gx-micros">${ms.map((m) => microRow(D, m, today)).join('') || '<p class="tiny">No steps or practices yet.</p>'}</div>
    <div class="btn-row gx-sheet-acts"><button class="btn ${g.status === 'completed' ? 'quiet' : 'solid'}" data-a="done">${g.status === 'completed' ? 'Reopen goal' : 'Mark achieved'}</button><button class="btn quiet" data-a="open">Open in Yearly</button></div>`);
  el.querySelector('[data-a="done"]').addEventListener('click', async () => { close(); await mutate((D2) => { const x = D2.goals.find((y) => y.id === gid); M.setStatus(x, x.status === 'completed' ? 'active' : 'completed', today); }, ['goals']); });
  el.querySelector('[data-a="open"]').addEventListener('click', () => { close(); V.year = +g.year; V.open.add(gid); V.f.cat = ''; V.f.sub = ''; if (location.hash === '#/goals/yearly') redraw(); else location.hash = '#/goals/yearly'; });
  el.querySelectorAll('[data-openmicro]').forEach((b) => b.addEventListener('click', () => { close(); openMicroSheet(b.dataset.openmicro); }));
  el.querySelectorAll('[data-mdone]').forEach((b) => b.addEventListener('click', async () => { close(); await toggleMicroDone(b.closest('[data-mid]').dataset.mid, today); }));
}

async function openMicroSheet(mid, { fresh = false, after = redraw } = {}) {
  const D = await loadAll();
  const m = D.micro.find((x) => x.id === mid); if (!m) return;
  const today = CTX ? CTX.today : m.created;
  const g = parentOf(D, m);
  const s = { ...M.currentSchedule(m) };
  const mo = s.monthly || { mode: 'day', day: parseKey(today).d };
  const { el, close } = sheet(fresh ? 'New step or practice' : 'Step or practice', `
    <label class="tiny">Title<input type="text" id="mx-title" value="${esc(m.title)}"></label>
    <label class="tiny">Notes (optional)<textarea id="mx-desc" rows="2">${esc(m.desc || '')}</textarea></label>
    <p class="tiny">${g ? `Part of “${esc(g.title)}”${goalCatLabel(D, g) ? ` · ${esc(goalCatLabel(D, g))}` : ''}` : ''}</p>
    <fieldset class="gx-fs"><legend class="label">When</legend>
      <div class="gx-types" role="radiogroup" aria-label="Schedule">${M.SCHEDULE_TYPES.map(([id, l]) => `<label class="gx-type"><input type="radio" name="mx-type" value="${id}" ${s.type === id ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <div class="gx-sched" data-for="once"><label class="tiny">Date<input type="date" id="mx-date" value="${esc(s.date || '')}"></label></div>
      <div class="gx-sched" data-for="weekly"><div class="gx-wds" role="group" aria-label="Days of the week">${WD_NAMES.map((n, i) => `<label class="gx-wd-t"><input type="checkbox" value="${i + 1}" ${(s.days || []).includes(i + 1) ? 'checked' : ''}><span title="${n}">${n.slice(0, 3)}</span></label>`).join('')}</div></div>
      <div class="gx-sched" data-for="monthly">
        <label class="gx-type"><input type="radio" name="mx-mmode" value="day" ${mo.mode !== 'nth' ? 'checked' : ''}><span>On day <input type="number" id="mx-mday" min="1" max="31" value="${mo.day || parseKey(today).d}" inputmode="numeric"> of each month</span></label>
        <label class="gx-type"><input type="radio" name="mx-mmode" value="nth" ${mo.mode === 'nth' ? 'checked' : ''}><span>On the <select id="mx-nth">${[[1, 'first'], [2, 'second'], [3, 'third'], [4, 'fourth'], [-1, 'last']].map(([v, l]) => `<option value="${v}" ${+mo.nth === v ? 'selected' : ''}>${l}</option>`).join('')}</select> <select id="mx-wd">${WD_NAMES.map((n, i) => `<option value="${i + 1}" ${+mo.wd === i + 1 ? 'selected' : ''}>${n}</option>`).join('')}</select></span></label>
      </div>
      <div class="gx-sched" data-for="daily weekly monthly"><label class="tiny">Ends (optional)<input type="date" id="mx-end" value="${esc(s.end || '')}"></label></div>
      <div class="gx-2">
        <label class="tiny">Start (optional)<input type="date" id="mx-start" value="${esc(m.start || '')}"></label>
        <label class="tiny">Deadline (optional)<input type="date" id="mx-deadline" value="${esc(m.deadline || '')}"></label>
      </div>
    </fieldset>
    <label class="tiny">Status<select id="mx-status">${M.STATUSES.map((x) => `<option value="${x}" ${x === m.status ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    ${M.isRecurring(m) && !fresh ? `<p class="tiny">Changes to the schedule apply from today. Past sessions and what you marked stay as they were.</p>${historyStrip(D, m, today, 16)}` : ''}
    <div class="m-actions"><button class="btn quiet" id="mx-del">${fresh ? 'Discard' : 'Delete'}</button><button class="btn solid" id="mx-save">Save</button></div>`);
  const showFor = () => {
    const t = el.querySelector('[name="mx-type"]:checked')?.value || 'none';
    el.querySelectorAll('.gx-sched').forEach((d) => { d.hidden = !d.dataset.for.split(' ').includes(t); });
  };
  el.querySelectorAll('[name="mx-type"]').forEach((r) => r.addEventListener('change', showFor));
  showFor();
  el.querySelector('#mx-del').addEventListener('click', async () => {
    const D2 = await loadAll();
    const n = Object.keys(D2.occ).filter((k) => k.startsWith(`${mid}|`)).length;
    if (!fresh && !confirm(`Delete this ${M.isRecurring(m) ? 'practice' : 'step'}${n ? ` and its ${plural(n, 'record')}` : ''}? Archiving keeps its history instead.`)) return;
    D2.micro = D2.micro.filter((x) => x.id !== mid);
    for (const k of Object.keys(D2.occ)) if (k.startsWith(`${mid}|`)) delete D2.occ[k];
    await M.save(kv, D2, ['micro', 'occ']); close(); await after();
  });
  el.querySelector('#mx-save').addEventListener('click', async () => {
    const D2 = await loadAll();
    const x = D2.micro.find((y) => y.id === mid); if (!x) return close();
    const type = el.querySelector('[name="mx-type"]:checked')?.value || 'none';
    const sched = { type };
    if (type === 'once') sched.date = el.querySelector('#mx-date').value;
    if (type === 'weekly') sched.days = [...el.querySelectorAll('.gx-wds input:checked')].map((i) => +i.value);
    if (type === 'monthly') {
      const mode = el.querySelector('[name="mx-mmode"]:checked')?.value || 'day';
      sched.monthly = mode === 'nth' ? { mode, nth: +el.querySelector('#mx-nth').value, wd: +el.querySelector('#mx-wd').value } : { mode, day: Math.min(31, Math.max(1, +el.querySelector('#mx-mday').value || 1)) };
    }
    if (M.RECURRING.includes(type)) sched.end = el.querySelector('#mx-end').value;
    if (type === 'weekly' && !sched.days.length) { alert('Choose at least one day of the week.'); return; }
    const prev = M.currentSchedule(x);
    const same = JSON.stringify({ ...prev, from: undefined }) === JSON.stringify({ ...prev, ...sched, from: undefined }) && prev.type === type;
    if (!same) M.editSchedule(x, sched, today);
    x.title = el.querySelector('#mx-title').value.trim() || x.title;
    x.desc = el.querySelector('#mx-desc').value;
    x.start = el.querySelector('#mx-start').value;
    x.deadline = el.querySelector('#mx-deadline').value;
    if (type !== 'none' && type !== 'deadline') x.week = '';
    const status = el.querySelector('#mx-status').value;
    if (status !== x.status) M.setStatus(x, status, today);
    await M.save(kv, D2, ['micro']); close(); await after();
  });
}

// ---------- Today page ----------
/** The ledger keeps only the year's intentions. Goal planning lives in Goals. */
export async function todayHTML(key) {
  const ints = (await store.kvGet(`gx:intent:${parseKey(key).y}`, [])).filter((x) => (x.text || '').trim());
  const openI = await store.kvGet('ui:ledger-intents', false);
  const intents = ints.length ? `<details class="ledger-sec" data-ledger="ui:ledger-intents" ${openI ? 'open' : ''}><summary>Intentions for ${parseKey(key).y}</summary>
    ${ints.map((it) => `<p class="gx-intent-t">${esc(it.text).replace(/\n/g, '<br>')}</p>`).join('')}<a class="tiny" href="#/goals/yearly" style="color:var(--gold)">Goals →</a></details>` : '';
  return intents;
}
export function wireToday(root, key, rerender, realToday) {
  TODAY = { rerender, today: realToday };
  CTX = { ...(CTX || {}), today: realToday };
  root.querySelectorAll('[data-ledger]').forEach((d) => d.addEventListener('toggle', () => store.kvSet(d.dataset.ledger, d.open)));
  root.querySelectorAll('.gx-today [data-occ]').forEach((row) => {
    const [mid, orig] = splitOcc(row.dataset.occ);
    row.querySelector('[data-occdone]').addEventListener('click', () => toggleOcc(mid, orig, realToday, rerender));
    row.querySelector('[data-occopen]').addEventListener('click', () => openOccSheet(mid, orig, rerender));
  });
}
