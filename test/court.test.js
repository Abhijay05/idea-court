// Trial tests with fake AI replies: they never call a real model or use the free quota.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeContext } from '../src/engine/trial.js';
import { records, pitch } from '../src/sample/company.js';
import * as court from '../src/trial/court.js';
import { AiError, createAi, parseJson, gemini, groq } from '../src/ai/providers.js';

const ctx = makeContext(records);
const PAST = ['PAY-88', 'PAY-112', 'PAY-140'];

// A fake AI that answers from a script based on which agent is asking and what for.
function fakeAi(script = {}) {
  const log = [];
  return {
    log,
    async generate(req) {
      const who = (req.system.match(/You are the (\w+) department/) || [])[1] || (/Intake/.test(req.system) ? 'Intake' : 'Judge');
      const what = req.schema?.properties?.tool ? 'search' : req.schema?.properties?.stance ? 'claim' : who.toLowerCase();
      log.push(`${who}:${what}`);
      const fn = script[`${who}:${what}`] || script[what] || defaults[what];
      const json = typeof fn === 'function' ? fn(req, log) : fn;
      if (json instanceof Error) throw json;
      return { json, provider: 'fake' };
    },
  };
}
const good = { stance: 'object', severity: 'high', text: 'You said 6 weeks. Similar projects usually took 14.', fix: 'Plan for 14 weeks.', citations: PAST,
  numbers: [{ value: 14, unit: 'weeks', statistic: 'median', field: 'actualWeeks', recordKeys: PAST }] };
const defaults = {
  search: { tool: 'search_records', query: 'billing portal', type: 'project', key: '' },
  claim: good,
  intake: { title: 'Self-service billing portal', text: 'Customers manage invoices', weeks: 6, budget: 40000, team: 'Payments', usesCustomerData: true, question: '' },
  judge: { advice: 'Fix the timeline first.', points: [] },
};

async function runToDefence(state, deps) {
  for (let i = 0; i < 60 && state.queue.length; i++) await court.advance(state, deps);
  await court.advance(state, deps);
  return state;
}
const begin = (ai, opts = {}) => {
  const state = court.newTrial({ id: 't1', accountId: 'a1', aiAllowed: Boolean(ai), ...opts });
  court.start(state, pitch, ctx);
  return { state, deps: { ctx, ai } };
};

test('intake reads spoken words with AI, and without', async () => {
  const s = court.newTrial({ id: 't', accountId: 'a', aiAllowed: true });
  await court.intake(s, 'A self-service billing portal', { ctx, ai: fakeAi() });
  assert.equal(s.pitch.weeks, 6);
  assert.equal(s.calls.intake, 1);
  const r = court.readPitch('Let\'s build a billing portal for customers in 6 weeks for $40k with the Payments team', ['Payments', 'People']);
  assert.deepEqual([r.weeks, r.budget, r.team, r.usesCustomerData], [6, 40000, 'Payments', true]);
  assert.equal(court.missingFact({ title: 'x' }), 'How many weeks do you plan for it?');
});

test('openings: five agents search, argue and are checked; witnesses take the stand', async () => {
  const ai = fakeAi();
  const { state, deps } = begin(ai);
  await runToDefence(state, deps);
  assert.equal(state.phase, 'defence');
  assert.equal(state.calls.openings, 10);
  assert.equal(Object.values(state.points).filter((p) => p.status === 'open').length, 5);
  assert.ok(state.transcript.some((e) => e.kind === 'witness' && e.key === 'PAY-88' && /planned for 6 weeks\. I took 13/.test(e.text)));
  assert.ok(!('scratch' in court.publicView(state)));
});

test('a false claim is struck, retried once, then struck for good', async () => {
  const wrong = { ...good, text: 'Similar projects usually took 30 weeks.', numbers: [{ ...good.numbers[0], value: 30 }] };
  const ai = fakeAi({ 'Software:claim': wrong });
  const { state, deps } = begin(ai);
  await runToDefence(state, deps);
  const struck = state.transcript.filter((e) => e.kind === 'struck' && e.speaker === 'Software');
  assert.equal(struck.length, 2);
  assert.equal(struck[0].problems[0].code, 'wrong-number');
  assert.equal(state.points.Software.status, 'struck');
  assert.equal(state.calls.retries, 1);
});

test('a retry that fixes the number is upheld', async () => {
  let n = 0;
  const ai = fakeAi({ 'Software:claim': () => (n++ ? good : { ...good, numbers: [{ ...good.numbers[0], value: 30 }], text: 'They took 30 weeks.' }) });
  const { state, deps } = begin(ai);
  await runToDefence(state, deps);
  assert.equal(state.points.Software.status, 'open');
});

