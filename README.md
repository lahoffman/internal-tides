# Internal Tides

A personal celestial and seasonal almanac that lives on your phone. Every day it opens to a page woven from the actual sky over Northern California (the Moon's phase and sign, the season, the Wheel of the Year), with a theme, a quote, a journal prompt for your paper journal, a short practice, and rituals on new moons, full moons, eclipses and festivals. It also keeps a dead-simple daily log (calories, training, miles walked, hours worked) with a Monday-start weekly view, a bleeding Y/N button and an optional photo per day.

It is a static Progressive Web App: plain HTML, CSS and JavaScript, no build step, no server, no accounts, no analytics, no paid services.

## Privacy, in plain words

- **Everything personal stays in your browser on your device.** Birth data, anything typed, photos, the daily log and bleeding Y/N are stored in IndexedDB in the browser you use. Nothing is sent anywhere. The website itself (GitHub Pages) only serves the same public files to everyone and cannot see your data.
- **Your journal is on paper.** In-app writing is optional and can be turned off in Settings.
- **Browser storage is not encrypted storage.** Anyone with your unlocked phone could open it. It can also be lost if you clear site data, uninstall the home-screen app, or if the browser evicts it (the app asks for persistent storage to make that less likely).
- **Back up now and then:** Journal → Export backup writes one JSON file (including photos). Import it on a new phone or browser to restore. Keep that file somewhere private, and never commit it to this repo (it is in `.gitignore`).
- **The repository and the site are public.** Never put birth details, journal text or any other personal information in the code or content files. Birth data is entered only in the app's Settings.
- Data is per browser: Safari and a home-screen install on iPhone can have separate storage. Pick one and stick with it, or move data with export and import.

## Using it

- **Today**: the daily page, kept reflective. The day's ledger holds bleeding Y/N, a photo, **Mood** check-ins (tap *+ Check in* as often as you like; each is timed, and can be edited or deleted) and **Gratitude** (up to three short notes). Feelings live in `content/mood/feelings.json`.
- **Almanac → Week** (the Month | Week switch at the top of Almanac; the tab remembers which you used last): log each day in your shorthand, `2000. 2 climb, handstands [5] -8-` (calories. training [miles walked] -hours worked-; activities are comma-separated, with or without hours), or in boxes (Settings → The tracker). Each day also has Morning and Evening stretch checkboxes with optional stretching hours, kept apart from training hours. Then the sums, the projected weekly calories (recorded days plus each unrecorded day at the weekly reference divided by seven) and its signed difference from the weekly reference, **Trends** (one metric at a time, daily / weekly / monthly; unrecorded days are never counted as zero), and how the week felt.
- **Journal**: Reflections (export/import, the year flow, lunar intentions, days with words, feelings or photos) and **Goals & Intentions**, with these views: **Day** (up to three intentional actions you write yourself, and that day's planned practices grouped by category, their contents folded until tapped), **Weekly** (weekly goals, and a Monday-to-Sunday plan: place practices from your library on any days, move them, remove them from a day, or start from last week's plan; each practice with a weekly frequency shows how many are planned beside it, as guidance only), **Practices** (your own library of named sets of activities, each with a category, optional description, items with notes, weekly frequency, usual length and the goals it supports; create, edit, duplicate, archive or delete; editing a practice changes its future days while past and completed days keep what they held), Monthly, Yearly (yearly intentions, goals by category and subcategory, their milestones and recurring steps), a Goal Calendar kept apart from the Almanac, a Timeline, and the Life Wheel. Nothing is scored, ranked or streaked, nothing fills itself in, and goals stay out of the day's ledger (only the year's intentions appear there, folded).
- **Almanac → Month**: month calendar with moon phases, quarters, eclipses, festivals, your birthday, and dots for bleeding, photos and writing.
- **Breath**: the Breath Center, a breathing timer with gentle cues at each phase change and background music. See below.
- **Sky**: your natal chart and wheel, aspects, and upcoming personal transits, once birth data is entered in Settings.

Install on iPhone: open the site in Safari → Share → Add to Home Screen. It works offline after the first visit. There are no notifications (iOS web apps make them unreliable, and the app does not need them).

## Run it locally

```sh
cd internal-tides
python3 -m http.server 8000
# open http://localhost:8000
```

Any static file server works. ES modules and the service worker need `http://`, not `file://`.

## Deploy to GitHub Pages

1. Push this repository to GitHub (`git push -u origin main`).
2. On GitHub: Settings → Pages → Build and deployment → Source: *Deploy from a branch*, Branch: `main`, folder `/ (root)`. Save.
3. After a minute the site is at `https://<username>.github.io/internal-tides/`.

After changing files, bump `VERSION` in `sw.js` so phones pick up the new version (they update in the background and show it on the next open).

## How the sky is calculated

