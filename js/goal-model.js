// Goals: the data model. One source of truth for every Goals view, the Goal
// Calendar, the timeline, the Life Wheel and Today's Practices.
//
// Stored on this device in the key/value store, so it is part of backups:
//   goal-cats         [{ id, name, color, subs: [{ id, name }] }]     categories and subcategories
//   gx:goals          [Goal]       parent goals, all years
//   gx:micro          [Micro]      micro-goals (steps, practices, milestones)
//   gx:occ            { "microId|YYYY-MM-DD": Occ }   one record per occurrence you acted on
//   gx:intent:YYYY    [{ id, text }]                    yearly intentions
//   gx:migrated       ["goals:YYYY/id", ...]           legacy goals already copied in
// Kept from before and still used as they were:
//   intentions:YYYY-MM  monthly goals you enter by hand
//   focus:YYYY-MM-DD    weekly goals you enter by hand (the Monday of the week)
//   goals:YYYY          the original yearly lists, left untouched after migration
//
// Goal  { id, title, desc, cat, sub, year, start, deadline, status, statusLog, created, completed, reflection, order }
// Micro { id, goal, title, desc, start, deadline, schedules, status, statusLog, created, completed, week, order }
//   schedules: [{ from, type, date, days, monthly, end }] newest last. A schedule edit adds
//   a version that starts on the day of the edit, so earlier days keep the plan they had.
//   type: none | once | daily | weekly | monthly | deadline
//   days: ISO weekdays 1 (Mon) .. 7 (Sun); monthly: { mode: 'day', day } or { mode: 'nth', nth: 1..4 | -1, wd: 1..7 }
//   statusLog: [{ from, status }]. Status changes also start on the day they are made.
// Occ   { state: 'done' | 'skipped' | undefined, on: day it was marked, move: day it was moved to }
//
// Dates are calendar keys (YYYY-MM-DD) in the time zone set in Settings.

import { addDays, diffDays, weekday, daysInMonth, parseKey, makeKey, mondayOf } from './dates.js';

export const STATUSES = ['active', 'paused', 'completed', 'archived'];
export const SCHEDULE_TYPES = [
  ['none', 'Unscheduled'], ['once', 'One time'], ['daily', 'Daily'],
  ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['deadline', 'Deadline only'],
];
export const RECURRING = ['daily', 'weekly', 'monthly'];
export const DEFAULT_CATEGORIES = ['Research & Career', 'Athletics & Movement', 'Music & Creativity', 'Financial Independence',
  'Relationships & Community', 'Home & Personal Life', 'Learning & Exploration', 'Other'];

// Category colors: eight hues checked for separation (including for color
// blindness) on the dark background, in this order. Color never carries
// meaning alone: every mark also has a label, a symbol or a pattern.
export const CAT_COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];

export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
export const isoWd = (key) => { const w = weekday(key); return w === 0 ? 7 : w; };
export const occKey = (mid, orig) => `${mid}|${orig}`;
const createdDay = (x) => (x.created || '').slice(0, 10); // created is a local date key

// ---------- loading and saving ----------
export async function load(kv) {
  const [cats, goals, micro, occ] = await Promise.all([
    kv.get('goal-cats', null), kv.get('gx:goals', []), kv.get('gx:micro', []), kv.get('gx:occ', {}),
  ]);
  return { cats: cats || [], goals, micro, occ };
}
export async function save(kv, D, parts = ['cats', 'goals', 'micro', 'occ']) {
  const map = { cats: 'goal-cats', goals: 'gx:goals', micro: 'gx:micro', occ: 'gx:occ' };
  for (const p of parts) await kv.set(map[p], D[p]);
}

/** Make sure the categories exist and carry subcategories and a color. */
export function normalizeCats(cats) {
  let changed = false;
  const used = new Set(cats.map((c) => c.color).filter((x) => x !== undefined));
  for (const c of cats) {
    if (!Array.isArray(c.subs)) { c.subs = []; changed = true; }
    if (c.color === undefined) {
      let i = 0; while (used.has(i) && i < CAT_COLORS.length) i++;
      c.color = i < CAT_COLORS.length ? i : cats.indexOf(c) % CAT_COLORS.length;
      used.add(c.color); changed = true;
    }
  }
  return changed;
}
export function nextColor(cats) {
  const used = new Set(cats.map((c) => c.color));
  for (let i = 0; i < CAT_COLORS.length; i++) if (!used.has(i)) return i;
  return cats.length % CAT_COLORS.length;
}
export const catColor = (cat) => CAT_COLORS[(cat && cat.color) || 0];

