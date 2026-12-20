#!/usr/bin/env node
// Create a year file for the optional hand-written layer of content.
//   node tools/make-year.mjs 2028            writes content/years/2028.json
//   node tools/make-year.mjs 2028 --tz America/Los_Angeles
// It lists every new moon, full moon and eclipse (with signs filled in) and
// leaves the personal fields empty. Then add the year to content/years/index.json,
// fill in what you like, and run `node tools/validate.mjs`.
// The app works without this file: every day already has a generated page.

import { writeFile, readFile, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { scaffoldYear } from '../js/content.js';
import { DEFAULT_TZ } from '../js/dates.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const year = Number(process.argv[2]);
const tzIdx = process.argv.indexOf('--tz');
const tz = tzIdx > 0 ? process.argv[tzIdx + 1] : DEFAULT_TZ;
if (!Number.isInteger(year) || year < 1900 || year > 2200) {
  console.error('Usage: node tools/make-year.mjs <year> [--tz Area/City]');
  process.exit(1);
}
const out = path.join(root, 'content', 'years', `${year}.json`);
try { await access(out); console.error(`${out} already exists; not overwriting.`); process.exit(1); } catch {}
await writeFile(out, JSON.stringify(scaffoldYear(year, tz), null, 2) + '\n');

const idxPath = path.join(root, 'content', 'years', 'index.json');
const idx = JSON.parse(await readFile(idxPath, 'utf8'));
if (!idx.years.includes(year)) { idx.years.push(year); idx.years.sort((a, b) => a - b); }
await writeFile(idxPath, JSON.stringify(idx) + '\n');
console.log(`Wrote content/years/${year}.json and added ${year} to index.json.`);
console.log('Remember to add the new file to the PRECACHE list in sw.js and bump VERSION.');
