// Checks the weekly tracker sums with made-up numbers (run: node tools/test-tracker.mjs).
import assert from 'node:assert/strict';
import * as T from '../js/tracker.js';

// The example from the spec: 2,100 and 2,300 recorded, five days unrecorded.
const week = [T.parseLine('2100. 1 climb'), T.parseLine('2300.'), null, null, null, null, null];
const tot = T.sumWeek(week, 14000);
assert.equal(tot.daily, 2000);
assert.equal(tot.unrecorded, 5);
assert.equal(tot.projected, 14400);
assert.equal(tot.diff, 400);
assert.equal(T.signed(tot.diff), '+400');
assert.equal(T.signed(-250), '−250');
// A day with training but no calories is unrecorded for calories, not zero.
const t2 = T.sumWeek([T.parseLine('1 run'), ...Array(6).fill(null)], 14000);
assert.equal(t2.projected, 14000);
// Stretching: shorthand hours count as stretching, not exercise; the hours box wins over the shorthand.
const s = T.parseLine('1800. 2 climb, 0.5 stretch');
assert.equal(T.trainHours(s), 2);
assert.equal(T.stretchHours(s, null), 0.5);
assert.equal(T.stretchHours(s, { am: true, pm: false, h: 1 }), 1);
assert.equal(T.stretchHours(T.parseLine('2 climb'), { am: true, pm: true, h: null }), null, 'checking a box adds no hours');
const w = T.sumWeek([s, T.parseLine('1 stretching'), ...Array(5).fill(null)], 14000, [null, { am: true, h: null }]);
assert.equal(w.train, 2); assert.equal(w.stretch, 1.5); assert.ok(!w.types.has('stretch'));
assert.match(T.summaryLine(w), /stretch 1\.5$/);
console.log('tracker tests passed');
