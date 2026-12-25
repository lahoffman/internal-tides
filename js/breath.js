// The Breath Center: setup page, session screen, saved patterns.
// Techniques come from content/breath/techniques.json, soundscapes from
// audio/soundscapes.json; tracks picked from this device live in IndexedDB.
import * as store from './store.js';
import * as E from './breath-engine.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtS = (x) => (Math.round(x * 10) / 10).toString();
const clock = (s) => { s = Math.max(0, Math.ceil(s - 1e-6)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const PRESETS = [1, 3, 5, 10, 15, 20];
const CLOSINGS = ['Carry this rhythm with you.', 'Return whenever you need.', 'Let the next breath be your own.', 'The tide goes on without effort.', 'Rest here as long as you like.'];
const SAVED_MAX = 12;

const DEFAULT_PREFS = {
  technique: 'box', rhythms: {}, track: 'hum', musicVol: 0.5, cueStyle: 'click', cueVol: 0.7,
  accent: true, closing: true, pulse: false, pulseVol: 0.5, minutes: 5, mode: 'finish', showOrb: true, showCounts: true,
};

let lib = null;          // { types, techniques, tracks }
let prefs = null;
let saved = [];
let session = null;      // the running E.Session
let overlay = null;
let wakeLock = null;
let previewTimer = null;
let localUrls = {};      // id -> object URL for personal tracks
let bundledUrls = {};    // file -> object URL (fetched once, so it works offline)

async function loadLib() {
  if (lib) return lib;
  const get = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u); return r.json(); });
  const [t, a] = await Promise.all([get('content/breath/techniques.json'), get('audio/soundscapes.json').catch(() => ({ tracks: [] }))]);
  lib = { types: t.phaseTypes, techniques: t.techniques, tracks: (a.tracks || []).filter((x) => x && x.id && x.file) };
  return lib;
}
const tech = (id) => lib.techniques.find((t) => t.id === id) || lib.techniques[0];
const clonePhases = (ps) => ps.map((p) => ({ ...p }));
const phasesFor = (id) => prefs.rhythms[id] || clonePhases(tech(id).phases);
const savePrefs = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => store.kvSet('breath', prefs), 300); }; })();

function sessionSeconds() { return Math.max(0.25, Math.min(180, +prefs.minutes || 5)) * 60; }
function currentPlan() {
  const phases = E.preparePhases(phasesFor(prefs.technique), lib.types);
  return E.planSession(phases, sessionSeconds(), prefs.mode);
}

// ---------- leaving the page ----------
export function leave() {
  stopPreview();
  if (session) { session.stop(true); session = null; }
  closeOverlay();
}

// ---------- the setup page ----------
export async function view(root, { topbar, technique, minutes }) {
  await loadLib();
  if (!prefs) {
    prefs = { ...DEFAULT_PREFS, ...(await store.kvGet('breath', {})) };
    saved = await store.kvGet('breath:saved', []);
  }
  // Arriving from a daily practice: preselect, never start anything.
  if (technique && lib.techniques.some((t) => t.id === technique)) {
    prefs.technique = technique;
    if (+minutes > 0) prefs.minutes = Math.min(60, +minutes);
    history.replaceState(null, '', '#/breath');
  }
  const locals = await store.audioList().catch(() => []);
  render(root, topbar, locals);
}

function trackOptions(locals) {
  return [
    { id: 'none', name: 'Silence' },
    { id: 'hum', name: 'Celestial hum' },
    ...lib.tracks.map((t) => ({ id: `b:${t.id}`, name: t.name, credit: t.credit })),
    ...locals.map((t) => ({ id: `l:${t.id}`, name: t.name, local: true })),
  ];
}

