// Anatomy of Today: the calculated ingredients of a day, as plain facts.
//
// This module adds no meanings of its own. Each ingredient names keys into
// the libraries the app already has (interpretations.json for points, signs,
// houses and aspects; phases.json and seasons.json for the Moon's phases and
// the seasons), and lookUp() fetches those words for display.
//
// Each ingredient says whether it shaped the words on the day's page
// ("in today's reading") or is simply part of the sky ("also in the sky").
// Nothing here changes how the reading is chosen.

import { yearEvents, signOf, SIGNS, phaseById } from './astro.js';
import { parseKey, diffDays } from './dates.js';
import { transitsForDay, transitWindow } from './natal.js';

const SLOW = ['Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
export const LONGER_SHOWN = 3;

/**
 * page: the result of Almanac.page(); chart: computed natal chart or null.
 * Returns { daily, seasonal, longer } lists of ingredients.
 */
export function anatomy(page, { tz, chart = null } = {}) {
  const d = page.sky;
  const key = page.key;
  const u = page.uses || {};
  const ritualMoon = page.rituals.some((r) => r.kind === 'new' || r.kind === 'full');
  const daily = [];
  const seasonal = [];

  // ----- daily -----
  const phaseUses = [
    u.phaseLine && 'opening sentence',
    u.theme && 'theme',
    u.prompt && !ritualMoon && 'journal prompt',
    ritualMoon && 'ritual',
    u.quote && 'reflection (leans toward the phase)',
    u.practice && 'practice',
  ].filter(Boolean);
  daily.push({
    id: 'phase', rhythm: 'daily', label: 'Lunar phase',
    phase: d.phaseId, phaseName: d.phase.name, stage: d.phase.arc,
    illum: d.moon.illum, waxing: d.moon.waxing,
    exact: d.principal ? d.principal.date : null,
    overnight: !!page.overnight,
    usedInReading: phaseUses.length > 0, usedFor: phaseUses,
    meanings: [`phases.${d.phaseId}`],
  });

  const signUses = [
    u.signLine && 'second sentence',
    ritualMoon && 'ritual',
    (u.theme || u.prompt) && `small nudge toward ${signOf(d.moon.lon).element} themes`,
  ].filter(Boolean);
  const ch = d.moonChange;
  daily.push({
    id: 'moon-sign', rhythm: 'daily', label: "Moon's sign",
    sign: page.moonSign,
    signAt: d.principal ? d.principal.date : d.noon,
    change: ch ? { date: ch.date, from: ch.from, to: ch.to } : null,
    usedInReading: signUses.length > 0, usedFor: signUses,
    meanings: ['points.Moon', `signs.${page.moonSign}`],
  });

  if (chart && chart.ascSign) {
    // Whole-sign houses: the house changes when the sign does.
    const asc = SIGNS.findIndex((s) => s.name === chart.ascSign.name);
    const house = (name) => ((SIGNS.findIndex((s) => s.name === name) - asc + 12) % 12) + 1;
    daily.push({
      id: 'moon-house', rhythm: 'daily', label: "Moon's house in your chart",
      house: house(page.moonSign),
      change: ch ? { date: ch.date, from: house(ch.from), to: house(ch.to) } : null,
      usedInReading: false, usedFor: [],
      meanings: [`houses.${house(page.moonSign)}`],
    });
  }

  // ----- seasonal -----
  seasonal.push({
    id: 'season', rhythm: 'seasonal', label: 'Season',
    season: d.season.season, seasonLabel: d.season.label,
    blend: Object.keys(d.season.weights).filter((s) => s !== d.season.season),
    usedInReading: true,
    usedFor: ['season sentence', 'small nudge to theme, prompt and practice'],
    meanings: [`seasons.${d.season.season}`],
  });
  seasonal.push({
    id: 'sun-sign', rhythm: 'seasonal', label: "Sun's sign",
    sign: d.sunSign.name,
    usedInReading: false, usedFor: [],
    meanings: ['points.Sun', `signs.${d.sunSign.name}`],
  });
  if (d.lastNew) {
    seasonal.push({
      id: 'lunar-cycle', rhythm: 'seasonal', label: 'Lunar cycle',
      day: d.lunarDay + 1, began: d.lastNew.key, newMoonSign: d.lastNew.sign,
      usedInReading: false, usedFor: [],
      meanings: [`signs.${d.lastNew.sign}`],
    });
  }
  const turn = nextTurning(key, tz);
  if (turn.season || turn.eclipse) {
    seasonal.push({
      id: 'next-turning', rhythm: 'seasonal', label: 'Next turning points',
      season: turn.season, eclipse: turn.eclipse,
      usedInReading: false, usedFor: [],
      meanings: [],
    });
  }

  // ----- longer currents: slow planets within 1° of natal points -----
  let longer = [];
  if (chart) {
    longer = transitsForDay(chart, key, tz)
      .filter((t) => !t.kind && SLOW.includes(t.body))
      .sort((a, b) => a.orb - b.orb)
      .map((t) => ({
        id: t.id, rhythm: 'longer', label: t.title,
        body: t.body, aspect: t.aspect, target: t.target, orb: t.orb,
        window: transitWindow(chart, t, key, tz),
        usedInReading: false, usedFor: [],
        meanings: [`points.${t.body}`, `aspects.${t.aspect}`, `points.${t.target}`],
      }));
  }
  return { daily, seasonal, longer };
}

/** The next solstice or equinox, and the next eclipse, after the day starts. */
function nextTurning(key, tz) {
  const { y } = parseKey(key);
  const evs = [yearEvents(y, tz), yearEvents(y + 1, tz)];
  const after = (e) => e.key > key || e.key === key;
  const first = (list) => list.filter(after).sort((a, b) => a.date - b.date)[0] || null;
  const season = first(evs.flatMap((e) => e.seasons));
  const eclipse = first(evs.flatMap((e) => e.eclipses));
  return {
    season: season && { name: season.name, key: season.key, date: season.date, days: diffDays(key, season.key) },
    eclipse: eclipse && {
      type: eclipse.type, kind: eclipse.kind, sign: eclipse.sign,
      key: eclipse.key, date: eclipse.date, days: diffDays(key, eclipse.key),
    },
  };
}

/**
 * Look up a meaning key ("signs.Cancer", "phases.full", "houses.4") in the
 * app's own libraries. I is interpretations.json; lib is the almanac library.
 * Returns { name, words } or null.
 */
export function lookUp(ref, I, lib) {
  const [kind, id] = ref.split('.');
  const label = (x) => (x === 'ASC' ? 'Ascendant' : x === 'MC' ? 'Midheaven' : x === 'Node' ? 'North Node' : x);
  if (kind === 'phases' && lib?.phases?.[id]) return { name: phaseById(id)?.name || id, words: lib.phases[id].symbol };
  if (kind === 'seasons' && lib?.seasons?.seasons?.[id]) {
    const s = lib.seasons.seasons[id];
    return { name: s.name || id, words: s.keyword };
  }
  if (!I) return null;
  if (kind === 'points' && I.points[id]) return { name: label(id), words: I.points[id].kw.join(', ') };
  if (kind === 'signs' && I.signs[id]) {
    const s = I.signs[id];
    return { name: id, words: `${s.kw.join(', ')} (${s.el}, ${s.mo})` };
  }
  if (kind === 'houses' && I.houses[id]) return { name: `House ${id}`, words: I.houses[id].kw.join(', ') };
  if (kind === 'aspects' && I.aspects[id]) return { name: id.charAt(0).toUpperCase() + id.slice(1), words: I.aspects[id].kw.join(', ') };
  return null;
}
