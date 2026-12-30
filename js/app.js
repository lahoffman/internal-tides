// Internal Tides: the app shell. Plain ES modules, no build step.
import {
  DEFAULT_TZ, todayKey, addDays, parseKey, makeKey, longDate, mondayOf, WEEK_LETTERS,
  MONTHS, daysInMonth, weekday, dayOfYear, timeIn, diffDays, shortDate, tzAbbrev,
} from './dates.js';
import { dayInfo, yearEvents, festivalsFor, phaseForDay, SIGNS, fmtDeg, longitude, signOf } from './astro.js';
import { Almanac, scaffoldYear } from './content.js';
import { computeChart, hasBirthData, transitsForDay, transitWindow, upcomingPersonal, nextSolarReturn, POINT_MEANINGS, ASPECTS } from './natal.js';
import * as store from './store.js';
import * as T from './tracker.js';
import { placementReading, aspectReading, chartText } from './interpret.js';
import * as Breath from './breath.js';
import * as Mood from './mood.js';
import * as Tr from './trends.js';
import * as Goals from './goals.js';
import { anatomy, lookUp, LONGER_SHOWN } from './anatomy.js';
import { moonSVG, moonIcon, constellationSVG, sprigSVG, dividerSVG, natalWheelSVG, signGlyph, natureIcon } from './art.js';

const DEFAULT_SETTINGS = {
  tz: (Intl.DateTimeFormat().resolvedOptions().timeZone) || DEFAULT_TZ,
  birthDate: '', birthTime: '', birthTz: DEFAULT_TZ, birthLat: '', birthLon: '',
  interests: [], shadow: 'standard', appearance: 'dark',
  goal: T.DEFAULT_GOAL, trackerStyle: 'shorthand', writing: true,
};

const S = { settings: { ...DEFAULT_SETTINGS }, almanac: null, chart: null, renderedToday: null, almanacTab: '#/almanac', feelings: null };
const $view = () => document.getElementById('view');

// ---------- utilities ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tz = () => S.settings.tz || DEFAULT_TZ;
const today = () => todayKey(tz());
function debounce(fn, ms = 450) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg; el.setAttribute('role', 'status');
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}
function splitTitle(t) {
  const words = String(t).split(' ');
  if (words.length < 3) return esc(t);
  const cut = Math.ceil(words.length / 2);
  return `${esc(words.slice(0, cut).join(' '))} <em>${esc(words.slice(cut).join(' '))}</em>`;
}
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
function download(name, text, type = 'application/json') {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function readFileText(file) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsText(file); }); }
const ICONS = {
  today: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7.5"/><path d="M12 4.5a7.5 7.5 0 0 0 0 15 5 7.5 0 0 1 0-15z" fill="currentColor" stroke="none" opacity=".35"/></svg>',
  almanac: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="1"/><path d="M4 9.5h16M8.5 3v4M15.5 3v4"/><circle cx="12" cy="14.5" r="2.2"/></svg>',
  breath: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.4"/><circle cx="12" cy="12" r="6.6" opacity=".6"/><circle cx="12" cy="12" r="9.6" opacity=".3"/></svg>',
  journal: '<svg viewBox="0 0 24 24"><path d="M6 4h11a1 1 0 0 1 1 1v15H7a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1z"/><path d="M5 18a2 2 0 0 1 2-2h11"/><path d="M9 8h6"/></svg>',
  sky: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4.5"/><path d="M12 4v16M4 12h16" opacity=".6"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/></svg>',
};

// ---------- settings & chart ----------
async function loadSettings() {
  const saved = await store.kvGet('settings', null);
  S.settings = { ...DEFAULT_SETTINGS, ...(saved || {}) };
  applyAppearance();
  refreshChart();
}
async function saveSettings(patch) {
  S.settings = { ...S.settings, ...patch };
  await store.kvSet('settings', S.settings);
  applyAppearance();
  refreshChart();
}
function refreshChart() {
  try { S.chart = hasBirthData(S.settings) ? computeChart(S.settings) : null; } catch (e) { console.warn(e); S.chart = null; }
}
function applyAppearance() {
  const a = S.settings.appearance;
  const light = a === 'parchment' || (a === 'auto' && window.matchMedia('(prefers-color-scheme: light)').matches);
  document.body.classList.toggle('parchment', light);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', light ? '#efe7d8' : '#121413');
  try { document.body.dataset.season = dayInfo(today(), tz()).season.season; } catch { /* ignore */ }
}

// ---------- shell ----------
function shell(active) {
  const tab = (id, label, href) => `<a href="${href}" class="${active === id ? 'on' : ''}" ${active === id ? 'aria-current="page"' : ''}>${ICONS[id]}<span>${label}</span></a>`;
  document.getElementById('tabs').innerHTML = `<div class="inner">
    ${tab('today', 'Today', '#/today')}${tab('almanac', 'Almanac', S.almanacTab)}${tab('breath', 'Breath', '#/breath')}${tab('journal', 'Journal', '#/journal')}${tab('sky', 'Sky', '#/sky')}</div>`;
}
// Month and Week share the Almanac tab; the tab remembers which one you used last.
function almanacSwitch(which) {
  S.almanacTab = which === 'week' ? '#/week' : '#/almanac';
  const a = (id, label, href) => `<a href="${href}" class="${which === id ? 'on' : ''}" ${which === id ? 'aria-current="page"' : ''}>${label}</a>`;
  return `<nav class="seg almanac-switch" aria-label="Almanac view">${a('month', 'Month', '#/almanac')}${a('week', 'Week', '#/week')}</nav>`;
}
function topbar(extra = '') {
  return `<header class="topbar"><a class="brand" href="#/today">Internal Tides</a><div class="right">${extra}<a class="icon-btn" href="#/settings" aria-label="Settings">${ICONS.gear}</a></div></header>`;
}

