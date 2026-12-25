// Trends on the Week page: one metric at a time, by day, week or month.
// Descriptive only: no goals, targets, scores or colour judgements.
// An unrecorded day is never counted as zero; a recorded 0 is a real 0.
import { addDays, mondayOf, parseKey, makeKey, daysInMonth, shortDate, MONTHS, diffDays } from './dates.js';
import * as T from './tracker.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// To add a view, add a metric here. agg: 'mean' (average per recorded day) or 'sum'.
export const METRICS = {
  cal: { name: 'Calories', unit: 'cal', agg: 'mean', get: (t) => t.cal, fmt: (v) => T.fmtCal(v) },
  work: { name: 'Work hours', unit: 'h', agg: 'sum', get: (t) => t.work, fmt: (v) => T.fmtN(Math.round(v * 10) / 10) },
  train: { name: 'Exercise hours', unit: 'h', agg: 'sum', get: (t) => T.trainHours(t), fmt: (v) => T.fmtN(Math.round(v * 10) / 10) },
  miles: { name: 'Miles walked', unit: 'mi', agg: 'sum', get: (t) => t.miles, fmt: (v) => T.fmtN(Math.round(v * 10) / 10) },
};
const NOUN = { cal: 'calories', work: 'work hours', train: 'exercise hours', miles: 'miles walked' };
export function chartTitle(mk, res) {
  const m = METRICS[mk];
  if (res === 'day') return `Daily ${NOUN[mk]}`;
  const per = res === 'week' ? 'week' : 'month';
  return m.agg === 'mean' ? `Average daily ${NOUN[mk]} by ${per}` : `Total ${NOUN[mk]} per ${per}`;
}
export const RANGES = {
  day: [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days']],
  week: [['90', 'Last 90 days'], ['365', 'Last year'], ['all', 'All']],
  month: [['365', 'Last year'], ['all', 'All']],
};
export const DEFAULT_RANGE = { day: '30', week: '90', month: '365' };

// Group recorded values into periods. days: Map key -> value (only recorded days).
export function buildSeries(days, mk, res, range, todayKey) {
  const m = METRICS[mk];
  const keys = [...days.keys()].sort();
  let start = range === 'all' ? (keys[0] || todayKey) : addDays(todayKey, -(+range - 1));
  if (res === 'week') start = mondayOf(start);
  if (res === 'month') { const p = parseKey(start); start = makeKey(p.y, p.m, 1); }
  const out = [];
  let k = start;
  while (k <= todayKey) {
    let end, label, long;
    if (res === 'day') { end = k; label = shortDate(k); long = shortDate(k); }
    else if (res === 'week') { end = addDays(k, 6); label = shortDate(k); long = `Week of ${shortDate(k)}`; }
    else { const p = parseKey(k); end = makeKey(p.y, p.m, daysInMonth(p.y, p.m)); label = `${MONTHS[p.m - 1].slice(0, 3)}`; long = `${MONTHS[p.m - 1]} ${p.y}`; }
    const vals = [];
    for (let d = k; d <= end && d <= todayKey; d = addDays(d, 1)) if (days.has(d)) vals.push(days.get(d));
    const length = diffDays(k, end) + 1;
    const inProgress = end > todayKey;
    const value = vals.length ? (m.agg === 'mean' ? vals.reduce((a, b) => a + b, 0) / vals.length : vals.reduce((a, b) => a + b, 0)) : null;
    out.push({ start: k, end, label, long, value, n: vals.length, length, inProgress, partial: res !== 'day' && (inProgress || vals.length < length) });
    k = addDays(end, 1);
  }
  return out;
}

export function collect(records, mk) {
  const m = METRICS[mk];
  const days = new Map();
  for (const r of records) {
    if (!r.track || T.isEmpty(r.track)) continue;
    const v = m.get(r.track);
    if (v != null && Number.isFinite(v)) days.set(r.key, v);
  }
  return days;
}

function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const f of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (f * p >= v) return f * p;
  return 10 * p;
}