/**
 * Copy the original yearly goals (goals:YYYY) into the new model. Safe to run
 * any number of times, and again after restoring an older backup: each legacy
 * goal is copied once, keeps its id (so monthly and weekly links still work),
 * and the original lists are left as they are.
 */
export async function migrate(kv, todayKey) {
  let cats = await kv.get('goal-cats', null);
  if (cats && normalizeCats(cats)) await kv.set('goal-cats', cats);
  const goals = await kv.get('gx:goals', []);
  const seen = new Set(await kv.get('gx:migrated', []));
  const ids = new Set(goals.map((g) => g.id));
  let added = 0;
  for (const { k, v } of await kv.prefix('goals:')) {
    const year = +k.slice(6);
    if (!Array.isArray(v) || !year) continue;
    v.forEach((g, i) => {
      if (!g || !g.id) return;
      const lk = `${k}/${g.id}`;
      if (seen.has(lk)) return;
      seen.add(lk);
      if (ids.has(g.id)) return;
      const status = g.done ? 'completed' : 'active';
      goals.push({
        id: g.id, title: g.title || '', desc: g.desc || '', cat: g.cat || '', sub: '',
        year, start: '', deadline: '', status,
        statusLog: g.done && g.doneDate ? [{ from: g.doneDate, status }] : [],
        created: null, completed: g.done ? (g.doneDate || '') : '', reflection: g.reflection || '',
        order: i, legacy: lk,
      });
      ids.add(g.id); added++;
    });
  }
  if (added) await kv.set('gx:goals', goals);
  if (added || seen.size !== (await kv.get('gx:migrated', [])).length) await kv.set('gx:migrated', [...seen]);
  return added;
}

// ---------- status over time ----------
export function statusAt(item, key) {
  let s = 'active';
  for (const e of item.statusLog || []) if (e.from <= key) s = e.status;
  return s;
}
/** Change status from today on, so earlier days keep the status they had. */
export function setStatus(item, status, todayKey) {
  item.statusLog = (item.statusLog || []).filter((e) => e.from < todayKey);
  const before = statusAt(item, addDays(todayKey, -1));
  if (before !== status || item.statusLog.length) item.statusLog.push({ from: todayKey, status });
  item.status = status;
  if (status === 'completed') item.completed = item.completed && item.completed <= todayKey ? item.completed : todayKey;
  else item.completed = '';
}
export const goalOf = (D, m) => D.goals.find((g) => g.id === m.goal) || null;

/** Is the practice running on this day (its own status and its goal's)? */
export function activeOn(D, m, key) {
  if (statusAt(m, key) !== 'active') return false;
  const g = goalOf(D, m);
  return !g || statusAt(g, key) === 'active';
}

// ---------- schedules ----------
export const currentSchedule = (m) => (m.schedules && m.schedules.length ? m.schedules[m.schedules.length - 1] : { from: '', type: 'none' });
export function scheduleAt(m, key) {
  let s = null;
  for (const v of m.schedules || []) if (v.from <= key) s = v;
  return s || { from: '', type: 'none' };
}
export const isRecurring = (m) => RECURRING.includes(currentSchedule(m).type)
  || (m.schedules || []).some((s) => RECURRING.includes(s.type));

/**
 * Set a new schedule. One-time and unscheduled plans are simply replaced.
 * Recurring plans change from today on; days before today keep the old plan.
 */
export function editSchedule(m, sched, todayKey) {
  const clean = { type: sched.type || 'none' };
  if (sched.type === 'once') clean.date = sched.date || '';
  if (sched.type === 'weekly') clean.days = [...new Set(sched.days || [])].sort();
  if (sched.type === 'monthly') clean.monthly = sched.monthly || { mode: 'day', day: 1 };
  if (RECURRING.includes(sched.type) && sched.end) clean.end = sched.end;
  const list = m.schedules || [];
  const past = list.filter((v) => v.from < todayKey);
  const hadRecurring = past.some((v) => RECURRING.includes(v.type));
  const began = (m.start || createdDay(m) || todayKey) < todayKey;
  if (!hadRecurring || !began) m.schedules = [{ from: '', ...clean }];
  else m.schedules = [...past, { from: todayKey, ...clean }];
}

export function plannedBySchedule(s, key) {
  if (!s || (s.end && key > s.end)) return false;
  switch (s.type) {
    case 'once': return key === s.date;
    case 'daily': return true;
    case 'weekly': return (s.days || []).includes(isoWd(key));
    case 'monthly': {
      const mo = s.monthly || {};
      const { y, m, d } = parseKey(key);
      if (mo.mode === 'nth') {
        if (isoWd(key) !== +mo.wd) return false;
        if (+mo.nth === -1) return d + 7 > daysInMonth(y, m);
        return Math.ceil(d / 7) === +mo.nth;
      }
      return d === Math.min(+mo.day || 1, daysInMonth(y, m));
    }
    default: return false;
  }
}

