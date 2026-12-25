// The Breath Center's timer and sound. No dependencies, no network.
//
// Timing: one clock drives everything. The Web Audio clock (AudioContext.currentTime)
// schedules every cue a couple of seconds ahead, sample-accurately, and the orb,
// the phase countdown and the session countdown all read the same clock. Pausing
// suspends the audio context, which freezes that clock, so resuming continues from
// exactly the same point in the breath. setInterval only decides *when to schedule*;
// it never decides when a sound plays, so timer jitter cannot cause drift.

// ---------- the breathing cycle (pure functions) ----------

// Turn a technique's phases into the phases the timer runs: labels and motion
// filled in from the phase types, zero-length phases skipped.
export function preparePhases(phases, types) {
  const out = [];
  for (const p of phases || []) {
    const dur = Math.round(Math.max(0, Math.min(600, +p.dur || 0)) * 10) / 10;
    if (!(dur > 0)) continue;
    const t = types[p.type] || types.custom;
    out.push({ type: p.type, label: (p.label || '').trim() || t.label, dur, motion: p.type === 'custom' ? (p.motion || 'still') : t.motion });
  }
  return out;
}

export const cycleLength = (phases) => phases.reduce((a, p) => a + p.dur, 0);

// A session: how long it runs and where every cue falls.
// mode 'finish' rounds up to whole breaths so it never stops mid-breath.
export function planSession(phases, seconds, mode = 'finish') {
  const cycle = cycleLength(phases);
  if (!(cycle >= 1) || !(seconds > 0)) return null;
  const total = mode === 'exact' ? seconds : Math.max(1, Math.ceil(seconds / cycle - 1e-9)) * cycle;
  const starts = [];
  let acc = 0;
  for (const p of phases) { starts.push(acc); acc += p.dur; }
  // Orb level: inhale phases raise it from 0 to 1, exhale phases lower it back,
  // shared out by duration. Consecutive phases with the same motion (belly, ribs,
  // chest) ease as one continuous movement.
  const tin = phases.filter((p) => p.motion === 'in').reduce((a, p) => a + p.dur, 0);
  const tout = phases.filter((p) => p.motion === 'out').reduce((a, p) => a + p.dur, 0);
  let level = 0;
  const seg = phases.map((p, i) => {
    const from = level;
    if (p.motion === 'in' && tin) level = Math.min(1, level + p.dur / tin);
    if (p.motion === 'out' && tout) level = Math.max(0, level - p.dur / tout);
    return { from, to: level, start: starts[i] };
  });
  // runs of same motion, for easing
  for (let i = 0; i < phases.length; i++) {
    let a = i; while (a > 0 && phases[a - 1].motion === phases[i].motion && phases[i].motion !== 'still') a--;
    let b = i; while (b < phases.length - 1 && phases[b + 1].motion === phases[i].motion && phases[i].motion !== 'still') b++;
    seg[i].runStart = starts[a]; seg[i].runEnd = starts[b] + phases[b].dur;
    seg[i].runFrom = seg[a].from; seg[i].runTo = seg[b].to;
  }
  const cues = [];
  for (let c = 0; c * cycle < total - 1e-6; c++) {
    phases.forEach((p, i) => {
      const t = c * cycle + starts[i];
      if (t < total - 1e-6) cues.push({ t, accent: i === 0, phase: i });
    });
  }
  // Optional one-second pulses, counted from the start of each phase. None lands
  // on (or just before) a phase change: the transition cue takes that moment.
  const pulses = [];
  for (let c = 0; c * cycle < total - 1e-6; c++) {
    phases.forEach((p, i) => {
      for (let k = 1; k < p.dur - 0.25; k++) {
        const t = c * cycle + starts[i] + k;
        if (t < total - 0.25) pulses.push(t);
      }
    });
  }
  return { phases, cycle, total, starts, seg, cues, pulses, requested: seconds, mode };
}

const ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));

