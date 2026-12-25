// Mood and gratitude for the day's ledger.
// Feelings come from content/mood/feelings.json. A day record stores
//   checkins: [{ id, at, moods: ['peace', 'hopeful'], note }]
//       at = ISO time of the check-in, or null for a whole-day entry
//       (entries from before check-ins existed have no time, and none is invented)
//   gratitude: ['...', '...', '...']   up to three, blanks allowed
// Older records stored one mood per day as moods/moodNote; checkinsOf() reads
// both shapes, and the app migrates the old shape when it starts.
// All of it stays in the same on-device day record as the rest of the ledger.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const slug = (s) => String(s).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

let F = null; // { families, others, byId }
export async function loadFeelings() {
  if (F) return F;
  const data = await fetch('content/mood/feelings.json').then((r) => { if (!r.ok) throw new Error('feelings'); return r.json(); });
  return indexFeelings(data);
}
export function indexFeelings(data) {
  const byId = {};
  const families = data.families.map((f) => {
    const fam = { id: f.id, name: f.name, color: f.color, kids: f.feelings.map((n) => ({ id: slug(n), name: n })) };
    byId[fam.id] = { id: fam.id, name: fam.name, color: fam.color, family: fam.id, core: true };
    for (const k of fam.kids) byId[k.id] = { id: k.id, name: k.name, color: fam.color, family: fam.id };
    return fam;
  });
  const others = (data.others || []).map((n) => ({ id: slug(n), name: n }));
  for (const o of others) byId[o.id] = { id: o.id, name: o.name, color: null, family: null };
  F = { families, others, byId };
  return F;
}
const info = (id) => (F && F.byId[id]) || { id, name: id ? id[0].toUpperCase() + id.slice(1).replace(/-/g, ' ') : '', color: null };

// Drop a family when one of its own feelings is also chosen ("Peace" + "Calm" → "Calm").
export function normalize(ids) {
  const set = [...new Set(ids || [])];
  return set.filter((id) => {
    const i = F && F.byId[id];
    return !(i && i.core && set.some((o) => o !== id && F.byId[o] && F.byId[o].family === id));
  });
}

import { timeIn } from './dates.js';

/** The day's check-ins, oldest first. Reads the old single-mood shape too. */
export function checkinsOf(rec) {
  if (rec && Array.isArray(rec.checkins)) {
    return [...rec.checkins].sort((a, b) => (a.at && b.at ? (a.at < b.at ? -1 : 1) : a.at ? 1 : b.at ? -1 : 0));
  }
  if (rec && ((rec.moods && rec.moods.length) || rec.moodNote)) return [{ id: 'day', at: null, moods: rec.moods || [], note: rec.moodNote || '' }];
  return [];
}
/** Patch that moves an old single mood into check-ins (or null if nothing to do). */
export function migratePatch(rec) {
  if (!rec || Array.isArray(rec.checkins) || !('moods' in rec || 'moodNote' in rec)) return null;
  const c = checkinsOf(rec);
  return { checkins: c.length ? c : undefined, moods: undefined, moodNote: undefined };
}
export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const allMoods = (rec) => normalize(checkinsOf(rec).flatMap((c) => c.moods || []));
const when = (c, tz) => (c.at ? timeIn(new Date(c.at), tz) : 'the day');

const tag = (id, removable = false) => {
  const i = info(id);
  return `<span class="m-tag" ${i.color ? `style="--c:${i.color}"` : ''}><i></i>${esc(i.name)}${removable ? `<button type="button" data-rm="${esc(id)}" aria-label="Remove ${esc(i.name)}">×</button>` : ''}</span>`;
};
export const tagsHTML = (ids) => normalize(ids).map((id) => tag(id)).join('');
export const moodText = (ids) => normalize(ids).map((id) => info(id).name).join(', ');
export const gratitudeList = (g) => (Array.isArray(g) ? g : []).map((x) => String(x || '').trim()).filter(Boolean);

