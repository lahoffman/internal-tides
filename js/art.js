// Hand-built SVG illustration: an accurate moon, zodiac constellations,
// a natal wheel and small botanical ornaments. No image files needed.

import { SIGNS, norm360 } from './astro.js';

const NS = 'http://www.w3.org/2000/svg';
let uid = 0;

/**
 * Moon disc with the correct lit fraction and side.
 * angle: Sun–Moon elongation phase angle in degrees (0 new, 180 full).
 * Northern-hemisphere view: waxing lit on the right.
 */
export function moonSVG(angle, size = 160, { rim = true, texture = true, glow = true } = {}) {
  const id = `m${++uid}`;
  const r = 48, cx = 50, cy = 50;
  const a = norm360(angle);
  const waxing = a < 180;
  const k = Math.cos((a * Math.PI) / 180); // 1 new, 0 quarter, -1 full
  const rx = Math.abs(k) * r;
  // Lit region drawn for a waxing moon, mirrored when waning.
  const sweep2 = k > 0 ? 0 : 1;
  const lit = `M ${cx} ${cy - r} A ${r} ${r} 0 0 1 ${cx} ${cy + r} A ${rx} ${r} 0 0 ${sweep2} ${cx} ${cy - r} Z`;
  const flip = waxing ? '' : `transform="translate(100 0) scale(-1 1)"`;
  const showLit = a > 1.5 && a < 358.5;
  const maria = texture ? `
      <g clip-path="url(#${id}c)" opacity="0.11" fill="#6b5f48" filter="url(#${id}b)">
        <ellipse cx="38" cy="34" rx="11" ry="8"/><ellipse cx="58" cy="30" rx="8" ry="6"/>
        <ellipse cx="63" cy="46" rx="9" ry="11"/><ellipse cx="44" cy="55" rx="13" ry="9"/>
        <ellipse cx="30" cy="52" rx="6" ry="9"/><ellipse cx="55" cy="68" rx="6" ry="5"/>
        <circle cx="47" cy="81" r="3"/><circle cx="70" cy="62" r="2.5"/>
      </g>` : '';
  return `<svg class="moon-svg" viewBox="-6 -6 112 112" width="${size}" height="${size}" role="img" aria-label="Moon, ${Math.round(((1 - k) / 2) * 100)}% illuminated, ${waxing ? 'waxing' : 'waning'}">
    <defs><filter id="${id}b" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.6"/></filter>
      <radialGradient id="${id}g" cx="40%" cy="38%" r="70%">
        <stop offset="0%" stop-color="#f4ecdb"/><stop offset="70%" stop-color="#e2d6bd"/><stop offset="100%" stop-color="#c9b993"/>
      </radialGradient>
      <radialGradient id="${id}h" cx="50%" cy="50%" r="50%">
        <stop offset="60%" stop-color="#e8dfd0" stop-opacity="0.18"/><stop offset="100%" stop-color="#e8dfd0" stop-opacity="0"/>
      </radialGradient>
      <clipPath id="${id}c"><path d="${lit}" ${flip}/></clipPath>
    </defs>
    ${glow && showLit ? `<circle cx="50" cy="50" r="56" fill="url(#${id}h)" opacity="${0.25 + 0.75 * (1 - k) / 2}"/>` : ''}
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="#1b2230"/>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="#26303f" opacity="0.6"/>
    ${showLit ? `<path d="${lit}" fill="url(#${id}g)" ${flip}/>` : ''}
    ${showLit ? maria : ''}
    ${rim ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--gold, #C4A46B)" stroke-width="0.8" opacity="0.7"/>` : ''}
  </svg>`;
}

/** Tiny moon glyph for calendar cells. */
export function moonIcon(angle, size = 18) {
  return moonSVG(angle, size, { rim: true, texture: false, glow: false });
}

// ---------- constellations ----------
// Approximate J2000 positions of the brighter stars: [RA hours, Dec degrees, magnitude].
// Lines join star indexes. Drawn as an aid to imagination, not a star chart.
export const CONSTELLATIONS = {
  Aries: { stars: [[2.12, 23.46, 2.0], [1.91, 20.81, 2.6], [1.89, 19.29, 3.9], [2.83, 27.26, 3.6]], lines: [[3, 0], [0, 1], [1, 2]] },
  Taurus: {
    stars: [[4.60, 16.51, 0.9], [5.44, 28.61, 1.7], [5.63, 21.14, 3.0], [4.48, 19.18, 3.5], [4.33, 15.63, 3.6], [4.38, 17.54, 3.8], [4.01, 12.49, 3.4], [3.41, 9.03, 3.6], [3.79, 24.11, 2.9]],
    lines: [[2, 0], [0, 4], [4, 5], [5, 3], [3, 1], [4, 6], [6, 7]], cluster: 8,
  },
  Gemini: {
    stars: [[7.58, 31.89, 1.6], [7.76, 28.03, 1.1], [6.63, 16.40, 1.9], [6.73, 25.13, 3.0], [6.38, 22.51, 2.9], [7.34, 21.98, 3.5], [7.07, 20.57, 3.8], [6.25, 22.51, 3.3], [7.74, 24.40, 3.6], [6.75, 12.90, 3.4]],
    lines: [[0, 3], [3, 4], [4, 7], [1, 8], [1, 5], [5, 6], [6, 2], [0, 1], [2, 9]],
  },
  Cancer: { stars: [[8.97, 11.86, 4.3], [8.74, 18.15, 3.9], [8.72, 21.47, 4.7], [8.28, 9.19, 3.5], [8.78, 28.76, 4.0]], lines: [[3, 1], [1, 2], [2, 4], [1, 0]] },
  Leo: {
    stars: [[10.14, 11.97, 1.4], [10.12, 16.76, 3.5], [10.33, 19.84, 2.0], [10.28, 23.42, 3.4], [9.88, 26.01, 3.9], [9.76, 23.77, 3.0], [11.24, 20.52, 2.6], [11.24, 15.43, 3.3], [11.82, 14.57, 2.1]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [2, 6], [6, 8], [8, 7], [7, 0]],
  },
  Virgo: {
    stars: [[13.42, -11.16, 1.0], [12.69, -1.45, 2.7], [13.04, 10.96, 2.8], [12.93, 3.40, 3.4], [13.58, -0.60, 3.4], [11.84, 1.76, 3.6], [12.33, -0.67, 3.9], [14.27, -6.00, 4.1], [14.72, -5.66, 3.9]],
    lines: [[5, 6], [6, 1], [1, 3], [3, 2], [1, 0], [3, 4], [4, 7], [7, 8]],
  },
  Libra: { stars: [[14.85, -16.04, 2.8], [15.28, -9.38, 2.6], [15.59, -14.79, 3.9], [15.07, -25.28, 3.3], [15.62, -28.13, 3.6]], lines: [[3, 0], [0, 1], [1, 2], [2, 0], [2, 4]] },
  Scorpio: {
    stars: [[16.49, -26.43, 1.0], [16.09, -19.81, 2.6], [16.01, -22.62, 2.3], [15.98, -26.11, 2.9], [16.35, -25.59, 2.9], [16.60, -28.22, 2.8], [16.84, -34.29, 2.3], [16.86, -38.05, 3.0], [16.90, -42.36, 3.6], [17.20, -43.24, 3.3], [17.62, -43.00, 1.9], [17.79, -40.13, 3.0], [17.71, -39.03, 2.4], [17.51, -37.30, 2.7], [17.56, -37.10, 1.6]],
    lines: [[1, 2], [2, 3], [2, 4], [4, 0], [0, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [11, 12], [12, 14], [14, 13]],
  },
  Sagittarius: {
    stars: [[18.40, -34.38, 1.8], [18.35, -29.83, 2.7], [18.47, -25.42, 2.8], [18.92, -26.30, 2.0], [19.04, -29.88, 2.6], [18.76, -26.99, 3.2], [19.12, -27.67, 3.3], [18.10, -30.42, 3.0], [18.29, -36.76, 3.1]],
    lines: [[7, 1], [1, 0], [0, 7], [1, 2], [2, 5], [5, 1], [5, 3], [3, 6], [6, 4], [4, 5], [4, 0], [0, 8]],
  },
  Capricorn: {
    stars: [[20.30, -12.54, 3.6], [20.35, -14.78, 3.1], [20.77, -25.27, 4.1], [20.86, -26.92, 4.1], [21.44, -22.41, 3.7], [21.78, -16.13, 2.9], [21.67, -16.66, 3.7], [21.10, -17.23, 4.1], [21.37, -16.83, 4.3]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 8], [8, 7], [7, 0]],
  },
  Aquarius: {
    stars: [[21.53, -5.57, 2.9], [22.10, -0.32, 3.0], [22.36, -1.39, 3.8], [22.48, -0.02, 3.7], [22.59, -0.12, 4.0], [22.42, 1.38, 4.6], [22.91, -15.82, 3.3], [22.88, -7.58, 3.7], [20.79, -9.50, 3.8], [23.24, -6.05, 4.2], [23.16, -21.17, 3.7]],
    lines: [[8, 0], [0, 1], [1, 2], [2, 3], [3, 4], [1, 5], [3, 7], [7, 9], [7, 6], [6, 10]],
  },
  Pisces: {
    stars: [[2.03, 2.76, 3.8], [1.52, 15.35, 3.6], [1.76, 9.16, 4.3], [23.29, 3.28, 3.7], [23.45, 1.26, 4.9], [23.70, 1.78, 4.5], [23.67, 5.63, 4.1], [23.47, 6.38, 4.3], [23.99, 6.86, 4.0], [0.81, 7.59, 4.4], [1.05, 7.89, 4.3], [1.69, 5.49, 4.4], [1.23, 24.58, 4.7], [1.20, 30.09, 4.5]],
    lines: [[3, 4], [4, 5], [5, 6], [6, 7], [7, 3], [6, 8], [8, 9], [9, 10], [10, 11], [11, 0], [0, 2], [2, 1], [1, 12], [12, 13]],
  },
};

export function constellationSVG(name, { width = 260, height = 170, label = true } = {}) {
  const c = CONSTELLATIONS[name];
  if (!c) return '';
  // unwrap RA around the mean, project to a flat plane
  const ras = c.stars.map((s) => s[0]);
  const ref = ras[0];
  const un = c.stars.map(([ra, dec, mag]) => {
    let r = ra;
    if (r - ref > 12) r -= 24;
    if (ref - r > 12) r += 24;
    return [r, dec, mag];
  });
  const dec0 = un.reduce((a, s) => a + s[1], 0) / un.length;
  const pts = un.map(([ra, dec, mag]) => [-ra * 15 * Math.cos((dec0 * Math.PI) / 180), -dec, mag]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const pad = 18;
  const s = Math.min((width - 2 * pad) / (maxX - minX || 1), (height - 2 * pad - (label ? 14 : 0)) / (maxY - minY || 1));
  const ox = (width - (maxX - minX) * s) / 2, oy = pad + (height - 2 * pad - (label ? 14 : 0) - (maxY - minY) * s) / 2;
  const P = pts.map(([x, y, m]) => [ox + (x - minX) * s, oy + (y - minY) * s, m]);
  const lines = c.lines.map(([a, b]) => `<line x1="${P[a][0].toFixed(1)}" y1="${P[a][1].toFixed(1)}" x2="${P[b][0].toFixed(1)}" y2="${P[b][1].toFixed(1)}"/>`).join('');
  const stars = P.map(([x, y, m], i) => {
    if (c.cluster === i) {
      return `<g class="cluster">${[[0, 0], [3, -2], [-3, -1], [1, 3], [-2, 3], [4, 2]].map(([dx, dy]) => `<circle cx="${(x + dx).toFixed(1)}" cy="${(y + dy).toFixed(1)}" r="0.9"/>`).join('')}</g>`;
    }
    const r = Math.max(1.1, 3.6 - m * 0.6);
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}"/>${m < 1.6 ? `<circle class="halo" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(r * 2.6).toFixed(1)}"/>` : ''}`;
  }).join('');
  // background dust
  let seed = name.length * 97;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  const dust = Array.from({ length: 26 }, () => `<circle cx="${(rnd() * width).toFixed(1)}" cy="${(rnd() * height).toFixed(1)}" r="${(rnd() * 0.7 + 0.2).toFixed(2)}"/>`).join('');
  const sign = SIGNS.find((x) => x.name === name);
  return `<svg class="constellation" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="The constellation ${name}">
    <g class="dust">${dust}</g>
    <g class="c-lines">${lines}</g>
    <g class="c-stars">${stars}</g>
    ${label ? `<text x="${width / 2}" y="${height - 6}" text-anchor="middle" class="c-label">${sign ? sign.glyph + ' ' : ''}${name.toUpperCase()}</text>` : ''}
  </svg>`;
}

