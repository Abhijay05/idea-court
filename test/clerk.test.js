import test from 'node:test';
import assert from 'node:assert/strict';
import { makeContext } from '../src/engine/trial.js';
import { checkClaim, numbersIn, isRelevant } from '../src/engine/clerk.js';
import { compute, projectStats } from '../src/engine/stats.js';
import { runTool, searchRecords, keyFigures } from '../src/engine/tools.js';
import { checkStatement } from '../src/engine/statement.js';
import { witnessLines } from '../src/engine/witness.js';
import { records, pitch } from '../src/sample/company.js';

const ctx = makeContext(records);
const PAST = ['PAY-88', 'PAY-112', 'PAY-140'];
const codes = (r) => r.problems.map((p) => p.code);
const claim = (o) => ({ stance: 'object', text: 'Similar projects usually take longer.', citations: [], numbers: [], ...o });

test('a correct claim is upheld', () => {
  const r = checkClaim(claim({
    text: 'You said 6 weeks. 3 similar projects usually took 14 weeks; PAY-88 took 13.',
    citations: PAST,
    numbers: [
      { value: 3, unit: 'projects', statistic: 'count', recordKeys: PAST },
      { value: 14, unit: 'weeks', statistic: 'median', field: 'actualWeeks', recordKeys: PAST },
      { value: 13, unit: 'weeks', statistic: 'value', field: 'actualWeeks', recordKeys: ['PAY-88'] },
    ],
  }), ctx, pitch);
  assert.equal(r.verdict, 'upheld', JSON.stringify(r.problems));
  assert.equal(r.checked.length, 3);
});

test('a wrong number is struck', () => {
  const r = checkClaim(claim({ text: 'PAY-88 took 20 weeks.', citations: ['PAY-88'],
    numbers: [{ value: 20, unit: 'weeks', statistic: 'value', field: 'actualWeeks', recordKeys: ['PAY-88'] }] }), ctx, pitch);
  assert.equal(r.verdict, 'struck');
  assert.deepEqual(codes(r), ['wrong-number']);
});

test('a missing record is struck', () => {
  const r = checkClaim(claim({ text: 'PAY-999 overran badly.', citations: ['PAY-999'] }), ctx, pitch);
  assert.equal(r.verdict, 'struck');
  assert.ok(codes(r).includes('missing-record'));
});

test('an unrelated record is struck', () => {
  const r = checkClaim(claim({ text: 'HR-9 shows our projects run late.', citations: ['HR-9'] }), ctx, pitch);
  assert.equal(r.verdict, 'struck');
  assert.deepEqual(codes(r), ['unrelated-record']);
});

test('a number slipped into the text without a source is struck', () => {
  const r = checkClaim(claim({ text: 'PAY-88 shows these run 300% over.', citations: ['PAY-88'] }), ctx, pitch);
  assert.deepEqual(codes(r), ['unverified-number']);
});

test('a key named in the text must also be cited', () => {
  const r = checkClaim(claim({ text: 'Look at PAY-88 and PAY-112.', citations: ['PAY-88'] }), ctx, pitch);
  assert.deepEqual(codes(r), ['uncited-record']);
});

test('an objection needs evidence, and a figure needs its field', () => {
  assert.deepEqual(codes(checkClaim(claim({}), ctx, pitch)), ['no-evidence']);
  const r = checkClaim(claim({ text: 'PAY-171 cost 9000.', citations: ['PAY-171'],
    numbers: [{ value: 9000, statistic: 'value', field: 'actualCost', recordKeys: ['PAY-171'] }] }), ctx, pitch);
  assert.deepEqual(codes(r), ['cannot-check']);
});

test('rounded figures pass, pitch figures need no source', () => {
  const r = checkClaim(claim({ text: 'You asked for $40,000. Similar projects usually cost about $76k.', citations: PAST,
    numbers: [{ value: 76000, unit: 'usd', statistic: 'median', field: 'actualCost', recordKeys: PAST }] }), ctx, pitch);
  assert.equal(r.verdict, 'upheld', JSON.stringify(r.problems));
});

test('withdrawing needs the linked record or a plan change', () => {
  const w = { stance: 'withdraw', text: 'I withdraw: LEG-52 is a finished review.', citations: ['LEG-52'] };
  assert.deepEqual(codes(checkClaim(w, ctx, pitch)), ['withdraw-without-evidence']);
  assert.equal(checkClaim(w, ctx, { ...pitch, linked: ['LEG-52'] }).verdict, 'upheld');
  assert.equal(checkClaim({ stance: 'withdraw', text: '14 weeks is realistic.', citations: [] }, ctx, { ...pitch, weeks: 14 }, { pitchChanged: true }).verdict, 'upheld');
});