// The chart as SVG. Bars from the baseline; fainter bars are incomplete periods.
export function chartSVG(series, mk) {
  const m = METRICS[mk];
  const W = 340, H = 170, L = 38, R = 6, Tp = 8, B = 22;
  const pw = W - L - R, ph = H - Tp - B;
  const max = niceMax(Math.max(0, ...series.map((s) => s.value ?? 0)));
  const n = Math.max(1, series.length);
  const slot = pw / n;
  const gap = n > 60 ? 1 : 2;
  const bw = Math.max(1, slot - gap);
  const y = (v) => Tp + ph - (v / max) * ph;
  const grid = [0, 0.5, 1].map((f) => `<line class="tr-grid" x1="${L}" x2="${W - R}" y1="${y(max * f).toFixed(1)}" y2="${y(max * f).toFixed(1)}"/><text class="tr-ax" x="${L - 5}" y="${(y(max * f) + 3.5).toFixed(1)}" text-anchor="end">${esc(m.fmt(max * f))}</text>`).join('');
  const bars = series.map((s, i) => {
    if (s.value == null) return '';
    const x = L + i * slot + gap / 2;
    if (s.value === 0) return `<rect class="tr-zero" data-i="${i}" x="${x.toFixed(1)}" y="${(Tp + ph - 1.5).toFixed(1)}" width="${bw.toFixed(1)}" height="1.5"/>`;
    const top = y(s.value), h = Tp + ph - top;
    const r = Math.min(4, bw / 2, h);
    // rounded data end, square at the baseline
    const d = `M${x.toFixed(1)} ${(Tp + ph).toFixed(1)}V${(top + r).toFixed(1)}Q${x.toFixed(1)} ${top.toFixed(1)} ${(x + r).toFixed(1)} ${top.toFixed(1)}H${(x + bw - r).toFixed(1)}Q${(x + bw).toFixed(1)} ${top.toFixed(1)} ${(x + bw).toFixed(1)} ${(top + r).toFixed(1)}V${(Tp + ph).toFixed(1)}Z`;
    return `<path class="tr-bar ${s.partial ? 'part' : ''}" data-i="${i}" d="${d}"/>`;
  }).join('');
  const lab = (i, anchor) => `<text class="tr-ax" x="${(L + i * slot + slot / 2).toFixed(1)}" y="${H - 6}" text-anchor="${anchor}">${esc(series[i].label)}</text>`;
  const xl = series.length ? [lab(0, 'start'), series.length > 4 ? lab(Math.floor((series.length - 1) / 2), 'middle') : '', series.length > 1 ? lab(series.length - 1, 'end') : ''].join('') : '';
  return `<svg class="tr-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(chartTitle(mk, 'day'))} chart; see the table below for values">
    ${grid}<line class="tr-base" x1="${L}" x2="${W - R}" y1="${Tp + ph}" y2="${Tp + ph}"/>
    <rect class="tr-sel" x="0" y="${Tp}" width="0" height="${ph}" visibility="hidden"/>
    ${bars}${xl}
    <rect class="tr-hit" x="${L}" y="0" width="${pw}" height="${H}" fill="transparent"/></svg>`;
}

export function describe(s, mk, res) {
  const m = METRICS[mk];
  const cov = res === 'day' ? '' : ` · ${s.n} of ${s.inProgress ? `${diffDays(s.start, s.end) + 1}` : s.length} days recorded${s.inProgress ? ', still in progress' : ''}`;
  if (s.value == null) return `${s.long} · nothing recorded`;
  const v = `${m.fmt(s.value)} ${m.unit}`;
  return `${s.long} · ${res === 'day' ? v : m.agg === 'mean' ? `${v} a day on average` : `${v} in total`}${cov}`;
}

export function summary(series, mk, res) {
  const m = METRICS[mk];
  const recorded = series.reduce((a, s) => a + s.n, 0);
  if (!recorded) return 'Nothing recorded in this range yet.';
  const total = series.reduce((a, s) => a + (s.value == null ? 0 : (m.agg === 'mean' ? s.value * s.n : s.value)), 0);
  const days = res === 'day' ? series.length : null;
  const cov = days ? ` · ${recorded} of ${days} days recorded` : ` · ${recorded} days recorded`;
  return m.agg === 'mean' ? `${m.fmt(total / recorded)} ${m.unit} a day on average${cov}` : `${m.fmt(total)} ${m.unit} in total${cov}`;
}
