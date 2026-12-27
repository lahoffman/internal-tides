// Goals: the Life Wheel and the timeline, drawn as SVG strings.
// Pure drawing: the numbers come from goal-model.js, wiring lives in goals.js.

import { diffDays, addDays, parseKey, MONTHS } from './dates.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const f1 = (n) => n.toFixed(1);

// ---------- Life Wheel ----------
export function sectorPath(C, r0, r1, a0, a1) {
  const p = (r, a) => `${f1(C + r * Math.cos(a))} ${f1(C + r * Math.sin(a))}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  if (r1 <= r0 + 0.01) r1 = r0 + 0.01;
  return `M${p(r0, a0)} L${p(r1, a0)} A${f1(r1)} ${f1(r1)} 0 ${large} 1 ${p(r1, a1)} L${p(r0, a1)} A${f1(r0)} ${f1(r0)} 0 ${large} 0 ${p(r0, a0)} Z`;
}

export const WHEEL = { size: 340, C: 170, r0: 24, R: 132 };

/**
 * groups: [{ id, name, short, color, value (0..1, or null for neutral), label }]
 * rings: [{ f (0..1), label }]. selected: group id. mini: smaller, not interactive.
 * Each filled sector carries data-r (its target radius) so goals.js can animate it.
 */
export function wheelSVG({ groups, rings, selected = null, mini = false, title = 'Life Wheel', idp = 'lw' }) {
  const { size, C, r0, R } = WHEEL;
  const n = Math.max(groups.length, 1);
  const gap = n > 1 ? 0.012 : 0;
  const step = (2 * Math.PI) / n;
  const start = -Math.PI / 2;
  const ringLines = rings.map((r) => `<circle class="lw-ring" cx="${C}" cy="${C}" r="${f1(r0 + (R - r0) * r.f)}"/>`).join('');
  const ringLabels = mini ? '' : rings.filter((r) => r.label).map((r) => `<text class="lw-ringlab" x="${C + 3}" y="${f1(C - (r0 + (R - r0) * r.f) - 2)}">${esc(r.label)}</text>`).join('');
  const sectors = groups.map((g, i) => {
    const a0 = start + i * step + gap, a1 = start + (i + 1) * step - gap;
    const mid = (a0 + a1) / 2;
    const target = g.value === null ? r0 : r0 + (R - r0) * Math.min(1, Math.max(0, g.value));
    const bx = C + (R + 17) * Math.cos(mid), by = C + (R + 17) * Math.sin(mid);
    const neutral = g.value === null;
    return `<g class="lw-sec ${neutral ? 'neutral' : ''} ${selected === g.id ? 'sel' : ''}" style="--c:${g.color}" data-sec="${esc(g.id)}" data-a0="${a0}" data-a1="${a1}" ${mini ? '' : `role="button" tabindex="0" aria-pressed="${selected === g.id}"`} aria-label="${esc(g.name)}: ${esc(g.label)}">
      <path class="lw-track" d="${sectorPath(C, r0, R, a0, a1)}"/>
      ${neutral ? `<path class="lw-hatch" d="${sectorPath(C, r0, R, a0, a1)}" fill="url(#${idp}-hatch)"/>` : `<path class="lw-fill" data-r="${f1(target)}" d="${sectorPath(C, r0, target, a0, a1)}"/>`}
      <circle class="lw-badge" cx="${f1(bx)}" cy="${f1(by)}" r="11"/>
      <text class="lw-badget" x="${f1(bx)}" y="${f1(by)}" text-anchor="middle" dominant-baseline="central">${esc(g.short)}</text>
    </g>`;
  }).join('');
  return `<svg class="lw ${mini ? 'mini' : ''}" viewBox="0 0 ${size} ${size}" role="${mini ? 'img' : 'group'}" aria-label="${esc(title)}">
    <defs><pattern id="${idp}-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" class="lw-hatchline"/></pattern></defs>
    ${sectors}
    <g class="lw-rings" aria-hidden="true">${ringLines}${ringLabels}</g>
    <circle class="lw-hub" cx="${C}" cy="${C}" r="${r0 - 3}"/>
  </svg>`;
}

/** Animate filled sectors from their previous radius to the new one. */
export function animateWheel(svg, prev = {}, ms = 650) {
  const { C, r0 } = WHEEL;
  const secs = [...svg.querySelectorAll('.lw-sec')];
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const next = {};
  const jobs = secs.map((g) => {
    const path = g.querySelector('.lw-fill');
    const id = g.dataset.sec;
    if (!path) { next[id] = r0; return null; }
    const to = +path.dataset.r; next[id] = to;
    const from = prev[id] ?? r0;
    return { path, from, to, a0: +g.dataset.a0, a1: +g.dataset.a1 };
  }).filter(Boolean);
  if (!reduce) {
    const t0 = performance.now();
    const ease = (t) => 1 - Math.pow(1 - t, 3);
    const frame = (now) => {
      const t = Math.min(1, (now - t0) / ms);
      for (const j of jobs) j.path.setAttribute('d', sectorPath(C, r0, j.from + (j.to - j.from) * ease(t), j.a0, j.a1));
      if (t < 1) requestAnimationFrame(frame);
    };
    for (const j of jobs) j.path.setAttribute('d', sectorPath(C, r0, j.from, j.a0, j.a1));
    requestAnimationFrame(frame);
  }
  return next;
}

// ---------- timeline ----------
const ROW = { group: 30, goal: 40, micro: 34 };

/**
 * rows: [{ type: 'group'|'goal'|'micro', id, label, color, open, marks: [...] }]
 * marks: { kind: 'span'|'open'|'band'|'point'|'deadline'|'tick'|'done', a, b, state }
 *   span: a to b, with known start and end; open: from a, fading out (no end date)
 *   band: a recurring practice from a to b (b may be open); tick: one occurrence
 *   point: a one-time milestone; deadline: when something needs to be finished; done: completed
 */
export function timelineSVG({ from, to, rows, today, zoom, width = 360 }) {
  const W = Math.max(300, Math.round(width)), pad = 8;
  const days = diffDays(from, to) + 1;
  const x = (k) => pad + ((W - 2 * pad) * Math.min(Math.max(diffDays(from, k), 0), days)) / days;
  const xe = (k) => pad + ((W - 2 * pad) * Math.min(Math.max(diffDays(from, k) + 1, 0), days)) / days;
  let y = 34;
  const axis = [];
  if (zoom === 'year') {
    for (let m = 1; m <= 12; m++) {
      const k = `${from.slice(0, 4)}-${String(m).padStart(2, '0')}-01`;
      axis.push(`<line class="tl-grid" x1="${f1(x(k))}" x2="${f1(x(k))}" y1="22" y2="100%"/><text class="tl-axis" x="${f1(x(k) + 3)}" y="16">${W < 520 ? MONTHS[m - 1][0] : MONTHS[m - 1].slice(0, 3)}</text>`);
    }
  } else {
    for (let k = from; k <= to; k = addDays(k, 1)) {
      const d = parseKey(k).d;
      if (d === 1 || d % 5 === 0) axis.push(`<line class="tl-grid" x1="${f1(x(k))}" x2="${f1(x(k))}" y1="22" y2="100%"/><text class="tl-axis" x="${f1(x(k) + 3)}" y="16">${d}</text>`);
    }
  }
  const body = [];
  for (const r of rows) {
    const h = ROW[r.type];
    if (r.type === 'group') {
      body.push(`<g class="tl-row tl-group" data-tgroup="${esc(r.id)}" role="button" tabindex="0" aria-expanded="${!!r.open}" style="--c:${r.color}">
        <rect class="tl-hit" x="0" y="${y}" width="${W}" height="${h}"/>
        <circle class="tl-gdot" cx="${pad + 6}" cy="${y + 16}" r="5"/>
        <text class="tl-glabel" x="${pad + 18}" y="${y + 20}">${r.open ? '–' : '+'} ${esc(r.label)}</text></g>`);
      y += h; continue;
    }
    const by = y + (r.type === 'goal' ? 26 : 22);
    const marks = r.marks.map((m) => {
      const ax = x(m.a), bx = m.b ? xe(m.b) : W - pad;
      switch (m.kind) {
        case 'span': return `<rect class="tl-span ${m.state || ''}" x="${f1(ax)}" y="${by - 5}" width="${f1(Math.max(bx - ax, 3))}" height="10" rx="5"/>`;
        case 'open': return `<rect class="tl-open" x="${f1(ax)}" y="${by - 5}" width="${f1(Math.max(W - pad - ax, 3))}" height="10" rx="5" fill="url(#tl-fade)"/>`;
        case 'band': return `<rect class="tl-band ${m.open ? 'openend' : ''}" x="${f1(ax)}" y="${by - 3}" width="${f1(Math.max(bx - ax, 2))}" height="6" rx="3" ${m.open ? 'fill="url(#tl-fade)"' : ''}/>`;
        case 'tick': return `<line class="tl-tick ${m.state}" x1="${f1(x(m.a) + 1)}" x2="${f1(x(m.a) + 1)}" y1="${by - 7}" y2="${by + 7}"/>`;
        case 'point': return `<circle class="tl-point ${m.state || ''}" cx="${f1(x(m.a))}" cy="${by}" r="5.5"/>`;
        case 'deadline': return `<path class="tl-deadline ${m.state || ''}" d="M${f1(x(m.a))} ${by - 7} l7 7 l-7 7 l-7 -7 Z"/>`;
        case 'done': return `<text class="tl-done" x="${f1(x(m.a))}" y="${by + 4}" text-anchor="middle">✓</text>`;
        default: return '';
      }
    }).join('');
    const attr = r.type === 'goal' ? `data-tgoal="${esc(r.id)}"` : `data-tmicro="${esc(r.id)}"`;
    body.push(`<g class="tl-row tl-${r.type}" ${attr} role="button" tabindex="0" style="--c:${r.color}" aria-label="${esc(r.aria || r.label)}">
      <rect class="tl-hit" x="0" y="${y}" width="${W}" height="${h}"/>
      <text class="tl-label" x="${pad + (r.type === 'micro' ? 22 : 8)}" y="${y + 12}">${r.type === 'goal' && r.hasKids ? (r.open ? '– ' : '+ ') : ''}${esc(r.label)}</text>
      ${marks}</g>`);
    y += h;
  }
  const H = y + 8;
  const tx = today >= from && today <= to ? x(today) + ((W - 2 * pad) / days) / 2 : null;
  return `<svg class="tl" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="group" aria-label="Goal timeline">
    <defs><linearGradient id="tl-fade" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="currentColor" stop-opacity=".55"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
    <g aria-hidden="true">${axis.join('')}</g>
    ${tx !== null ? `<line class="tl-today" x1="${f1(tx)}" x2="${f1(tx)}" y1="22" y2="${H}"/><text class="tl-todayt" x="${f1(tx + 3)}" y="30">today</text>` : ''}
    ${body.join('')}
  </svg>`;
}
