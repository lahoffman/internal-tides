// Astronomical layer. Everything here is calculated, never curated:
// positions come from Astronomy Engine (VSOP87 / NOVAS-derived models,
// accurate to well under an arcminute for these purposes).
// Zodiac positions are tropical, measured on the true ecliptic of date.

import * as A from '../vendor/astronomy.js';
import {
  DEFAULT_TZ, keyOf, noonOf, startOf, addDays, diffDays, makeKey, parseKey,
} from './dates.js';

export { A };

export const SIGNS = [
  { name: 'Aries', glyph: '♈\uFE0E', element: 'fire', modality: 'cardinal' },
  { name: 'Taurus', glyph: '♉\uFE0E', element: 'earth', modality: 'fixed' },
  { name: 'Gemini', glyph: '♊\uFE0E', element: 'air', modality: 'mutable' },
  { name: 'Cancer', glyph: '♋\uFE0E', element: 'water', modality: 'cardinal' },
  { name: 'Leo', glyph: '♌\uFE0E', element: 'fire', modality: 'fixed' },
  { name: 'Virgo', glyph: '♍\uFE0E', element: 'earth', modality: 'mutable' },
  { name: 'Libra', glyph: '♎\uFE0E', element: 'air', modality: 'cardinal' },
  { name: 'Scorpio', glyph: '♏\uFE0E', element: 'water', modality: 'fixed' },
  { name: 'Sagittarius', glyph: '♐\uFE0E', element: 'fire', modality: 'mutable' },
  { name: 'Capricorn', glyph: '♑\uFE0E', element: 'earth', modality: 'cardinal' },
  { name: 'Aquarius', glyph: '♒\uFE0E', element: 'air', modality: 'fixed' },
  { name: 'Pisces', glyph: '♓\uFE0E', element: 'water', modality: 'mutable' },
];

export const BODIES = [
  { id: 'Sun', glyph: '☉', name: 'Sun' },
  { id: 'Moon', glyph: '☽', name: 'Moon' },
  { id: 'Mercury', glyph: '☿', name: 'Mercury' },
  { id: 'Venus', glyph: '♀', name: 'Venus' },
  { id: 'Mars', glyph: '♂', name: 'Mars' },
  { id: 'Jupiter', glyph: '♃', name: 'Jupiter' },
  { id: 'Saturn', glyph: '♄', name: 'Saturn' },
  { id: 'Uranus', glyph: '♅', name: 'Uranus' },
  { id: 'Neptune', glyph: '♆', name: 'Neptune' },
  { id: 'Pluto', glyph: '♇', name: 'Pluto' },
];

export const PHASES = [
  { id: 'new', name: 'New Moon', arc: 'begin', focus: 'Beginning and intention' },
  { id: 'waxing-crescent', name: 'Waxing Crescent', arc: 'begin', focus: 'Emergence' },
  { id: 'first-quarter', name: 'First Quarter', arc: 'build', focus: 'Choice and action' },
  { id: 'waxing-gibbous', name: 'Waxing Gibbous', arc: 'build', focus: 'Cultivation' },
  { id: 'full', name: 'Full Moon', arc: 'illumine', focus: 'Illumination' },
  { id: 'waning-gibbous', name: 'Waning Gibbous', arc: 'illumine', focus: 'Integration' },
  { id: 'last-quarter', name: 'Last Quarter', arc: 'release', focus: 'Release' },
  { id: 'waning-crescent', name: 'Waning Crescent', arc: 'release', focus: 'Restoration' },
];
export const phaseById = (id) => PHASES.find((p) => p.id === id);
const QUARTER_IDS = ['new', 'first-quarter', 'full', 'last-quarter'];

// Traditional (largely North American folk) full moon names by month,
// with Harvest and Hunter's moons placed relative to the September equinox.
const MOON_NAMES = ['Wolf Moon', 'Snow Moon', 'Worm Moon', 'Pink Moon', 'Flower Moon',
  'Strawberry Moon', 'Buck Moon', 'Sturgeon Moon', 'Corn Moon', "Hunter's Moon",
  'Beaver Moon', 'Cold Moon'];

export const norm360 = (x) => ((x % 360) + 360) % 360;
export const signIndex = (lon) => Math.floor(norm360(lon) / 30) % 12;
export const signOf = (lon) => SIGNS[signIndex(lon)];

export function fmtDeg(lon, withSign = true) {
  const l = norm360(lon);
  let d = Math.floor(l % 30);
  let m = Math.round(((l % 30) - d) * 60);
  if (m === 60) { m = 0; d += 1; }
  return `${d}°${String(m).padStart(2, '0')}′${withSign ? ' ' + signOf(l).name : ''}`;
}