// ---------- the day page ----------
async function dayView(key) {
  const z = tz();
  const isToday = key === today();
  const transits = S.chart ? transitsForDay(S.chart, key, z) : [];
  const page = S.almanac.page(key, { tz: z, settings: S.settings, chart: S.chart, transits });
  // Keep the day's quote once it has been shown, even if the library changes later.
  if (page.quote && page.quote.id && key <= today()) {
    const pinned = await store.kvGet(`quote:${key}`, null);
    const q = pinned && [...S.almanac.lib.quotes, ...(S.almanac.pinOnly || [])].find((x) => x.id === pinned);
    if (q) page.quote = q; else store.kvSet(`quote:${key}`, page.quote.id);
  }
  const d = page.sky;
  const I = await loadInterp();
  const rec = await store.getDay(key);
  const photo = await store.getPhoto(key);
  const lunarIntention = d.lunation ? await store.kvGet(`lunar:${d.lunation}`, '') : '';
  const annualKey = page.annual ? `annual:${page.annual.year}:${page.annual.type}` : null;
  const annualAns = annualKey ? await store.kvGet(annualKey, {}) : {};
  const bdayAns = page.birthday ? await store.kvGet(`annual:${parseKey(key).y}:birthday`, {}) : {};
  const cycleDay = await cycleDayFor(key);
  const goalsToday = await Goals.todayHTML(key).catch((e) => { console.warn('goals', e); return ''; });

  const nm = d.nextMajor;
  const nextTxt = nm ? (() => {
    const days = diffDays(key, nm.key);
    const what = `${nm.type === 'full' ? 'Full' : 'New'} Moon in ${nm.sign}`;
    if (days === 0) return `${what} today at ${timeIn(nm.date, z)}`;
    return `${what} in ${days} day${days === 1 ? '' : 's'} · ${shortDate(nm.key)}, ${timeIn(nm.date, z)}`;
  })() : '';
  const moonSignName = page.moonSign;
  // Both positions are taken at local noon, so the note speaks of today rather than tonight.
  const constNote = d.moon.constellation && d.moon.constellation !== moonSignName
    ? `In the tropical zodiac the Moon is in ${moonSignName}; against the actual stars today it sits in front of ${d.moon.constellation}.`
    : `The Moon is in ${moonSignName}, and today it also sits in front of the stars of ${moonSignName}.`;
  const moonChangeTxt = moonChangeText(d, moonSignName, z);
  const showYearTurn = parseKey(key).m === 12 && parseKey(key).d >= 15;

  const html = `
  ${topbar()}
  <div class="datenav">
    <a class="arrow" href="#/day/${addDays(key, -1)}" aria-label="Previous day" style="display:grid;place-items:center;text-decoration:none">‹</a>
    <div class="date">
      <div class="dow">${isToday ? 'Today' : longDate(key).split(',')[0]}</div>
      <div class="d">${esc(longDate(key).split(', ').slice(1).join(', '))}</div>
      ${isToday ? '' : '<button class="back-today" data-go="#/today">Return to today</button>'}
    </div>
    <a class="arrow" href="#/day/${addDays(key, 1)}" aria-label="Next day" style="display:grid;place-items:center;text-decoration:none">›</a>
  </div>

  <section class="sky fade-in">
    <div class="moon-wrap">${moonSVG(d.moon.angle, 132)}</div>
    <div>
      <div class="eyebrow">${esc(page.eyebrow)}</div>
      <dl style="margin-top:8px">
        <dt>Phase</dt><dd>${esc(d.phase.name)} · ${Math.round(d.moon.illum * 100)}% lit, ${d.moon.waxing ? 'waxing' : 'waning'}</dd>
        <dt>Moon</dt><dd><span class="glyph">${signGlyph(moonSignName)}</span> ${esc(moonSignName)}${d.principal ? '' : ` · ${fmtDeg(d.moon.lon, false)}`}${moonChangeTxt ? `<span class="moon-change">${esc(moonChangeTxt)}</span>` : ''}</dd>
        <dt>Sun</dt><dd><span class="glyph">${d.sunSign.glyph}</span> ${esc(d.sunSign.name)} season</dd>
        <dt>Season</dt><dd>${esc(cap(d.season.label))}</dd>
      </dl>
      ${nextTxt ? `<div class="next-event">${esc(nextTxt)}</div>` : ''}
    </div>
  </section>
  ${constellationSVG(moonSignName)}
  <div class="constellation-note">${esc(constNote)}</div>
  ${page.notes.length ? `<div class="notes">${page.notes.map((n) => `<div class="note"><b>${esc(n.title)}</b>${esc(n.text)}</div>`).join('')}</div>` : ''}

  ${renderLog(key, rec, photo, cycleDay, goalsToday)}

  ${showYearTurn && isToday ? `<a class="banner" href="#/year/${parseKey(key).y}"><span class="label">The year is turning</span><b>Close ${parseKey(key).y} and open ${parseKey(key).y + 1} →</b></a>` : ''}

  ${dividerSVG()}

  <article>
    <h1 class="title">${splitTitle(page.title)}</h1>
    ${page.subtitle ? `<p class="subtitle">${esc(page.subtitle)}</p>` : ''}
    <p class="paragraph">${esc(page.paragraph)}</p>
    ${renderAnatomy(anatomy(page, { tz: z, chart: S.chart }), page, I, z)}

    ${page.rituals.map(renderRitual).join('')}
    ${page.annual ? renderAnnual(page.annual, annualKey, annualAns) : ''}
    ${page.birthday ? renderAnnual({ ...page.birthday, type: 'birthday', year: parseKey(key).y }, `annual:${parseKey(key).y}:birthday`, bdayAns, page.birthday.age ? `Happy birthday · ${page.birthday.age}` : 'Happy birthday') : ''}
    ${page.solarReturn ? `<div class="ritual"><p class="r-head">Solar return</p><div class="r-when">${page.solarReturn.time ? 'Exact at ' + esc(page.solarReturn.time) : ''}</div><div class="r-title">${esc(page.solarReturn.title)}</div><p>${esc(page.solarReturn.intro)}</p>${page.solarReturn.questions.map((q) => `<p class="serif-i">${esc(q)}</p>`).join('')}</div>` : ''}

    <section class="section quote">
      <p class="label">Today's quotation</p>
      <blockquote>${esc(page.quote.text).split(' / ').join('<br>')}</blockquote>
      <cite>${page.quote.kind === 'reflection' || page.quote.status === 'original' ? 'A reflection written for Internal Tides' : `${esc(page.quote.by)}${page.quote.source ? ` · ${page.quote.url && /^https:\/\//.test(page.quote.url) ? `<a href="${esc(page.quote.url)}" target="_blank" rel="noopener noreferrer">${esc(page.quote.source)}</a>` : esc(page.quote.source)}` : ''}`}</cite>
      ${page.quote.ref && page.quote.kind === 'quotation' ? `<p class="tiny quote-ref">${esc(page.quote.ref.replace(/\s*Slash(es)? marks? (a )?line breaks?\.?/i, ''))}</p>` : ''}
    </section>

    <section class="section">
      <p class="label">Journal</p>
      ${renderPrompt(page.prompt)}
    ${S.settings.writing ? `      <details class="more write-here" ${rec.journal ? 'open' : ''}>
        <summary>Write here instead of on paper</summary>
        <div style="padding-top:10px">
          <textarea id="journal" class="lined" placeholder="Optional. Stays on this device only.">${esc(rec.journal || '')}</textarea>
          <p class="tiny" style="margin-top:6px">Saved only in this browser on this device. Never uploaded. Back it up from Journal → Export.</p>
        </div>
      </details>
` : ''}
    </section>

    <section class="section">
      <div class="practice-head"><p class="label">Practice · ${esc(page.practice.title)}</p><span class="tiny">${page.practice.min} min</span></div>
      <ol class="steps">${page.practice.steps.map((s) => `<li><span>${esc(s)}</span></li>`).join('')}</ol>
      ${page.practice.breath ? `<div class="btn-row"><a class="btn quiet" href="#/breath/${encodeURIComponent(page.practice.breath)}/${page.practice.min}">Open in Breath Center</a></div>` : ''}
    </section>

    ${page.affirmation ? `<section class="section"><p class="affirmation">${esc(page.affirmation)}</p></section>` : ''}

    <section class="section">
      <p class="label label-icon">${natureIcon(key)}<span>The natural world</span></p>
      <p class="nature">${esc(page.nature)}</p>
      <p class="nature">${esc(page.seasonLine)}</p>
    </section>

    ${page.personal.length ? `<section class="section">
      <p class="label">Your sky · optional</p>
      ${page.personal.map((t) => `<div class="note" style="margin-bottom:10px"><b>${esc(t.title)}</b>${esc(t.text)}<div class="serif-i" style="font-size:19px;margin-top:6px">${esc(t.prompt)}</div></div>`).join('')}
      <p class="tiny">Calculated from your birth data on this device. A symbolic reflection, never a prediction.</p>
    </section>` : ''}

    <section class="section">
      <p class="label">This lunar cycle${d.lunarDay !== null ? ` · day ${d.lunarDay + 1}` : ''}</p>
      <p class="muted">${esc(page.thread)}</p>
      <label class="tiny" for="lunar-int">Intention for the cycle that began ${d.lunation ? esc(shortDate(d.lunation)) : ''} (optional)</label>
      <input type="text" id="lunar-int" value="${esc(lunarIntention)}" placeholder="A direction, not a goal">
    </section>

  </article>

  <div class="footer"><span>${page.source === 'curated' ? 'Curated for this day' : 'From the recurring almanac'}</span><span class="o">— ○ —</span><span>${dayOfYear(key) + 1}</span></div>
  `;
  $view().innerHTML = html;
  wireDay(key, page, annualKey);
}

// ---------- Anatomy of Today ----------
async function loadInterp() {
  if (S.interp) return S.interp;
  try { S.interp = await (await fetch('content/library/interpretations.json')).json(); } catch { return null; }
  return S.interp;
}

/** "until 1:12 pm, then Leo" when the Moon changes sign during the day. */
function moonChangeText(d, shownSign, z) {
  const c = d.moonChange;
  if (!c) return '';
  return c.to === shownSign ? `since ${timeIn(c.date, z)}, after ${c.from}` : `until ${timeIn(c.date, z)}, then ${c.to}`;
}

const ordinalN = (n) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

function anatomyFact(it, page, z) {
  const d = page.sky;
  switch (it.id) {
    case 'phase': return `${it.phaseName} · ${Math.round(it.illum * 100)}% lit, ${it.waxing ? 'waxing' : 'waning'}${it.exact ? ` · exact at ${timeIn(it.exact, z)}${it.overnight ? ', in the night before this morning' : ''}` : ''}`;
    case 'moon-sign': {
      const at = d.principal ? `at the ${d.phase.name.toLowerCase()}` : 'at noon';
      return `${it.sign} ${at}${it.change ? ` · ${moonChangeText(d, it.sign, z)}` : ''}`;
    }
    case 'moon-house': {
      const c = it.change;
      const tail = c ? (c.to === it.house ? ` · since ${timeIn(c.date, z)}, after the ${ordinalN(c.from)}` : ` · until ${timeIn(c.date, z)}, then the ${ordinalN(c.to)}`) : '';
      return `${ordinalN(it.house)} house (whole-sign)${tail}`;
    }
    case 'season': return `${cap(it.seasonLabel)}${it.blend.length ? ` · near the edge of ${it.blend.join(' and ')}, so the season sentence can come from either` : ''}`;
    case 'sun-sign': return `${it.sign}`;
    case 'lunar-cycle': return `Day ${it.day} of the cycle that began ${shortDate(it.began)} with the new moon in ${it.newMoonSign}`;
    case 'next-turning': {
      const when = (x) => (x.days === 0 ? `today, ${timeIn(x.date, z)}` : `${shortDate(x.key)} (${x.days} day${x.days === 1 ? '' : 's'})`);
      return [
        it.season && [it.season.days, `${it.season.name}: ${when(it.season)}`],
        it.eclipse && [it.eclipse.days, `${cap(it.eclipse.kind)} ${it.eclipse.type} eclipse in ${it.eclipse.sign}: ${when(it.eclipse)}`],
      ].filter(Boolean).sort((a, b) => a[0] - b[0]).map((x) => x[1]).join(' · ');
    }
    default: return '';
  }
}

function windowText(w) {
  if (!w) return '';
  const span = `${shortDate(w.start)} to ${shortDate(w.end)}`;
  return `Within 1° ${span} · ${w.exact ? 'exact' : 'closest'} ${shortDate(w.closest)}${w.exact ? '' : ` (${w.closestOrb.toFixed(1)}°)`}`;
}

function renderAnatomy(A, page, I, z) {
  const L = S.almanac.lib;
  const means = (it) => it.meanings.map((r) => lookUp(r, I, L)).filter(Boolean)
    .map((m) => `<span class="m"><b>${esc(m.name)}</b> ${esc(m.words)}</span>`).join('');
  const badge = (it) => it.usedInReading
    ? `<span class="an-tag in">in today's reading</span>`
    : '<span class="an-tag">also in the sky</span>';
  const row = (it, fact) => `<li class="an-item">
      <div class="an-head"><span class="an-label">${esc(it.label)}</span>${badge(it)}</div>
      <div class="an-fact">${esc(fact)}</div>
      ${it.usedFor.length ? `<div class="tiny an-used">Used for: ${esc(it.usedFor.join(', '))}</div>` : ''}
      ${it.meanings.length ? `<div class="an-mean">${means(it)}</div>` : ''}
    </li>`;
  const group = (title, items) => items.length ? `<p class="label an-group">${title}</p><ul class="an-list">${items.join('')}</ul>` : '';
  const longer = A.longer.map((it) => row(it, `orb ${it.orb.toFixed(2)}° today · ${windowText(it.window)}`));
  const longerHTML = !S.chart ? '' : longer.length
    ? group('Longer currents · your chart', longer.slice(0, LONGER_SHOWN))
      + (longer.length > LONGER_SHOWN ? `<details class="more an-rest"><summary>${longer.length - LONGER_SHOWN} more</summary><ul class="an-list">${longer.slice(LONGER_SHOWN).join('')}</ul></details>` : '')
    : '<p class="label an-group">Longer currents · your chart</p><p class="tiny">No slow planet is within 1° of a point in your chart today.</p>';
  return `<details class="anatomy">
    <summary>Anatomy of today</summary>
    <div class="an-body">
      <p class="tiny">What was calculated for this day, and which parts shaped the words above. The sky is calculated on this device; the meanings are keywords from the app's own symbolic library, offered for reflection, not prediction.${page.source === 'curated' && page.uses && !page.uses.phaseLine ? ' Today\'s paragraph was written by hand for this date.' : ''}</p>
      ${group('Daily', A.daily.map((it) => row(it, anatomyFact(it, page, z))))}
      ${group('Seasonal', A.seasonal.map((it) => row(it, anatomyFact(it, page, z))))}
      ${longerHTML}
    </div>
  </details>`;
}