// ---------- the ledger rows on the day page ----------
const SHOW = 3; // check-ins shown before "show earlier"
export function checkinHTML(c, tz, button = true) {
  const ids = normalize(c.moods);
  const inner = `<span class="m-time">${esc(when(c, tz))}</span><span class="m-v">${ids.length ? `<span class="m-tags">${tagsHTML(ids)}</span>` : ''}${c.note ? `<span class="m-note">${esc(c.note)}</span>` : ''}</span>`;
  return button ? `<button type="button" class="m-ci" data-ci="${esc(c.id)}" aria-label="Edit check-in from ${esc(when(c, tz))}">${inner}</button>` : `<div class="m-ci">${inner}</div>`;
}
export function ledgerHTML(rec, isToday, tz, expanded = false) {
  const cs = checkinsOf(rec);
  const hidden = expanded ? 0 : Math.max(0, cs.length - SHOW);
  const g = Array.isArray(rec.gratitude) ? rec.gratitude : [];
  const gl = gratitudeList(g);
  const ph = ['Something I appreciated…', 'Something that brought me joy…', 'Something I am thankful for…'];
  return `<div class="m-rows">
    <div class="m-row m-mood">
      <span class="m-k">Mood</span>
      <div class="m-v">
        ${hidden ? `<button type="button" class="b-link m-more" id="mood-more">Show ${hidden} earlier</button>` : ''}
        ${cs.slice(hidden).map((c) => checkinHTML(c, tz)).join('')}
        ${!cs.length ? `<span class="m-invite">${isToday ? 'How are you feeling today?' : 'How were you feeling?'}</span>` : ''}
        <button type="button" class="m-add" id="mood-add" aria-haspopup="dialog">+ Check in</button>
      </div>
    </div>
    <details class="m-row m-grat">
      <summary><span class="m-k">Gratitude</span><span class="m-v">${gl.length
        ? `<span class="m-glist">${gl.map((x) => `<span>${esc(x)}</span>`).join('')}</span>`
        : `<span class="m-invite">${isToday ? 'What are you grateful for today?' : 'What were you grateful for?'}</span>`}</span></summary>
      <div class="m-gfields">
        ${[0, 1, 2].map((i) => `<textarea rows="1" class="m-gin" data-g="${i}" maxlength="280" placeholder="${ph[i]}" aria-label="Gratitude ${i + 1}">${esc(g[i] || '')}</textarea>`).join('')}
      </div>
    </details>
  </div>`;
}

// grow a textarea to fit its text
export function autoGrow(t) { t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; }

// ---------- the feelings wheel (bottom sheet) ----------
const W = 300, C = 150, R1 = 46, R2 = 146, RL = 104;
const pt = (r, a) => [C + r * Math.cos(a), C + r * Math.sin(a)];
function wedge(i, n) {
  const a0 = -Math.PI / 2 - Math.PI / n + (i * 2 * Math.PI) / n;
  const a1 = a0 + (2 * Math.PI) / n;
  const [x0, y0] = pt(R2, a0), [x1, y1] = pt(R2, a1), [x2, y2] = pt(R1, a1), [x3, y3] = pt(R1, a0);
  const d = `M${x0.toFixed(2)} ${y0.toFixed(2)}A${R2} ${R2} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}A${R1} ${R1} 0 0 0 ${x3.toFixed(2)} ${y3.toFixed(2)}Z`;
  const [lx, ly] = pt(RL, (a0 + a1) / 2);
  return { d, lx, ly };
}

