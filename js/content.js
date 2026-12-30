// Editorial layer. It never computes the sky itself: it takes the
// calculated day (astro.js) and chooses or composes the words for it.
//
// Two sources, in order of precedence:
//   1. Year files (content/years/YYYY.json, or one imported locally):
//      hand-curated entries for specific dates.
//   2. The recurring almanac (content/library/*.json): pools of themes,
//      prompts, practices and reflections, chosen deterministically from
//      the lunar phase, Moon sign and season, without repeats until a
//      pool is exhausted. A date produces the same page as long as the
//      library files stay the same; adding or reordering entries can move
//      later picks (the day's quote is pinned on this device once shown).

import { dayInfo, yearEvents, SIGNS, phaseById, signOf, fmtDeg } from './astro.js';
import { addDays, parseKey, makeKey, dayOfYear, hash, timeIn, daysInMonth, hourIn } from './dates.js';

// Phase lines (by index in phases.json) that only fit some days.
// "Thin crescent", "sliver" and "almost gone" lines don't fit a Moon more than 30% lit.
const THIN_LIMIT = 0.3;
const THIN_LINES = { 'waxing-crescent': [0], 'waning-crescent': [0, 2, 3] };
// "Tonight" lines don't fit a new or full moon that fell before 5 am local time.
const OVERNIGHT_HOUR = 5;
const TONIGHT_LINES = { new: [0, 2], full: [2] };

const LIB_FILES = ['phases', 'signs', 'seasons', 'themes', 'prompts', 'practices', 'quotes',
  'affirmations', 'rituals-moons', 'rituals-seasonal'];

// Quotes and reflections (content/library/quotes.json). Each entry:
//   id        stable slug, never renamed (a day remembers the id it showed)
//   kind      "quotation" (a real person's words) or "reflection" (written for Internal Tides)
//   text, by (author; quotations only), source (book or work), url, ref (bibliographic note)
//   status    public-domain | translation | short-quotation | original
//   verified  "confirmed" for checked quotations ("yours" for ones you add on this device)
// Only checked quotations are shown as the day's quote. Reflections written for
// the app stay in the file but are no longer shown as quotes.
//   themes    plain-word tags; prompt categories (body, nature, self…) help pairing
//   a         lunar arcs (begin, build, illumine, release); s seasons; phases (phases.json keys)
// Older entries without id/kind/verified are read as before.
export const quoteSlug = (q) => `${(q.by || 'reflection').split(/\s+/).pop()}-${q.text.split(/\s+/).slice(0, 6).join(' ')}`
  .toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export function normalizeQuotes(list) {
  return (list || []).map((q) => {
    const kind = q.kind || (q.status === 'original' || !q.by ? 'reflection' : 'quotation');
    return { ...q, id: q.id || quoteSlug(q), kind, verified: q.verified || (kind === 'reflection' ? 'original' : 'legacy') };
  }).filter((q) => q.kind === 'quotation' && q.by && q.text && ['confirmed', 'yours'].includes(q.verified));
}
/** Quotations you add on this device: { id, text, by, source, ref } */
export function normalizeMine(list) {
  return (list || []).filter((q) => q && q.text && q.by).map((q) => ({
    ...q, id: q.id || `mine-${quoteSlug(q)}`, kind: 'quotation', verified: 'yours', status: q.status || 'short-quotation', mine: true,
  }));
}
// A quote is not shown again within this many days (or most of the pool, if smaller).
export const QUOTE_GAP = 60;

export class Almanac {
  constructor(loadJSON) {
    this.loadJSON = loadJSON;
    this.lib = null;
    this.years = new Map();
    this.plans = new Map();
  }

