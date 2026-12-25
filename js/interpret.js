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

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const kwText = (kw) => cap(kw.join(', '));

// The ingredients of a placement, from the same library the readings use:
// what the point stands for, its sign, and its house.
export function pointParts(I, p) {
  const sign = signOf(p.lon).name;
  const sg = I.signs[sign];
  const hasHouse = p.house && p.id !== 'ASC';
  return {
    point: { name: label(p.id), text: `${kwText(I.points[p.id].kw)}.` },
    where: {
      name: `${sign}${hasHouse ? `, ${ordinal(p.house)} house` : ''}`,
      text: `${kwText(sg.kw)} (${sg.el}, ${sg.mo})${hasHouse ? `; ${I.houses[String(p.house)].kw.join(', ')}` : ''}.`,
    },
  };
}

// chart (optional) supplies both placements, for the component breakdown.
export function aspectReading(I, a, chart = null, angle = null) {
  const asp = I.aspects[a.aspect];
  const out = {
    pair: I.pairs[`${a.a}|${a.b}`] || I.pairs[`${a.b}|${a.a}`] || '',
    text: asp.text,
    keywords: `${a.aspect}: ${asp.kw.join(', ')}`,
    parts: null,
  };
  if (chart) {
    const pa = chart.all.find((p) => p.id === a.a), pb = chart.all.find((p) => p.id === a.b);
    if (pa && pb) {
      const sep = Math.abs(((pa.lon - pb.lon + 540) % 360) - 180);
      out.parts = {
        a: pointParts(I, pa),
        b: pointParts(I, pb),
        aspect: {
          name: `${cap(a.aspect)}${angle != null ? ` · ${angle}°` : ''}`,
          text: `${kwText(asp.kw)}. ${asp.text}`,
          measure: `${fmtDeg(pa.lon)} and ${fmtDeg(pb.lon)} are ${sep.toFixed(1)}° apart${angle != null ? `, ${a.orb.toFixed(1)}° from an exact ${angle}°` : ''}.`,
        },
      };
    }
  }
  return out;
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