/** Planned on this day by its schedule, its start date and its status (records aside). */
export function plannedOn(D, m, key) {
  const first = m.start || createdDay(m);
  const s = scheduleAt(m, key);
  if (first && key < first && s.type !== 'once') return false;
  return plannedBySchedule(s, key) && activeOn(D, m, key);
}

// ---------- occurrences ----------
function recordsByMicro(D) {
  const by = new Map();
  for (const [k, r] of Object.entries(D.occ || {})) {
    const i = k.lastIndexOf('|');
    const mid = k.slice(0, i), orig = k.slice(i + 1);
    if (!by.has(mid)) by.set(mid, []);
    by.get(mid).push({ orig, rec: r });
  }
  return by;
}
export const occState = (rec) => (rec && rec.state) || 'open';

/**
 * Every scheduled occurrence whose (possibly moved) date falls in [from, to].
 * An occurrence you have acted on (done, skipped or moved) is always kept,
 * whatever later edits to the schedule or status say.
 */
export function occurrences(D, from, to, filter = () => true) {
  const by = recordsByMicro(D);
  const out = [];
  for (const m of D.micro) {
    if (!filter(m)) continue;
    const recs = by.get(m.id) || [];
    const recAt = new Map(recs.map((r) => [r.orig, r.rec]));
    const sched = m.schedules || [];
    if (sched.some((s) => s.type !== 'none' && s.type !== 'deadline')) {
      for (let k = from; k <= to; k = addDays(k, 1)) {
        const rec = recAt.get(k);
        if (!(rec && (rec.state || rec.move)) && !plannedOn(D, m, k)) continue;
        const date = (rec && rec.move) || k;
        if (date >= from && date <= to) out.push({ m, orig: k, date, rec: rec || null, state: occState(rec), moved: !!(rec && rec.move) });
      }
    }
    // Occurrences moved into the range from outside it.
    for (const { orig, rec } of recs) {
      if (orig >= from && orig <= to) continue;
      if (rec.move && rec.move >= from && rec.move <= to && (rec.state || rec.move)) {
        out.push({ m, orig, date: rec.move, rec, state: occState(rec), moved: true });
      }
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.m.order ?? 0) - (b.m.order ?? 0)));
}

export function setOcc(D, mid, orig, patch, todayKey) {
  const k = occKey(mid, orig);
  const r = { ...(D.occ[k] || {}), ...patch };
  if ('state' in patch) { if (patch.state) r.on = todayKey; else delete r.on; }
  if (!r.state) delete r.state;
  if (!r.move || r.move === orig) delete r.move;
  if (r.state || r.move) D.occ[k] = r; else delete D.occ[k];
}

