#!/usr/bin/env node
// Content and calendar validator for Internal Tides.
//   node tools/validate.mjs              validate library + all year files
//   node tools/validate.mjs --from 2026-12-20 --to 2028-12-31
// Exits non-zero if anything is wrong. Run it after editing content.

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Almanac } from '../js/content.js';
import { dayInfo, yearEvents, festivalsFor, A } from '../js/astro.js';
import { addDays, parseKey, DEFAULT_TZ, diffDays as diffD } from '../js/dates.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1]]);
  return acc;
}, []));
const tz = args.tz || DEFAULT_TZ;

const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

const loadJSON = async (rel) => {
  const txt = await readFile(path.join(root, rel), 'utf8');
  try { return JSON.parse(txt); } catch (e) { err(`Invalid JSON in ${rel}: ${e.message}`); throw e; }
};

const alm = await new Almanac(loadJSON).init();
const L = alm.lib;

// ---------- library checks ----------
function dupes(list, f, label) {
  const seen = new Map();
  for (const x of list) {
    const k = f(x).toLowerCase().replace(/[^a-z]/g, '');
    if (seen.has(k)) err(`Duplicate ${label}: "${f(x)}"`);
    seen.set(k, true);
  }
}
dupes(L.themes, (x) => x.t, 'theme');
dupes(L.prompts, (x) => x.q, 'prompt');
dupes(L.practices, (x) => x.id, 'practice id');
dupes(L.quotes, (x) => x.text, 'quote');
dupes(L.affirmations, (x) => x.t, 'affirmation');
const ARCS = ['begin', 'build', 'illumine', 'release'];
for (const t of L.themes) {
  if (!t.t || !t.i) err(`Theme missing text: ${JSON.stringify(t)}`);
  for (const a of t.a || []) if (!ARCS.includes(a)) err(`Theme "${t.t}" has unknown arc ${a}`);
}
for (const p of L.prompts) {
  if (!p.q || !/\?['"’]?$/.test(p.q.trim())) warn(`Prompt is not a question: "${p.q}"`);
  if (p.sh && !p.g) err(`Shadow prompt without a gentler alternative: "${p.q}"`);
  for (const a of p.a || []) if (!ARCS.includes(a)) err(`Prompt "${p.q}" has unknown arc ${a}`);
}
for (const p of L.practices) {
  if (!p.title || !p.min || !Array.isArray(p.steps) || p.steps.length < 2) err(`Practice ${p.id} incomplete`);
}
const STATUSES = ['public-domain', 'translation', 'short-quotation', 'original'];
const PHASE_KEYS = Object.keys(L.phases);
dupes(L.quotes, (x) => x.id, 'quote id');
for (const q of L.quotes) {
  if (!STATUSES.includes(q.status)) err(`Quote has no valid status: "${q.text}"`);
  if (q.kind === 'reflection' && q.by) err(`Reflection attributed to a person: "${q.text}"`);
  if (q.kind === 'quotation' && (!q.by || !q.source)) err(`Quote without author and source: "${q.text}"`);
  if (q.kind === 'quotation' && q.status === 'original') err(`Quotation marked original: "${q.text}"`);
  if (q.url && !/^https:\/\//.test(q.url)) err(`Quote url must be https: ${q.id}`);
  for (const ph of q.phases || []) if (!PHASE_KEYS.includes(ph)) err(`Quote ${q.id} has unknown phase ${ph}`);
  if (q.verified === 'legacy') warn(`Quote not yet checked against a source: ${q.id}`);
}
{
  const raw = (await loadJSON('content/library/quotes.json')).quotes;
  const shown = new Set(L.quotes.map((q) => q.text));
  for (const q of raw) if (!shown.has(q.text)) warn(`Quote left out (verified: ${q.verified}): "${q.text.slice(0, 50)}"`);
}
const ritualFields = ['title', 'meaning', 'arrive', 'gather', 'alt', 'name', 'steps', 'journal', 'carry'];
for (const kind of ['newMoon', 'fullMoon']) {
  for (const s of ['Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo', 'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces']) {
    const r = L['rituals-moons'][kind][s];
    if (!r) { err(`Missing ${kind} ritual for ${s}`); continue; }
    for (const f of ritualFields) if (!r[f]) err(`${kind} ${s} ritual missing ${f}`);
    if (r.steps && (r.steps.length < 3 || r.steps.length > 6)) err(`${kind} ${s} ritual should have 3 to 6 steps`);
    if (kind === 'fullMoon' && !r.release) err(`fullMoon ${s} missing release theme`);
  }
}
for (const [id, f] of Object.entries(L['rituals-seasonal'].festivals)) {
  for (const k of ['name', 'symbolism', 'season', 'journal', 'ritual', 'nature', 'transition']) if (!f[k]) err(`Festival ${id} missing ${k}`);
  if (f.ritual && (!f.ritual.steps || f.ritual.steps.length < 3)) err(`Festival ${id} ritual needs steps`);
}
// Cat safety: a crude but useful scan of ritual text.
const UNSAFE = /\b(lil(y|ies)|eucalyptus|tea tree|essential oil|incense|sage smudg|smudge|bay lea|lavender|pins?\b|nails?\b|needles?|razor|knife|unattended)\b/i;
const scan = (obj, where) => {
  const s = JSON.stringify(obj);
  const m = s.match(UNSAFE);
  if (m && !/never leave it unattended|Never leave it unattended/.test(s.slice(Math.max(0, m.index - 40), m.index + 40))) {
    warn(`Check cat safety in ${where}: "${m[0]}"`);
  }
};
scan(L['rituals-moons'], 'moon rituals');
scan(L['rituals-seasonal'], 'seasonal rituals');
scan(L.practices, 'practices');

// ---------- breath center: techniques and soundscapes ----------
{
  const { existsSync } = await import('node:fs');
  const { preparePhases, cycleLength } = await import('../js/breath-engine.js');
  const B = await loadJSON('content/breath/techniques.json');
  const ids = new Set();
  for (const t of B.techniques || []) {
    if (!t.id || !t.name || !t.summary || !Array.isArray(t.how) || !Array.isArray(t.phases)) { err(`breath: technique ${t.id || '?'} needs id, name, summary, how and phases`); continue; }
    if (ids.has(t.id)) err(`breath: duplicate technique id ${t.id}`);
    ids.add(t.id);
    for (const p of t.phases) if (!B.phaseTypes[p.type]) err(`breath: ${t.id} has unknown phase type ${p.type}`);
    if (!(cycleLength(preparePhases(t.phases, B.phaseTypes)) >= 1)) err(`breath: ${t.id} default cycle is shorter than 1 second`);
  }
  for (const p of L.practices) if (p.breath && !ids.has(p.breath)) err(`Practice ${p.id} links to unknown breath technique ${p.breath}`);
  const S = await loadJSON('audio/soundscapes.json');
  const tids = new Set();
  for (const tr of S.tracks || []) {
    if (!tr.id || !tr.name || !tr.file) { err(`soundscapes: each track needs id, name and file: ${JSON.stringify(tr)}`); continue; }
    if (tids.has(tr.id)) err(`soundscapes: duplicate id ${tr.id}`);
    tids.add(tr.id);
    if (!existsSync(path.join(root, 'audio', tr.file))) err(`soundscapes: audio/${tr.file} not found`);
  }
}

// ---------- mood: feelings wheel ----------
{
  const { slug } = await import('../js/mood.js');
  const M = await loadJSON('content/mood/feelings.json');
  const seen = new Set();
  const add = (id, where) => { if (!id) err(`feelings: empty id in ${where}`); else if (seen.has(id)) err(`feelings: "${id}" appears twice (${where}); every family and feeling needs its own name`); seen.add(id); };
  for (const f of M.families || []) {
    if (!f.id || !f.name || !f.color || !Array.isArray(f.feelings)) { err(`feelings: family ${f.id || '?'} needs id, name, color and feelings`); continue; }
    add(f.id, f.name);
    for (const n of f.feelings) add(slug(n), f.name);
  }
  for (const n of M.others || []) add(slug(n), 'others');
}

// ---------- natal interpretation library ----------
{
  const I = await loadJSON('content/library/interpretations.json');
  const SIGN_NAMES = ['Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo', 'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces'];
  const PLANETS = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
  for (const p of [...PLANETS, 'Node', 'ASC', 'MC']) {
    if (!I.points[p]?.fn || !I.points[p]?.kw?.length) err(`interpretations: point ${p} needs fn and kw`);
    if (!['ASC', 'MC'].includes(p) && !I.points[p]?.in) err(`interpretations: point ${p} needs an "in" lead`);
  }
  for (const sg of SIGN_NAMES) if (!I.signs[sg]?.kw?.length) err(`interpretations: sign ${sg} needs kw`);
  for (let h = 1; h <= 12; h++) if (!I.houses[h]?.area || !I.houses[h]?.kw) err(`interpretations: house ${h} incomplete`);
  for (const a of ['conjunction', 'sextile', 'square', 'trine', 'opposition']) if (!I.aspects[a]?.text) err(`interpretations: aspect ${a} missing`);
  for (const p of ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'ASC', 'MC', 'Node']) {
    for (const sg of SIGN_NAMES) if (!I.placements[p]?.[sg]) err(`interpretations: ${p} in ${sg} missing`);
  }
  const pts = [...PLANETS, 'ASC', 'MC'];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    if (pts[i] === 'ASC' && pts[j] === 'MC') continue;
    if (!I.pairs[`${pts[i]}|${pts[j]}`]) err(`interpretations: pair ${pts[i]}|${pts[j]} missing`);
  }
  if (/\b(she|her|he|his|him)\b/i.test(JSON.stringify(I.placements) + JSON.stringify(I.pairs))) warn('interpretations: gendered pronoun found');
}

// ---------- year files vs the calculated sky ----------
for (const [year, file] of alm.years) {
  for (const [key, day] of Object.entries(file.days || {})) {
    const p = parseKey(key);
    if (p.y !== year || isNaN(p.m) || isNaN(p.d)) { err(`${year}.json: bad date ${key}`); continue; }
    const ex = day.expect;
    if (!ex) continue;
    const d = dayInfo(key, tz);
    if (ex.event) {
      if (!d.principal || d.principal.type !== ex.event) err(`${key}: expected ${ex.event} moon, calculated ${d.principal ? d.principal.type : d.phaseId}`);
      else if (ex.sign && d.principal.sign !== ex.sign) err(`${key}: expected ${ex.event} moon in ${ex.sign}, calculated ${d.principal.sign}`);
    }
    if (ex.eclipse) {
      const e = d.eclipses.find((x) => x.type === ex.eclipse);
      if (!e) err(`${key}: expected a ${ex.eclipse} eclipse, none calculated`);
      else if (ex.kind && e.kind !== ex.kind) err(`${key}: expected ${ex.kind} eclipse, calculated ${e.kind}`);
    }
    if (ex.festival && !d.festivals.some((f) => f.id === ex.festival)) err(`${key}: expected festival ${ex.festival}`);
    if (ex.season && !d.seasons.some((s) => s.id === ex.season)) err(`${key}: expected ${ex.season}`);
  }
  // Every new/full moon of a curated year should be listed (warn only).
  const ev = yearEvents(year, tz);
  for (const e of ev.lunar.filter((x) => x.key.startsWith(String(year)) && (x.type === 'new' || x.type === 'full'))) {
    if (!file.days[e.key] && year !== 2026) warn(`${year}.json has no entry for the ${e.type} moon on ${e.key} (library ritual will be used)`);
  }
}

// ---------- every day renders completely ----------
const from = args.from || '2026-12-20';
const lastYear = Math.max(...alm.years.keys(), 2027);
const to = args.to || `${lastYear + 1}-12-31`;
let k = from;
let n = 0;
const perYear = new Map();
while (k <= to) {
  const pg = alm.page(k, { tz, settings: {} });
  const miss = [];
  if (!pg.title) miss.push('title');
  if (!pg.paragraph) miss.push('paragraph');
  if (!pg.prompt || !pg.prompt.q) miss.push('prompt');
  if (!pg.practice || !pg.practice.steps) miss.push('practice');
  if (!pg.quote || !pg.quote.text) miss.push('quote');
  const d = pg.sky;
  if (d.principal && ['new', 'full'].includes(d.principal.type) && !pg.rituals.some((r) => r.kind === d.principal.type && r.steps && r.journal)) miss.push('lunar ritual');
  if (d.festivals.length && !pg.rituals.some((r) => r.kind === 'festival')) miss.push('festival ritual');
  if (d.eclipses.length && !pg.rituals.some((r) => r.kind === 'eclipse')) miss.push('eclipse page');
  if (miss.length) err(`${k}: missing ${miss.join(', ')}`);
  const y = parseKey(k).y;
  if (!perYear.has(y)) perYear.set(y, { prompts: new Map(), themes: new Map(), practices: new Map(), quotes: new Map(), days: 0 });
  const st = perYear.get(y);
  st.days++;
  const bump = (m, v) => m.set(v, (m.get(v) || 0) + 1);
  bump(st.prompts, pg.prompt.q); bump(st.themes, pg.title); bump(st.practices, pg.practice.title); bump(st.quotes, pg.quote.text);
  // consecutive-day repetition
  const prev = alm.page(addDays(k, -1), { tz, settings: {} });
  if (prev.title === pg.title) err(`${k}: same title as the day before`);
  if (prev.prompt.q === pg.prompt.q) err(`${k}: same prompt as the day before`);
  k = addDays(k, 1);
  n++;
}

// ---------- extra fact checks for notes in year files ----------
const harvest = yearEvents(2027, tz).lunar.find((e) => e.key === '2027-09-15');
if (harvest && harvest.moonName !== 'Harvest Moon') err('2027-09-15 should be the Harvest Moon');
{
  // closest full moon of 2027: compare Earth–Moon distance at each full moon
  const fulls = yearEvents(2027, tz).lunar.filter((e) => e.type === 'full' && e.key.startsWith('2027'));
  const dist = (e) => A.GeoMoon(e.date).Length();
  const closest = fulls.reduce((a, b) => (dist(a) < dist(b) ? a : b));
  if (closest.key !== '2027-01-22') err(`Closest full moon of 2027 is ${closest.key}, not 2027-01-22 as the note claims`);
}
{
  // Eclipse visibility claims for the West Coast (approximate central California).
  const obs = new A.Observer(37.0, -122.0, 100);
  const alt = (date) => A.Horizon(date, obs, ...(() => { const e = A.Equator('Moon', date, obs, true, true); return [e.ra, e.dec]; })(), 'normal').altitude;
  for (const e of yearEvents(2027, tz).eclipses.filter((x) => x.type === 'lunar' && x.key.startsWith('2027'))) {
    const a = alt(e.date);
    const claim = e.key === '2027-08-17';
    if (claim && a <= 0) err(`${e.key}: note says visible from the West Coast, but Moon altitude is ${a.toFixed(1)}°`);
    if (!claim && a > 0) err(`${e.key}: note says not visible from California, but Moon altitude is ${a.toFixed(1)}°`);
  }
}


{
  // Accuracy checks for the daily sky text, and Anatomy of Today.
  // The chart here is made up for testing; it belongs to no one.
  const { hourIn, timeIn } = await import('../js/dates.js');
  const { computeChart, transitsForDay, upcomingPersonal } = await import('../js/natal.js');
  const { anatomy } = await import('../js/anatomy.js');
  const LA = 'America/Los_Angeles';
  const ch = dayInfo('2026-12-25', LA).moonChange;
  if (!ch || ch.from !== 'Cancer' || ch.to !== 'Leo' || timeIn(ch.date, LA) !== '1:12\u202fpm') err(`Moon sign change on 2026-12-25 should be Cancer to Leo at 1:12 pm, got ${ch && `${ch.from} to ${ch.to} at ${timeIn(ch.date, LA)}`}`);
  const thin = /thin crescent|sliver|almost gone/i;
  const tonight = /tonight/i;
  let changes = 0;
  for (let k = '2027-01-01'; k <= '2027-12-31'; k = addDays(k, 1)) {
    const pg = alm.page(k, { tz: LA });
    const d = pg.sky;
    if (d.moonChange) changes++;
    if (d.moon.illum > 0.3 && thin.test(pg.paragraph)) err(`${k}: "thin" wording for a Moon ${Math.round(d.moon.illum * 100)}% lit`);
    if (d.principal && (d.principal.type === 'new' || d.principal.type === 'full') && hourIn(d.principal.date, LA) < 5 && tonight.test(pg.paragraph)) err(`${k}: "tonight" for a ${d.principal.type} moon at ${timeIn(d.principal.date, LA)}`);
    const an = anatomy(pg, { tz: LA });
    if (!an.daily.length || !an.seasonal.length) err(`${k}: Anatomy of Today is empty`);
  }
  if (changes < 150 || changes > 170) err(`Expected about 160 Moon sign changes in 2027, found ${changes}`);
  const chart = computeChart({ birthDate: '1990-03-10', birthTime: '08:20', birthTz: 'UTC', birthLat: 51.5, birthLon: 0 });
  const up = upcomingPersonal(chart, '2027-06-16', LA, 60);
  const before = new Set(transitsForDay(chart, '2027-06-15', LA).map((t) => t.id));
  if (!before.has('Uranus-square-Moon')) err('Test chart: Uranus square Moon should be active on 2027-06-15');
  for (const u of up) if (u.key === '2027-06-16' && before.has(u.id)) err(`Coming up lists ${u.id}, which is already active`);
  const an = anatomy(alm.page('2027-06-15', { tz: LA, chart }), { tz: LA, chart });
  const ur = an.longer.find((x) => x.id === 'Uranus-square-Moon');
  if (!ur || !ur.window || !(ur.window.start <= '2027-06-15' && ur.window.end >= '2027-06-15')) err('Anatomy: Uranus square Moon window missing on 2027-06-15');
}


{
  // Quotes: only checked quotations are shown, and none returns within QUOTE_GAP days.
  const { QUOTE_GAP } = await import('../js/content.js');
  const last = new Map();
  const gap = Math.min(QUOTE_GAP, Math.floor(L.quotes.length * 0.7));
  for (let k = from; k <= to; k = addDays(k, 1)) {
    const q = alm.page(k, { tz }).quote;
    if (!q.by) err(`${k}: the day's quote has no author`);
    if (q.id && q.kind !== 'quotation') err(`${k}: a reflection is shown as the day's quote`);
    if (q.id && last.has(q.id) && diffD(last.get(q.id), k) < gap) err(`${k}: quote ${q.id} repeats after ${diffD(last.get(q.id), k)} days`);
    if (q.id) last.set(q.id, k);
  }
}

// ---------- report ----------
console.log(`Checked ${n} days from ${from} to ${to} in ${tz}.`);
console.log(`Library: ${L.themes.length} themes, ${L.prompts.length} prompts, ${L.practices.length} practices, ${L.quotes.length} quotes/reflections, ${L.affirmations.length} affirmations.`);
for (const [y, st] of perYear) {
  const maxRep = (m) => Math.max(...m.values());
  console.log(`${y} (${st.days} days): ${st.prompts.size} distinct prompts (max ${maxRep(st.prompts)}x), ${st.themes.size} distinct titles (max ${maxRep(st.themes)}x), ${st.practices.size} practices (max ${maxRep(st.practices)}x), ${st.quotes.size} quotes (max ${maxRep(st.quotes)}x).`);
}
for (const w of warnings) console.log(`warning: ${w}`);
for (const e of errors) console.log(`ERROR: ${e}`);
console.log(errors.length ? `\n${errors.length} error(s).` : '\nAll checks passed.');
process.exit(errors.length ? 1 : 0);