function renderPrompt(p) {
  const gentleFirst = p.shadow && S.settings.shadow === 'gentle' && p.g;
  const main = gentleFirst ? p.g : p.q;
  return `<p class="prompt-q">${esc(main)}</p>
    ${p.f ? `<details class="more"><summary>Go deeper</summary><div class="inner">${esc(p.f)}</div></details>` : ''}
    ${p.g ? `<details class="more"><summary>${gentleFirst ? 'The deeper question' : 'A gentler question'}</summary><div class="inner">${esc(gentleFirst ? p.q : p.g)}</div></details>` : ''}`;
}

function renderRitual(r) {
  if (r.kind === 'eclipse') {
    return `<div class="ritual">
      <p class="r-head">${esc(r.heading)}</p><div class="r-when">${esc(r.when)}</div>
      <div class="r-title">${esc(r.title)}</div>
      <p>${esc(r.meaning)}</p>
      ${r.note ? `<p class="muted"><i>${esc(r.note)}</i></p>` : ''}
      <p class="label">Practice</p><p>${esc(r.practiceText)}</p>
      ${r.safety ? `<div class="safety"><b>Eye safety.</b> ${esc(r.safety)}</div>` : ''}
      <p class="label">Journal</p><p class="serif-i">${esc(r.journal)}</p>
    </div>`;
  }
  const gather = Array.isArray(r.gather) ? listText(r.gather) : r.gather;
  return `<div class="ritual">
    <p class="r-head">${esc(r.heading)}</p>
    <div class="r-when">${r.moonName ? esc(r.moonName) + ' · ' : ''}${r.when ? esc(r.when) : ''}</div>
    ${r.release ? `<div class="r-release">${esc(r.release)}</div>` : ''}
    ${r.themes ? `<p class="small muted"><b>Themes:</b> ${esc(r.themes)}</p>` : ''}
    <p>${esc(r.meaning)}</p>
    ${r.season ? `<p class="muted small">${esc(r.season)}</p>` : ''}
    ${r.astroNote ? `<p class="tiny">${esc(r.astroNote)}</p>` : ''}
    ${r.arrive ? `<p class="label">Arrive · ${esc(r.arrive.name)} · ${r.arrive.min} min</p><p>${esc(r.arrive.text)}</p>` : ''}
    ${gather ? `<p class="label">Gather</p><p>${esc(gather)}</p>` : ''}
    ${r.alt ? `<p class="small muted"><i>Or, with nothing at all:</i> ${esc(r.alt)}</p>` : ''}
    ${r.steps ? `<p class="label">Ritual · ${esc(r.name || '')}</p><ol class="steps">${r.steps.map((s) => `<li><span>${esc(s)}</span></li>`).join('')}</ol>` : ''}
    ${r.gentle ? `<p class="small muted"><i>${esc(r.gentle)}</i></p>` : ''}
    <p class="small muted"><i>A symbolic act of intention, not a spell with guaranteed results.</i></p>
    ${r.journal && r.kind === 'festival' ? `<p class="label">Journal</p><p class="serif-i">${esc(r.journal)}</p>` : ''}
    ${r.nature ? `<p class="label">Outside</p><p>${esc(r.nature)}</p>` : ''}
    ${r.transition ? `<p class="label">Between seasons</p><p class="serif-i" style="font-size:20px">${esc(r.transition)}</p>` : ''}
    ${r.carry ? `<p class="label">Carry it forward</p><p>${esc(r.carry)}</p>` : ''}
  </div>`;
}

function renderAnnual(a, storeKey, answers, heading) {
  const qs = a.sections ? a.sections : [{ heading: null, questions: a.questions || [] }];
  let n = 0;
  const r = a.ritual;
  return `<div class="ritual annual" data-annual="${esc(storeKey)}">
    <p class="r-head">${esc(heading || ({ newYear: `Beginning ${a.year}`, midyear: `Midyear ${a.year}`, endYear: `Closing ${a.year}`, birthday: 'Birthday' }[a.type] || ''))}</p>
    <div class="r-title">${esc(a.title)}</div>
    <p class="subtitle" style="font-size:20px">${esc(a.subtitle || '')}</p>
    <p>${esc(a.intro)}</p>
    <p class="tiny">Answer on paper, or here if you like. Anything typed stays on this device.</p>
    ${qs.map((sec) => `${sec.heading ? `<p class="label" style="margin-top:18px">${esc(sec.heading)}</p>` : ''}${sec.questions.map((q) => { const id = `q${n++}`; return `<div class="annual-q"><label for="${storeKey}-${id}">${esc(q)}</label><textarea data-q="${esc(q)}" id="${storeKey}-${id}" rows="2">${esc(answers[q] || '')}</textarea></div>`; }).join('')}`).join('')}
    ${r ? `<p class="label">Ritual · ${esc(r.name)}</p>${r.arrive ? `<p><i>${esc(r.arrive.name)}.</i> ${esc(r.arrive.text)}</p>` : ''}${r.gather ? `<p class="small muted">Gather: ${esc(listText(r.gather))}</p>` : ''}${r.alt ? `<p class="small muted"><i>Or, with nothing at all:</i> ${esc(r.alt)}</p>` : ''}<ol class="steps">${r.steps.map((s) => `<li><span>${esc(s)}</span></li>`).join('')}</ol>${r.carry ? `<p class="label">Carry it forward</p><p>${esc(r.carry)}</p>` : ''}` : ''}
  </div>`;
}

// The day's ledger on Today: reflective only. Calories, training, miles and
// work hours are logged on Almanac → Week.
function renderLog(key, rec, photo, cycleDay, goalsToday = '') {
  const bleed = rec.bleed || null;
  return `<section class="log" aria-label="The day's ledger">
    <div class="label" style="display:flex;justify-content:space-between"><span>The day's ledger</span><a href="#/week/${mondayOf(key)}" class="tiny" style="color:var(--gold);text-decoration:none">Week log →</a></div>
    <div class="tools" style="margin-top:4px">
      <div class="yn" role="group" aria-label="Bleeding today">
        <span class="lab">Bleeding</span>
        <button class="y ${bleed === 'Y' ? 'on' : ''}" data-bleed="Y" aria-pressed="${bleed === 'Y'}">Y</button>
        <button class="n ${bleed === 'N' ? 'on' : ''}" data-bleed="N" aria-pressed="${bleed === 'N'}">N</button>
      </div>
      ${cycleDay ? `<span class="tiny">cycle day ${cycleDay}</span>` : ''}
      <label class="chip file-btn">${photo ? 'Change photo' : 'Add a photo'}<input type="file" id="photo-in" accept="image/*"></label>
    </div>
    ${photo ? `<div class="photo"><img id="photo-img" alt="Photo for ${esc(longDate(key))}"><div class="btn-row"><button class="chip" id="photo-rm">Remove photo</button></div></div>` : ''}
    ${S.feelings ? Mood.ledgerHTML(rec, key === today(), tz()) : ''}
    ${goalsToday}
  </section>`;
}

async function cycleDayFor(key) {
  const recs = await store.daysBetween(addDays(key, -70), key);
  const yes = new Set(recs.filter((r) => r.bleed === 'Y').map((r) => r.key));
  // find the start of the most recent bleeding run
  let k = key, start = null;
  for (let i = 0; i <= 70; i++) {
    if (yes.has(k) && !yes.has(addDays(k, -1))) { start = k; break; }
    k = addDays(k, -1);
  }
  return start ? diffDays(start, key) + 1 : null;
}

function wireDay(key, page, annualKey) {
  const v = $view();
  v.querySelector('[data-go]')?.addEventListener('click', (e) => { location.hash = e.currentTarget.dataset.go; });
  // bleeding Y/N (tap again to clear)
  v.querySelectorAll('[data-bleed]').forEach((b) => b.addEventListener('click', async () => {
    const cur = (await store.getDay(key)).bleed;
    const val = cur === b.dataset.bleed ? undefined : b.dataset.bleed;
    await store.patchDay(key, { bleed: val });
    route();
  }));
  // photo
  v.querySelector('#photo-in')?.addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const blob = await store.resizeImage(f);
      await store.putPhoto(key, blob);
      toast('Photo saved on this device');
      route();
    } catch (err) { toast('Could not read that image'); console.warn(err); }
  });
  v.querySelector('#photo-rm')?.addEventListener('click', async () => {
    if (!confirm('Remove this photo from this device?')) return;
    await store.deletePhoto(key); route();
  });
  const img = v.querySelector('#photo-img');
  if (img) store.getPhoto(key).then((p) => { if (p) img.src = URL.createObjectURL(p.blob); });
  wireMood(key);
  Goals.wireToday(v, key, () => { const y = window.scrollY; return route().then(() => window.scrollTo(0, y)); }, today());
  // writing
  const j = v.querySelector('#journal');
  if (j) j.addEventListener('input', debounce(() => store.patchDay(key, { journal: j.value.trim() ? j.value : undefined })));
  // lunar intention
  const li = v.querySelector('#lunar-int');
  if (li && page.sky.lunation) li.addEventListener('input', debounce(() => store.kvSet(`lunar:${page.sky.lunation}`, li.value)));
  // annual answers
  v.querySelectorAll('.annual').forEach((box) => wireAnnual(box));
}