/** Deadlines of goals and micro-goals in [from, to]. */
export function deadlines(D, from, to, filter = () => true) {
  const out = [];
  for (const g of D.goals) if (g.deadline && g.deadline >= from && g.deadline <= to && filter(null, g)) out.push({ kind: 'goal', g, date: g.deadline, done: g.status === 'completed' });
  for (const m of D.micro) {
    const g = goalOf(D, m);
    if (m.deadline && m.deadline >= from && m.deadline <= to && filter(m, g)) out.push({ kind: 'micro', m, g, date: m.deadline, done: microDone(D, m) });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** A non-recurring micro-goal is done when you say so (or its one occurrence is done). */
export function microDone(D, m) {
  if (m.status === 'completed') return true;
  const s = currentSchedule(m);
  if (s.type === 'once' && s.date) return occState(D.occ[occKey(m.id, s.date)]) === 'done';
  return false;
}
export function microDoneOn(D, m) {
  if (m.status === 'completed' && m.completed) return m.completed;
  const s = currentSchedule(m);
  if (s.type === 'once' && s.date) { const r = D.occ[occKey(m.id, s.date)]; if (occState(r) === 'done') return r.on || s.date; }
  return '';
}

// ---------- category of anything ----------
export function catOf(D, m) {
  const g = m && m.goal !== undefined ? goalOf(D, m) : m;
  return { cat: (g && g.cat) || '', sub: (g && g.sub) || '' };
}

// ---------- progress ----------
/**
 * Practice: for each group, scheduled occurrences that have come due in the
 * period (dates before today, plus today's or later ones once you have marked them), how
 * many you did, and how many you chose to skip. Skipped ones are left out of
 * the share, since skipping was a choice; future ones never count.
 * groupBy(m) returns a group id.
 */
export function practice(D, from, to, todayKey, groupBy, filter) {
  const out = new Map();
  for (const o of occurrences(D, from, to, filter)) {
    // Due: dates before today. Today's and later ones count only once marked (done early, or skipped).
    if (o.date >= todayKey && o.state === 'open') continue;
    const gid = groupBy(o.m);
    const s = out.get(gid) || { due: 0, done: 0, skipped: 0 };
    s.due++; if (o.state === 'done') s.done++; if (o.state === 'skipped') s.skipped++;
    out.set(gid, s);
  }
  for (const s of out.values()) { const base = s.due - s.skipped; s.share = base > 0 ? s.done / base : null; }
  return out;
}

/** Accomplishments: distinct parent goals and one-time milestones completed in the period. */
export function accomplishments(D, from, to, groupOfGoal, groupOfMicro) {
  const out = new Map();
  const add = (gid, kind, item) => {
    const s = out.get(gid) || { goals: [], milestones: [] };
    if (!s[kind].includes(item)) s[kind].push(item);
    out.set(gid, s);
  };
  for (const g of D.goals) if (g.status === 'completed' && g.completed && g.completed >= from && g.completed <= to) add(groupOfGoal(g), 'goals', g);
  for (const m of D.micro) {
    if (isRecurring(m)) continue;
    const on = microDoneOn(D, m);
    if (on && on >= from && on <= to) add(groupOfMicro(m), 'milestones', m);
  }
  return out;
}

// ---------- helpers for views ----------
export function monthRange(ym) {
  const [y, m] = ym.split('-').map(Number);
  return [makeKey(y, m, 1), makeKey(y, m, daysInMonth(y, m))];
}
export const yearRange = (y) => [makeKey(y, 1, 1), makeKey(y, 12, 31)];
export const weekRange = (monday) => [monday, addDays(monday, 6)];

const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const ORD = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', '-1': 'last' };
const WDL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export function describeSchedule(s, fmt = (k) => k) {
  switch (s.type) {
    case 'once': return s.date ? `On ${fmt(s.date)}` : 'One time, no date yet';
    case 'daily': return `Every day${s.end ? ` until ${fmt(s.end)}` : ''}`;
    case 'weekly': return `${(s.days || []).length ? (s.days.length === 7 ? 'Every day' : `Every ${s.days.map((d) => WD[d - 1]).join(', ')}`) : 'Weekly, no days chosen'}${s.end ? ` until ${fmt(s.end)}` : ''}`;
    case 'monthly': {
      const mo = s.monthly || {};
      const t = mo.mode === 'nth' ? `The ${ORD[mo.nth] || 'first'} ${WDL[(+mo.wd || 1) - 1]} of each month` : `Monthly on day ${mo.day || 1}`;
      return `${t}${s.end ? ` until ${fmt(s.end)}` : ''}`;
    }
    case 'deadline': return 'Deadline only';
    default: return 'Unscheduled';
  }
}

export { mondayOf, diffDays };

// ---------- practice library and weekly plan ----------
// gx:practices     [Practice]  your reusable practices (the library starts empty)
//   Practice { id, name, cat, desc, items: [{ id, text, note }], freq, minutes, goals: [goalId], status, created, updated }
// gx:plan:MONDAY   [Entry]     the week's plan: which practice on which day
//   Entry { id, pid, date, done, snap }
// A plan entry shows its practice as it is now, until the day has passed or the
// entry is marked done: then it keeps a copy (snap) of the practice as it was,
// so later edits to the practice never rewrite past days.
// gx:actions:DATE  [{ id, text }]  up to three intentional actions for a day

export const snapOf = (p) => ({ name: p.name, cat: p.cat || '', desc: p.desc || '', items: (p.items || []).map((x) => ({ ...x })), minutes: p.minutes ?? null });

/** Freeze past or completed entries of this practice before it changes. Returns true if any changed. */
export function freezeEntries(entries, practice, todayKey) {
  let changed = false;
  for (const e of entries) {
    if (e.pid === practice.id && !e.snap && (e.date < todayKey || e.done)) { e.snap = snapOf(practice); changed = true; }
  }
  return changed;
}

/** How an entry reads: its frozen copy, else the practice as it is now. */
export function entryView(e, practices) {
  if (e.snap) return { ...e.snap, frozen: true };
  const p = practices.find((x) => x.id === e.pid);
  return p ? snapOf(p) : null;
}

/** A new week's entries copied from another week (same weekdays, nothing marked). */
export function copyWeek(prevEntries, fromMonday, toMonday, practices) {
  const shift = diffDays(fromMonday, toMonday);
  const live = new Set(practices.filter((p) => p.status !== 'archived').map((p) => p.id));
  return prevEntries.filter((e) => live.has(e.pid)).map((e) => ({ id: newId(), pid: e.pid, date: addDays(e.date, shift) }));
}