function render(root, topbar, locals) {
  const t = tech(prefs.technique);
  const phases = phasesFor(t.id);
  const plan = currentPlan();
  const cyc = E.cycleLength(E.preparePhases(phases, lib.types));
  const tracks = trackOptions(locals);
  if (!tracks.some((x) => x.id === prefs.track)) prefs.track = 'hum';
  const typeOpts = (sel) => Object.entries(lib.types).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(v.label)}</option>`).join('');

  const rows = phases.map((p, i) => {
    const typeLabel = p.label || lib.types[p.type]?.label || 'Phase';
    const custom = t.custom;
    return `<div class="b-phase ${+p.dur > 0 ? '' : 'skip'}" data-i="${i}">
      <div class="b-phase-main">
        ${custom ? `<select class="b-type" aria-label="Phase type">${typeOpts(p.type)}</select>` : `<span class="b-name">${esc(typeLabel)}</span>`}
        <div class="b-dur">
          <button class="b-step" data-d="-0.5" aria-label="Shorter">−</button>
          <input type="number" class="b-num" inputmode="decimal" min="0" max="120" step="0.5" value="${fmtS(+p.dur || 0)}" aria-label="${esc(typeLabel)} seconds">
          <span class="b-unit">s</span>
          <button class="b-step" data-d="0.5" aria-label="Longer">+</button>
        </div>
      </div>
      ${custom ? `<div class="b-phase-extra">
        <input type="text" class="b-label" placeholder="${esc(lib.types[p.type]?.label || 'Label')}" value="${esc(p.label || '')}" aria-label="Label">
        ${p.type === 'custom' ? `<select class="b-motion" aria-label="Orb"><option value="still" ${p.motion !== 'in' && p.motion !== 'out' ? 'selected' : ''}>orb still</option><option value="in" ${p.motion === 'in' ? 'selected' : ''}>orb grows</option><option value="out" ${p.motion === 'out' ? 'selected' : ''}>orb shrinks</option></select>` : ''}
        <button class="b-mini" data-act="up" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button class="b-mini" data-act="down" aria-label="Move down" ${i === phases.length - 1 ? 'disabled' : ''}>↓</button>
        <button class="b-mini" data-act="del" aria-label="Remove" ${phases.length <= 1 ? 'disabled' : ''}>×</button>
      </div>` : ''}
    </div>`;
  }).join('');

  const extra = plan && prefs.mode === 'finish' ? plan.total - plan.requested : 0;
  const durNote = !plan ? '' : prefs.mode === 'finish'
    ? `${clock(plan.total)} in all: ${Math.round(plan.total / plan.cycle)} breaths${extra > 0.05 ? `, finishing the last one (${fmtS(extra)} s past ${clock(plan.requested)})` : ''}.`
    : `Ends at exactly ${clock(plan.total)}, even mid-breath.`;
  const isPreset = PRESETS.includes(+prefs.minutes);

  root.innerHTML = `${topbar}
    <h1 class="title">Breath <em>Center</em></h1>
    <p class="subtitle">A quiet place to keep your own rhythm.</p>

    ${saved.length ? `<section class="b-saved"><p class="label">Saved</p><div class="b-chips">${saved.map((s, i) => `<span class="b-fav"><button class="chip" data-fav="${i}">${esc(s.name)}</button><button class="b-x" data-unfav="${i}" aria-label="Remove ${esc(s.name)}">×</button></span>`).join('')}</div></section>` : ''}

    <section class="section">
      <p class="label">1 · Technique</p>
      <div class="b-chips">${lib.techniques.map((x) => `<button class="chip ${x.id === t.id ? 'sel' : ''}" data-tech="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div>
      <p class="b-summary">${esc(t.summary)}</p>
      <details class="more"><summary>How to follow it</summary><ul class="b-how">${(t.how || []).map((h) => `<li>${esc(h)}</li>`).join('')}</ul></details>
    </section>

    <section class="section">
      <div class="practice-head"><p class="label">2 · Rhythm</p><button class="b-link" id="reset">Reset to default</button></div>
      <div class="b-phases">${rows}</div>
      ${t.custom ? `<div class="b-add"><select id="addType" aria-label="New phase">${typeOpts('hold')}</select><button class="btn quiet" id="addPhase">Add phase</button></div>` : ''}
      <p class="b-total">${cyc >= 1 ? `One breath: <b>${fmtS(cyc)} seconds</b>` : '<b class="b-warn">Give the breath at least one second in total.</b>'}</p>
    </section>

    <section class="section">
      <p class="label">3 · Sound</p>
      <div class="b-chips">${tracks.map((x) => `<span class="b-fav"><button class="chip ${x.id === prefs.track ? 'sel' : ''}" data-track="${esc(x.id)}">${esc(x.name)}</button>${x.local ? `<button class="b-x" data-untrack="${esc(x.id)}" aria-label="Remove ${esc(x.name)} from this device">×</button>` : ''}</span>`).join('')}</div>
      <div class="btn-row">
        ${prefs.track !== 'none' ? `<button class="btn quiet" id="preview">${previewTimer ? 'Stop preview' : 'Preview'}</button>` : ''}
        <label class="btn quiet file-btn">Add a track from this phone<input type="file" id="addTrack" accept="audio/*,.mp3,.m4a,.aac,.wav"></label>
      </div>
      ${(() => { const c = tracks.find((x) => x.id === prefs.track); return c && c.credit ? `<p class="tiny">${esc(c.credit)}</p>` : ''; })()}
      <div class="b-slider"><label for="mvol">Music</label><input type="range" id="mvol" min="0" max="1" step="0.05" value="${prefs.musicVol}"></div>
      <p class="label" style="margin-top:16px">Breath cue</p>
      <div class="b-chips">${E.CUE_STYLES.map((c) => `<button class="chip ${c.id === prefs.cueStyle ? 'sel' : ''}" data-cue="${c.id}">${esc(c.name)}</button>`).join('')}</div>
      <div class="b-slider"><label for="cvol">Cue</label><input type="range" id="cvol" min="0" max="1" step="0.05" value="${prefs.cueVol}"><button class="b-link" id="testCue">Listen</button></div>
      <label class="b-check"><input type="checkbox" id="pulse" ${prefs.pulse ? 'checked' : ''}> Second pulse: a soft tick every second within each phase</label>
      ${prefs.pulse ? `<div class="b-slider"><label for="pvol">Pulse</label><input type="range" id="pvol" min="0" max="1" step="0.05" value="${prefs.pulseVol}"><button class="b-link" id="testPulse">Listen</button></div>` : ''}
      <label class="b-check"><input type="checkbox" id="accent" ${prefs.accent ? 'checked' : ''}> A lower tone at the start of each breath</label>
      <label class="b-check"><input type="checkbox" id="closing" ${prefs.closing ? 'checked' : ''}> A soft chime at the end</label>
    </section>

    <section class="section">
      <p class="label">4 · Length</p>
      <div class="b-chips">${PRESETS.map((m) => `<button class="chip ${+prefs.minutes === m ? 'sel' : ''}" data-min="${m}">${m} min</button>`).join('')}
        <span class="b-custom-min ${isPreset ? '' : 'sel'}"><input type="number" id="cmin" inputmode="decimal" min="0.5" max="180" step="0.5" placeholder="other" value="${isPreset ? '' : fmtS(+prefs.minutes)}" aria-label="Minutes"> min</span></div>
      <div class="seg" style="margin-top:12px"><button data-mode="finish" class="${prefs.mode === 'finish' ? 'on' : ''}">Finish the last breath</button><button data-mode="exact" class="${prefs.mode === 'exact' ? 'on' : ''}">Exact time</button></div>
      <p class="tiny" style="margin-top:8px">${esc(durNote)}</p>
    </section>

    <section class="section">
      <p class="label">While breathing</p>
      <label class="b-check"><input type="checkbox" id="showOrb" ${prefs.showOrb ? 'checked' : ''}> Show the breathing orb</label>
      <label class="b-check"><input type="checkbox" id="showCounts" ${prefs.showCounts ? 'checked' : ''}> Show the phase and countdowns</label>
      <p class="tiny">Tap the screen during a session for minimal mode. The screen stays awake while you breathe${'wakeLock' in navigator ? '' : ' (not supported in this browser: set Auto-Lock to Never if it dims)'}. If the phone locks, the session pauses; tap Resume.</p>
    </section>

    <div class="b-begin">
      <button class="btn solid" id="begin" ${plan ? '' : 'disabled'}>Begin session</button>
      <button class="btn quiet" id="saveFav">Save this setup</button>
    </div>

    <p class="privacy b-safety">Breathe gently, seated or lying down, never while driving, in water, or anywhere that dizziness could cause a fall. You can return to normal breathing at any time, skip any hold, and stop if you feel dizzy, uncomfortable or short of breath. This is a breathing timer, not a medical treatment.</p>`;

  wire(root, topbar);
  sourceFor(prefs.track).catch(() => {}); // get the chosen track ready ahead of Begin
}

function wire(root, topbar) {
  const rerender = async () => { const y = window.scrollY; render(root, topbar, await store.audioList().catch(() => [])); window.scrollTo(0, y); };
  const setPhases = (ps) => { prefs.rhythms[prefs.technique] = ps; savePrefs(); };
  const $ = (s) => root.querySelector(s);
  const $$ = (s) => root.querySelectorAll(s);

  $$('[data-tech]').forEach((b) => b.addEventListener('click', () => { prefs.technique = b.dataset.tech; savePrefs(); rerender(); }));
  $('#reset').addEventListener('click', () => { delete prefs.rhythms[prefs.technique]; savePrefs(); rerender(); });

  // rhythm editing
  $$('.b-phase').forEach((row) => {
    const i = +row.dataset.i;
    const num = row.querySelector('.b-num');
    const commit = (v, redraw = true) => {
      const ps = clonePhases(phasesFor(prefs.technique));
      ps[i].dur = Math.round(Math.max(0, Math.min(120, isFinite(v) ? v : 0)) * 10) / 10;
      setPhases(ps);
      if (redraw) rerender();
    };
    row.querySelectorAll('.b-step').forEach((b) => b.addEventListener('click', () => commit((parseFloat(num.value) || 0) + parseFloat(b.dataset.d))));
    num.addEventListener('change', () => commit(parseFloat(num.value)));
    row.querySelector('.b-type')?.addEventListener('change', (e) => { const ps = clonePhases(phasesFor(prefs.technique)); ps[i].type = e.target.value; setPhases(ps); rerender(); });
    row.querySelector('.b-label')?.addEventListener('change', (e) => { const ps = clonePhases(phasesFor(prefs.technique)); ps[i].label = e.target.value.slice(0, 40); setPhases(ps); });
    row.querySelector('.b-motion')?.addEventListener('change', (e) => { const ps = clonePhases(phasesFor(prefs.technique)); ps[i].motion = e.target.value; setPhases(ps); });
    row.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
      const ps = clonePhases(phasesFor(prefs.technique));
      const a = b.dataset.act;
      if (a === 'del' && ps.length > 1) ps.splice(i, 1);
      if (a === 'up' && i > 0) [ps[i - 1], ps[i]] = [ps[i], ps[i - 1]];
      if (a === 'down' && i < ps.length - 1) [ps[i + 1], ps[i]] = [ps[i], ps[i + 1]];
      setPhases(ps); rerender();
    }));
  });
  $('#addPhase')?.addEventListener('click', () => {
    const ps = clonePhases(phasesFor(prefs.technique));
    if (ps.length >= 12) return;
    ps.push({ type: $('#addType').value, dur: 4 });
    setPhases(ps); rerender();
  });

  // sound
  $$('[data-track]').forEach((b) => b.addEventListener('click', () => { stopPreview(); prefs.track = b.dataset.track; savePrefs(); rerender(); }));
  $$('[data-untrack]').forEach((b) => b.addEventListener('click', async () => {
    const id = b.dataset.untrack.slice(2);
    if (!confirm('Remove this track from this device? The original file is not affected.')) return;
    stopPreview();
    await store.audioDelete(id);
    if (localUrls[id]) { URL.revokeObjectURL(localUrls[id]); delete localUrls[id]; }
    if (prefs.track === b.dataset.untrack) prefs.track = 'hum';
    savePrefs(); rerender();
  }));
  $('#addTrack').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const id = `${Date.now().toString(36)}`;
    const name = f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' ').slice(0, 60) || 'My track';
    try {
      await store.audioPut({ id, name, type: f.type, blob: f, added: new Date().toISOString() });
      prefs.track = `l:${id}`; savePrefs();
    } catch (err) { alert(`Could not save that file on this device (${err.message || err}). It may be too large for browser storage.`); }
    rerender();
  });
  $('#preview')?.addEventListener('click', async () => {
    if (previewTimer) { stopPreview(); rerender(); return; }
    E.unlock();
    E.setMusicVolume(prefs.musicVol);
    const src = readySource(prefs.track) || await sourceFor(prefs.track);
    E.setMusicSource(src);
    E.playMusic(1.5, true);
    previewTimer = setTimeout(() => { stopPreview(); rerender(); }, 20000);
    rerender();
  });
  $('#mvol').addEventListener('input', (e) => { prefs.musicVol = +e.target.value; E.setMusicVolume(prefs.musicVol); savePrefs(); });
  $('#cvol').addEventListener('input', (e) => { prefs.cueVol = +e.target.value; E.setCueVolume(prefs.cueVol); savePrefs(); });
  $('#cvol').addEventListener('change', () => testCue());
  $('#testCue').addEventListener('click', () => testCue());
  $$('[data-cue]').forEach((b) => b.addEventListener('click', () => { prefs.cueStyle = b.dataset.cue; savePrefs(); testCue(); rerender(); }));
  $('#pulse').addEventListener('change', (e) => { prefs.pulse = e.target.checked; savePrefs(); rerender(); });
  $('#pvol')?.addEventListener('input', (e) => { prefs.pulseVol = +e.target.value; E.setPulseVolume(prefs.pulseVol); savePrefs(); });
  $('#pvol')?.addEventListener('change', () => testPulse());
  $('#testPulse')?.addEventListener('click', () => testPulse());
  for (const k of ['accent', 'closing', 'showOrb', 'showCounts']) $(`#${k}`).addEventListener('change', (e) => { prefs[k] = e.target.checked; savePrefs(); });

  // length
  $$('[data-min]').forEach((b) => b.addEventListener('click', () => { prefs.minutes = +b.dataset.min; savePrefs(); rerender(); }));
  $('#cmin').addEventListener('change', (e) => { const v = parseFloat(e.target.value); if (v > 0) { prefs.minutes = Math.min(180, Math.max(0.5, Math.round(v * 2) / 2)); savePrefs(); } rerender(); });
  $$('[data-mode]').forEach((b) => b.addEventListener('click', () => { prefs.mode = b.dataset.mode; savePrefs(); rerender(); }));

  // saved patterns
  $$('[data-fav]').forEach((b) => b.addEventListener('click', () => {
    const s = saved[+b.dataset.fav]; if (!s) return;
    prefs = { ...prefs, ...JSON.parse(JSON.stringify(s.prefs)) };
    savePrefs(); rerender(); toast(`${s.name}`);
  }));
  $$('[data-unfav]').forEach((b) => b.addEventListener('click', async () => {
    const s = saved[+b.dataset.unfav]; if (!s || !confirm(`Remove “${s.name}”?`)) return;
    saved.splice(+b.dataset.unfav, 1); await store.kvSet('breath:saved', saved); rerender();
  }));
  $('#saveFav').addEventListener('click', async () => {
    const name = prompt('Name this setup', suggestName());
    if (!name || !name.trim()) return;
    const snap = { technique: prefs.technique, rhythms: { [prefs.technique]: clonePhases(phasesFor(prefs.technique)) }, track: prefs.track, musicVol: prefs.musicVol, cueStyle: prefs.cueStyle, cueVol: prefs.cueVol, pulse: prefs.pulse, pulseVol: prefs.pulseVol, accent: prefs.accent, closing: prefs.closing, minutes: prefs.minutes, mode: prefs.mode, showOrb: prefs.showOrb, showCounts: prefs.showCounts };
    const i = saved.findIndex((s) => s.name === name.trim());
    if (i >= 0) saved[i].prefs = snap; else saved.push({ name: name.trim().slice(0, 50), prefs: snap });
    if (saved.length > SAVED_MAX) saved = saved.slice(-SAVED_MAX);
    await store.kvSet('breath:saved', saved);
    rerender();
  });

  $('#begin').addEventListener('click', () => begin(root, topbar));
}

