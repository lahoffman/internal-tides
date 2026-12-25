// The daily tracker, in Lauren's notes-app shorthand:
//   2000. 2 climb [5] -8-
//   calories. hours + type of training [miles walked] -hours worked-
// Any part may be left out. Several trainings: "2 climb, 1 run".
// Activities without hours are kept too: "handstands, climbing, hiking" or
// "2 climb, hike" (h is null when no hours were given).

export const DEFAULT_GOAL = 14000;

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

/** Hours of training that day, or null if no hours were recorded. */
export function trainHours(t) {
  const hs = (t && t.train ? t.train : []).filter((x) => x.h != null);
  return hs.length ? hs.reduce((a, x) => a + x.h, 0) : null;
}

export function isEmpty(t) {
  return !t || (t.cal == null && (!t.train || !t.train.length) && t.miles == null && t.work == null);
}

/** Sum a week of tracker records (array of 7, Monday first; nulls allowed). */
export function sumWeek(records, goal = DEFAULT_GOAL) {
  const tot = { cal: 0, train: 0, types: new Map(), miles: 0, work: 0, calDays: 0, days: 0 };
  for (const t of records) {
    if (isEmpty(t)) continue;
    tot.days++;
    if (t.cal != null) { tot.cal += t.cal; tot.calDays++; }
    for (const x of t.train || []) {
      const k = String(x.type).toLowerCase();
      tot.train += x.h || 0;
      tot.types.set(k, (tot.types.get(k) || 0) + (x.h || 0));
    }
    if (t.miles != null) tot.miles += t.miles;
    if (t.work != null) tot.work += t.work;
  }
  tot.diff = tot.cal - goal;
  tot.goal = goal;
  return tot;
}

export function diffText(tot) {
  const d = Math.round(tot.diff);
  if (d === 0) return `right at ${fmtCal(tot.goal)}`;
  return `${d > 0 ? '+' : '−'}${fmtCal(Math.abs(d))} ${d > 0 ? 'over' : 'under'} ${fmtCal(tot.goal)}`;
}

export function typesText(tot) {
  return [...tot.types.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => (v ? `${fmtN(v)} ${k}` : k)).join(', ');
}

/** The summary line in the notes-app format. */
export function summaryLine(tot) {
  const d = Math.round(tot.diff);
  const sign = d >= 0 ? '+' : '−';
  const types = typesText(tot);
  return `${sign}${fmtCal(Math.abs(d))} cals ${d >= 0 ? 'over' : 'under'} ${fmtCal(tot.goal)} weekly goal (${fmtN(tot.train)}${types ? ': ' + types : ''}) [${fmtN(tot.miles)}] -${fmtN(tot.work)}-`;
}

export { fmtN, fmtCal };