// Where the session is at time t (seconds since it began).
export function stateAt(plan, t) {
  const { phases, cycle, total, starts, seg } = plan;
  if (t >= total) return { done: true, level: 0, phase: null, phaseLeft: 0, sessionLeft: 0 };
  const tc = ((Math.max(0, t) % cycle) + cycle) % cycle;
  let i = phases.length - 1;
  while (i > 0 && starts[i] > tc + 1e-9) i--;
  const s = seg[i];
  const p = phases[i];
  let level = s.from;
  if (p.motion !== 'still' && s.runEnd > s.runStart) level = s.runFrom + (s.runTo - s.runFrom) * ease((tc - s.runStart) / (s.runEnd - s.runStart));
  const cycleStart = t - tc;
  const phaseEnd = Math.min(total, cycleStart + starts[i] + p.dur);
  return { done: false, index: i, phase: p, level, phaseLeft: Math.max(0, phaseEnd - t), sessionLeft: Math.max(0, total - t) };
}

// ---------- sound ----------

export const CUE_STYLES = [
  { id: 'click', name: 'Soft click' },
  { id: 'wood', name: 'Wooden tap' },
  { id: 'bell', name: 'Gentle bell' },
  { id: 'bowl', name: 'Singing bowl' },
  { id: 'none', name: 'Silence' },
];

let ctx = null;
let noise = null;
let musicEl = null, musicNode = null, musicGain = null;
let cueGain = null, cueBus = null, pulseGain = null;
let hum = null;

// Must be called from a tap (iOS only allows audio to start from one).
export function unlock() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* older Safari: ring/silent switch may mute cues */ }
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC({ latencyHint: 'interactive' });
    cueGain = ctx.createGain(); cueGain.connect(ctx.destination);
    pulseGain = ctx.createGain(); pulseGain.gain.value = 0.16;
    musicGain = ctx.createGain(); musicGain.gain.value = 0; musicGain.connect(ctx.destination);
    musicEl = new Audio();
    musicEl.loop = true; musicEl.preload = 'auto'; musicEl.setAttribute('playsinline', '');
    musicNode = ctx.createMediaElementSource(musicEl);
    musicNode.connect(musicGain);
    const len = Math.floor(ctx.sampleRate * 0.08);
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  newCueBus();
  return ctx;
}
export const audioContext = () => ctx;

function newCueBus() {
  if (cueBus) try { cueBus.disconnect(); } catch { /* ignore */ }
  cueBus = ctx.createGain(); cueBus.connect(cueGain);
  // pulses share the cue bus (so stopping a session silences both) but have their own level
  try { pulseGain.disconnect(); } catch { /* first time */ }
  pulseGain.connect(cueBus);
}
// Silence every cue already scheduled.
export function cancelCues() { if (ctx) newCueBus(); }

export function setCueVolume(v) { if (cueGain) cueGain.gain.setTargetAtTime(0.9 * v * v, ctx.currentTime, 0.02); }
// Pulse level is relative to the cue volume, so the pulse always stays softer than the cue.
export function setPulseVolume(v) { if (pulseGain) pulseGain.gain.setTargetAtTime(0.32 * v * v, ctx.currentTime, 0.02); }

// The one-second pulse: a short, low, muted tick, quieter and duller than any cue.
export function pulse(t) {
  if (!ctx) return;
  tone(t, 440, 0.5, 0.002, 0.045, 'sine', pulseGain);
  tick(t, 900, 0.9, 0.25, 0.012, pulseGain);
}

function env(g, t, peak, attack, decay) {
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}
function tone(t, freq, peak, attack, decay, type = 'sine', dest = cueBus) {
  const o = ctx.createOscillator(); const g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  env(g, t, peak, attack, decay);
  o.connect(g); g.connect(dest);
  o.start(t); o.stop(t + attack + decay + 0.05);
}
function tick(t, freq, q, peak, decay, dest = cueBus) {
  const s = ctx.createBufferSource(); s.buffer = noise;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); env(g, t, peak, 0.001, decay);
  s.connect(f); f.connect(g); g.connect(dest);
  s.start(t); s.stop(t + decay + 0.02);
}