// ---------- botanical ornaments ----------
function frond(x, y, len, angle, leaves, curl = 0.15, side = 1) {
  let d = '';
  let px = x, py = y, a = angle;
  const step = len / leaves;
  const pts = [];
  for (let i = 0; i <= leaves; i++) {
    pts.push([px, py, a]);
    px += Math.cos(a) * step; py += Math.sin(a) * step; a += curl / leaves * side;
  }
  d += `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)} ` + pts.slice(1).map((p) => `L ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  let leavesD = '';
  pts.slice(1, -1).forEach(([lx, ly, la], i) => {
    const size = (1 - i / leaves) * 9 + 2;
    for (const s of [-1, 1]) {
      const ang = la + s * 1.0;
      const tx = lx + Math.cos(ang) * size, ty = ly + Math.sin(ang) * size;
      const cx1 = lx + Math.cos(ang - s * 0.35) * size * 0.6, cy1 = ly + Math.sin(ang - s * 0.35) * size * 0.6;
      const cx2 = lx + Math.cos(ang + s * 0.35) * size * 0.6, cy2 = ly + Math.sin(ang + s * 0.35) * size * 0.6;
      leavesD += `M ${lx.toFixed(1)} ${ly.toFixed(1)} Q ${cx1.toFixed(1)} ${cy1.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)} Q ${cx2.toFixed(1)} ${cy2.toFixed(1)} ${lx.toFixed(1)} ${ly.toFixed(1)} `;
    }
  });
  return `<path d="${d}" class="stem"/><path d="${leavesD}" class="leaf"/>`;
}

export function sprigSVG(kind = 'fern', { width = 40, height = 120, flip = false } = {}) {
  let body;
  if (kind === 'fern') body = frond(20, 116, 108, -Math.PI / 2, 14, 0.35, 1);
  else if (kind === 'redwood') body = frond(20, 116, 104, -Math.PI / 2 - 0.05, 18, 0.2, -1);
  else body = frond(20, 116, 100, -Math.PI / 2, 10, 0.6, 1) + frond(20, 80, 40, -Math.PI / 2 - 0.8, 6, 0.4, -1);
  return `<svg class="sprig" viewBox="0 0 40 120" width="${width}" height="${height}" aria-hidden="true" ${flip ? 'style="transform:scaleX(-1)"' : ''}>${body}</svg>`;
}

export function dividerSVG() {
  return `<svg class="divider" viewBox="0 0 240 14" aria-hidden="true">
    <line x1="10" y1="7" x2="104" y2="7"/><line x1="136" y1="7" x2="230" y2="7"/>
    <circle cx="120" cy="7" r="4.2" class="o"/><circle cx="110" cy="7" r="1.1"/><circle cx="130" cy="7" r="1.1"/>
  </svg>`;
}

// ---------- natal wheel ----------
export function natalWheelSVG(chart, transits = null, size = 340) {
  const C = 170, R1 = 162, R2 = 136, R3 = 112, R4 = 70;
  const asc = chart.asc;
  const pos = (lon, r) => {
    const t = ((180 + (lon - asc)) * Math.PI) / 180; // ASC at 9 o'clock, longitudes counter-clockwise
    return [C + r * Math.cos(t), C - r * Math.sin(t)];
  };
  let g = '';
  g += `<circle cx="${C}" cy="${C}" r="${R1}" class="w-ring"/><circle cx="${C}" cy="${C}" r="${R2}" class="w-ring"/><circle cx="${C}" cy="${C}" r="${R3}" class="w-ring thin"/><circle cx="${C}" cy="${C}" r="${R4}" class="w-ring thin"/>`;
  for (let i = 0; i < 12; i++) {
    const [x1, y1] = pos(i * 30, R2), [x2, y2] = pos(i * 30, R1);
    g += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="w-tick"/>`;
    const [hx1, hy1] = pos(i * 30, R4), [hx2, hy2] = pos(i * 30, R2);
    g += `<line x1="${hx1}" y1="${hy1}" x2="${hx2}" y2="${hy2}" class="w-house"/>`;
    const [gx, gy] = pos(i * 30 + 15, (R1 + R2) / 2);
    g += `<text x="${gx}" y="${gy}" class="w-sign" text-anchor="middle" dominant-baseline="central">${SIGNS[i].glyph}</text>`;
    // whole-sign house numbers
    const house = ((i - Math.floor(asc / 30) + 12) % 12) + 1;
    const [nx, ny] = pos(i * 30 + 15, R4 + 10);
    g += `<text x="${nx}" y="${ny}" class="w-house-n" text-anchor="middle" dominant-baseline="central">${house}</text>`;
  }
  // ASC / MC axes
  for (const [lon, lab] of [[chart.asc, 'AC'], [chart.mc, 'MC']]) {
    const [x1, y1] = pos(lon, R4), [x2, y2] = pos(lon, R1 + 6);
    g += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="w-axis"/>`;
    const [lx, ly] = pos(lon, R1 + 13);
    g += `<text x="${lx}" y="${ly}" class="w-axis-l" text-anchor="middle" dominant-baseline="central">${lab}</text>`;
  }
  // aspects
  const pts = chart.points.filter((p) => p.id !== 'Node');
  const byId = Object.fromEntries(chart.all.map((p) => [p.id, p]));
  for (const a of chart.aspects) {
    if (a.a === 'ASC' || a.b === 'ASC' || a.a === 'MC' || a.b === 'MC') continue;
    if (a.orb > 6) continue;
    const [x1, y1] = pos(byId[a.a].lon, R4), [x2, y2] = pos(byId[a.b].lon, R4);
    g += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="w-asp ${a.aspect}"/>`;
  }
  // planets with simple collision spreading
  const sorted = [...chart.points].sort((a, b) => a.lon - b.lon);
  const placed = [];
  for (const p of sorted) {
    let disp = p.lon;
    for (const q of placed) if (Math.abs(((disp - q + 540) % 360) - 180) < 7) disp = q + 7;
    placed.push(disp);
    const [px, py] = pos(disp, (R2 + R3) / 2 - 2);
    const [tx, ty] = pos(p.lon, R2);
    const [tx2, ty2] = pos(p.lon, R2 - 5);
    g += `<line x1="${tx}" y1="${ty}" x2="${tx2}" y2="${ty2}" class="w-tick"/>`;
    g += `<text x="${px}" y="${py}" class="w-planet" text-anchor="middle" dominant-baseline="central">${p.glyph}</text>`;
  }
  if (transits) {
    for (const t of transits) {
      const [x, y] = pos(t.lon, R1 + 2);
      g += `<circle cx="${x}" cy="${y}" r="2" class="w-transit"/>`;
    }
  }
  return `<svg class="natal-wheel" viewBox="-14 -14 368 368" width="${size}" height="${size}" role="img" aria-label="Natal chart wheel">${g}</svg>`;
}