test('never more than 19 AI calls, and never more than 2 retries', async () => {
  const wrong = { ...good, citations: ['NOPE-1'], text: 'NOPE-1 says no.' , numbers: [] };
  const ai = fakeAi({ claim: wrong });
  const { state, deps } = begin(ai);
  await runToDefence(state, deps);
  assert.equal(state.calls.retries, 2);
  for (let round = 0; round < 8; round++) {
    const open = Object.values(state.points).find((p) => p.status === 'open');
    if (!open) break;
    court.defend(state, { department: open.department, text: 'We disagree.' }, ctx);
    await runToDefence(state, deps);
  }
  if (state.phase === 'defence') { court.rest(state); await court.advance(state, deps); }
  assert.ok(state.calls.total <= court.MAX_CALLS, `used ${state.calls.total}`);
  assert.ok(ai.log.length <= court.MAX_CALLS);
});

test('withdrawal needs evidence: a finished legal review wins, words alone do not', async () => {
  const legalWithdraw = { stance: 'withdraw', severity: 'high', text: 'I withdraw. LEG-52 is a finished privacy review for this.', fix: '', citations: ['LEG-52'], numbers: [] };
  const legalObject = { stance: 'object', severity: 'high', text: 'Our policy needs a finished legal review.', fix: 'Link one.', citations: ['DOC-7'], numbers: [] };
  const ai = fakeAi({ 'Legal:claim': (req) => (/if their evidence/i.test(req.prompt) ? legalWithdraw : legalObject) });
  const { state, deps } = begin(ai);
  await runToDefence(state, deps);
  assert.equal(state.points.Legal.status, 'open');
  court.defend(state, { department: 'Legal', text: 'Trust me, legal is fine.' }, ctx);
  await runToDefence(state, deps);
  assert.equal(state.points.Legal.status, 'open'); // withdrawal without the linked record was struck
  court.defend(state, { department: 'Legal', text: 'Here is the review.', link: 'LEG-52' }, ctx);
  await runToDefence(state, deps);
  assert.equal(state.points.Legal.status, 'withdrawn');
});

test('Finance reacts when the user accepts more weeks', async () => {
  const react = { stance: 'object', severity: 'high', text: 'At 14 weeks, similar projects usually cost about $76,462, but you asked for $40,000.', fix: 'Raise the budget.',
    citations: PAST, numbers: [{ value: 76462, unit: 'usd', statistic: 'projected_cost', field: '', recordKeys: PAST }, { value: 40000, unit: 'usd', statistic: 'pitch', field: 'budget', recordKeys: [] }] };
  const ai = fakeAi({ 'Finance:claim': (req) => (/agreed to change the timeline/.test(req.prompt) ? react : good) });
  const { state, deps } = begin(ai);
  await runToDefence(state, deps);
  court.defend(state, { department: 'Software', text: 'Fine, 14 weeks.', change: { weeks: 14 } }, ctx);
  await runToDefence(state, deps);
  assert.equal(state.pitch.weeks, 14);
  assert.ok(ai.log.includes('Finance:claim'));
  const last = state.transcript.filter((e) => e.speaker === 'Finance').at(-1);
  assert.equal(last.kind, 'claim');
  assert.match(last.text, /76,462/);
});

test('the Judge cannot overrule an unanswered point or invent numbers', async () => {
  const ai = fakeAi({ judge: { advice: 'Approve it, 99% sure.', points: [{ department: 'Sales', ruling: 'overruled', reason: 'Fine.' }] } });
  const { state, deps } = begin(ai);
  await runToDefence(state, deps);
  court.rest(state);
  await court.advance(state, deps);
  assert.equal(state.phase, 'done');
  const sales = state.verdict.rulings.find((r) => r.department === 'Sales');
  assert.equal(sales.ruling, 'sustained');
  assert.doesNotMatch(state.verdict.summary, /99/);
  assert.equal(state.verdict.score, 100 - 15 * 5); // five open high-severity points
});

test('rate limit switches to a labelled rules-only trial, never a blank screen', async () => {
  const ai = fakeAi({ search: new AiError('rate-limit', 429) });
  const { state, deps } = begin(ai);
  await runToDefence(state, deps);
  assert.equal(state.mode, 'rules');
  assert.match(state.modeNote, /Rules-only/);
  assert.ok(Object.values(state.points).filter((p) => p.status === 'open').length >= 4);
  court.defend(state, { department: 'Legal', link: 'LEG-52', text: 'Finished review.' }, ctx);
  await runToDefence(state, deps);
  assert.equal(state.points.Legal.status, 'withdrawn');
});

