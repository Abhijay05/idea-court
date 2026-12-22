// End-to-end server tests with a fake Jira and fake AI. No network, no quota.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeApp } from '../src/app.js';
import { memoryKvs } from '../src/services/store.js';
import { issueToRecord, adfToText, PROPERTY, SAMPLE_LABEL } from '../src/services/evidence.js';
import { fakeJira } from '../scripts/lib/fake-jira.mjs';

const run = async (app, view, acc) => {
  for (let i = 0; i < 80 && (view.waiting || view.phase === 'openings' || view.phase === 'replies'); i++) view = await app.advance({ trialId: view.id }, acc);
  return view;
};

test('sample company: confirm first, no duplicates, remove only ours', async () => {
  const jira = fakeJira();
  const app = makeApp({ client: jira, kvs: memoryKvs() });
  jira.addReal('ICS', 'A real issue someone made');
  jira.addReal('ICS', 'Real issue with our label but no property', null);
  jira.issues.at(-1).fields.labels.push(SAMPLE_LABEL);
  await assert.rejects(app.loadSample({ projectKey: 'ICS' }), /confirm/);
  const p = await app.previewSample({ projectKey: 'ICS' });
  assert.equal(p.toCreate, 24);
  const first = await app.loadSample({ projectKey: 'ICS', confirm: true });
  assert.equal(first.created, 24);
  assert.equal(first.keyMap['PAY-88'] !== undefined, true);
  const second = await app.loadSample({ projectKey: 'ICS', confirm: true });
  assert.equal(second.created, 0);
  assert.equal(jira.issues.length, 26);
  const removed = await app.removeSample({ projectKey: 'ICS', confirm: true });
  assert.equal(removed.deleted, 24);
  assert.equal(jira.issues.length, 2); // the real issue and the label-only issue survive
});

test('Jira issues become records; figures only come from our property', () => {
  const r = issueToRecord({ key: 'X-1', fields: { summary: 'S', labels: [SAMPLE_LABEL], status: { name: "Won't do", statusCategory: { key: 'done' } },
    description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }] } },
  properties: { [PROPERTY]: { type: 'project', actualWeeks: 13, budget: 'lots', sampleKey: 'PAY-88' } } });
  assert.deepEqual([r.status, r.actualWeeks, r.budget, r.text, r.sample], ['Cancelled', 13, undefined, 'Hello', true]);
  assert.equal(adfToText(null), '');
});

test('a rules-only trial runs end to end on the sample, with the Rovo actions', async () => {
  const jira = fakeJira();
  const app = makeApp({ client: jira, kvs: memoryKvs() });
  const { keyMap } = await app.loadSample({ projectKey: 'ICS', confirm: true });
  const boot = await app.bootstrap({}, 'acc1');
  assert.equal(boot.user, 'Test User');
  assert.equal(boot.aiConfigured, false);
  let v = await app.newTrial({ projectKey: 'ICS' }, 'acc1');
  assert.equal(v.mode, 'rules');
  assert.match(v.modeNote, /No AI key/);
  v = await app.intake({ trialId: v.id, words: 'Self-service billing portal so customers manage invoices and cards. 6 weeks, $40,000, Payments team.' }, 'acc1');
  assert.equal(v.pitch.weeks, 6);
  v = await app.start({ trialId: v.id, pitch: boot.samplePitch }, 'acc1');
  v = await run(app, v, 'acc1');
  assert.equal(v.phase, 'defence');
  assert.ok(!('scratch' in v));
  v = await app.defend({ trialId: v.id, defence: { department: 'Legal', text: 'Finished review', link: keyMap['LEG-52'] } }, 'acc1');
  v = await run(app, v, 'acc1');
  assert.equal(v.points.Legal.status, 'withdrawn');
  v = await app.rest({ trialId: v.id }, 'acc1');
  v = await run(app, v, 'acc1');
  assert.equal(v.phase, 'done');
  assert.ok(v.verdict.gaps.length > 0);
  await assert.rejects(app.advance({ trialId: v.id }, 'someone-else'), /not found/);

  const gaps = await app.createGapTasks({ trialId: v.id, confirm: true }, 'acc1');
  assert.equal(gaps.created.length, v.verdict.gaps.length);
  assert.deepEqual((await app.createGapTasks({ trialId: v.id, confirm: true }, 'acc1')).created, gaps.created); // no duplicates

  const ok = await app.checkClaim({ statement: `${keyMap['PAY-88']} took 13 weeks` });
  assert.match(ok, /SUPPORTED/);
  assert.doesNotMatch(ok, /NOT SUPPORTED/);
  assert.match(await app.checkClaim({ statement: `${keyMap['PAY-88']} took 9 weeks` }), /NOT SUPPORTED/);
  assert.match(await app.findWitnesses({ idea: 'billing portal invoices' }), /I took 13/);
  assert.match(await app.getTrial({}, 'acc1'), /Legal \[withdrawn\]/);
  assert.match(await app.getTrial({}, 'nobody'), /no trials/);
});

test('privacy: AI only for sample data unless an admin opts in; 5 AI trials a day', async () => {
  const jira = fakeJira();
  const kvs = memoryKvs();
  const fetch = async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{}' }] } }] }) });
  const app = makeApp({ client: jira, kvs, keys: { gemini: 'k' }, fetch });
  jira.addReal('REAL', 'Secret real project');
  await app.loadSample({ projectKey: 'ICS', confirm: true });
  jira.addReal('ICS', 'Real issue mixed into the sample project');
  const real = await app.newTrial({ projectKey: 'REAL' }, 'a');
  assert.equal(real.mode, 'rules');
  assert.match(real.modeNote, /admin/);
  const s = await app.newTrial({ projectKey: 'ICS' }, 'a');
  assert.equal(s.mode, 'ai');
  const sent = kvs.map.get(`records:${s.id}:0`);
  assert.ok(sent.every((r) => r.sample), 'only sample records may reach the AI');
  for (let i = 0; i < 4; i++) await app.newTrial({ projectKey: 'ICS' }, 'a');
  const sixth = await app.newTrial({ projectKey: 'ICS' }, 'a');
  assert.equal(sixth.mode, 'rules');
  assert.match(sixth.modeNote, /5 AI trials/);
  await app.setAiForRealProjects({ on: true });
  assert.equal((await app.bootstrap({}, 'a')).settings.aiForRealProjects, true);
});