  async init(extraYears = []) {
    const lib = {};
    await Promise.all(LIB_FILES.map(async (f) => { lib[f] = await this.loadJSON(`content/library/${f}.json`); }));
    this.baseQuotes = normalizeQuotes(lib.quotes.quotes);
    lib.quotes = this.baseQuotes;
    this.lib = lib;
    let index = { years: [] };
    try { index = await this.loadJSON('content/years/index.json'); } catch { /* none */ }
    await Promise.all(index.years.map(async (y) => {
      try { this.years.set(y, await this.loadJSON(`content/years/${y}.json`)); } catch { /* skip */ }
    }));
    for (const y of extraYears) this.addYear(y, true);
    return this;
  }

  /** Add your own quotations to the pool (they join from the next unpinned day). */
  setMyQuotes(list) {
    const mine = normalizeMine(list);
    const ids = new Set(this.baseQuotes.map((q) => q.id));
    this.lib.quotes = [...this.baseQuotes, ...mine.filter((q) => !ids.has(q.id) && !q.removed)];
    this.pinOnly = mine.filter((q) => q.removed); // still shown on days that already showed them
    this.plans.clear();
  }

  /** Add a year file (e.g. imported locally). Local files merge over bundled ones. */
  addYear(data, local = false) {
    if (!data || !data.year) return;
    const existing = this.years.get(data.year);
    if (existing && local) {
      this.years.set(data.year, { ...existing, ...data, days: { ...existing.days, ...data.days }, local: true });
    } else {
      this.years.set(data.year, local ? { ...data, local: true } : data);
    }
    this.plans.clear();
  }

  curated(key) {
    const y = this.years.get(parseKey(key).y);
    return y && y.days ? y.days[key] : null;
  }

  // ---------- deterministic yearly plan ----------
  planYear(year, tz, prefs = {}, carry = true) {
    const pk = `${year}|${tz}|${(prefs.interests || []).join(',')}|${prefs.shadow || ''}|${carry}`;
    if (this.plans.has(pk)) return this.plans.get(pk);
    const { themes, prompts, practices, quotes, affirmations } = this.lib;
    const used = { th: new Map(), pr: new Map(), pa: new Map(), qu: new Map(), af: new Map() };
    // Remember the quotes from the end of last year (as last year actually ran), so one doesn't return days after New Year.
    if (carry) {
      for (const p of this.planYear(year - 1, tz, prefs, year - 1 >= 2026).values()) if (p.i >= 300) used.qu.set(p.qu, p.i - (daysInMonth(year - 1, 2) === 29 ? 366 : 365));
    }
    const plan = new Map();
    const interests = (prefs.interests || []).map((s) => s.toLowerCase());
    let prevCat = null;
    let k = makeKey(year, 1, 1);
    const end = makeKey(year, 12, 31);
    let i = 0;
    while (k <= end) {
      const d = dayInfo(k, tz);
      const arc = d.phase.arc;
      const season = d.season.season;
      const el = d.moon.sign.element;
      const h = hash(k);
      const score = (lastMap, idx, item, extra = 0) => {
        const last = lastMap.get(idx);
        let s = last === undefined ? 1000 : Math.min(i - last, 400);
        if (item.a && !item.a.includes(arc)) s -= 2000;
        if (item.s) s += item.s.includes(season) ? 40 : -300;
        if (item.el && item.el.includes(el)) s += 25;
        return s + extra + ((h >>> (idx % 24)) & 7);
      };
      const best = (pool, lastMap, extraFn = () => 0) => {
        let bi = 0, bs = -Infinity;
        for (let j = 0; j < pool.length; j++) {
          const s = score(lastMap, j, pool[j], extraFn(pool[j], j));
          if (s > bs) { bs = s; bi = j; }
        }
        lastMap.set(bi, i);
        return bi;
      };
      const th = best(themes, used.th);
      const pr = best(prompts, used.pr, (p) => (p.c === prevCat ? -60 : 0) + (prefs.shadow === 'off' && p.sh ? -5000 : 0));
      prevCat = prompts[pr].c;
      const pa = best(practices, used.pa, (p) => {
        const tags = p.tags || [];
        return interests.some((t) => tags.some((g) => g.includes(t) || t.includes(g))) ? 35 : 0;
      });
      // Quotes also lean toward the exact phase and the day's prompt category.
      const gap = Math.min(QUOTE_GAP, Math.floor(quotes.length * 0.7));
      const qu = best(quotes, used.qu, (q, j) => {
        const last = used.qu.get(j);
        if (last !== undefined && i - last < gap) return -5000;
        return (q.phases && q.phases.includes(d.phaseId) ? 30 : 0) + (q.themes && q.themes.includes(prompts[pr].c) ? 20 : 0);
      });
      const af = (h % 5) < 3 ? best(affirmations, used.af) : null;
      plan.set(k, { th, pr, pa, qu, af, i });
      k = addDays(k, 1);
      i++;
    }
    this.plans.set(pk, plan);
    return plan;
  }