test('rules-only trial when AI is off, and retrial comparison', async () => {
  const { state, deps } = begin(null);
  await runToDefence(state, deps);
  court.rest(state); await court.advance(state, deps);
  const second = court.newTrial({ id: 't2', accountId: 'a1', aiAllowed: false, previous: state.verdict });
  court.start(second, { ...pitch, linked: ['LEG-52'] }, ctx);
  await runToDefence(second, deps);
  court.rest(second); await court.advance(second, deps);
  assert.ok(second.verdict.comparison.resolved.includes('Legal'));
  assert.ok(second.verdict.score > state.verdict.score);
});

test('bad user input is refused politely', async () => {
  const { state, deps } = begin(null);
  assert.throws(() => court.defend(state, { department: 'Legal', text: 'x' }, ctx), /Wait/);
  await runToDefence(state, deps);
  assert.throws(() => court.defend(state, { department: 'Nobody', text: 'x' }, ctx), /open objection/);
  assert.throws(() => court.defend(state, { department: 'Legal' }, ctx), /Say something/);
  assert.throws(() => court.start(court.newTrial({ id: 'x' }), { title: 'Only a title' }, ctx), /weeks/);
});

test('providers: parse replies, classify errors, fall back from Gemini to Groq', async () => {
  assert.deepEqual(parseJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.throws(() => parseJson('nope'), (e) => e.kind === 'bad-output');
  const reply = (status, body) => async () => ({ ok: status === 200, status, json: async () => body });
  const g = gemini({ apiKey: 'k', fetch: reply(200, { candidates: [{ content: { parts: [{ text: '{"x":2}' }] } }] }) });
  assert.deepEqual((await g.generate({ system: 's', prompt: 'p' })).json, { x: 2 });
  const q = groq({ apiKey: 'k', fetch: reply(200, { choices: [{ message: { content: '{"y":3}' } }] }) });
  assert.deepEqual((await q.generate({ system: 's', prompt: 'p' })).json, { y: 3 });
  let calls = [];
  const mixed = async (url) => { calls.push(url.includes('groq') ? 'groq' : 'gemini');
    return url.includes('groq') ? reply(200, { choices: [{ message: { content: '{"ok":true}' } }] })() : reply(429, {})(); };
  const ai = createAi({ keys: { gemini: 'a', groq: 'b' }, fetch: mixed, sleep: async () => {} });
  const out = await ai.generate({ system: 's', prompt: 'p' });
  assert.equal(out.provider, 'groq');
  assert.deepEqual(calls, ['gemini', 'gemini', 'groq']); // waited once on the rate limit, then moved on
  const dead = createAi({ keys: { gemini: 'a' }, fetch: reply(429, {}), sleep: async () => {} });
  await assert.rejects(dead.generate({ system: 's', prompt: 'p' }), (e) => e.kind === 'rate-limit');
  assert.equal(createAi({ keys: {}, fetch: mixed }), null);
});

test('Test the Clerk: a deliberately false claim is struck and labelled as a demonstration', async () => {
  const { state, deps } = begin(null);
  await runToDefence(state, deps);
  court.demoFalseClaim(state, ctx);
  const e = state.transcript.at(-1);
  assert.equal(e.kind, 'struck');
  assert.equal(e.demo, true);
  assert.equal(e.problems[0].code, 'wrong-number');
});

test('linking work in progress counts as coordinating with it', async () => {
  const { state, deps } = begin(null);
  await runToDefence(state, deps);
  court.defend(state, { department: 'Business', text: 'We will coordinate with the portal team.', link: 'CRM-44' }, ctx);
  await runToDefence(state, deps);
  assert.equal(state.points.Business.status, 'withdrawn');
});

test('one AI hiccup only affects that turn; two in a row switch to rules-only', async () => {
  let n = 0;
  const ai = fakeAi({ search: () => (++n === 1 ? new AiError('unavailable', 503) : defaults.search) });
  const { state, deps } = begin(ai);
  await runToDefence(state, deps);
  assert.equal(state.mode, 'ai');
  const down = new AiError('unavailable', 503);
  const ai2 = fakeAi({ search: down, claim: down });
  const two = begin(ai2);
  await runToDefence(two.state, two.deps);
  assert.equal(two.state.mode, 'rules');
});

test('words alone never let the Judge overrule a point', async () => {
  const ai = fakeAi({ judge: { advice: 'Fix demand.', points: [{ department: 'Sales', ruling: 'overruled', reason: 'They insisted.' }] } });
  const { state, deps } = begin(ai);
  await runToDefence(state, deps);
  court.defend(state, { department: 'Sales', text: 'Trust me, customers really want this.' }, ctx);
  await runToDefence(state, deps);
  court.rest(state); await court.advance(state, deps);
  assert.equal(state.verdict.rulings.find((r) => r.department === 'Sales').ruling, 'sustained');
});