// One cue at audio-clock time t. accent = the start of a new breath (a lower tone).
export function cue(style, t, accent = false) {
  if (!ctx || style === 'none') return;
  const k = accent ? 0.8 : 1;
  if (style === 'click') {
    tone(t, 1250 * k, 0.32, 0.002, 0.09);
    tick(t, 2600 * k, 1.4, 0.5, 0.025);
  } else if (style === 'wood') {
    tone(t, 820 * k, 0.45, 0.001, 0.13, 'triangle');
    tone(t, 1460 * k, 0.16, 0.001, 0.06);
    tick(t, 1800 * k, 2, 0.4, 0.018);
  } else if (style === 'bell') {
    const f = 880 * (accent ? 0.75 : 1);
    [[1, 0.26, 1.8], [2, 0.06, 1.1], [2.76, 0.09, 0.9], [5.4, 0.03, 0.35]].forEach(([r, a, d]) => tone(t, f * r, a, 0.004, d));
  } else if (style === 'bowl') {
    const f = 220 * (accent ? 0.75 : 1);
    [[1, 0.3, 4.5], [1.006, 0.2, 4.2], [2.71, 0.12, 3], [5.15, 0.05, 1.6], [8.5, 0.02, 0.8]].forEach(([r, a, d]) => tone(t, f * r, a, 0.03, d));
  }
}

export function closingChime(t) {
  if (!ctx) return;
  [[147, 0.3, 6], [147.8, 0.2, 5.5], [398, 0.1, 4], [587, 0.07, 3], [880, 0.03, 2]].forEach(([f, a, d]) => tone(t, f, a, 0.05, d));
}

// ---------- background music ----------
// source: { kind: 'none' } | { kind: 'hum' } | { kind: 'url', url }
let musicSource = { kind: 'none' };
let musicVol = 0.5;

export function setMusicSource(src) {
  if (musicSource.kind === src.kind && musicSource.url === src.url) return;
  stopMusic(0);
  musicSource = src;
  if (musicEl && src.kind === 'url') musicEl.src = src.url;
}
export function setMusicVolume(v) {
  musicVol = v;
  if (ctx && musicPlaying) musicGain.gain.setTargetAtTime(gainFor(v), ctx.currentTime, 0.05);
}
const gainFor = (v) => v * v * (musicSource.kind === 'hum' ? 0.5 : 1);
let musicPlaying = false;

// Starts (or continues) the music, fading in. Call from a tap the first time.
export function playMusic(fadeIn = 2, fromStart = false) {
  if (!ctx || musicSource.kind === 'none') return;
  musicPlaying = true;
  const now = ctx.currentTime;
  musicGain.gain.cancelScheduledValues(now);
  musicGain.gain.setValueAtTime(musicGain.gain.value, now);
  musicGain.gain.linearRampToValueAtTime(gainFor(musicVol), now + fadeIn);
  if (musicSource.kind === 'url') {
    if (musicEl.src !== musicSource.url) musicEl.src = musicSource.url;
    if (fromStart) try { musicEl.currentTime = 0; } catch { /* not loaded yet */ }
    const p = musicEl.play(); if (p) p.catch((e) => console.warn('music', e));
  } else if (musicSource.kind === 'hum' && !hum) {
    hum = startHum();
  }
}
export function pauseMusicElement() { if (musicEl && !musicEl.paused) musicEl.pause(); }
export function resumeMusicElement() { if (musicEl && musicSource.kind === 'url' && musicPlaying) musicEl.play().catch(() => {}); }

// Fade out and stop. at = audio-clock time to begin the fade (default now).
export function stopMusic(fade = 1.5, at = null) {
  if (!ctx) { musicPlaying = false; return; }
  const t = Math.max(ctx.currentTime, at ?? ctx.currentTime);
  musicGain.gain.cancelScheduledValues(t);
  musicGain.gain.setValueAtTime(musicGain.gain.value, t);
  if (fade > 0) musicGain.gain.linearRampToValueAtTime(0, t + fade);
  else musicGain.gain.setValueAtTime(0, t);
  musicPlaying = false;
  const h = hum; hum = null;
  const done = () => { if (!musicPlaying) pauseMusicElement(); if (h) h.stop(); };
  const ms = (t - ctx.currentTime + fade) * 1000 + 80;
  if (ms <= 100) done(); else setTimeout(done, ms);
}