  // ---------- the daily page ----------
  page(key, { tz, settings = {}, chart = null, transits = [] } = {}) {
    const L = this.lib;
    const d = dayInfo(key, tz);
    const { y, m, d: dom } = parseKey(key);
    const plan = this.planYear(y, tz, { interests: settings.interests || [], shadow: settings.shadow }).get(key);
    const cur = this.curated(key) || {};
    const doy = dayOfYear(key);

    // On a principal lunar day use the sign at the exact event, otherwise the noon sign.
    const moonSign = d.principal ? d.principal.sign : d.moon.sign.name;
    const signData = L.signs[moonSign];
    const phaseData = L.phases[d.phaseId];
    const seasonData = L.seasons.seasons[d.season.season];

    const eyebrow = [d.phase.name, `Moon in ${moonSign}`, cap(d.season.label)].join(' · ');
    const theme = L.themes[plan.th];
    // A few phase lines describe the sky too narrowly. Skip one only on a day it would be
    // wrong, moving to the next line, so every other day keeps its usual sentence.
    const overnight = !!(d.principal && hourIn(d.principal.date, tz) < OVERNIGHT_HOUR);
    const avoid = new Set();
    if (d.moon.illum > THIN_LIMIT) (THIN_LINES[d.phaseId] || []).forEach((i) => avoid.add(i));
    if (overnight) (TONIGHT_LINES[d.phaseId] || []).forEach((i) => avoid.add(i));
    let li = doy % phaseData.lines.length;
    for (let n = 0; n < phaseData.lines.length && avoid.has(li); n++) li = (li + 1) % phaseData.lines.length;
    const phaseLine = phaseData.lines[li];
    const signLine = signData.lines[(doy * 3 + 1) % signData.lines.length];

    const page = {
      key, sky: d, eyebrow, moonSign,
      title: cur.title || theme.t,
      paragraph: cur.paragraph || `${phaseLine} ${signLine} ${theme.i}`,
      nature: L.seasons.local[`${String(m).padStart(2, '0')}${dom <= 15 ? 'a' : 'b'}`],
      seasonLine: pickSeasonLine(L.seasons.seasons, d.season, key, doy),
      quote: (cur.quote && cur.quote.by ? cur.quote : null) || L.quotes[plan.qu],
      prompt: normPrompt(cur.prompt || L.prompts[plan.pr]),
      practice: cur.practice || L.practices[plan.pa],
      affirmation: cur.affirmation !== undefined ? cur.affirmation : (plan.af !== null ? L.affirmations[plan.af].t : null),
      rituals: [],
      notes: [],
      annual: null,
      personal: transits,
      thread: phaseData.thread,
      source: (cur.title || cur.prompt || cur.paragraph) ? 'curated' : 'almanac',
      curatedNote: cur.note || null,
      overnight,
      // Which calculated ingredients the words above actually used (for Anatomy of Today).
      uses: {
        phaseLine: !cur.paragraph,
        signLine: !cur.paragraph,
        theme: !cur.paragraph || !cur.title,
        prompt: !cur.prompt,
        quote: !cur.quote,
        practice: !cur.practice,
      },
      special: false,
    };

    // ----- lunar events -----
    if (d.principal && (d.principal.type === 'new' || d.principal.type === 'full')) {
      const isNew = d.principal.type === 'new';
      const base = (isNew ? L['rituals-moons'].newMoon : L['rituals-moons'].fullMoon)[d.principal.sign];
      const over = clean((isNew ? cur.newMoon : cur.fullMoon) || {});
      const r = { ...base, ...over };
      const nm = isNew ? 'New Moon' : (d.principal.moonName ? `Full ${d.principal.moonName.replace(' Moon', '')} Moon` : 'Full Moon');
      page.rituals.push({
        kind: isNew ? 'new' : 'full',
        heading: `${isNew ? 'New Moon' : 'Full Moon'} in ${d.principal.sign}`,
        when: overnight ? `${timeIn(d.principal.date, tz)}, in the night before this morning` : `${timeIn(d.principal.date, tz)}`,
        moonName: d.principal.moonName || null,
        ...r,
      });
      page.special = true;
      page.title = cur.title || r.title;
      page.subtitle = r.subtitle;
      page.eyebrow = [isNew ? 'New Moon' : nm, `in ${d.principal.sign}`, cap(d.season.label)].join(' · ');
      if (!cur.prompt) page.prompt = normPrompt({ q: r.journal });
      if (r.release) page.release = r.release;
    } else if (d.principal) {
      const q = L['rituals-moons'].quarter[d.principal.type];
      page.notes.push({ kind: 'quarter', title: `${q.title} · ${timeIn(d.principal.date, tz)}`, text: q.text });
    }

    // ----- eclipses -----
    for (const e of d.eclipses) {
      const lib = L['rituals-moons'].eclipse[e.type];
      page.special = true;
      page.rituals.push({
        kind: 'eclipse',
        heading: `${cap(e.kind)} ${e.type} eclipse in ${e.sign}`,
        when: `maximum ${timeIn(e.date, tz)}`,
        title: lib.title, meaning: lib.meaning, practiceText: lib.practice,
        safety: lib.safety, journal: lib.journal,
        note: cur.eclipseNote || null,
      });
    }

    // ----- Wheel of the Year -----
    for (const f of d.festivals) {
      const lib = L['rituals-seasonal'].festivals[f.id];
      page.special = true;
      const r = {
        kind: 'festival', festival: f.id,
        heading: `${lib.name} · ${lib.subtitle}`,
        when: f.date ? timeIn(f.date, tz) : null,
        title: lib.title, meaning: lib.symbolism, season: lib.season,
        journal: lib.journal, nature: lib.nature, transition: lib.transition,
        astroNote: f.astroKey && f.astroKey !== key
          ? `Conventional date. The astronomical midpoint between solstice and equinox falls on ${f.astroKey}.` : null,
        ...lib.ritual,
      };
      page.rituals.push(r);
      if (!page.rituals.some((x) => x.kind === 'new' || x.kind === 'full')) {
        page.title = cur.title || lib.title;
        page.subtitle = lib.subtitle;
        if (!cur.prompt) page.prompt = normPrompt({ q: lib.journal });
      }
    }

    // ----- annual and personal -----
    const A = L['rituals-seasonal'].annual;
    if (m === 1 && dom === 1) page.annual = { type: 'newYear', year: y, ...A.newYear };
    if (m === 7 && dom === 1) page.annual = { type: 'midyear', year: y, ...A.midyear };
    if (m === 12 && dom === 31) page.annual = { type: 'endYear', year: y, ...A.endYear };
    if (settings.birthDate) {
      const b = parseKey(settings.birthDate);
      const bm = b.m, bd = (b.m === 2 && b.d === 29 && daysInMonth(y, 2) === 28) ? 28 : b.d;
      if (m === bm && dom === bd) page.birthday = { age: y - b.y, ...A.birthday };
    }
    const sr = transits.find((t) => t.kind === 'solar-return');
    if (sr) page.solarReturn = { time: sr.time ? timeIn(sr.time, tz) : null, ...A.solarReturn };
    if (page.annual || page.birthday) page.special = true;

    // ----- other sky notes -----
    if (d.sunIngress) {
      page.notes.push({ kind: 'season', title: `${d.sunIngress.sign} season begins`, text: `The Sun enters ${d.sunIngress.sign} at ${timeIn(d.sunIngress.date, tz)}.` });
    }
    for (const s of d.seasons) {
      page.notes.push({ kind: 'season', title: s.name, text: `Exact at ${timeIn(s.date, tz)}.` });
    }
    for (const ing of d.ingresses) {
      page.notes.push({ kind: 'ingress', title: `${ing.body} enters ${ing.sign}`, text: `At ${timeIn(ing.date, tz)}${ing.retro ? ', moving retrograde' : ''}.` });
    }
    for (const st of d.stations) {
      page.notes.push({ kind: 'station', title: `${st.body} stations ${st.direction}`, text: `Around this date, in ${st.sign}. ${st.direction === 'retrograde' ? 'Appearing to move backward from Earth: a traditional cue to review rather than rush.' : 'Resuming forward motion.'}` });
    }
    if (cur.note) page.notes.push({ kind: 'note', title: 'Almanac note', text: cur.note });
    return page;
  }
}