export function signGlyph(name) {
  const s = SIGNS.find((x) => x.name === name);
  return s ? s.glyph : '';
}

// ---------- small line icons for the natural world ----------
const NATURE_ICONS = {
  leaf: '<path d="M5 19C5 11 10 5 19 5c0 9-6 14-14 14z"/><path d="M5 19L14 10"/><path d="M9 15h4M11 13V9"/>',
  wave: '<path d="M3 14c2.5 0 2.5-3 5-3s2.5 3 5 3 2.5-3 5-3 2.5 3 3 3"/><path d="M3 18.5c2.5 0 2.5-3 5-3s2.5 3 5 3 2.5-3 5-3 2.5 3 3 3"/><path d="M8 7.5c1.5-2 4-2.5 5.5-1"/>',
  tree: '<path d="M12 3L6.5 11h3L5 17h14l-4.5-6h3z"/><path d="M12 17v4"/>',
  fern: '<path d="M12 21c0-7 1-12 5-17"/><path d="M12.4 16l-4-2M12.8 12.5l-3.6-2.3M13.6 9l-3-2.4M12.6 16l4-1.2M13 12.6l3.6-1.6M14 9.2l3-1.4"/>',
  moonrise: '<path d="M3 17h18"/><path d="M7 17a5 5 0 0 1 10 0"/><path d="M5 20.5h14"/><path d="M12 5v2M6.5 7.5l1.2 1.2M17.5 7.5l-1.2 1.2"/>',
};
export function natureIcon(seed = '') {
  const names = Object.keys(NATURE_ICONS);
  let h = 0;
  for (const c of String(seed)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const n = names[h % names.length];
  return `<svg class="nature-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NATURE_ICONS[n]}</svg>`;
}
