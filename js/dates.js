// Date helpers. Every "day" in the app is a local calendar date string
// (YYYY-MM-DD) in the person's chosen IANA time zone, so daylight saving
// time, leap years and travel are handled by the platform's Intl database.

export const DEFAULT_TZ = 'America/Los_Angeles';

const fmtCache = new Map();
function partsFormatter(tz) {
  if (!fmtCache.has(tz)) {
    fmtCache.set(tz, new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }));
  }
  return fmtCache.get(tz);
}

function zonedParts(date, tz) {
  const out = {};
  for (const p of partsFormatter(tz).formatToParts(date)) out[p.type] = p.value;
  return {
    y: +out.year, m: +out.month, d: +out.day,
    h: +out.hour % 24, mi: +out.minute, s: +out.second,
  };
}

/** Offset of tz from UTC at the given instant, in minutes. */
export function tzOffsetMinutes(date, tz) {
  const p = zonedParts(date, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

/** Convert a wall-clock time in tz to a real instant (Date). */
export function zonedToDate(y, m, d, h = 0, mi = 0, tz = DEFAULT_TZ) {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let off = tzOffsetMinutes(new Date(guess), tz);
  let t = guess - off * 60000;
  const off2 = tzOffsetMinutes(new Date(t), tz);
  if (off2 !== off) t = guess - off2 * 60000;
  return new Date(t);
}

export const pad = (n) => String(n).padStart(2, '0');
export const makeKey = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

export function parseKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return { y, m, d };
}

/** Local date key for an instant. */
export function keyOf(date, tz = DEFAULT_TZ) {
  const p = zonedParts(date, tz);
  return makeKey(p.y, p.m, p.d);
}

export function todayKey(tz = DEFAULT_TZ) {
  return keyOf(new Date(), tz);
}

/** Calendar arithmetic on keys (time-zone independent). */
export function addDays(key, n) {
  const { y, m, d } = parseKey(key);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return makeKey(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

export function diffDays(a, b) {
  const pa = parseKey(a), pb = parseKey(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86400000);
}

/** 0 = Sunday ... 6 = Saturday */
export function weekday(key) {
  const { y, m, d } = parseKey(key);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Monday that starts the week containing key. */
export function mondayOf(key) {
  const wd = weekday(key);
  return addDays(key, wd === 0 ? -6 : 1 - wd);
}

export function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function dayOfYear(key) {
  const { y } = parseKey(key);
  return diffDays(makeKey(y, 1, 1), key);
}

/** Local noon of a date: the instant used to describe "the sky today". */
export function noonOf(key, tz = DEFAULT_TZ) {
  const { y, m, d } = parseKey(key);
  return zonedToDate(y, m, d, 12, 0, tz);
}

export function startOf(key, tz = DEFAULT_TZ) {
  const { y, m, d } = parseKey(key);
  return zonedToDate(y, m, d, 0, 0, tz);
}

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// Lauren's notes-app letters, Monday first (R = Thursday).
export const WEEK_LETTERS = ['M', 'T', 'W', 'R', 'F', 'S', 'S'];

export function longDate(key) {
  const { y, m, d } = parseKey(key);
  return `${WEEKDAYS[weekday(key)]}, ${MONTHS[m - 1]} ${d}, ${y}`;
}

export function shortDate(key) {
  const { m, d } = parseKey(key);
  return `${MONTHS[m - 1].slice(0, 3)} ${d}`;
}

export function timeIn(date, tz = DEFAULT_TZ) {
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' })
    .format(date).replace(' ', '\u202f').toLowerCase();
}

/** Hours since local midnight at a moment (0 to 24, fractional). */
export function hourIn(date, tz = DEFAULT_TZ) {
  return (date - startOf(keyOf(date, tz), tz)) / 36e5;
}

export function tzAbbrev(date, tz = DEFAULT_TZ) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' })
    .formatToParts(date).find((x) => x.type === 'timeZoneName');
  return p ? p.value : '';
}

/** Small deterministic hash for seeding daily choices. */
export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