// Opens the sheet for one check-in. onSave({ moods, note }) on Save;
// onDelete, if given, adds a Delete button (editing an existing check-in).
export function openMoodSheet(entry, { title, sub, onSave, onDelete }) {
  let sel = normalize(entry.moods);
  let focus = null;
  let list = false;
  const sheet = document.createElement('div');
  sheet.className = 'm-sheet-wrap';
  sheet.innerHTML = `<div class="m-scrim"></div>
    <div class="m-sheet" role="dialog" aria-modal="true" aria-labelledby="m-title">
      <div class="m-grip" aria-hidden="true"></div>
      <div class="m-head"><h3 id="m-title">${esc(title)}</h3><button type="button" class="m-close" aria-label="Close without saving">×</button></div>
      <p class="tiny m-hint">${sub ? `${esc(sub)} · ` : ''}Every feeling is welcome. Choose as many as fit, or none.</p>
      <div class="m-body"></div>
      <label class="m-notelab" for="m-note">What is present for you today?</label>
      <textarea id="m-note" rows="2" maxlength="400" placeholder="A sentence or two, if you like.">${esc(entry.note || '')}</textarea>
      <div class="m-actions">${onDelete ? '<button type="button" class="btn quiet" id="m-del">Delete</button>' : '<button type="button" class="btn quiet" id="m-clear">Clear</button>'}<button type="button" class="btn solid" id="m-save">Save</button></div>
    </div>`;
  document.body.appendChild(sheet);
  document.body.classList.add('sheet-open');
  const body = sheet.querySelector('.m-body');
  const note = sheet.querySelector('#m-note');
  autoGrow(note);
  note.addEventListener('input', () => autoGrow(note));

  const toggle = (id) => {
    if (sel.includes(id)) sel = sel.filter((x) => x !== id);
    else {
      sel.push(id);
      // choosing a specific feeling replaces its family; choosing the family keeps its feelings
      const i = F.byId[id];
      if (i && !i.core && i.family) sel = sel.filter((x) => x !== i.family);
    }
    draw();
  };
  const isOn = (id) => sel.includes(id);
  const famHas = (f) => sel.some((x) => x === f.id || (F.byId[x] && F.byId[x].family === f.id));

  function draw() {
    const fam = focus && F.families.find((f) => f.id === focus);
    const wheel = `<svg class="m-wheel" viewBox="0 0 ${W} ${W}" role="group" aria-label="Feelings wheel">
      ${F.families.map((f, i) => { const w = wedge(i, F.families.length); return `<g class="m-wedge ${focus === f.id ? 'focus' : ''} ${famHas(f) ? 'has' : ''}" style="--c:${f.color}" data-fam="${f.id}" role="button" tabindex="0" aria-pressed="${focus === f.id}" aria-label="${esc(f.name)}${famHas(f) ? ', chosen' : ''}">
        <path d="${w.d}"/><text x="${w.lx.toFixed(1)}" y="${w.ly.toFixed(1)}" text-anchor="middle" dominant-baseline="central" ${f.name.length > 9 ? 'textLength="78" lengthAdjust="spacingAndGlyphs"' : ''}>${esc(f.name)}</text></g>`; }).join('')}
      <circle class="m-hub" cx="${C}" cy="${C}" r="${R1 - 4}"/>
      <text class="m-hubt" x="${C}" y="${C}" text-anchor="middle" dominant-baseline="central">${fam ? esc(fam.name) : 'tap'}</text>
    </svg>`;
    const kids = fam ? `<div class="m-kids" style="--c:${fam.color}">
        <button type="button" class="m-chip core ${isOn(fam.id) ? 'on' : ''}" data-id="${fam.id}" aria-pressed="${isOn(fam.id)}">${esc(fam.name)}</button>
        ${fam.kids.map((k) => `<button type="button" class="m-chip ${isOn(k.id) ? 'on' : ''}" data-id="${k.id}" aria-pressed="${isOn(k.id)}">${esc(k.name)}</button>`).join('')}
      </div>` : '<p class="tiny m-kids-hint">Tap a part of the wheel to see the feelings inside it.</p>';
    const lists = F.families.map((f) => `<div class="m-kids m-listrow" style="--c:${f.color}">
        <button type="button" class="m-chip core ${isOn(f.id) ? 'on' : ''}" data-id="${f.id}" aria-pressed="${isOn(f.id)}">${esc(f.name)}</button>
        ${f.kids.map((k) => `<button type="button" class="m-chip ${isOn(k.id) ? 'on' : ''}" data-id="${k.id}" aria-pressed="${isOn(k.id)}">${esc(k.name)}</button>`).join('')}</div>`).join('');
    body.innerHTML = `
      ${list ? lists : `${wheel}${kids}`}
      <div class="m-kids m-others">${F.others.map((o) => `<button type="button" class="m-chip ${isOn(o.id) ? 'on' : ''}" data-id="${o.id}" aria-pressed="${isOn(o.id)}">${esc(o.name)}</button>`).join('')}</div>
      <button type="button" class="b-link m-listtoggle">${list ? 'Show the wheel' : 'Show as a list'}</button>
      <div class="m-sel" aria-live="polite">${sel.length ? normalize(sel).map((id) => tag(id, true)).join('') : '<span class="tiny">Nothing chosen yet.</span>'}</div>`;
    body.querySelectorAll('[data-fam]').forEach((g) => {
      const go = () => { focus = focus === g.dataset.fam ? null : g.dataset.fam; draw(); };
      g.addEventListener('click', go);
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });
    body.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => toggle(b.dataset.id)));
    body.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { sel = sel.filter((x) => x !== b.dataset.rm); draw(); }));
    body.querySelector('.m-listtoggle').addEventListener('click', () => { list = !list; draw(); });
  }
  draw();

  const close = () => { sheet.remove(); document.body.classList.remove('sheet-open'); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  sheet.querySelector('.m-scrim').addEventListener('click', close);
  sheet.querySelector('.m-close').addEventListener('click', close);
  sheet.querySelector('#m-clear')?.addEventListener('click', () => { sel = []; note.value = ''; autoGrow(note); draw(); });
  sheet.querySelector('#m-del')?.addEventListener('click', async () => {
    if (!confirm('Delete this check-in?')) return;
    await onDelete(); close();
  });
  sheet.querySelector('#m-save').addEventListener('click', async () => {
    await onSave({ moods: normalize(sel), note: note.value.trim() });
    close();
  });
}
