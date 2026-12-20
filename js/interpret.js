// Natal readings built from content/library/interpretations.json.
// One shared library covers every chart: each person's calculated chart
// simply selects their own combinations. Nothing is fetched from outside.

import { signOf, fmtDeg } from './astro.js';

const OUTER = ['Uranus', 'Neptune', 'Pluto'];
const label = (id) => (id === 'ASC' ? 'Ascendant' : id === 'MC' ? 'Midheaven' : id === 'Node' ? 'North Node' : id);
const ordinal = (n) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

export function placementReading(I, p) {
  const sign = signOf(p.lon).name;
  const pt = I.points[p.id];
  const sg = I.signs[sign];
  let signText = I.placements[p.id]?.[sign];
  if (!signText && OUTER.includes(p.id)) {
    signText = I.generational
      .replaceAll('{Planet}', p.id).replaceAll('{Sign}', sign)
      .replace('{gen}', pt.gen)
      .replace('{kw}', `${sg.kw[0]}, ${sg.kw[1]} and ${sg.kw[2]}`);
  }
  let houseText = null;
  if (p.house && p.id !== 'ASC') {
    const lead = p.id === 'MC' ? 'Your public direction connects with' : pt.in;
    houseText = `${lead} ${I.houses[String(p.house)].area}`;
  }
  return {
    title: `${label(p.id)} in ${sign}${p.house && p.id !== 'ASC' ? `, ${ordinal(p.house)} house` : ''}`,
    fn: pt.fn,
    signText,
    houseText,
    keywords: [
      `${label(p.id)}: ${pt.kw.join(', ')}`,
      `${sign}: ${sg.kw.join(', ')} (${sg.el}, ${sg.mo})`,
      ...(p.house && p.id !== 'ASC' ? [`${ordinal(p.house)} house: ${I.houses[String(p.house)].kw.join(', ')}`] : []),
    ],
  };
}

export function aspectReading(I, a) {
  const asp = I.aspects[a.aspect];
  return {
    pair: I.pairs[`${a.a}|${a.b}`] || I.pairs[`${a.b}|${a.a}`] || '',
    text: asp.text,
    keywords: `${a.aspect}: ${asp.kw.join(', ')}`,
  };
}

/** Plain text of the chart for pasting into a conversation. Contains
 * placements only: no birth date, time or place. */
export function chartText(c) {
  const lines = ['My natal chart (tropical zodiac, whole-sign houses, mean North Node):', ''];
  for (const p of c.all) {
    lines.push(`${label(p.id)}: ${fmtDeg(p.lon)}${p.retro ? ' (retrograde)' : ''}${p.house && p.id !== 'ASC' ? `, ${ordinal(p.house)} house` : ''}`);
  }
  if (c.cuspWarning) lines.push('', 'Note: the Ascendant is within 1° of a sign boundary, so the rising sign and houses depend on an exact birth time.');
  lines.push('', 'Major aspects:');
  for (const a of c.aspects.filter((x) => x.orb <= 6)) lines.push(`${label(a.a)} ${a.aspect} ${label(a.b)} (orb ${a.orb.toFixed(1)}°)`);
  lines.push('', 'Please give me a reflective, non-predictive reading of how these placements fit together: the main themes, the tensions, and the strengths.');
  return lines.join('\n');
}
