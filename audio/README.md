# Soundscapes

Background music for the Breath Center.

## Adding a track to the app (public)

1. Put the file in this folder, e.g. `audio/night-sea.mp3`. MP3 or M4A both work.
2. Add an entry to `soundscapes.json`:

```json
{ "id": "night-sea", "name": "Night sea", "file": "night-sea.mp3", "credit": "Recorded by me" }
```

3. Run `node tools/validate.mjs`, bump `VERSION` in `sw.js`, commit and push.

No app code changes are needed.

**Everything in this folder is public** once pushed to GitHub Pages. Only add audio you made yourself or have a licence to redistribute (for example CC0 or CC BY with credit).

## Personal tracks (private)

Purchased or copyrighted music (for example an iTunes `.m4a`) should **not** go in this folder. In the app, open Breath → Soundscape → *Add a track from this phone* and choose the file from Files / iCloud Drive. The app keeps a copy in this browser's storage on your device only. It is not uploaded and it is not included in backups, so you'd add it again on a new phone.

## Looping

Tracks loop for the whole session. The browser's built-in looping can leave a very short gap at the loop point, mostly with MP3s that have silence padded at the start or end. Tracks that are trimmed tight (or long tracks that end softly) loop best. The built-in *Celestial hum* is generated in the app and loops without any gap.

## Offline

A bundled track is saved for offline use the first time you play it. Tracks added from your phone are always available offline.
