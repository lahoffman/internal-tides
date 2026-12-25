// Natal chart and personal transits. All positions are calculated with
// Astronomy Engine from the birth data the person enters in Settings
// (stored only on their device). Interpretations are symbolic prompts,
// never predictions.

import { A, longitude, norm360, signOf, signIndex, SIGNS, BODIES, fmtDeg, yearEvents } from './astro.js';
import { zonedToDate, parseKey, keyOf, noonOf, startOf, addDays } from './dates.js';

const RAD = Math.PI / 180;

export const POINT_MEANINGS = {
  Sun: 'identity, vitality and purpose',
  Moon: 'feelings, needs and inner safety',
  Mercury: 'thinking, voice and curiosity',
  Venus: 'love, pleasure, beauty and values',
  Mars: 'drive, courage and desire',
  Jupiter: 'growth, faith and meaning',
  Saturn: 'structure, time and commitment',
  Uranus: 'freedom, surprise and change',
  Neptune: 'imagination, longing and dissolving edges',
  Pluto: 'depth, power and transformation',
  ASC: 'how you meet the world and begin things',
  MC: 'vocation, visibility and the life you are building',
  Node: 'the direction of growth',
};

export const ASPECTS = [
  { id: 'conjunction', angle: 0, glyph: '☌', orb: 8, verb: 'meets', quality: 'merging and intensifying' },
  { id: 'sextile', angle: 60, glyph: '⚹', orb: 4, verb: 'opens a door with', quality: 'easy opportunity' },
  { id: 'square', angle: 90, glyph: '□', orb: 6, verb: 'presses against', quality: 'friction that asks for movement' },
  { id: 'trine', angle: 120, glyph: '△', orb: 6, verb: 'flows with', quality: 'ease and natural support' },
  { id: 'opposition', angle: 180, glyph: '☍', orb: 7, verb: 'faces', quality: 'polarity and the search for balance' },
];

export function hasBirthData(s) {
  return !!(s && s.birthDate && s.birthTime && s.birthTz && isFinite(+s.birthLat) && isFinite(+s.birthLon)
    && s.birthLat !== '' && s.birthLon !== '');
}

export function birthInstant(s) {
  const { y, m, d } = parseKey(s.birthDate);
  const [h, mi] = s.birthTime.split(':').map(Number);
  return zonedToDate(y, m, d, h, mi, s.birthTz);
}

function meanNode(date) {
  const t = A.MakeTime(date);
  const T = t.tt / 36525;
  return norm360(125.04452 - 1934.136261 * T + 0.0020708 * T * T);
}

function anglesFor(date, lat, lon) {
  const t = A.MakeTime(date);
  const eps = A.e_tilt(t).tobl * RAD;
  const ramc = norm360(A.SiderealTime(t) * 15 + lon) * RAD;
  const phi = lat * RAD;
  const asc = norm360(Math.atan2(Math.cos(ramc),
    -(Math.sin(ramc) * Math.cos(eps) + Math.tan(phi) * Math.sin(eps))) / RAD);
  const mc = norm360(Math.atan2(Math.sin(ramc), Math.cos(ramc) * Math.cos(eps)) / RAD);
  return { asc, mc };
}

export function computeChart(s) {
  const date = birthInstant(s);
  const lat = +s.birthLat, lon = +s.birthLon;
  const later = new Date(date.getTime() + 6 * 3600 * 1000);
  const points = BODIES.map((b) => {
    const l = longitude(b.id, date);
    const l2 = longitude(b.id, later);
    const retro = b.id !== 'Sun' && b.id !== 'Moon' && (((l2 - l + 540) % 360) - 180) < 0;
    return { id: b.id, glyph: b.glyph, name: b.name, lon: l, retro };
  });
  const { asc, mc } = anglesFor(date, lat, lon);
  points.push({ id: 'Node', glyph: '☊', name: 'North Node (mean)', lon: meanNode(date) });
  const ascSign = signIndex(asc);
  for (const p of points) p.house = ((signIndex(p.lon) - ascSign + 12) % 12) + 1;
  const angles = [
    { id: 'ASC', glyph: 'AC', name: 'Ascendant', lon: asc, house: 1 },
    { id: 'MC', glyph: 'MC', name: 'Midheaven', lon: mc, house: ((signIndex(mc) - ascSign + 12) % 12) + 1 },
  ];
  const all = [...points, ...angles];
  const aspects = [];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      if ((a.id === 'ASC' && b.id === 'MC') || a.id === 'Node' || b.id === 'Node') continue;
      const sep = Math.abs(((a.lon - b.lon + 540) % 360) - 180);
      for (const asp of ASPECTS) {
        const lum = ['Sun', 'Moon'].includes(a.id) || ['Sun', 'Moon'].includes(b.id);
        const orb = asp.orb + (lum ? 1 : 0) - (a.id === 'ASC' || b.id === 'ASC' || a.id === 'MC' || b.id === 'MC' ? 2 : 0);
        const o = Math.abs(sep - asp.angle);
        if (o <= orb) aspects.push({ a: a.id, b: b.id, aspect: asp.id, glyph: asp.glyph, orb: o });
      }
    }
  }
  aspects.sort((x, y) => x.orb - y.orb);
  const cuspWarning = (Math.abs(((asc % 30) + 30) % 30) < 1 || ((asc % 30) > 29))
    ? `The Ascendant sits within a degree of a sign boundary (${fmtDeg(asc)}). A birth time a few minutes different would change the rising sign and every whole-sign house, so hold the house placements lightly.`
    : null;
  return { date, points, angles, all, aspects, asc, mc, ascSign: SIGNS[ascSign], cuspWarning };
}