function suggestName() {
  const ps = E.preparePhases(phasesFor(prefs.technique), lib.types);
  return `${fmtS(+prefs.minutes)} min · ${tech(prefs.technique).name.toLowerCase()} · ${ps.map((p) => fmtS(p.dur)).join(':')}`;
}

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg; el.setAttribute('role', 'status');
  document.body.appendChild(el); setTimeout(() => el.remove(), 2000);
}

function testCue() {
  const ctx = E.unlock();
  E.setCueVolume(prefs.cueVol);
  const t = ctx.currentTime + 0.05;
  E.cue(prefs.cueStyle, t, false);
}

function testPulse() {
  const ctx = E.unlock();
  E.setCueVolume(prefs.cueVol); E.setPulseVolume(prefs.pulseVol);
  const t = ctx.currentTime + 0.05;
  E.cue(prefs.cueStyle, t, false);
  [1, 2, 3].forEach((k) => E.pulse(t + k));
  E.cue(prefs.cueStyle, t + 4, false);
}

function stopPreview() {
  if (!previewTimer) return;
  clearTimeout(previewTimer); previewTimer = null;
  if (!session) E.stopMusic(1);
}

function readySource(track) {
  if (track === 'none') return { kind: 'none' };
  if (track === 'hum') return { kind: 'hum' };
  if (track.startsWith('l:')) return localUrls[track.slice(2)] ? { kind: 'url', url: localUrls[track.slice(2)] } : null;
  const t = lib.tracks.find((x) => `b:${x.id}` === track);
  return t && bundledUrls[`audio/${t.file}`] ? { kind: 'url', url: bundledUrls[`audio/${t.file}`] } : null;
}

