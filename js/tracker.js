// The daily tracker, in Lauren's notes-app shorthand:
//   2000. 2 climb [5] -8-
//   calories. hours + type of training [miles walked] -hours worked-
// Any part may be left out. Several trainings: "2 climb, 1 run".
// Activities without hours are kept too: "handstands, climbing, hiking" or
// "2 climb, hike" (h is null when no hours were given).

export const DEFAULT_GOAL = 14000;

// Stretching is kept apart from exercise. A day record may hold
//   stretch: { am: true|false, pm: true|false, h: hours|null }
// and older days may have it in the shorthand ("0.5 stretch"); those hours
// count as stretching, not training. Checking a box never adds hours.
export const isStretch = (type) => /^stretch(ing|es)?\b/i.test(String(type || '').trim());

const num = (s) => {
  if (s === undefined || s === null || s === '') return null;
  const n = parseFloat(String(s).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

export function parseLine(raw) {
  const out = { cal: null, train: [], miles: null, work: null };
  if (!raw || !raw.trim()) return out;
  let s = ` ${raw.trim()} `;
  const mi = s.match(/\[\s*([\d.,]+)\s*\]/);
  if (mi) { out.miles = num(mi[1]); s = s.replace(mi[0], ' '); }
  const wk = s.match(/-\s*([\d.,]+)\s*-/);
  if (wk) { out.work = num(wk[1]); s = s.replace(wk[0], ' '); }
  // Optional day letter at the start, e.g. "M." copied from notes.
  s = s.replace(/^\s*(M|T|W|R|F|S|Su|Sa|Th|Tu)\s*\.\s+/i, ' ');
  const cal = s.match(/^\s*([\d,]{2,})\s*\.?/);
  if (cal) { out.cal = num(cal[1]); s = s.slice(cal[0].length); }
  for (const part of s.split(/[,+&;/]| and /)) {
    const p = part.trim().replace(/\.$/, '').trim();
    if (!p) continue;
    const m = p.match(/^([\d.]+)\s*(?:(?:h|hr|hrs|hours?)\b)?\s*(.*)$/i);
    if (m && num(m[1]) !== null) out.train.push({ h: num(m[1]), type: m[2].trim() || 'training' });
    else out.train.push({ h: null, type: p });
  }
  return out;
}

const fmtN = (n) => (n === null || n === undefined ? '' : (Math.round(n * 100) / 100).toString());
const fmtCal = (n) => Math.round(n).toLocaleString('en-US');

export function formatLine(t) {
  if (!t) return '';
  const parts = [];
  if (t.cal !== null && t.cal !== undefined) parts.push(`${Math.round(t.cal)}.`);
  if (t.train && t.train.length) parts.push(trainText(t));
  if (t.miles !== null && t.miles !== undefined) parts.push(`[${fmtN(t.miles)}]`);
  if (t.work !== null && t.work !== undefined) parts.push(`-${fmtN(t.work)}-`);
  return parts.join(' ');
}

/** "2 climb, handstands": hours where given, every activity kept. */
export function trainText(t) {
  return (t && t.train ? t.train : []).map((x) => (x.h == null ? x.type : `${fmtN(x.h)} ${x.type}`)).join(', ');
}

/** Hours of training that day (stretching excluded), or null if no hours were recorded. */
export function trainHours(t) {
  const hs = (t && t.train ? t.train : []).filter((x) => x.h != null && !isStretch(x.type));
  return hs.length ? hs.reduce((a, x) => a + x.h, 0) : null;
}

export function isEmpty(t) {
  return !t || (t.cal == null && (!t.train || !t.train.length) && t.miles == null && t.work == null);
}

/** Stretching hours for a day: the hours box if filled, else any "stretch" hours in the shorthand. */
export function stretchHours(t, stretch) {
  if (stretch && stretch.h != null && stretch.h !== '') return +stretch.h;
  const hs = (t && t.train ? t.train : []).filter((x) => x.h != null && isStretch(x.type));
  return hs.length ? hs.reduce((a, x) => a + x.h, 0) : null;
}

/**
 * Sum a week of tracker records (array of 7, Monday first; nulls allowed).
 * stretches: matching array of day.stretch records (optional).
 * Calories: a day with no calories recorded counts as the daily reference
 * (goal / 7), never as zero, so the projection covers the whole week.
 */
export function sumWeek(records, goal = DEFAULT_GOAL, stretches = []) {
  const tot = { cal: 0, train: 0, types: new Map(), miles: 0, work: 0, calDays: 0, days: 0, stretch: 0, stretchDays: 0 };
  records.forEach((t, i) => {
    const sh = stretchHours(t, stretches[i]);
    if (sh != null) { tot.stretch += sh; tot.stretchDays++; }
  });
  for (const t of records) {
    if (isEmpty(t)) continue;
    tot.days++;
    if (t.cal != null) { tot.cal += t.cal; tot.calDays++; }
    for (const x of t.train || []) {
      if (isStretch(x.type)) continue;
      const k = String(x.type).toLowerCase();
      tot.train += x.h || 0;
      tot.types.set(k, (tot.types.get(k) || 0) + (x.h || 0));
    }
    if (t.miles != null) tot.miles += t.miles;
    if (t.work != null) tot.work += t.work;
  }
  tot.goal = goal;
  tot.daily = goal / 7;
  tot.unrecorded = records.length - tot.calDays + (7 - records.length);
  tot.projected = tot.cal + tot.unrecorded * tot.daily;
  tot.diff = tot.projected - goal;
  return tot;
}

/** A signed difference, written neutrally: "+400", "−250", "0". */
export function signed(n) {
  const d = Math.round(n);
  return d === 0 ? '0' : `${d > 0 ? '+' : '−'}${fmtCal(Math.abs(d))}`;
}

export function typesText(tot) {
  return [...tot.types.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => (v ? `${fmtN(v)} ${k}` : k)).join(', ');
}

/** The summary line in the notes-app format. */
export function summaryLine(tot) {
  const types = typesText(tot);
  const proj = tot.unrecorded ? 'projected ' : '';
  return `${fmtCal(tot.projected)} cals ${proj}(${signed(tot.diff)} vs ${fmtCal(tot.goal)}) (${fmtN(tot.train)}${types ? ': ' + types : ''}) [${fmtN(tot.miles)}] -${fmtN(tot.work)}-${tot.stretchDays ? ` stretch ${fmtN(tot.stretch)}` : ''}`;
}

export { fmtN, fmtCal };
