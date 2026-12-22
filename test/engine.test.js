import test from 'node:test';
import assert from 'node:assert/strict';
import { makeContext, runTrial, defend, compareTrials } from '../src/engine/trial.js';
import { DEPARTMENTS } from '../src/engine/rules.js';
import { records, pitch } from '../src/sample/company.js';

const ctx = makeContext(records);
const ids = (t) => t.objections.map((o) => o.id);

test('all five departments object to the sample pitch', () => {
  const t = runTrial(pitch, ctx);
  assert.deepEqual(t.silent, []);
  assert.equal(new Set(t.objections.map((o) => o.department)).size, DEPARTMENTS.length);
});
test('every objection cites records that exist', () => {
  for (const o of runTrial(pitch, ctx).objections) {
    assert.ok(o.evidence.length);
    for (const k of o.evidence) assert.ok(ctx.byKey.has(k));
  }
});
test('no records means no objections', () => assert.deepEqual(runTrial(pitch, makeContext([])).objections, []));
test('stays silent on time and cost with fewer than three similar projects', () => {
  const t = runTrial(pitch, makeContext(records.filter((r) => r.key !== 'PAY-88')));
  assert.ok(!ids(t).includes('software-timeline') && !ids(t).includes('finance-overrun'));
});
test('a different pitch gets a different trial', () => {
  const t = runTrial({ title: 'Mobile alerts for late deliveries', text: 'Push alerts when an order is delayed', weeks: 5, budget: 20000, team: 'Operations' }, ctx);
  assert.deepEqual(ids(t), []);
});
test('an off-strategy pitch is challenged by Business', () => {
  assert.ok(ids(runTrial({ title: 'Office plant watering rota' }, ctx)).includes('business-goal'));
});
test('legal accepts only a finished, relevant review', () => {
  const rule = (link) => defend(pitch, 'legal-data-review', { link }, ctx).ruling;
  assert.equal(rule('LEG-60'), 'sustained');
  assert.equal(rule('LEG-33'), 'sustained');
  assert.equal(rule('NOPE-1'), 'sustained');
  assert.equal(rule('LEG-52'), 'overruled');
});
test('a token change does not win the timeline point', () => {
  assert.equal(defend(pitch, 'software-timeline', { change: { weeks: 7 } }, ctx).ruling, 'sustained');
  assert.equal(defend(pitch, 'software-timeline', { change: { weeks: 14 } }, ctx).ruling, 'overruled');
});
test('accepting leaves the objection in place', () => {
  const r = defend(pitch, 'software-capacity', { accept: true }, ctx);
  assert.equal(r.ruling, 'accepted');
  assert.ok(ids(runTrial(r.pitch, ctx)).includes('software-capacity'));
});
test('retrial shows what improved', () => {
  const before = runTrial(pitch, ctx);
  const { pitch: better } = defend(pitch, 'legal-data-review', { link: 'LEG-52' }, ctx);
  const c = compareTrials(before, runTrial(better, ctx));
  assert.deepEqual(c.resolved, ['legal-data-review']);
  assert.equal(c.to - c.from, 15);
});
test('defending does not change the original pitch, and bad input is rejected', () => {
  const copy = structuredClone(pitch);
  defend(pitch, 'legal-data-review', { link: 'LEG-52' }, ctx);
  assert.deepEqual(pitch, copy);
  assert.throws(() => defend(pitch, 'software-timeline', { change: { linked: [] } }, ctx));
  assert.throws(() => runTrial({ title: ' ' }, ctx));
});