async function sourceFor(track) {
  if (track === 'none') return { kind: 'none' };
  if (track === 'hum') return { kind: 'hum' };
  if (track.startsWith('l:')) {
    const id = track.slice(2);
    if (!localUrls[id]) { const r = await store.audioGet(id); if (!r) return { kind: 'hum' }; localUrls[id] = URL.createObjectURL(r.blob); }
    return { kind: 'url', url: localUrls[id] };
  }
  const t = lib.tracks.find((x) => `b:${x.id}` === track);
  if (!t) return { kind: 'hum' };
  const file = `audio/${t.file}`;
  if (!bundledUrls[file]) {
    // fetched whole (not streamed) so the service worker can keep it for offline use
    const r = await fetch(file); if (!r.ok) throw new Error(`Could not load ${t.name}`);
    bundledUrls[file] = URL.createObjectURL(await r.blob());
  }
  return { kind: 'url', url: bundledUrls[file] };
}

// ---------- the session ----------
async function begin(root, topbar) {
  const plan = currentPlan();
  if (!plan) return;
  stopPreview();
  if (session) { session.stop(false); session = null; }
  // Everything that iOS needs a tap for happens before the first await.
  E.unlock();
  E.setCueVolume(prefs.cueVol);
  E.setPulseVolume(prefs.pulseVol);
  E.setMusicVolume(prefs.musicVol);
  openOverlay(plan, root, topbar);
  // The track is normally ready already (prepared when the page drew), so music
  // starts inside this same tap, which iOS requires.
  let src = readySource(prefs.track);
  if (!src) {
    try { src = await sourceFor(prefs.track); } catch (e) { console.warn(e); src = { kind: 'none' }; toast('That track could not load; breathing without music.'); }
    if (!overlay) return; // closed while loading
  }
  E.setMusicSource(src);
  E.playMusic(2, true);
  session = new E.Session(plan, {
    cueStyle: prefs.cueStyle, accent: prefs.accent, closing: prefs.closing, pulse: prefs.pulse,
    onFrame: paint, onEnd: () => finish(), onAutoPause: () => setPausedUI(true),
  });
  session.start();
  keepAwake(true);
  store.kvSet('breath', prefs);
}