// mood check-ins (bottom sheet) and gratitude (three small fields), redrawn in place
function wireMood(key, expanded = false) {
  const v = $view();
  const rows = v.querySelector('.m-rows');
  if (!rows) return;
  const isToday = key === today();
  const redraw = async (exp = expanded) => {
    const rec = await store.getDay(key);
    v.querySelector('.m-rows').outerHTML = Mood.ledgerHTML(rec, isToday, tz(), exp);
    wireMood(key, exp);
  };
  const saveCheckins = async (fn) => {
    const rec = await store.getDay(key);
    const list = fn(Mood.checkinsOf(rec).map((c) => ({ ...c })));
    await store.patchDay(key, { checkins: list.length ? list : undefined, moods: undefined, moodNote: undefined });
    await redraw();
  };
  rows.querySelector('#mood-more')?.addEventListener('click', () => redraw(true));
  rows.querySelector('#mood-add').addEventListener('click', () => {
    // A check-in made today records the time; one added to another day is a whole-day entry.
    const at = isToday ? new Date().toISOString() : null;
    Mood.openMoodSheet({ moods: [], note: '' }, {
      title: isToday ? 'How are you feeling?' : 'How were you feeling?',
      sub: at ? timeIn(new Date(at), tz()) : shortDate(key),
      onSave: ({ moods, note }) => (moods.length || note) && saveCheckins((l) => [...l, { id: Mood.newId(), at, moods, note }]),
    });
  });
  rows.querySelectorAll('[data-ci]').forEach((b) => b.addEventListener('click', async () => {
    const c = Mood.checkinsOf(await store.getDay(key)).find((x) => x.id === b.dataset.ci);
    if (!c) return;
    Mood.openMoodSheet(c, {
      title: 'Edit check-in',
      sub: c.at ? timeIn(new Date(c.at), tz()) : shortDate(key),
      onSave: ({ moods, note }) => saveCheckins((l) => l.map((x) => (x.id === c.id ? { ...x, moods, note } : x)).filter((x) => x.moods.length || x.note)),
      onDelete: () => saveCheckins((l) => l.filter((x) => x.id !== c.id)),
    });
  }));
  const det = rows.querySelector('.m-grat');
  const ins = [...rows.querySelectorAll('.m-gin')];
  const save = debounce(async () => {
    const g = ins.map((t) => t.value.trim());
    await store.patchDay(key, { gratitude: g.some(Boolean) ? g : undefined });
  }, 400);
  ins.forEach((t) => t.addEventListener('input', () => { Mood.autoGrow(t); save(); }));
  det.addEventListener('toggle', async () => {
    if (det.open) { ins.forEach(Mood.autoGrow); return; }
    const g = ins.map((t) => t.value.trim());
    await store.patchDay(key, { gratitude: g.some(Boolean) ? g : undefined });
    redraw();
  });
}

function wireAnnual(box) {
  const k = box.dataset.annual;
  const save = debounce(async () => {
    const ans = {};
    box.querySelectorAll('textarea[data-q]').forEach((t) => { if (t.value.trim()) ans[t.dataset.q] = t.value; });
    await store.kvSet(k, ans);
  });
  box.querySelectorAll('textarea[data-q]').forEach((t) => t.addEventListener('input', save));
}

// ---------- week ----------
// ---------- trends (on the Week page) ----------
const TR = { metric: 'cal', res: 'day', range: Tr.DEFAULT_RANGE.day, sel: null };
async function drawTrends() {
  const box = $view().querySelector('#trends');
  if (!box) return;
  const series = Tr.buildSeries(Tr.collect(await store.allDays(), TR.metric), TR.metric, TR.res, TR.range, today());
  const chip = (attr, val, label, on) => `<button class="chip ${on ? 'sel' : ''}" data-${attr}="${val}" aria-pressed="${on}">${esc(label)}</button>`;
  const incomplete = series.some((s) => s.partial && s.value != null);
  box.innerHTML = `<p class="label">Trends</p>
    <div class="tr-controls">
      <div class="b-chips">${Object.entries(Tr.METRICS).map(([k, m]) => chip('tm', k, m.name, TR.metric === k)).join('')}</div>
      <div class="seg">${[['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly']].map(([k, l]) => `<button data-tres="${k}" class="${TR.res === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="b-chips">${Tr.RANGES[TR.res].map(([k, l]) => chip('trange', k, l, TR.range === k)).join('')}</div>
    </div>
    <p class="tr-title">${esc(Tr.chartTitle(TR.metric, TR.res))}</p>
    <p class="tr-read" aria-live="polite">${esc(Tr.summary(series, TR.metric, TR.res))}</p>
    ${Tr.chartSVG(series, TR.metric)}
    <p class="tiny">${TR.res === 'day' ? 'Gaps are days with nothing recorded; a recorded zero shows as a thin line.' : `Averages and totals use recorded days only${incomplete ? '. Fainter bars are periods with unrecorded days or still in progress' : ''}.`} Tap a bar for its value.</p>
    <details class="more tr-table"><summary>Show as a table</summary><table class="placements"><tbody>${series.slice().reverse().map((s) => `<tr><td>${esc(Tr.describe(s, TR.metric, TR.res))}</td></tr>`).join('')}</tbody></table></details>`;
  box.querySelectorAll('[data-tm]').forEach((b) => b.addEventListener('click', () => { TR.metric = b.dataset.tm; drawTrends(); }));
  box.querySelectorAll('[data-tres]').forEach((b) => b.addEventListener('click', () => { TR.res = b.dataset.tres; TR.range = Tr.DEFAULT_RANGE[TR.res]; drawTrends(); }));
  box.querySelectorAll('[data-trange]').forEach((b) => b.addEventListener('click', () => { TR.range = b.dataset.trange; drawTrends(); }));
  const svg = box.querySelector('.tr-svg');
  const read = box.querySelector('.tr-read');
  const selRect = svg.querySelector('.tr-sel');
  const pick = (e) => {
    const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    const L = 38, pw = 340 - 38 - 6, slot = pw / Math.max(1, series.length);
    const i = Math.max(0, Math.min(series.length - 1, Math.floor((p.x - L) / slot)));
    if (!series[i]) return;
    read.textContent = Tr.describe(series[i], TR.metric, TR.res);
    selRect.setAttribute('x', (L + i * slot).toFixed(1)); selRect.setAttribute('width', slot.toFixed(1)); selRect.setAttribute('visibility', 'visible');
  };
  svg.addEventListener('pointerdown', pick);
  svg.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || e.buttons) pick(e); });
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { read.textContent = Tr.summary(series, TR.metric, TR.res); selRect.setAttribute('visibility', 'hidden'); } });
}

// A quiet look back at the week: how it felt and what was appreciated. No scores.
function weekFeelings(days, byKey) {
  const rows = days.map((k, i) => {
    const r = byKey[k] || {};
    const cs = Mood.checkinsOf(r);
    const g = Mood.gratitudeList(r.gratitude);
    if (!cs.length && !g.length) return '';
    return `<a class="wf-row" href="#/day/${k}"><span class="l">${WEEK_LETTERS[i]}.</span><span>
      ${cs.map((c) => Mood.checkinHTML(c, tz(), false)).join('')}
      ${g.length ? `<span class="m-glist">${g.map((x) => `<span>${esc(x)}</span>`).join('')}</span>` : ''}</span></a>`;
  }).join('');
  return rows && S.feelings ? `<section class="week-feel"><p class="label">How the week felt</p>${rows}</section>` : '';
}

async function weekView(monday) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const recs = await store.daysBetween(days[0], days[6]);
  const byKey = Object.fromEntries(recs.map((r) => [r.key, r]));
  const goal = +S.settings.goal || T.DEFAULT_GOAL;
  const style = S.settings.trackerStyle;
  const tk = today();
  const rows = days.map((k, i) => {
    const r = byKey[k] || {};
    const t = r.track;
    const trainText = T.trainText(t);
    const inner = style === 'fields'
      ? `<div class="fields">
          <input data-f="cal" data-k="${k}" inputmode="numeric" placeholder="cals" value="${t && t.cal != null ? t.cal : ''}" aria-label="Calories">
          <input data-f="train" data-k="${k}" placeholder="2 climb" value="${esc(trainText)}" aria-label="Training">
          <input data-f="miles" data-k="${k}" inputmode="decimal" placeholder="mi" value="${t && t.miles != null ? t.miles : ''}" aria-label="Miles walked">
          <input data-f="work" data-k="${k}" inputmode="decimal" placeholder="work" value="${t && t.work != null ? t.work : ''}" aria-label="Hours worked">
        </div>`
      : `<input data-k="${k}" class="wk" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${i === 0 ? '2000. 2 climb [5] -8-' : ''}" value="${esc(r.trackRaw ?? T.formatLine(t))}" aria-label="${WEEK_LETTERS[i]} ${k}">`;
    const st = r.stretch || {};
    const shortH = T.stretchHours(t, null);
    const stretchRow = `<div class="st-row" role="group" aria-label="Stretching ${esc(shortDate(k))}">
        <label class="st-c"><input type="checkbox" data-st="am" data-sk="${k}" ${st.am ? 'checked' : ''}><span>Morning stretch</span></label>
        <label class="st-c"><input type="checkbox" data-st="pm" data-sk="${k}" ${st.pm ? 'checked' : ''}><span>Evening stretch</span></label>
        <span class="st-h">(<input data-st="h" data-sk="${k}" inputmode="decimal" placeholder="${shortH != null ? T.fmtN(shortH) : '–'}" value="${st.h != null ? T.fmtN(st.h) : ''}" aria-label="Stretching hours, optional"> h)</span>
      </div>`;
    return `<div class="week-row ${k === tk ? 'today' : ''}"><span class="l">${WEEK_LETTERS[i]}.</span><a class="dt" href="#/day/${k}" style="text-decoration:none">${shortDate(k)}${k === tk ? '<span class="wk-today">today</span>' : ''}</a>${inner}${stretchRow}</div>`;
  }).join('');
  $view().innerHTML = `${topbar()}${almanacSwitch('week')}
    <div class="week-head">
      <a class="arrow" href="#/week/${addDays(monday, -7)}" aria-label="Previous week" style="display:grid;place-items:center;text-decoration:none">‹</a>
      <div style="text-align:center"><div class="label" style="margin:0">Week of</div><h2 style="margin:0">${shortDate(monday)} – ${shortDate(days[6])}</h2>${mondayOf(tk) !== monday ? '<button class="back-today" data-go="#/week" style="font-family:var(--sans);font-size:11px;background:none;border:1px solid var(--line);color:var(--gold);border-radius:99px;padding:2px 10px;margin-top:4px">This week</button>' : ''}</div>
      <a class="arrow" href="#/week/${addDays(monday, 7)}" aria-label="Next week" style="display:grid;place-items:center;text-decoration:none">›</a>
    </div>
    <p class="tiny" style="text-align:center">${style === 'fields' ? 'cals · training · miles walked · hours worked' : 'cals. hrs + type [miles walked] -hrs worked-'}<br>Stretching: morning, evening, and hours if you like. Stretching hours are kept apart from exercise.</p>
    <div id="rows">${rows}</div>
    <div class="summary" id="summary"></div>
    <section class="trends" id="trends" aria-label="Trends"></section>
    ${weekFeelings(days, byKey)}
    <div class="btn-row"><button class="btn" id="copy">Copy week as text</button><a class="btn quiet" href="#/settings">Goal: ${T.fmtCal(goal)}</a></div>
    <p class="tiny" style="margin-top:14px">Stored only on this device. Weeks start on Monday.</p>`;
  const v = $view();
  v.querySelector('[data-go]')?.addEventListener('click', () => { location.hash = '#/week'; });
  const current = () => days.map((k) => {
    if (style === 'fields') {
      const g = (f) => v.querySelector(`[data-k="${k}"][data-f="${f}"]`).value.trim();
      return T.parseLine(`${g('cal') ? g('cal') + '.' : ''} ${g('train')} ${g('miles') ? `[${g('miles')}]` : ''} ${g('work') ? `-${g('work')}-` : ''}`);
    }
    return T.parseLine(v.querySelector(`input.wk[data-k="${k}"]`).value);
  });
  const stretches = () => days.map((k) => {
    const g = (f) => v.querySelector(`[data-sk="${k}"][data-st="${f}"]`);
    const h = g('h').value.trim();
    return { am: g('am').checked, pm: g('pm').checked, h: h === '' ? null : (Number.isFinite(parseFloat(h)) ? parseFloat(h) : null) };
  });
  const paint = () => {
    const recsNow = current();
    const tot = T.sumWeek(recsNow, goal, stretches());
    const scale = Math.max(goal, tot.projected) * 1.08;
    const projected = tot.unrecorded > 0;
    v.querySelector('#summary').innerHTML = `
      <div class="label">${projected ? 'Projected weekly calories' : 'Weekly calories'}</div>
      <div class="big">${T.fmtCal(tot.projected)}</div>
      <div class="cal-diff">${T.signed(tot.diff)} <span class="tiny">from the ${T.fmtCal(goal)} weekly reference</span></div>
      <div class="tiny">${projected ? `${T.fmtCal(tot.cal)} recorded over ${tot.calDays} day${tot.calDays === 1 ? '' : 's'}, plus ${tot.unrecorded} unrecorded day${tot.unrecorded === 1 ? '' : 's'} counted at ${T.fmtCal(tot.daily)} each` : 'All seven days recorded'}</div>
      <div class="bar" aria-hidden="true"><i style="width:${(tot.cal / scale) * 100}%"></i><b style="left:${(tot.cal / scale) * 100}%;width:${((tot.projected - tot.cal) / scale) * 100}%"></b><span class="goal" style="left:${(goal / scale) * 100}%"></span></div>
      <div class="totals">
        <div><div class="v">${T.fmtCal(tot.cal)}</div><div class="k">cals recorded</div></div>
        <div><div class="v">${T.fmtN(tot.train)}</div><div class="k">hrs train</div></div>
        <div><div class="v">${T.fmtN(tot.miles)}</div><div class="k">miles</div></div>
        <div><div class="v">${T.fmtN(tot.work)}</div><div class="k">hrs work</div></div>
      </div>
      ${tot.stretchDays ? `<p class="tiny" style="margin-top:8px;text-align:center">Stretching: ${T.fmtN(Math.round(tot.stretch * 100) / 100)} h recorded</p>` : ''}
      ${tot.types.size ? `<p class="tiny" style="margin-top:10px;text-align:center">${esc(T.typesText(tot))}</p>` : ''}
      <div class="line">${esc(T.summaryLine(tot))}</div>`;
  };
  paint();
  drawTrends();
  const saveOne = debounce(async (k) => {
    const i = days.indexOf(k);
    const t = current()[i];
    const raw = style === 'fields' ? undefined : (v.querySelector(`input.wk[data-k="${k}"]`).value.trim() || undefined);
    await store.patchDay(k, { track: T.isEmpty(t) ? undefined : t, trackRaw: raw });
    drawTrends();
  }, 400);
  v.querySelectorAll('[data-k]').forEach((inp) => inp.addEventListener('input', () => { paint(); saveOne(inp.dataset.k); }));
  const saveStretch = debounce(async (k) => {
    const st = stretches()[days.indexOf(k)];
    await store.patchDay(k, { stretch: st.am || st.pm || st.h != null ? st : undefined });
  }, 300);
  v.querySelectorAll('[data-sk]').forEach((inp) => inp.addEventListener(inp.type === 'checkbox' ? 'change' : 'input', () => { paint(); saveStretch(inp.dataset.sk); }));
  v.querySelector('#copy').addEventListener('click', async () => {
    const recsNow = current();
    const lines = recsNow.map((t, i) => `${WEEK_LETTERS[i]}. ${T.formatLine(t)}`.trim());
    lines.push(T.summaryLine(T.sumWeek(recsNow, goal, stretches())));
    try { await navigator.clipboard.writeText(lines.join('\n')); toast('Copied'); } catch { download(`week-${monday}.txt`, lines.join('\n'), 'text/plain'); }
  });
}