function normPrompt(p) {
  if (!p) return null;
  return { q: p.q, f: p.f || null, g: p.g || null, shadow: !!p.sh, cat: p.c || null };
}

function clean(o) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== null && v !== undefined));
}

function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

// ---------- year scaffold, for the end-of-year refresh ----------
/**
 * Build a year file for any year: every new and full moon, eclipse and
 * festival, with the moon sign filled in and empty fields to personalize.
 * Used by the "Turn the year" flow and by tools/make-year.mjs.
 */
export function scaffoldYear(year, tz) {
  const ev = yearEvents(year, tz);
  const days = {};
  for (const e of ev.lunar) {
    if (!e.key.startsWith(String(year)) || (e.type !== 'new' && e.type !== 'full')) continue;
    days[e.key] = { expect: { event: e.type, sign: e.sign } };
    if (e.type === 'full') days[e.key].fullMoon = { release: '' };
    else days[e.key].newMoon = { title: '' };
  }
  for (const e of ev.eclipses) {
    if (!e.key.startsWith(String(year))) continue;
    days[e.key] = days[e.key] || { expect: {} };
    Object.assign(days[e.key].expect, { eclipse: e.type, kind: e.kind });
    days[e.key].eclipseNote = '';
  }
  const sorted = Object.fromEntries(Object.entries(days).sort(([a], [b]) => (a < b ? -1 : 1)));
  return {
    year,
    about: `Year file for ${year}. Fill in any field you like; leave others empty to use the recurring almanac. Add a full day by giving a date a title, paragraph, prompt {q, f, g}, practice {title, min, steps} and quote {text, by, source, status}.`,
    days: sorted,
  };
}

export { SIGNS, phaseById, signOf, fmtDeg };

// Near a solstice or equinox the season line leans toward the neighbouring
// season by the same weights the sky uses, chosen deterministically per day.
function pickSeasonLine(seasons, mix, key, doy) {
  const entries = Object.entries(mix.weights).filter(([, w]) => w > 0);
  const total = entries.reduce((a, [, w]) => a + w, 0);
  let r = ((hash(`season|${key}`) % 1000) / 1000) * total;
  let chosen = entries[0][0];
  for (const [name, w] of entries) { if (r < w) { chosen = name; break; } r -= w; }
  const lines = seasons[chosen].lines;
  return lines[(doy * 7) % lines.length];
}