const STARS = (() => {
  // a few faint, fixed stars: deterministic so they never jump around
  let s = 7, out = '';
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 38; i++) out += `<circle cx="${(r() * 100).toFixed(1)}" cy="${(r() * 100).toFixed(1)}" r="${(0.08 + r() * 0.22).toFixed(2)}" opacity="${(0.25 + r() * 0.5).toFixed(2)}"/>`;
  return `<svg class="bs-stars" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${out}</svg>`;
})();

let els = {};
let reduced = false;
function openOverlay(plan, root, topbar) {
  closeOverlay();
  reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  overlay = document.createElement('div');
  overlay.className = `breath-session ${prefs.showOrb ? '' : 'no-orb'} ${prefs.showCounts ? '' : 'no-counts'}`;
  overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-label', 'Breathing session');
  overlay.innerHTML = `${STARS}
    <div class="bs-top"><span class="bs-left">${clock(plan.total)}</span><span class="bs-name">${esc(tech(prefs.technique).name)}</span></div>
    <div class="bs-stage">
      <div class="bs-ring"><div class="bs-orb"></div></div>
      <div class="bs-phase" aria-live="off"></div>
      <div class="bs-count"></div>
    </div>
    <div class="bs-controls">
      <button class="btn quiet" id="bsRestart" hidden>Restart</button>
      <button class="btn" id="bsPause">Pause</button>
      <button class="btn quiet" id="bsEnd">End</button>
    </div>
    <div class="bs-closing" hidden><p class="bs-msg"></p><div class="btn-row" style="justify-content:center"><button class="btn" id="bsAgain">Begin again</button><button class="btn quiet" id="bsClose">Close</button></div></div>`;
  document.body.appendChild(overlay);
  document.body.classList.add('breathing');
  els = { left: overlay.querySelector('.bs-left'), orb: overlay.querySelector('.bs-orb'), phase: overlay.querySelector('.bs-phase'), count: overlay.querySelector('.bs-count'), pause: overlay.querySelector('#bsPause'), restart: overlay.querySelector('#bsRestart') };
  els.lastPhase = -1;
  overlay.addEventListener('click', (e) => { if (!e.target.closest('button') && !overlay.classList.contains('closing')) overlay.classList.toggle('minimal'); });
  els.pause.addEventListener('click', () => {
    if (!session) return;
    if (session.paused) { session.resume(); keepAwake(true); setPausedUI(false); } else { session.pause(); setPausedUI(true); }
  });
  els.restart.addEventListener('click', () => begin(root, topbar));
  overlay.querySelector('#bsEnd').addEventListener('click', () => { if (session) session.stop(true); session = null; finish(true); });
  overlay.querySelector('#bsAgain').addEventListener('click', () => begin(root, topbar));
  overlay.querySelector('#bsClose').addEventListener('click', async () => { leave(); render(root, topbar, await store.audioList().catch(() => [])); });
}