const toTime = (date) => (date instanceof A.AstroTime ? date : A.MakeTime(date));

/** Geocentric tropical longitude (true ecliptic and equinox of date). */
export function longitude(body, date) {
  const t = toTime(date);
  if (body === 'Moon') return norm360(A.EclipticGeoMoon(t).lon);
  if (body === 'Sun') return norm360(A.SunPosition(t).elon);
  return norm360(A.Ecliptic(A.GeoVector(body, t, true)).elon);
}

export function moonState(date) {
  const t = toTime(date);
  const angle = A.MoonPhase(t); // 0 new, 90 first quarter, 180 full, 270 last quarter
  const ill = A.Illumination('Moon', t);
  const lon = longitude('Moon', t);
  const eqj = A.Equator('Moon', t, new A.Observer(0, 0, 0), false, true);
  let constellation = null;
  try { constellation = A.Constellation(eqj.ra, eqj.dec).name; } catch { /* ignore */ }
  return {
    angle, illum: ill.phase_fraction, waxing: angle < 180, lon,
    sign: signOf(lon), constellation,
  };
}

function phaseFromAngle(angle) {
  if (angle < 90) return 'waxing-crescent';
  if (angle < 180) return 'waxing-gibbous';
  if (angle < 270) return 'waning-gibbous';
  return 'waning-crescent';
}

// ---------- yearly calendar of events (cached) ----------
const yearCache = new Map();