- [Astronomy Engine](https://github.com/cosinekitty/astronomy) v2.1.19 by Don Cross (MIT licence), vendored in `vendor/astronomy.js`. It is accurate to well under an arcminute for these purposes and runs entirely on the device.
- Moon phases, quarter times, solstices and equinoxes, lunar eclipses and global solar eclipses are searched directly. Eclipse times are the moment of greatest eclipse. Visibility notes in the 2027 file were checked for the Santa Cruz Mountains.
- Signs are **tropical** (true ecliptic of date). Sign ingresses and retrograde stations are found by daily sampling and bisection.
- The constellation the Moon actually stands in (IAU boundaries) is shown next to the sign, since the two differ.
- Times are shown in the timezone in Settings (default `America/Los_Angeles`, daylight time handled through the browser's timezone database). A day's phase is the quarter event that falls on that local date, otherwise the phase at local noon.
- **Wheel of the Year**: Yule, Ostara, Litha and Mabon use the astronomical solstice and equinox dates. Imbolc, Beltane, Lammas and Samhain use the conventional dates (Feb 1, May 1, Aug 1, Oct 31); the astronomical midpoints are noted on those pages.
- Full moon names are the traditional North American ones, with the Harvest Moon as the full moon nearest the September equinox, the Hunter's Moon the one after it, and a second full moon in a calendar month called a Blue Moon.
- **Natal chart**: tropical zodiac, **whole-sign houses**, mean lunar node, Ascendant and Midheaven from local sidereal time. Chiron is not included (not supported by the library). If the Ascendant is within a degree of a sign boundary the app says so, because a few minutes of birth time would change every house.
- **Chart readings** (`content/library/interpretations.json`, written for this app): one shared library of paragraphs for each planet in each sign and house, plus each aspect, following common modern psychological astrology. Every reading shows its traditional keywords so you can compare it with any book you trust; edit the file to change any reading. Everyone's chart is calculated on their own device and picks out its own combinations, so nothing is fetched online. "Copy my chart" on the Sky page copies placements and aspects (never birth date, time or place) for pasting into a conversation with an AI assistant if you want a fuller reading.
- Transits: slow planets (Jupiter to Pluto) aspecting personal points within 1°, the Sun crossing natal points, solar and lunar returns, and new or full moons and eclipses close to natal points. Astrology here is offered as symbolism and reflection, never prediction.

## How the daily content works

Nothing ends in 2027. Every date, in any year, gets a complete page.

1. **The library** (`content/library/*.json`): themes, journal prompts (with a deeper follow-up and a gentler alternative), practices, verified quotes, affirmations, phase, sign and season lines, local Santa Cruz Mountains nature notes, moon rituals for every sign, eclipse rituals, the eight festivals and the annual pages (year start, midyear, year end, birthday, solar return).
2. **The composer** (`js/content.js`) picks for each day from the library using the actual sky: the lunar arc (begin, build, illumine, release), the Moon's sign and element, and the season (blending into the next season near a solstice or equinox). Within a year nothing repeats until its pool is used up, and nothing repeats on consecutive days. Choices are deterministic: a date shows the same page as long as the library files stay the same. Adding or reordering library entries can move later picks, so the app pins each day's quote on the device once it has been shown. The blend between seasons affects only the season sentence; themes, prompts, practices and quotes switch on the solstice or equinox itself. A few phase sentences are skipped on days they would be wrong ("thin crescent" for a Moon more than 30% lit, "tonight" for a new or full moon before 5 am).

   **Anatomy of today** (`js/anatomy.js`) is a collapsed panel under each day's reading. It lists the calculated ingredients of the day (phase, the Moon's sign and when it changes, the Moon's house in your chart, season, the Sun's sign, the lunar cycle, the next solstice, equinox or eclipse, and slow planets within 1° of your natal points with the dates each window begins, is closest and ends). Each is marked "in today's reading" or "also in the sky". It holds no meanings of its own: keywords come from `interpretations.json`, `phases.json` and `seasons.json`.
3. **Year files** (`content/years/YYYY.json`, optional): hand-written overrides on top. They can set a full-moon release theme, a note for an eclipse, or replace a whole day. 2026 and 2027 include the release themes and eclipse notes from the 2027 almanac reference.

### Adding or refreshing a year

At the end of each year the app shows "The year is turning" on the Today page (from mid-December). That flow walks through a year-end reflection, a backup, a summary of next year's sky and a template for next year's file. You can import a filled-in year file right in the app (it is stored on the device only), or add it to the repo so it ships with the site:

```sh
node tools/make-year.mjs 2028      # writes content/years/2028.json and updates index.json
# edit the file: fill only the fields you want, leave the rest empty
node tools/validate.mjs            # checks everything
```

Add new files to the `PRECACHE` list in `sw.js` and bump `VERSION`. Extending the library itself (more prompts, themes or practices) works the same way: edit the JSON and run the validator.

### The validator

`node tools/validate.mjs` (Node 18+, no install needed) checks the library for duplicates, missing fields, unanswerable prompts, shadow prompts without a gentle alternative, quote sourcing and ritual structure; scans every ritual and practice for cat-unsafe items (essential oils, toxic plants, unattended flames, incense, sharp objects); compares year files with the calculated sky; renders every day from 2026-12-20 through the year after the last year file; and reports how much repeats in each year.

## Content rules

- **Quotes are never invented.** Only quotations checked against a source are shown, each with its author and work; lines written for the app and the app's own translations stay in the file but are never shown as quotes. A quotation does not come back within about 60 days. You can add your own in Settings → Your quotations; they stay on your device.
- **Cat-safe rituals.** No essential oils, toxic plants (lilies, eucalyptus and others), unattended or open flames, smoke, incense, or sharp objects. Candles are flameless or battery.
- **Eclipses:** never look at the Sun without certified ISO 12312-2 eclipse glasses or a pinhole projector. Lunar eclipses are safe to watch.
- No streaks, scores or gamification. The daily log is plain data you asked for, with no judgment attached.
- Shadow-work prompts can be shown gentle first, as written, or turned off in Settings.

## Breath Center

Pick a technique, adjust the rhythm, choose a sound and a length, and tap **Begin session**. A cue (soft click, wooden tap, bell, singing bowl, or none) sounds at every phase change, so you can breathe with your eyes closed. The orb grows on inhales, rests on holds, and shrinks on exhales. Tap the screen for minimal mode.

- Your last setup is remembered. **Save this setup** keeps a named pattern (e.g. "5 min · circular breath · 8:4:8:4") as a one-tap chip at the top. Saved setups are part of the Journal backup; personal audio files are not.
- **Techniques** live in `content/breath/techniques.json`. Add one by adding an entry there (phases of type `in`, `in2`, `out`, `out2`, `hold`, `rest`, `custom`); no code changes. Practices in `content/library/practices.json` with `"breath": "<technique id>"` get an *Open in Breath Center* button on the day page.
- **Soundscapes**: see `audio/README.md`. Public tracks go in `audio/` and `audio/soundscapes.json`. Personal or purchased tracks (like an iTunes `.m4a`) go in through *Add a track from this phone*, are stored only on the device, and are never committed.
- **Second pulse** (optional): a soft, low tick every second within each phase, on the same clock as the cues. A phase change plays only its cue. It has its own level, always quieter than the cues.
- **Timing**: every cue is scheduled on the Web Audio clock, a couple of seconds ahead, and the orb and countdowns read the same clock, so nothing drifts over a long session. Pause freezes that clock, so resume continues exactly where you were. "Finish the last breath" (default) rounds the session up to whole breaths; "Exact time" stops on the minute.
- **iPhone limits**: iOS suspends web apps when the screen locks or you switch apps, so cues and music stop then. The app keeps the screen awake during a session (Screen Wake Lock) and pauses cleanly if iOS interrupts it; tap Resume. Cues are set to play even with the ring/silent switch on silent (iOS 17+); on older iOS, turn the switch off. Audio only ever starts from a tap.

## Files

```
index.html, manifest.webmanifest, sw.js   the app shell and offline support
css/style.css                             all styles (dark and parchment themes)
js/app.js                                 screens and routing
js/breath.js, js/breath-engine.js         Breath Center page, and its timer and sounds
js/mood.js                                mood check-ins (feelings wheel) and gratitude in the day's ledger
js/trends.js                              Trends charts on the Week page
js/goals.js                               Journal → Goals & Intentions (views, sheets, practices, weekly plan)
js/goal-model.js                          Goals data: records, schedules, occurrences, migration, progress
js/goal-viz.js                            Life Wheel and timeline drawing
tools/test-goals.mjs                      Checks the Goals model with made-up records
tools/test-tracker.mjs                    Checks weekly calorie projection and stretching sums
js/astro.js                               sky calculations
js/natal.js                               natal chart and transits
js/content.js                             daily page composer
js/store.js                               IndexedDB storage, export and import
js/tracker.js                             daily log parsing and weekly sums
js/art.js                                 moon, constellation and chart drawings (SVG)
js/dates.js                               timezone-aware dates
content/                                  library and year files (content/breath: breathing techniques)
audio/                                    soundscapes for the Breath Center (public)
tools/                                    validator and year-file maker
vendor/astronomy.js                       Astronomy Engine (MIT)
fonts/                                    Cormorant Garamond, EB Garamond, Jost (SIL Open Font Licence)
```

## Credits

Astronomy Engine © Don Cross, MIT licence. Cormorant Garamond, EB Garamond and Jost are under the SIL Open Font Licence 1.1. Quotes are credited on the page where they appear.