function setPausedUI(p) {
  if (!overlay) return;
  els.pause.textContent = p ? 'Resume' : 'Pause';
  els.restart.hidden = !p;
  overlay.classList.toggle('paused', p);
  if (p) els.phase.textContent = 'Paused';
}

function paint(st) {
  if (!overlay || st.done) return;
  if (session && session.paused) return;
  const lv = st.level;
  if (reduced) { els.orb.style.transform = 'scale(0.78)'; els.orb.style.opacity = (0.35 + 0.65 * lv).toFixed(3); }
  else els.orb.style.transform = `scale(${(0.4 + 0.6 * lv).toFixed(4)})`;
  if (st.index !== els.lastPhase) { els.phase.textContent = st.phase.label; els.lastPhase = st.index; }
  els.count.textContent = `${Math.ceil(st.phaseLeft - 1e-6)}`;
  els.left.textContent = clock(st.sessionLeft);
}

function finish(early = false) {
  keepAwake(false);
  if (!overlay) return;
  overlay.classList.add('closing'); overlay.classList.remove('paused', 'minimal');
  overlay.querySelector('.bs-closing').hidden = false;
  overlay.querySelector('.bs-msg').textContent = CLOSINGS[Math.floor(Math.random() * CLOSINGS.length)];
  els.orb.style.transform = reduced ? 'scale(0.78)' : 'scale(0.4)';
  if (early) session = null;
}

function closeOverlay() {
  keepAwake(false);
  if (overlay) overlay.remove();
  overlay = null;
  document.body.classList.remove('breathing');
}

// ---------- keep the screen awake ----------
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { wakeLock = null; }
}
// The wake lock drops whenever the app is hidden; take it again on return.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && session && !session.paused && !session.ended) keepAwake(true);
});
