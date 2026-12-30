// Checks the Goals data model with made-up records (run: node tools/test-goals.mjs).
import * as M from '../js/goal-model.js';
import assert from 'node:assert/strict';
const mem = new Map();
const kv = { get: async (k, f) => (mem.has(k) ? structuredClone(mem.get(k)) : f), set: async (k, v) => mem.set(k, structuredClone(v)),
  prefix: async (p) => [...mem].filter(([k]) => k.startsWith(p)).map(([k, v]) => ({ k, v: structuredClone(v) })) };
// legacy fixture (made-up)
mem.set('goal-cats', [{ id: 'c1', name: 'Alpha' }, { id: 'c2', name: 'Beta' }]);
mem.set('goals:2027', [{ id: 'g1', title: 'Test goal one', desc: 'd', cat: 'c1', done: false }, { id: 'g2', title: 'Test goal two', cat: 'c2', done: true, doneDate: '2027-01-03', reflection: 'r' }]);
assert.equal(await M.migrate(kv, '2027-01-10'), 2);
assert.equal(await M.migrate(kv, '2027-01-10'), 0, 'idempotent');
let D = await M.load(kv);
assert.equal(D.goals.length, 2); assert.equal(D.goals[1].status, 'completed'); assert.equal(D.goals[1].completed, '2027-01-03');
assert.ok(D.cats.every((c) => Array.isArray(c.subs) && c.color !== undefined));
assert.ok(mem.has('goals:2027'), 'legacy kept');
// delete a migrated goal; re-running after "import of an old backup" must not resurrect it
D.goals = D.goals.filter((g) => g.id !== 'g1'); await M.save(kv, D, ['goals']);
mem.set('goals:2027', [...mem.get('goals:2027'), { id: 'g3', title: 'Added in old version', done: false }]);
assert.equal(await M.migrate(kv, '2027-01-10'), 1);
D = await M.load(kv); assert.deepEqual(D.goals.map((g) => g.id).sort(), ['g2', 'g3']);