test('garbage from the AI is struck, not crashed on', () => {
  for (const bad of [null, 'text', {}, { text: '' }, { text: 'x', numbers: [{ value: 'abc' }] }]) {
    assert.equal(checkClaim(bad, ctx, pitch).verdict, 'struck');
  }
});

test('numbersIn reads money, thousands and percent but skips keys', () => {
  assert.deepEqual(numbersIn('PAY-88 cost $71,000, about 71k, 69% over, in 13 weeks'), [71000, 71000, 69, 13]);
});

test('statistics', () => {
  const recs = PAST.map((k) => ctx.byKey.get(k));
  assert.equal(compute('median', { field: 'actualWeeks', records: recs }).value, 14);
  assert.equal(Math.round(compute('median_overrun_pct', { field: 'cost', records: recs }).value), 69);
  assert.equal(Math.round(compute('median_cost_per_week', { records: recs }).value), 5462);
  assert.equal(Math.round(compute('projected_cost', { records: recs, pitch: { weeks: 14 } }).value), 76462);
  assert.ok(compute('nonsense', {}).error);
  const s = projectStats(recs);
  assert.equal(s.medianActualWeeks, 14);
  assert.equal(s.medianCostPerWeek, 5462);
});

test('tools return relevant records with stats', () => {
  const r = runTool(ctx, pitch, { tool: 'search_records', query: 'billing portal', type: 'project' });
  const keys = r.records.map((x) => x.key);
  assert.ok(keys.includes('PAY-88') && !keys.includes('HR-9'));
  assert.ok(r.stats.count >= 3);
  assert.ok(searchRecords(ctx, pitch, { type: 'policy' }).some((x) => x.key === 'DOC-7'));
  assert.equal(runTool(ctx, pitch, { tool: 'get_record', key: 'pay-88' }).records[0].actualWeeks, 13);
  assert.ok(!isRelevant(ctx.byKey.get('OPS-12'), pitch));
});

test('check-claim on plain sentences', () => {
  assert.equal(checkStatement('PAY-88 took 13 weeks', [], ctx).verdict, 'supported');
  assert.equal(checkStatement('PAY-88 took 6 weeks to deliver and cost $71,000', [], ctx).verdict, 'supported'); // 6 = planned
  assert.equal(checkStatement('PAY-88 took 9 weeks', [], ctx).verdict, 'not supported');
  assert.equal(checkStatement('Billing projects take 14 weeks', PAST, ctx).verdict, 'supported');
  assert.equal(checkStatement('It took 5 weeks', [], ctx).verdict, 'cannot check');
  assert.equal(checkStatement('NOPE-1 took 5 weeks', [], ctx).verdict, 'cannot check');
});

test('witness lines come only from record fields', () => {
  assert.deepEqual(witnessLines(ctx.byKey.get('PAY-88')), ['I was planned for 6 weeks. I took 13.', 'My budget was $40,000. I cost $71,000.']);
  assert.deepEqual(witnessLines(ctx.byKey.get('LEG-52')), []);
});

test('every ready-made figure, copied exactly, passes the Clerk', () => {
  for (const p of [pitch, { ...pitch, weeks: 14 }]) {
    const figures = keyFigures(ctx, p);
    assert.ok(figures.length >= 10);
    for (const f of figures) {
      const text = `About ${f.value.toLocaleString('en-US')}.`;
      const r = checkClaim({ stance: 'object', text, citations: f.recordKeys.length ? f.recordKeys : ['DOC-7'],
        numbers: [{ value: f.value, unit: '', statistic: f.statistic, field: f.field, recordKeys: f.recordKeys }] }, ctx, p);
      assert.equal(r.verdict, 'upheld', `${f.label}: ${JSON.stringify(r.problems)}`);
    }
  }
  const labels = keyFigures(ctx, pitch).map((f) => `${f.label}=${f.value}`);
  assert.ok(labels.includes('number of projects the Payments team already has in progress=3'), labels.join('\n'));
  assert.ok(labels.includes('customers asking for "mobile alerts" (a different idea)=5'));
  assert.ok(labels.includes('customers asking for "a billing portal" (this idea)=2'));
});