export function yearEvents(year, tz = DEFAULT_TZ) {
  const ck = `${year}|${tz}`;
  if (yearCache.has(ck)) return yearCache.get(ck);
  const from = startOf(makeKey(year - 1, 12, 1), tz);
  const to = startOf(makeKey(year + 1, 2, 1), tz);
  const lunar = [];
  let mq = A.SearchMoonQuarter(from);
  while (mq.time.date < to) {
    const lon = longitude('Moon', mq.time);
    lunar.push({
      type: QUARTER_IDS[mq.quarter], date: mq.time.date, key: keyOf(mq.time.date, tz),
      lon, sign: signOf(lon).name,
    });
    mq = A.NextMoonQuarter(mq);
  }
  // Seasons (astronomical)
  const seasons = [];
  for (const y of [year - 1, year, year + 1]) {
    const s = A.Seasons(y);
    const add = (id, name, d) => seasons.push({ id, name, date: d.date, key: keyOf(d.date, tz) });
    add('mar_equinox', 'Spring Equinox', s.mar_equinox);
    add('jun_solstice', 'Summer Solstice', s.jun_solstice);
    add('sep_equinox', 'Autumn Equinox', s.sep_equinox);
    add('dec_solstice', 'Winter Solstice', s.dec_solstice);
  }
  // Name the full moons.
  const septEq = seasons.filter((s) => s.id === 'sep_equinox');
  for (const ev of lunar.filter((e) => e.type === 'full')) {
    const { m } = parseKey(ev.key);
    ev.moonName = MOON_NAMES[m - 1];
    for (const eq of septEq) {
      const fulls = lunar.filter((e) => e.type === 'full');
      let best = null;
      for (const f of fulls) if (!best || Math.abs(f.date - eq.date) < Math.abs(best.date - eq.date)) best = f;
      if (!best || Math.abs(best.date - eq.date) > 16 * 864e5) continue; // equinox outside this list
      if (best === ev) ev.moonName = 'Harvest Moon';
      const idx = fulls.indexOf(best);
      if (idx >= 0 && fulls[idx + 1] === ev) ev.moonName = "Hunter's Moon";
    }
  }
  // A second full moon in one calendar month is a Blue Moon.
  const fullList = lunar.filter((e) => e.type === 'full');
  fullList.forEach((f, i) => { if (i > 0 && fullList[i - 1].key.slice(0, 7) === f.key.slice(0, 7) && !/Harvest|Hunter/.test(f.moonName)) f.moonName = 'Blue Moon'; });
  // Eclipses
  const eclipses = [];
  let le = A.SearchLunarEclipse(from);
  while (le.peak.date < to) {
    const lon = longitude('Moon', le.peak);
    eclipses.push({
      type: 'lunar', kind: le.kind, date: le.peak.date, key: keyOf(le.peak.date, tz),
      sign: signOf(lon).name, lon, obscuration: le.obscuration,
    });
    le = A.NextLunarEclipse(le.peak);
  }
  let se = A.SearchGlobalSolarEclipse(from);
  while (se.peak.date < to) {
    const lon = longitude('Sun', se.peak);
    eclipses.push({
      type: 'solar', kind: se.kind, date: se.peak.date, key: keyOf(se.peak.date, tz),
      sign: signOf(lon).name, lon, lat: se.latitude, lng: se.longitude,
    });
    se = A.NextGlobalSolarEclipse(se.peak);
  }
  // Planet ingresses and stations, sampled at local noon.
  const ingresses = [];
  const stations = [];
  const movers = ['Sun', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
  let k = makeKey(year - 1, 12, 1);
  const endKey = makeKey(year + 1, 1, 31);
  let prev = null;
  while (k <= endKey) {
    const t = noonOf(k, tz);
    const cur = {};
    for (const b of movers) cur[b] = longitude(b, t);
    if (prev) {
      for (const b of movers) {
        const si0 = signIndex(prev.lon[b]);
        const si1 = signIndex(cur[b]);
        if (si0 !== si1) {
          // bisect for the moment of ingress
          let lo = prev.t.getTime(), hi = t.getTime();
          for (let i = 0; i < 24; i++) {
            const mid = (lo + hi) / 2;
            if (signIndex(longitude(b, new Date(mid))) === si0) lo = mid; else hi = mid;
          }
          const when = new Date(hi);
          const back = ((si1 - si0 + 12) % 12) === 11;
          ingresses.push({ body: b, sign: SIGNS[si1].name, date: when, key: keyOf(when, tz), retro: back });
        }
        const d0 = prev.speed?.[b];
        const d1 = ((cur[b] - prev.lon[b] + 540) % 360) - 180;
        if (b !== 'Sun' && d0 !== undefined && Math.sign(d0) !== Math.sign(d1) && d1 !== 0) {
          stations.push({
            body: b, direction: d1 < 0 ? 'retrograde' : 'direct', key: prev.key,
            sign: signOf(prev.lon[b]).name, lon: prev.lon[b],
          });
        }
        prev.speed = prev.speed || {};
      }
      const speed = {};
      for (const b of movers) speed[b] = ((cur[b] - prev.lon[b] + 540) % 360) - 180;
      prev = { key: k, t, lon: cur, speed };
    } else {
      prev = { key: k, t, lon: cur };
    }
    k = addDays(k, 1);
  }
  const out = { year, tz, lunar, seasons, eclipses, ingresses, stations };
  yearCache.set(ck, out);
  return out;
}

/** Cross-quarter festivals use conventional fixed dates (documented in README). */
const festCache = new Map();
export function festivalsFor(year, tz = DEFAULT_TZ) {
  const fk = `${year}|${tz}`;
  if (festCache.has(fk)) return festCache.get(fk);
  const ev = yearEvents(year, tz);
  const seasonKey = (id) => ev.seasons.find((s) => s.id === id && s.date.getUTCFullYear() === year);
  const list = [
    { id: 'imbolc', name: 'Imbolc', key: makeKey(year, 2, 1), astro: false },
    { id: 'ostara', name: 'Ostara', key: seasonKey('mar_equinox').key, date: seasonKey('mar_equinox').date, astro: true },
    { id: 'beltane', name: 'Beltane', key: makeKey(year, 5, 1), astro: false },
    { id: 'litha', name: 'Litha', key: seasonKey('jun_solstice').key, date: seasonKey('jun_solstice').date, astro: true },
    { id: 'lughnasadh', name: 'Lughnasadh', key: makeKey(year, 8, 1), astro: false },
    { id: 'mabon', name: 'Mabon', key: seasonKey('sep_equinox').key, date: seasonKey('sep_equinox').date, astro: true },
    { id: 'samhain', name: 'Samhain', key: makeKey(year, 10, 31), astro: false },
    { id: 'yule', name: 'Yule', key: seasonKey('dec_solstice').key, date: seasonKey('dec_solstice').date, astro: true },
  ];
  // Astronomical midpoints for the cross-quarters, shown as a note.
  for (const f of list) {
    if (f.astro) continue;
    const target = { imbolc: 315, beltane: 45, lughnasadh: 135, samhain: 225 }[f.id];
    const start = startOf(makeKey(year, 1, 1), tz);
    const t = A.SearchSunLongitude(target, start, 366);
    if (t) f.astroKey = keyOf(t.date, tz);
  }
  festCache.set(fk, list);
  return list;
}

// ---------- season blending ----------
export const SEASONS = ['winter', 'spring', 'summer', 'autumn'];

/**
 * Natural season with soft edges. Returns the astronomical season, a
 * descriptive stage, and weights so content can blend near transitions.
 */
export function seasonMix(sunLon) {
  const l = norm360(sunLon);
  // winter 270-360, spring 0-90, summer 90-180, autumn 180-270
  const idx = l >= 270 ? 0 : l < 90 ? 1 : l < 180 ? 2 : 3;
  const startLon = [270, 0, 90, 180][idx];
  const p = norm360(l - startLon); // degrees (~days) into the season
  const cur = SEASONS[idx];
  const prev = SEASONS[(idx + 3) % 4];
  const next = SEASONS[(idx + 1) % 4];
  const weights = { [cur]: 1 };
  if (p < 20) { const w = 0.5 + p / 40; weights[cur] = w; weights[prev] = 1 - w; }
  if (p > 70) { const w = (p - 70) / 40; weights[cur] = 1 - w; weights[next] = w; }
  const stage = p < 15 ? 'early' : p < 30 ? 'deepening' : p < 60 ? 'deep' : p < 75 ? 'late' : 'turning';
  let label;
  if (stage === 'early') label = `early ${cur}`;
  else if (stage === 'deep') label = `deep ${cur}`;
  else if (stage === 'turning') label = `${cur}, turning toward ${next}`;
  else if (stage === 'late') label = `late ${cur}`;
  else label = cur;
  return { season: cur, prev, next, stage, label, weights, progress: p / 90 };
}

// ---------- the day ----------
const dayCache = new Map();

export function dayInfo(key, tz = DEFAULT_TZ) {
  const ck = `${key}|${tz}`;
  if (dayCache.has(ck)) return dayCache.get(ck);
  const { y } = parseKey(key);
  const ev = yearEvents(y, tz);
  const noon = noonOf(key, tz);
  const moon = moonState(noon);
  const lunarToday = ev.lunar.filter((e) => e.key === key);
  const principal = lunarToday[0];
  const phaseId = principal ? principal.type : phaseFromAngle(moon.angle);
  const sunLon = longitude('Sun', noon);
  const season = seasonMix(sunLon);
  // Lunation: the most recent new moon on or before today.
  const allLunar = [...ev.lunar, ...(y > 1900 ? yearEvents(y - 1, tz).lunar : [])]
    .sort((a, b) => a.date - b.date);
  const news = allLunar.filter((e) => e.type === 'new' && e.key <= key);
  const lastNew = news[news.length - 1];
  const lunarDay = lastNew ? diffDays(lastNew.key, key) : null;
  const nextMajor = ev.lunar.concat(y < 3000 ? yearEvents(y + 1, tz).lunar : [])
    .filter((e) => e.date > noon && (e.type === 'new' || e.type === 'full'))
    .sort((a, b) => a.date - b.date)[0];
  const nextQuarter = ev.lunar.filter((e) => e.date > noon).sort((a, b) => a.date - b.date)[0];
  const moonChange = moonSignChange(key, tz);
  const info = {
    key, tz, noon, moon, phaseId, phase: phaseById(phaseId), principal,
    sunLon, sunSign: signOf(sunLon), season,
    moonChange,
    lunation: lastNew ? lastNew.key : null, lunarDay, lastNew,
    nextMajor, nextQuarter,
    eclipses: ev.eclipses.filter((e) => e.key === key),
    seasons: ev.seasons.filter((s) => s.key === key),
    festivals: festivalsFor(y, tz).filter((f) => f.key === key),
    ingresses: ev.ingresses.filter((i) => i.key === key && i.body !== 'Sun'),
    sunIngress: ev.ingresses.find((i) => i.key === key && i.body === 'Sun'),
    stations: ev.stations.filter((s) => s.key === key),
  };
  dayCache.set(ck, info);
  return info;
}

/**
 * The moment the Moon enters a new sign during this local day, if it does.
 * The Moon spends about 2.5 days in a sign, so this happens at most once a day.
 */
export function moonSignChange(key, tz = DEFAULT_TZ) {
  const t0 = startOf(key, tz).getTime();
  const t1 = startOf(addDays(key, 1), tz).getTime();
  const si0 = signIndex(longitude('Moon', new Date(t0)));
  const si1 = signIndex(longitude('Moon', new Date(t1)));
  if (si0 === si1) return null;
  let lo = t0, hi = t1;
  while (hi - lo > 15000) {
    const mid = (lo + hi) / 2;
    if (signIndex(longitude('Moon', new Date(mid))) === si0) lo = mid; else hi = mid;
  }
  return { date: new Date(hi), from: SIGNS[si0].name, to: SIGNS[si1].name };
}

/** Quick phase lookup for calendars (no event detection beyond the year cache). */
export function phaseForDay(key, tz = DEFAULT_TZ) {
  const { y } = parseKey(key);
  const ev = yearEvents(y, tz);
  const p = ev.lunar.find((e) => e.key === key);
  const m = moonState(noonOf(key, tz));
  return { id: p ? p.type : phaseFromAngle(m.angle), angle: m.angle, illum: m.illum, event: p };
}

export function moonSignAt(date) { return signOf(longitude('Moon', date)); }