// micro with weekly schedule Mon/Wed from 2027-01-04 (Mon)
const T0 = '2027-01-04';
const m = { id: 'm1', goal: 'g3', title: 'practice', created: T0, status: 'active', statusLog: [] };
M.editSchedule(m, { type: 'weekly', days: [1, 3] }, T0);
D.micro.push(m);
let occ = M.occurrences(D, '2027-01-01', '2027-01-31');
assert.deepEqual(occ.map((o) => o.date), ['2027-01-04', '2027-01-06', '2027-01-11', '2027-01-13', '2027-01-18', '2027-01-20', '2027-01-25', '2027-01-27']);
// complete some, skip one, move one
M.setOcc(D, 'm1', '2027-01-04', { state: 'done' }, '2027-01-04');
M.setOcc(D, 'm1', '2027-01-06', { state: 'skipped' }, '2027-01-06');
M.setOcc(D, 'm1', '2027-01-11', { move: '2027-01-12' }, '2027-01-10');
M.setOcc(D, 'm1', '2027-01-11', { state: 'done' }, '2027-01-12');
let p = M.practice(D, '2027-01-01', '2027-01-31', '2027-01-14', () => 'x').get('x');
// due before 01-14: 04 done, 06 skipped, 12(moved) done, 13 open => due 4, done 2, skipped 1, share 2/3
assert.deepEqual([p.due, p.done, p.skipped], [4, 2, 1]); assert.ok(Math.abs(p.share - 2 / 3) < 1e-9);
// schedule edit on 01-14 to Fridays only: history unchanged
M.editSchedule(m, { type: 'weekly', days: [5] }, '2027-01-14');
const p2 = M.practice(D, '2027-01-01', '2027-01-31', '2027-01-14', () => 'x').get('x');
assert.deepEqual(p2, p);
occ = M.occurrences(D, '2027-01-14', '2027-01-31').map((o) => o.date);
assert.deepEqual(occ, ['2027-01-15', '2027-01-22', '2027-01-29']);
// pause from 01-20: past unchanged, future gone
M.setStatus(m, 'paused', '2027-01-20');
assert.deepEqual(M.occurrences(D, '2027-01-14', '2027-01-31').map((o) => o.date), ['2027-01-15']);
assert.deepEqual(M.practice(D, '2027-01-01', '2027-01-19', '2027-01-20', () => 'x').get('x').due, 5);
// parent paused also stops
M.setStatus(m, 'active', '2027-01-25');
assert.deepEqual(M.occurrences(D, '2027-01-25', '2027-01-31').map((o) => o.date), ['2027-01-29']);
const g3 = D.goals.find((g) => g.id === 'g3'); M.setStatus(g3, 'archived', '2027-01-26');
assert.deepEqual(M.occurrences(D, '2027-01-25', '2027-01-31').map((o) => o.date), []);
// archived history remains
assert.equal(M.occurrences(D, '2027-01-01', '2027-01-13').filter((o) => o.state === 'done').length, 2);
// monthly nth and day 31
assert.ok(M.plannedBySchedule({ type: 'monthly', monthly: { mode: 'nth', nth: 1, wd: 1 } }, '2027-02-01'));
assert.ok(!M.plannedBySchedule({ type: 'monthly', monthly: { mode: 'nth', nth: 1, wd: 1 } }, '2027-02-08'));
assert.ok(M.plannedBySchedule({ type: 'monthly', monthly: { mode: 'nth', nth: -1, wd: 7 } }, '2027-02-28'));
assert.ok(M.plannedBySchedule({ type: 'monthly', monthly: { mode: 'day', day: 31 } }, '2027-02-28'));
assert.ok(!M.plannedBySchedule({ type: 'daily', end: '2027-02-01' }, '2027-02-02'));
// once + accomplishments
const o1 = { id: 'm2', goal: 'g2', title: 'milestone', created: '2027-01-02', status: 'active' };
M.editSchedule(o1, { type: 'once', date: '2027-01-08' }, '2027-01-02'); D.micro.push(o1);
M.setOcc(D, 'm2', '2027-01-08', { state: 'done' }, '2027-01-09');
const acc = M.accomplishments(D, '2027-01-01', '2027-01-31', (g) => g.cat, (mm) => M.catOf(D, mm).cat);
assert.equal(acc.get('c2').goals.length, 1); assert.equal(acc.get('c2').milestones.length, 1);
assert.ok(!acc.has('c1'));
// daily practice: today's open occurrence not counted
D.goals.push({ id: 'g4', title: 't', cat: 'c1', status: 'active', statusLog: [] }); const d1 = { id: 'm3', goal: 'g4', title: 'daily', created: '2027-03-01', status: 'active' }; M.editSchedule(d1, { type: 'daily' }, '2027-03-01'); D.micro.push(d1);
assert.equal(M.practice(D, '2027-03-01', '2027-03-31', '2027-03-03', (x) => x.id).get('m3').due, 2);
console.log('model tests passed');
M.setOcc(D, 'm3', '2027-03-05', { state: 'done' }, '2027-03-03');
assert.deepEqual((({ due, done }) => [due, done])(M.practice(D, '2027-03-01', '2027-03-31', '2027-03-03', (x) => x.id).get('m3')), [3, 1]);
console.log('done-early counted');
// practices: edits don't rewrite the past
const P = { id: 'p1', name: 'Set A', cat: 'c1', items: [{ id: 'x', text: 'one' }], status: 'active' };
const E = [{ id: 'e1', pid: 'p1', date: '2027-01-04' }, { id: 'e2', pid: 'p1', date: '2027-01-06', done: true }, { id: 'e3', pid: 'p1', date: '2027-01-08' }];
assert.ok(M.freezeEntries(E, P, '2027-01-07'));
P.name = 'Set A, revised'; P.items.push({ id: 'y', text: 'two' });
assert.equal(M.entryView(E[0], [P]).name, 'Set A'); assert.equal(M.entryView(E[0], [P]).items.length, 1);
assert.equal(M.entryView(E[1], [P]).name, 'Set A');
assert.equal(M.entryView(E[2], [P]).name, 'Set A, revised');
const C = M.copyWeek(E, '2027-01-04', '2027-01-11', [P]);
assert.deepEqual(C.map((e) => e.date), ['2027-01-11', '2027-01-13', '2027-01-15']); assert.ok(C.every((e) => !e.done && !e.snap));
console.log('practice tests passed');