// ---------- almanac (month) ----------
async function monthView(y, m) {
  const z = tz();
  const first = makeKey(y, m, 1);
  const lastKey = makeKey(y, m, daysInMonth(y, m));
  const start = mondayOf(first);
  const recs = await store.daysBetween(addDays(start, 0), addDays(lastKey, 7));
  const byKey = Object.fromEntries(recs.map((r) => [r.key, r]));
  const photos = new Set(await store.photoKeys());
  const ev = yearEvents(y, z);
  const fest = festivalsFor(y, z);
  const tk = today();
  let birthdayKey = null;
  if (S.settings.birthDate) { const b = parseKey(S.settings.birthDate); if (b.m === m) birthdayKey = makeKey(y, m, Math.min(b.d, daysInMonth(y, m))); }
  const cells = [];
  let k = start;
  for (let i = 0; i < 42; i++) {
    const p = parseKey(k);
    if (i >= 35 && p.m !== m) break;
    const ph = phaseForDay(k, z);
    const marks = [];
    const lun = ev.lunar.find((e) => e.key === k);
    if (lun && lun.type === 'new') marks.push('●');
    if (lun && lun.type === 'full') marks.push('○');
    if (lun && (lun.type === 'first-quarter' || lun.type === 'last-quarter')) marks.push(lun.type === 'first-quarter' ? '◐' : '◑');
    if (ev.eclipses.some((e) => e.key === k)) marks.push('◎');
    if (fest.some((f) => f.key === k)) marks.push('✶');
    if (k === birthdayKey) marks.push('✧');
    const r = byKey[k] || {};
    const dots = `${r.bleed === 'Y' ? '<i class="b" title="bleeding"></i>' : ''}${photos.has(k) ? '<i class="p" title="photo"></i>' : ''}${r.journal ? '<i class="j" title="writing"></i>' : ''}`;
    const major = lun && (lun.type === 'new' || lun.type === 'full') || fest.some((f) => f.key === k);
    cells.push(`<a class="cell ${p.m !== m ? 'out' : ''} ${k === tk ? 'today' : ''} ${major ? 'major' : ''}" href="#/day/${k}" aria-label="${esc(longDate(k))}">
      <span class="n">${p.d}</span>${dots ? `<span class="dots">${dots}</span>` : ''}
      <span class="ic">${moonIcon(ph.angle, 17)}<span class="marks">${marks.join('')}</span></span></a>`);
    k = addDays(k, 1);
  }
  const inMonth = (key) => key >= first && key <= lastKey;
  const items = [];
  for (const e of ev.lunar.filter((x) => inMonth(x.key))) {
    const nm = { new: 'New Moon', 'first-quarter': 'First Quarter', full: 'Full Moon', 'last-quarter': 'Last Quarter' }[e.type];
    items.push({ key: e.key, date: e.date, g: { new: '●', full: '○', 'first-quarter': '◐', 'last-quarter': '◑' }[e.type], t: `${nm} in ${e.sign}${e.moonName ? `, the ${e.moonName}` : ''}` });
  }
  for (const e of ev.eclipses.filter((x) => inMonth(x.key))) items.push({ key: e.key, date: e.date, g: '◎', t: `${cap(e.kind)} ${e.type} eclipse in ${e.sign} (maximum)` });
  for (const s of ev.seasons.filter((x) => inMonth(x.key))) items.push({ key: s.key, date: s.date, g: '☼', t: s.name });
  for (const f of fest.filter((x) => inMonth(x.key) && !x.astro)) items.push({ key: f.key, g: '✶', t: `${f.name}` });
  for (const f of fest.filter((x) => inMonth(x.key) && x.astro)) items.push({ key: f.key, date: f.date, g: '✶', t: `${f.name}` });
  for (const i of ev.ingresses.filter((x) => inMonth(x.key))) items.push({ key: i.key, date: i.date, g: signGlyph(i.sign), t: i.body === 'Sun' ? `Sun enters ${i.sign}: ${i.sign} season begins` : `${i.body} enters ${i.sign}` });
  for (const s of ev.stations.filter((x) => inMonth(x.key))) items.push({ key: s.key, g: s.direction === 'retrograde' ? 'Rx' : 'D', t: `${s.body} stations ${s.direction} in ${s.sign}` });
  if (birthdayKey) items.push({ key: birthdayKey, g: '✧', t: 'Your birthday' });
  items.sort((a, b) => (a.key === b.key ? (a.date || 0) - (b.date || 0) : a.key < b.key ? -1 : 1));
  const prev = m === 1 ? [y - 1, 12] : [y, m - 1];
  const next = m === 12 ? [y + 1, 1] : [y, m + 1];
  const season = dayInfo(makeKey(y, m, 15), z).season;
  const seasonKw = S.almanac.lib.seasons.seasons[season.season].keyword;
  $view().innerHTML = `${topbar()}${almanacSwitch('month')}
    <div class="datenav" style="margin-bottom:6px">
      <a class="arrow" href="#/almanac/${prev[0]}-${String(prev[1]).padStart(2, '0')}" aria-label="Previous month" style="display:grid;place-items:center;text-decoration:none">‹</a>
      <div class="date"><div class="dow">The calendar · ${esc(tzAbbrev(new Date(), z))}</div></div>
      <a class="arrow" href="#/almanac/${next[0]}-${String(next[1]).padStart(2, '0')}" aria-label="Next month" style="display:grid;place-items:center;text-decoration:none">›</a>
    </div>
    <div class="month-head"><h2>${MONTHS[m - 1]}</h2><span class="yr">${y}</span></div>
    <div class="label" style="margin-top:4px">A month of ${esc(seasonKw.toLowerCase())}</div>
    <div class="grid">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<div class="dow">${d}</div>`).join('')}${cells.join('')}</div>
    <div class="legend"><span>● new</span><span>○ full</span><span>◐◑ quarters</span><span>◎ eclipse</span><span>✶ festival</span><span>✧ birthday</span><span><i style="display:inline-block;width:6px;height:6px;border-radius:9px;background:#b4685a"></i> bleeding</span><span><i style="display:inline-block;width:6px;height:6px;border-radius:9px;background:var(--sage)"></i> photo</span></div>
    <ul class="events">${items.map((it) => `<li><span class="glyph">${esc(it.g)}</span><a href="#/day/${it.key}" style="color:inherit;text-decoration:none"><b>${parseKey(it.key).d}</b> ${esc(it.t)}${it.date ? ` <span class="t">· ${esc(timeIn(it.date, z))}</span>` : ''}</a></li>`).join('')}</ul>
    <p class="tiny" style="margin-top:12px">All times in ${esc(z)}, calculated with Astronomy Engine. Eclipse times are the moment of maximum eclipse, which is not the same as the exact new or full moon.</p>`;
}

// ---------- journal ----------
async function journalView() {
  const all = (await store.allDays()).sort((a, b) => (a.key < b.key ? 1 : -1));
  const photos = new Set(await store.photoKeys());
  const entries = all.filter((r) => r.journal || photos.has(r.key) || Mood.checkinsOf(r).length || Mood.gratitudeList(r.gratitude).length);
  for (const k of photos) if (!entries.find((e) => e.key === k)) entries.push({ key: k });
  entries.sort((a, b) => (a.key < b.key ? 1 : -1));
  const lunar = (await store.kvPrefix('lunar:')).filter((x) => x.v).sort((a, b) => (a.k < b.k ? 1 : -1));
  const y = parseKey(today()).y;
  $view().innerHTML = `${topbar()}
    <h1 class="title">My <em>Journal</em></h1>
    <nav class="seg almanac-switch" aria-label="Journal view"><a href="#/journal" class="on" aria-current="page">Reflections</a><a href="#/goals">Goals & Intentions</a></nav>
    <p class="privacy">Your journal lives on paper. Anything you choose to type, photograph or log here stays in this browser on this device: it is never uploaded, and the website itself cannot see it. Browser storage is not encrypted and can be lost if site data is cleared, so export a backup now and then.</p>
    <div class="btn-row"><button class="btn" id="exp">Export backup</button><button class="btn quiet" id="exp-np">Export without photos</button><label class="btn quiet file-btn">Import backup<input type="file" id="imp" accept="application/json,.json"></label></div>

    <section class="section">
      <p class="label">The year</p>
      <a class="card-link" href="#/annual/${y}/newYear"><span class="tiny">January</span><b>Give ${y} an intention</b></a>
      <a class="card-link" href="#/annual/${y}/midyear"><span class="tiny">July</span><b>Midyear check-in</b></a>
      <a class="card-link" href="#/year/${y}"><span class="tiny">December</span><b>Close ${y}, open ${y + 1}</b></a>
      ${S.settings.birthDate ? `<a class="card-link" href="#/annual/${y}/birthday"><span class="tiny">Your personal year</span><b>Birthday reflection</b></a>` : ''}
    </section>

    <section class="section">
      <p class="label">Lunar intentions</p>
      ${lunar.length ? lunar.map((x) => `<a class="card-link" href="#/day/${x.k.slice(6)}"><span class="tiny">Cycle from ${esc(longDate(x.k.slice(6)))}</span><b>${esc(x.v)}</b></a>`).join('') : '<p class="muted small">None yet. You can name one on any day; it belongs to the lunar cycle that day is part of.</p>'}
    </section>

    <section class="section">
      <p class="label">Days with words, feelings or photos</p>
      ${entries.length ? entries.map((e) => `<a class="entry" href="#/day/${e.key}">${photos.has(e.key) ? `<img class="thumb" data-photo="${e.key}" alt="">` : `<span class="thumb empty">${moonIcon(phaseForDay(e.key, tz()).angle, 34)}</span>`}<span><span class="tiny">${esc(longDate(e.key))}</span><br>${esc((e.journal || '').slice(0, 140))}${(e.journal || '').length > 140 ? '…' : ''}${S.feelings && Mood.checkinsOf(e).length ? `<span class="j-mood">${Mood.checkinsOf(e).map((c) => Mood.checkinHTML(c, tz(), false)).join('')}</span>` : ''}${Mood.gratitudeList(e.gratitude).length ? `<span class="j-grat">Grateful for ${esc(Mood.gratitudeList(e.gratitude).join('; '))}</span>` : ''}</span></a>`).join('') : '<p class="muted small">Nothing here yet, which is perfectly fine.</p>'}
    </section>`;
  const v = $view();
  v.querySelectorAll('img[data-photo]').forEach(async (img) => { const p = await store.getPhoto(img.dataset.photo); if (p) img.src = URL.createObjectURL(p.blob); });
  v.querySelector('#exp').addEventListener('click', () => doExport(true));
  v.querySelector('#exp-np').addEventListener('click', () => doExport(false));
  v.querySelector('#imp').addEventListener('change', doImport);
}
async function doExport(photos) {
  const data = await store.exportAll({ photos });
  download(`internal-tides-backup-${today()}.json`, JSON.stringify(data));
}
async function doImport(e) {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const data = JSON.parse(await readFileText(f));
    if (!confirm('Import this backup? Entries with the same date will be replaced by the backup\'s version.')) return;
    const n = await store.importAll(data);
    await migrate(); // older backups: bring their records up to date too
    await loadSettings();
    toast(`Imported ${n} items`);
    route();
  } catch (err) { alert(err.message || 'Could not read that file.'); }
}

async function annualView(y, type) {
  const A = S.almanac.lib['rituals-seasonal'].annual;
  const a = { ...A[type], type, year: y };
  if (!A[type]) return dayView(today());
  const key = `annual:${y}:${type}`;
  const ans = await store.kvGet(key, {});
  let extra = '';
  if (type === 'midyear' || type === 'endYear') {
    const jan = await store.kvGet(`annual:${y}:newYear`, {});
    const mid = type === 'endYear' ? await store.kvGet(`annual:${y}:midyear`, {}) : {};
    const show = (o, label) => (Object.keys(o).length ? `<div class="note" style="margin:10px 0"><b>${label}</b>${Object.entries(o).map(([q, v]) => `<div class="small"><i>${esc(q)}</i> ${esc(v)}</div>`).join('')}</div>` : '');
    extra = show(jan, `Your January intention`) + show(mid, 'Your July check-in');
  }
  $view().innerHTML = `${topbar()}${extra}${renderAnnual(a, key, ans)}`;
  $view().querySelectorAll('.annual').forEach(wireAnnual);
}

// ---------- the year turning ----------
async function yearView(y) {
  const z = tz();
  const ny = y + 1;
  const ev = yearEvents(ny, z);
  const inY = (e) => e.key.startsWith(String(ny));
  const news = ev.lunar.filter((e) => e.type === 'new' && inY(e)).length;
  const fulls = ev.lunar.filter((e) => e.type === 'full' && inY(e));
  const ecl = ev.eclipses.filter(inY);
  const hasFile = S.almanac.years.has(ny);
  const A = S.almanac.lib['rituals-seasonal'].annual;
  const ans = await store.kvGet(`annual:${y}:endYear`, {});
  $view().innerHTML = `${topbar()}
    <h1 class="title">Keep the wisdom. <em>Let the year close.</em></h1>
    <p class="subtitle">Turning ${y} into ${ny}, in four unhurried steps.</p>

    <section class="section"><p class="label">1 · Reflect on ${y}</p>
      ${renderAnnual({ ...A.endYear, type: 'endYear', year: y }, `annual:${y}:endYear`, ans)}
    </section>

    <section class="section"><p class="label">2 · Keep a backup</p>
      <p>Before the new year, save everything you have logged, written and photographed this year to a file you keep somewhere safe.</p>
      <div class="btn-row"><button class="btn" id="exp">Export backup</button></div>
    </section>

    <section class="section"><p class="label">3 · The shape of ${ny}</p>
      <p>The almanac continues on its own: every day of ${ny} already has a page woven from the Moon, the signs and the seasons. Calculated for ${esc(z)}: <b>${news}</b> new moons, <b>${fulls.length}</b> full moons (${esc(fulls.map((f) => f.sign).join(', '))}), and <b>${ecl.length}</b> eclipse${ecl.length === 1 ? '' : 's'}${ecl.length ? ` (${esc(ecl.map((e) => `${e.kind} ${e.type}, ${shortDate(e.key)}`).join('; '))})` : ''}.</p>
      <p>${hasFile ? `A year file for ${ny} is already in place${S.almanac.years.get(ny).local ? ' (imported on this device)' : ''}.` : `If you would like ${ny} to feel more personally curated, download a year file, fill in any titles, release themes or notes you like, and either import it here (it stays on this device) or add it to the repository as <code>content/years/${ny}.json</code>.`}</p>
      <div class="btn-row"><button class="btn" id="tmpl">Download ${ny} year file</button><label class="btn quiet file-btn">Import a year file<input type="file" id="yimp" accept="application/json,.json"></label></div>
    </section>

    <section class="section"><p class="label">4 · Open ${ny}</p>
      <a class="card-link" href="#/annual/${ny}/newYear"><b>Give ${ny} an intention →</b><span class="tiny">This year I want to feel… One word for ${ny}…</span></a>
    </section>`;
  const v = $view();
  v.querySelectorAll('.annual').forEach(wireAnnual);
  v.querySelector('#exp').addEventListener('click', () => doExport(true));
  v.querySelector('#tmpl').addEventListener('click', () => download(`${ny}.json`, JSON.stringify(scaffoldYear(ny, z), null, 2)));
  v.querySelector('#yimp').addEventListener('change', importYearFile);
}
async function importYearFile(e) {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const data = JSON.parse(await readFileText(f));
    if (!data.year || !data.days) throw new Error('A year file needs "year" and "days".');
    await store.kvSet(`year:${data.year}`, data);
    S.almanac.addYear(data, true);
    toast(`Year ${data.year} added on this device`);
    route();
  } catch (err) { alert(err.message || 'Could not read that file.'); }
}

// ---------- my sky ----------
function skyView() {
  const z = tz();
  if (!S.chart) {
    $view().innerHTML = `${topbar()}<h1 class="title">My <em>Sky</em></h1>
      <p>Add your birth date, time and place in Settings to calculate your natal chart. They are stored only on this device and never leave it.</p>
      <a class="btn" href="#/settings">Open settings</a>`;
    return;
  }
  const c = S.chart;
  const now = new Date();
  const tk = today();
  const transitsNow = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'].map((b) => ({ id: b, lon: longitude(b, now) }));
  const active = transitsForDay(c, tk, z);
  const upcoming = upcomingPersonal(c, addDays(tk, 1), z, 120).slice(0, 14);
  const sr = nextSolarReturn(c, tk, z);
  const aspName = (a) => a.charAt(0).toUpperCase() + a.slice(1);
  const nm = (id) => (id === 'ASC' ? 'Ascendant' : id === 'MC' ? 'Midheaven' : id);
  if (!S.interp) {
    fetch('content/library/interpretations.json').then((r) => r.json()).then((j) => { S.interp = j; if (location.hash.startsWith('#/sky')) skyView(); });
    $view().innerHTML = `${topbar()}<h1 class="title">My <em>Sky</em></h1><p class="muted">Loading…</p>`;
    return;
  }
  const I = S.interp;
  $view().innerHTML = `${topbar()}
    <h1 class="title">My <em>Sky</em></h1>
    <p class="muted">Tropical zodiac, whole-sign houses, calculated with Astronomy Engine from the birth data saved on this device.</p>
    ${natalWheelSVG(c, transitsNow, 340)}
    <p class="tiny" style="text-align:center">Small dots on the outer ring mark where the planets are today.</p>
    ${c.cuspWarning ? `<p class="privacy">${esc(c.cuspWarning)}</p>` : ''}
    <section class="section"><p class="label">Placements</p>
      <p class="tiny" style="margin-bottom:8px">Tap a placement to read it.</p>
      <div class="placements">${c.all.map((p) => { const r = placementReading(I, p); return `<details class="pl">
        <summary><span class="g">${p.glyph.length > 2 ? '' : esc(p.glyph)}</span><span class="n">${esc(p.name)}</span><span class="d">${fmtDeg(p.lon)}${p.retro ? ' <span class="tiny">Rx</span>' : ''}</span><span class="h">${p.house ? 'house ' + p.house : ''}</span></summary>
        <div class="pl-body">
          <p class="r-sub">${esc(r.title)}</p>
          <p class="small muted">${esc(r.fn)}</p>
          ${r.signText ? `<p>${esc(r.signText)}</p>` : ''}
          ${r.houseText ? `<p>${esc(r.houseText)}</p>` : ''}
          <p class="kw">${r.keywords.map(esc).join('<br>')}</p>
        </div></details>`; }).join('')}</div>
      <p class="tiny" style="margin-top:8px">Big three: Sun in ${c.points[0] ? signOf(c.points[0].lon).name : ''}, Moon in ${signOf(c.points[1].lon).name}, ${c.ascSign.name} rising. The North Node is the mean node. Chiron is not included (not supported by the calculation library).</p>
    </section>
    <section class="section"><p class="label">Major aspects</p>
      <p class="tiny" style="margin-bottom:8px">Tap an aspect to read it and see its ingredients.</p>
      ${c.aspects.filter((a) => a.orb <= 6).slice(0, 18).map((a) => { const r = aspectReading(I, a, c, (ASPECTS.find((x) => x.id === a.aspect) || {}).angle); const P = r.parts; return `<details class="pl">
        <summary><span class="n">${esc(nm(a.a))} <span class="glyph">${a.glyph}</span> ${esc(nm(a.b))} · ${esc(aspName(a.aspect))}</span><span class="h">orb ${a.orb.toFixed(1)}°</span></summary>
        <div class="pl-body"><p>${esc(r.pair)}</p><p class="small muted">${esc(r.text)}</p>
        ${P ? `<p class="label" style="margin:12px 0 4px">The components</p><dl class="parts">
          <dt>${esc(P.a.point.name)}</dt><dd>${esc(P.a.point.text)}</dd>
          <dt class="sub">${esc(P.a.where.name)}</dt><dd>${esc(P.a.where.text)}</dd>
          <dt>${esc(P.aspect.name)}</dt><dd>${esc(P.aspect.text)} <span class="tiny">${esc(P.aspect.measure)}</span></dd>
          <dt>${esc(P.b.point.name)}</dt><dd>${esc(P.b.point.text)}</dd>
          <dt class="sub">${esc(P.b.where.name)}</dt><dd>${esc(P.b.where.text)}</dd>
        </dl>` : `<p class="kw">${esc(r.keywords)}</p>`}</div></details>`; }).join('')}
    </section>
    <section class="section"><p class="label">Go deeper</p>
      <p class="small">These readings come from one shared library written for this app, following common modern astrology meanings. The keywords under each one are the traditional associations, so you can compare them with any book you trust. For a reading of how everything fits together, copy your chart and paste it into a conversation with Claude or another assistant.</p>
      <div class="btn-row"><button class="btn" id="copy-chart">Copy my chart</button></div>
      <p class="tiny" style="margin-top:6px">Copies your placements and aspects only, not your birth date, time or place. Nothing leaves this device unless you paste it somewhere.</p>
    </section>
    <section class="section"><p class="label">Today</p>
      ${active.length ? active.map((t) => { const w = !t.kind && t.body !== 'Sun' ? transitWindow(c, t, tk, z) : null; return `<div class="note" style="margin-bottom:10px"><b>${esc(t.title)}</b>${esc(t.text)}${w ? `<span class="tiny" style="display:block;margin-top:6px">${esc(windowText(w))}</span>` : ''}</div>`; }).join('') : '<p class="muted small">No major personal transits are within orb today. The sky is simply the sky.</p>'}
    </section>
    <section class="section"><p class="label">Coming up</p>
      <p class="tiny" style="margin-bottom:8px">Transits that begin after today. Each is dated by the day it comes within 1°; the closest day follows.</p>
      ${sr ? `<div class="note" style="margin-bottom:10px"><b>Solar return · ${esc(longDate(sr.key))}</b>The Sun returns to ${fmtDeg(c.points[0].lon)} at ${esc(timeIn(sr.date, z))}.</div>` : ''}
      ${upcoming.filter((u) => u.kind !== 'solar-return').map((u) => `<a href="#/day/${u.key}" class="note" style="display:block;margin-bottom:8px;color:inherit;text-decoration:none"><b>${esc(shortDate(u.key))} · ${esc(u.title)}</b>${u.window ? `<span class="tiny" style="display:block">${u.window.exact ? 'Exact' : 'Closest'} ${esc(shortDate(u.window.closest))} · within 1° until ${esc(shortDate(u.window.end))}</span>` : ''}<span class="small muted">${esc(POINT_MEANINGS[u.target] ? 'Your ' + (u.target === 'ASC' ? 'Ascendant' : u.target === 'MC' ? 'Midheaven' : u.target) + ': ' + POINT_MEANINGS[u.target] : '')}</span></a>`).join('')}
    </section>
    <p class="tiny">Astrology here is a reflective, symbolic language. Positions are astronomical facts; their meanings are invitations, not predictions.</p>`;
  $view().querySelector('#copy-chart')?.addEventListener('click', async () => {
    const txt = chartText(c);
    try { await navigator.clipboard.writeText(txt); toast('Chart copied'); } catch { download('my-chart.txt', txt, 'text/plain'); }
  });
}

// ---------- settings ----------
function settingsView() {
  const s = S.settings;
  let zones = [];
  try { zones = Intl.supportedValuesOf('timeZone'); } catch { zones = [DEFAULT_TZ, 'UTC']; }
  const zoneOpts = (sel) => zones.map((z) => `<option ${z === sel ? 'selected' : ''}>${esc(z)}</option>`).join('');
  const seg = (name, val, opts) => `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${String(val) === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const yearsList = [...S.almanac.years.entries()].sort((a, b) => a[0] - b[0]).map(([y, f]) => `${y}${f.local ? ' (this device)' : ''}`).join(', ');
  $view().innerHTML = `${topbar()}
    <h1 class="title">Settings</h1>
    <p class="privacy">Everything on this page is saved only in this browser on this device. The website is public, but your birth data, writing, photos and logs are never part of it and are never sent anywhere.</p>

    <section class="section"><p class="label">Birth data, for your natal chart</p>
      <div class="form-grid">
        <div><label for="bd">Birth date</label><input type="date" id="bd" value="${esc(s.birthDate)}"></div>
        <div><label for="bt">Birth time (local)</label><input type="time" id="bt" value="${esc(s.birthTime)}"></div>
        <div class="full"><label for="btz">Birth time zone</label><select id="btz">${zoneOpts(s.birthTz)}</select></div>
        <div><label for="blat">Birthplace latitude</label><input type="text" inputmode="decimal" id="blat" value="${esc(s.birthLat)}" placeholder="e.g. 45.52"></div>
        <div><label for="blon">Birthplace longitude</label><input type="text" inputmode="decimal" id="blon" value="${esc(s.birthLon)}" placeholder="e.g. -122.68"></div>
      </div>
      <p class="tiny" style="margin-top:8px">Find the coordinates of your birthplace on any map (decimal degrees; west is negative). The time zone handles daylight saving time for the birth date automatically.</p>
      <div class="btn-row"><button class="btn" id="save-birth">Save birth data</button>${s.birthDate ? '<button class="btn quiet" id="clear-birth">Clear</button>' : ''}</div>
      ${S.chart ? `<p class="small" style="margin-top:10px">Sun ${fmtDeg(S.chart.points[0].lon)} · Moon ${fmtDeg(S.chart.points[1].lon)} · Ascendant ${fmtDeg(S.chart.asc)}</p>` : ''}
    </section>

    <section class="section"><p class="label">Where you are</p>
      <label class="tiny" for="tz">Current time zone (decides what "today" is and every event time)</label>
      <select id="tz">${zoneOpts(s.tz)}</select>
    </section>

    <section class="section"><p class="label">The tracker</p>
      <div class="form-grid">
        <div><label for="goal">Weekly calorie goal</label><input type="number" id="goal" inputmode="numeric" value="${esc(s.goal)}"></div>
        <div><label>Input style</label>${seg('trackerStyle', s.trackerStyle, [['shorthand', 'Shorthand'], ['fields', 'Boxes']])}</div>
      </div>
      <p class="tiny" style="margin-top:8px">Shorthand: <code>2000. 2 climb [5] -8-</code> means 2,000 calories, 2 hours climbing, 5 miles walked, 8 hours worked. Several trainings: <code>1.5 climb, 1 run</code>.</p>
    </section>

    <section class="section"><p class="label">Personal touches</p>
      <label class="tiny" for="int">Interests, comma separated (gently favors related practices)</label>
      <input type="text" id="int" value="${esc((s.interests || []).join(', '))}" placeholder="climbing, music, ocean, hiking">
      <div style="margin-top:14px"><label class="tiny">Shadow-work questions</label><div>${seg('shadow', s.shadow, [['gentle', 'Gentle first'], ['standard', 'As written'], ['off', 'Off']])}</div></div>
      <div style="margin-top:14px"><label class="tiny">Appearance</label><div>${seg('appearance', s.appearance, [['dark', 'Night'], ['parchment', 'Parchment'], ['auto', 'Follow device']])}</div></div>
      <div style="margin-top:14px"><label class="tiny">In-app writing</label><div>${seg('writing', String(s.writing), [['true', 'Show'], ['false', 'Hide']])}</div></div>
    </section>

    <section class="section"><p class="label">Content years</p>
      <p class="small">Curated year files: ${esc(yearsList || 'none')}. Every other date uses the recurring almanac, so the app never runs out.</p>
      <div class="btn-row"><a class="btn" href="#/year/${parseKey(today()).y}">Turn the year</a><label class="btn quiet file-btn">Import a year file<input type="file" id="yimp" accept="application/json,.json"></label></div>
    </section>

    <section class="section" id="myq"><p class="label">Your quotations</p></section>

    <section class="section"><p class="label">Your data</p>
      <p class="small muted" id="usage"></p>
      <div class="btn-row"><button class="btn" id="exp">Export backup</button><label class="btn quiet file-btn">Import backup<input type="file" id="imp" accept="application/json,.json"></label><button class="btn quiet" id="wipe">Erase everything on this device</button></div>
    </section>

    <section class="section"><p class="label">About the sky and the words</p>
      <p class="small">Moon phases, illumination, eclipses, solstices, equinoxes, planetary positions and your chart are calculated on this device with <a href="https://github.com/cosinekitty/astronomy" rel="noopener">Astronomy Engine</a> (MIT license), accurate to well within an arcminute. Zodiac positions are tropical, on the true ecliptic of date. Houses are whole-sign. Cross-quarter festivals (Imbolc, Beltane, Lughnasadh, Samhain) use their conventional dates. Reflections, rituals and prompts are symbolic: astrology is used here as a language for reflection, not as a scientific prediction of your feelings or your future. Each day's quotation is a real one, checked against a published source and shown with its author and work. Quotations you add yourself are kept on this device.</p>
      <p class="tiny">Internal Tides · no accounts, no analytics, no tracking.</p>
    </section>`;
  const v = $view();
  v.querySelector('#save-birth').addEventListener('click', async () => {
    const lat = v.querySelector('#blat').value.trim(), lon = v.querySelector('#blon').value.trim();
    if ((lat && !isFinite(+lat)) || (lon && !isFinite(+lon))) { alert('Latitude and longitude should be decimal numbers.'); return; }
    await saveSettings({ birthDate: v.querySelector('#bd').value, birthTime: v.querySelector('#bt').value, birthTz: v.querySelector('#btz').value, birthLat: lat, birthLon: lon });
    toast(S.chart ? 'Chart calculated' : 'Saved'); settingsView();
  });
  v.querySelector('#clear-birth')?.addEventListener('click', async () => {
    if (!confirm('Clear your birth data from this device?')) return;
    await saveSettings({ birthDate: '', birthTime: '', birthLat: '', birthLon: '' }); settingsView();
  });
  v.querySelector('#tz').addEventListener('change', async (e) => { await saveSettings({ tz: e.target.value }); toast('Time zone saved'); });
  v.querySelector('#goal').addEventListener('change', async (e) => { await saveSettings({ goal: Math.max(0, +e.target.value || T.DEFAULT_GOAL) }); toast('Goal saved'); });
  v.querySelector('#int').addEventListener('change', async (e) => { await saveSettings({ interests: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) }); toast('Saved'); });
  v.querySelectorAll('[data-seg]').forEach((g) => g.querySelectorAll('button').forEach((b) => b.addEventListener('click', async () => {
    let val = b.dataset.v;
    if (g.dataset.seg === 'writing') val = val === 'true';
    await saveSettings({ [g.dataset.seg]: val });
    settingsView();
  })));
  v.querySelector('#exp').addEventListener('click', () => doExport(true));
  v.querySelector('#imp').addEventListener('change', doImport);
  v.querySelector('#yimp').addEventListener('change', importYearFile);
  v.querySelector('#wipe').addEventListener('click', async () => {
    if (!confirm('Erase all logs, writing, photos, intentions and settings stored on this device? This cannot be undone. Export a backup first if you want one.')) return;
    await store.wipeAll(); await loadSettings(); toast('Erased'); settingsView();
  });
  renderMyQuotes(v.querySelector('#myq'));
  store.storageEstimate().then((e) => { if (e && e.usage != null) v.querySelector('#usage').textContent = `Using about ${(e.usage / 1048576).toFixed(1)} MB of browser storage on this device.`; });
}