// ---------- transits ----------
const TRANSITING_SLOW = ['Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
const NATAL_TARGETS = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Saturn', 'ASC', 'MC'];

function sepAngle(a, b) { return Math.abs(((a - b + 540) % 360) - 180); }

const TRANSIT_TEXT = {
  Jupiter: { tone: 'expansion and generosity', ask: 'What wants more room, more faith, or more joy here?' },
  Saturn: { tone: 'structure, patience and honest limits', ask: 'What is genuinely yours to hold, and what structure would make it lighter to carry?' },
  Uranus: { tone: 'awakening, freedom and the unexpected', ask: 'Where would a little more freedom or experimentation feel like relief?' },
  Neptune: { tone: 'imagination, softness and dissolving certainty', ask: 'What are you sensing that has not yet found words?' },
  Pluto: { tone: 'depth, honesty and slow transformation', ask: 'What is changing at the root, and what does it need from you: tending, or release?' },
  Sun: { tone: 'attention and warmth', ask: 'What part of your life is asking to be seen clearly today?' },
};

function transitEntry(body, asp, target, orb, natalLon) {
  const tt = TRANSIT_TEXT[body];
  const nm = target === 'ASC' ? 'Ascendant' : target === 'MC' ? 'Midheaven' : `natal ${target}`;
  return {
    id: `${body}-${asp.id}-${target}`,
    title: `${body} ${asp.glyph} ${nm}`,
    body, aspect: asp.id, target, orb,
    text: `Transiting ${body}, a symbol of ${tt.tone}, ${asp.verb} your ${nm} (${fmtDeg(natalLon)}), which speaks to ${POINT_MEANINGS[target]}. The aspect suggests ${asp.quality}. Treat it as an invitation for reflection, not a forecast.`,
    prompt: tt.ask,
  };
}

/** Meaningful personal transits active on a given local day. */
export function transitsForDay(chart, key, tz) {
  if (!chart) return [];
  const noon = noonOf(key, tz);
  const start = startOf(key, tz);
  const end = startOf(addDays(key, 1), tz);
  const out = [];
  const natal = Object.fromEntries(chart.all.map((p) => [p.id, p.lon]));
  for (const body of TRANSITING_SLOW) {
    const l = longitude(body, noon);
    for (const target of NATAL_TARGETS) {
      for (const asp of ASPECTS) {
        const o = Math.abs(sepAngle(l, natal[target]) - asp.angle);
        const limit = body === 'Jupiter' ? 1 : 1.0;
        if (o <= limit) out.push(transitEntry(body, asp, target, o, natal[target]));
      }
    }
  }
  // The Sun passing over natal planets (conjunctions only).
  const sun = longitude('Sun', noon);
  for (const target of ['Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'ASC', 'MC']) {
    const o = sepAngle(sun, natal[target]);
    if (o <= 0.5) out.push(transitEntry('Sun', ASPECTS[0], target, o, natal[target]));
  }
  // Solar return: the Sun returns to its natal longitude during this day.
  const s0 = longitude('Sun', start), s1 = longitude('Sun', end);
  if (crosses(s0, s1, natal.Sun)) {
    const t = A.SearchSunLongitude(natal.Sun, start, 2);
    out.unshift({
      id: 'solar-return', kind: 'solar-return', title: 'Solar return', body: 'Sun', target: 'Sun',
      time: t ? t.date : null,
      text: 'The Sun returns to the exact degree it held when you were born: an astronomical new year that belongs only to you.',
      prompt: 'What do I want my next trip around the Sun to feel like, regardless of what it produces?',
    });
  }
  // Lunar return.
  const m0 = longitude('Moon', start), m1 = longitude('Moon', end);
  if (crosses(m0, m1, natal.Moon)) {
    out.push({
      id: 'lunar-return', kind: 'lunar-return', title: 'Lunar return', body: 'Moon', target: 'Moon',
      text: `The Moon comes back to its natal position (${fmtDeg(natal.Moon)}), as it does roughly every 27 days. A small monthly homecoming for your emotional life.`,
      prompt: 'What does my heart need this month to feel safe enough to be honest?',
    });
  }
  // New or full moon, or eclipse, close to a natal point.
  const { y } = parseKey(key);
  const ev = yearEvents(y, tz);
  for (const e of ev.lunar.filter((x) => x.key === key && (x.type === 'new' || x.type === 'full'))) {
    for (const target of ['Sun', 'Moon', 'ASC', 'Venus', 'MC']) {
      const o = sepAngle(e.lon, natal[target]);
      const o2 = sepAngle(norm360(e.lon + 180), natal[target]);
      if (o <= 4 || (e.type === 'full' && o2 <= 4)) {
        const nm = target === 'ASC' ? 'Ascendant' : target === 'MC' ? 'Midheaven' : `natal ${target}`;
        out.push({
          id: `lunation-${target}`, kind: 'lunation', title: `${e.type === 'new' ? 'New' : 'Full'} Moon near your ${nm}`,
          body: 'Moon', target,
          text: `Today's ${e.type === 'new' ? 'new' : 'full'} moon falls close to your ${nm} (${fmtDeg(natal[target])}), the part of your chart linked with ${POINT_MEANINGS[target]}. ${e.type === 'full' ? 'A symbolic spotlight: notice what has become visible.' : 'A symbolic seed: a quiet place to begin something that matters to you.'}`,
          prompt: e.type === 'full'
            ? 'What has become clearer about who I am becoming?'
            : 'What would I like to begin in this part of my life, gently and on my own terms?',
        });
      }
    }
  }
  for (const e of ev.eclipses.filter((x) => x.key === key)) {
    for (const target of ['Sun', 'Moon', 'ASC', 'MC']) {
      if (sepAngle(e.lon, natal[target]) <= 5 || sepAngle(norm360(e.lon + 180), natal[target]) <= 5) {
        out.push({
          id: `eclipse-${target}`, kind: 'eclipse', title: `Eclipse near your ${target}`, body: e.type === 'solar' ? 'Sun' : 'Moon', target,
          text: `This ${e.type} eclipse falls near a sensitive point in your chart. In the symbolic tradition, eclipses mark turning points; here it is simply an invitation to notice what is shifting, without urgency.`,
          prompt: 'What is quietly changing in my life that I have not yet named?',
        });
      }
    }
  }
  return out;
}

function crosses(a, b, target) {
  // does the arc from a to b (moving forward, < 180°) pass target?
  const span = norm360(b - a);
  const d = norm360(target - a);
  return span < 180 && d <= span;
}

/**
 * Scan ahead for personal transits that begin after fromKey. A transit is listed
 * on the first day it is within orb, and only if it was not already within orb
 * the day before, so transits already underway are never shown as coming up.
 * Slow-planet transits carry their window (see transitWindow).
 */
export function upcomingPersonal(chart, fromKey, tz, days = 120) {
  if (!chart) return [];
  const out = [];
  let prev = new Set(transitsForDay(chart, addDays(fromKey, -1), tz).map((t) => t.id));
  let k = fromKey;
  for (let i = 0; i < days; i++) {
    const cur = transitsForDay(chart, k, tz);
    for (const t of cur) {
      if (t.kind === 'lunar-return' || prev.has(t.id)) continue;
      const w = TRANSITING_SLOW.includes(t.body) && !t.kind ? transitWindow(chart, t, k, tz) : null;
      out.push({ ...t, key: k, window: w });
    }
    prev = new Set(cur.map((t) => t.id));
    k = addDays(k, 1);
  }
  return out;
}

// Signed distance (degrees) of a transiting longitude from exact aspect to a natal one.
function aspectDev(l, natal, angle) {
  const d = ((l - natal + 540) % 360) - 180;
  return ((d - (d >= 0 ? angle : -angle) + 540) % 360) - 180;
}

/**
 * The current window of a slow-planet transit around a day on which it is within
 * orb (1°, at local noon, as in transitsForDay): the first and last days of this
 * stretch, the closest day, and whether it becomes exact. A slow planet can turn
 * around inside the orb without becoming exact, and it can leave and come back
 * later; only the unbroken stretch containing `key` is reported.
 */
export function transitWindow(chart, t, key, tz, orb = 1, maxDays = 800) {
  const natal = chart.all.find((p) => p.id === t.target);
  const asp = ASPECTS.find((a) => a.id === t.aspect);
  if (!natal || !asp) return null;
  const dev = (k) => aspectDev(longitude(t.body, noonOf(k, tz)), natal.lon, asp.angle);
  let start = key;
  for (let i = 0; i < maxDays; i++) {
    const k = addDays(start, -1);
    if (Math.abs(dev(k)) > orb) break;
    start = k;
  }
  let end = key, closest = key, best = Infinity, exact = false, last = null;
  for (let k = start, i = 0; i < maxDays * 2; k = addDays(k, 1), i++) {
    const v = dev(k);
    if (Math.abs(v) > orb) break;
    end = k;
    if (Math.abs(v) < best) { best = Math.abs(v); closest = k; }
    if (last !== null && Math.sign(last) !== Math.sign(v)) exact = true;
    last = v;
  }
  return { start, end, closest, closestOrb: best, exact };
}

/** The next birthday-ish solar return moment after a key. */
export function nextSolarReturn(chart, fromKey, tz) {
  if (!chart) return null;
  const natSun = chart.points.find((p) => p.id === 'Sun').lon;
  const t = A.SearchSunLongitude(natSun, startOf(fromKey, tz), 370);
  return t ? { date: t.date, key: keyOf(t.date, tz) } : null;
}

export { signOf };