// "Celestial hum": a soft generated drone, so there is music before any tracks are added.
// Generated live, so it loops with no seam at all.
function startHum() {
  const out = ctx.createGain(); out.gain.value = 1;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.3;
  out.connect(lp); lp.connect(musicGain);
  const nodes = [];
  [[110, 0.18, 0.031], [164.81, 0.12, 0.023], [220.4, 0.1, 0.041], [329.63, 0.045, 0.017], [440.7, 0.025, 0.053]].forEach(([f, a, rate], i) => {
    const o = ctx.createOscillator(); o.frequency.value = f; o.detune.value = (i % 2 ? 4 : -3);
    const g = ctx.createGain(); g.gain.value = a;
    const lfo = ctx.createOscillator(); lfo.frequency.value = rate;
    const depth = ctx.createGain(); depth.gain.value = a * 0.6;
    lfo.connect(depth); depth.connect(g.gain);
    o.connect(g); g.connect(out);
    o.start(); lfo.start();
    nodes.push(o, lfo);
  });
  return { stop() { nodes.forEach((n) => { try { n.stop(); } catch { /* ignore */ } }); try { lp.disconnect(); } catch { /* ignore */ } } };
}

// ---------- a session ----------
// Calls onFrame(state) every animation frame and onEnd() once at the end.
export class Session {
  constructor(plan, opts) {
    this.plan = plan;
    this.o = opts; // { cueStyle, accent, closing, pulse, onFrame, onEnd, onAutoPause }
    this.next = 0; this.nextPulse = 0; this.endScheduled = false; this.ended = false; this.paused = false;
  }
  start() {
    unlock();
    this.t0 = ctx.currentTime + 0.35;
    this.timer = setInterval(() => this.schedule(), 100);
    this.schedule();
    this.onState = () => { if (!this.paused && !this.ended && ctx.state !== 'running' && this.started) this.pause(true); };
    ctx.addEventListener('statechange', this.onState);
    this.started = true;
    const loop = () => { if (this.stopped) return; this.frame(); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }
  // Time since the session began, as heard: uses the output timestamp so the orb
  // follows what you hear, smoothed between audio clock updates.
  now() {
    let t = ctx.currentTime;
    if (ctx.state === 'running' && ctx.getOutputTimestamp) {
      const ts = ctx.getOutputTimestamp();
      if (ts.contextTime > 0 && ts.performanceTime > 0) t = ts.contextTime + Math.min(0.1, Math.max(0, (performance.now() - ts.performanceTime) / 1000));
    }
    return t - this.t0;
  }
  schedule() {
    if (this.paused || this.stopped) return;
    const horizon = ctx.currentTime + 2.5 - this.t0;
    const cues = this.plan.cues;
    while (this.next < cues.length && cues[this.next].t < horizon) {
      const c = cues[this.next++];
      cue(this.o.cueStyle, this.t0 + c.t, this.o.accent && c.accent);
    }
    if (this.o.pulse) {
      const ps = this.plan.pulses;
      while (this.nextPulse < ps.length && ps[this.nextPulse] < horizon) pulse(this.t0 + ps[this.nextPulse++]);
    }
    if (!this.endScheduled && this.plan.total < horizon) {
      this.endScheduled = true;
      const te = this.t0 + this.plan.total;
      if (this.o.closing) closingChime(te);
      stopMusic(5, te);
    }
  }
  frame() {
    const t = this.now();
    const st = stateAt(this.plan, t);
    if (this.o.onFrame) this.o.onFrame(st, t);
    if (st.done && !this.ended) {
      this.ended = true;
      if (this.o.onEnd) this.o.onEnd(true);
      // let the closing chime ring out, then tidy up
      setTimeout(() => this.stop(false), 7000);
    }
  }
  pause(auto = false) {
    if (this.paused || this.ended) return;
    this.paused = true;
    pauseMusicElement();
    ctx.suspend().catch(() => {});
    if (auto && this.o.onAutoPause) this.o.onAutoPause();
  }
  resume() {
    if (!this.paused) return;
    this.paused = false;
    if (navigator.audioSession) try { navigator.audioSession.type = 'playback'; } catch { /* ignore */ }
    ctx.resume().catch(() => {});
    resumeMusicElement();
  }
  // End now. fade: fade the music out (ending early) instead of cutting it.
  stop(fade = true) {
    if (this.stopped) return;
    this.stopped = true;
    clearInterval(this.timer); cancelAnimationFrame(this.raf);
    if (ctx) {
      ctx.removeEventListener('statechange', this.onState);
      if (!this.ended) cancelCues();
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
      if (!this.ended || musicPlaying) stopMusic(fade ? 1.5 : 0);
    }
  }
}