// ---------- your own quotations ----------
async function renderMyQuotes(el) {
  const all = await store.kvGet('my-quotes', []);
  const list = all.filter((q) => !q.removed);
  el.innerHTML = `<p class="label">Your quotations</p>
    <p class="small">Add quotations you have read yourself. They join the daily rotation from the next day that has not shown a quote yet. Please copy the words exactly from the book or poem.</p>
    ${list.map((q) => `<div class="myq" data-qid="${esc(q.id)}"><blockquote>${esc(q.text).split(' / ').join('<br>')}</blockquote><p class="tiny">${esc([q.by, q.source, q.ref].filter(Boolean).join(' · '))} <button class="b-link" data-qdel>Remove</button></p></div>`).join('')}
    <div class="myq-form">
      <label class="tiny">Quotation<textarea id="q-text" rows="3" placeholder="Line breaks are kept"></textarea></label>
      <label class="tiny">Author<input type="text" id="q-by"></label>
      <label class="tiny">Book, poem or essay<input type="text" id="q-src" placeholder="Title, and collection if a poem"></label>
      <label class="tiny">Page or link (optional)<input type="text" id="q-ref"></label>
      <div class="btn-row"><button class="btn" id="q-add">Add quotation</button></div>
    </div>`;
  const save = async (l) => { await store.kvSet('my-quotes', l); S.almanac.setMyQuotes(l); renderMyQuotes(el); };
  el.querySelectorAll('[data-qid]').forEach((row) => row.querySelector('[data-qdel]').addEventListener('click', async () => {
    if (!confirm('Remove this quotation? Days that already showed it keep it.')) return;
    save(all.map((q) => (q.id === row.dataset.qid ? { ...q, removed: today() } : q)));
  }));
  el.querySelector('#q-add').addEventListener('click', async () => {
    const text = el.querySelector('#q-text').value.trim().replace(/\r?\n/g, ' / ');
    const by = el.querySelector('#q-by').value.trim();
    if (!text || !by) { alert('Add the quotation and its author.'); return; }
    const ref = el.querySelector('#q-ref').value.trim();
    const q = { id: `mine-${Date.now().toString(36)}`, text, by, source: el.querySelector('#q-src').value.trim(), added: today() };
    if (/^https:\/\//.test(ref)) q.url = ref; else if (ref) q.ref = ref;
    await save([...all, q]);
    toast('Quotation added');
  });
}

// ---------- router ----------
async function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [p0, p1, p2] = h.split('/');
  window.scrollTo(0, 0);
  Breath.leave(); // never leave a breath session or preview playing on another page
  try {
    if (!p0 || p0 === 'today') { shell('today'); S.renderedToday = today(); return await dayView(today()); }
    if (p0 === 'day' && /^\d{4}-\d\d-\d\d$/.test(p1)) { shell('today'); return await dayView(p1); }
    if (p0 === 'week') { S.almanacTab = '#/week'; shell('almanac'); return await weekView(p1 && /^\d{4}-\d\d-\d\d$/.test(p1) ? mondayOf(p1) : mondayOf(today())); }
    if (p0 === 'almanac') {
      S.almanacTab = '#/almanac'; shell('almanac');
      const [yy, mm] = (p1 || today().slice(0, 7)).split('-').map(Number);
      return await monthView(yy, mm);
    }
    if (p0 === 'journal') { shell('journal'); return await journalView(); }
    if (p0 === 'goals') { shell('journal'); return await Goals.view($view(), topbar(), today(), p1); }
    if (p0 === 'annual') { shell('journal'); return await annualView(+p1, p2); }
    if (p0 === 'year') { shell('journal'); return await yearView(+p1 || parseKey(today()).y); }
    if (p0 === 'sky') { shell('sky'); return skyView(); }
    if (p0 === 'breath') { shell('breath'); return await Breath.view($view(), { topbar: topbar(), technique: p1, minutes: p2 }); }
    if (p0 === 'settings') { shell(''); return settingsView(); }
    location.hash = '#/today';
  } catch (e) {
    console.error(e);
    $view().innerHTML = `${topbar()}<p>Something went wrong drawing this page.</p><pre class="tiny" style="white-space:pre-wrap">${esc(e.stack || e)}</pre>`;
  }
}

// Bring older records up to date, without losing anything. Safe to run every start.
//  - training activities that an earlier parser dropped are recovered from the text as typed
//  - a single daily mood becomes the day's first check-in (with no invented time)
async function migrate() {
  for (const r of await store.allDays()) {
    const patch = {};
    if (r.trackRaw) {
      const t = T.parseLine(r.trackRaw);
      if ((t.train || []).length > ((r.track && r.track.train) || []).length) patch.track = { ...(r.track || {}), train: t.train };
    }
    Object.assign(patch, Mood.migratePatch(r) || {});
    if (Object.keys(patch).length) await store.patchDay(r.key, patch);
  }
  await Goals.migrate(today());
}

async function boot() {
  await loadSettings();
  await migrate().catch((e) => console.warn('migrate', e));
  const localYears = (await store.kvPrefix('year:')).map((r) => r.v);
  S.almanac = await new Almanac((url) => fetch(url).then((r) => { if (!r.ok) throw new Error(url); return r.json(); })).init(localYears);
  S.almanac.setMyQuotes(await store.kvGet('my-quotes', []));
  S.feelings = await Mood.loadFeelings().catch((e) => { console.warn(e); return null; });
  window.addEventListener('hashchange', route);
  // If the app stays open past midnight, or reopens on a new day, show the new day.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && S.renderedToday && S.renderedToday !== today() && /^#?\/?(today)?$/.test(location.hash.replace('#', ''))) route();
  });
  await route();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
  }
}
boot();

function listText(items) {
  return items.map((t, i) => (i === 0 ? t : t.charAt(0).toLowerCase() + t.slice(1))).join(', ');
}
