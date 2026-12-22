// Runs one trial, one small step at a time. No Forge imports: the AI and the records are passed in.
// The browser calls advance() repeatedly; each call makes at most one AI call, so it stays far below Forge's 25-second limit.
import { AGENTS, DEPARTMENTS, SEVERITY_COST } from '../agents/personas.js';
import * as P from '../agents/prompts.js';
import { checkClaim, numbersIn } from '../engine/clerk.js';
import { runTool, summarize, keyFigures } from '../engine/tools.js';
import { witnessesFor } from '../engine/witness.js';
import { runTrial, EDITABLE } from '../engine/trial.js';

export const MAX_CALLS = 19;
export const CAPS = { intake: 1, openings: 10, retries: 2, replies: 5, verdict: 1 };
const PITCH_LIMITS = { weeks: [1, 260], budget: [0, 1e9] };

export function newTrial({ id, accountId, projectKey = '', aiAllowed = true, previous = null }) {
  return {
    id, accountId, projectKey, createdAt: new Date().toISOString(),
    mode: aiAllowed ? 'ai' : 'rules',
    modeNote: aiAllowed ? '' : 'AI is off for this project. Rules-only trial.',
    phase: 'intake', pitch: null, question: '',
    calls: { total: 0, intake: 0, openings: 0, retries: 0, replies: 0, verdict: 0 },
    queue: [], scratch: {}, points: {}, transcript: [], verdict: null,
    previous, // the last verdict of this user's previous trial, for the retrial comparison
    seq: 0,
  };
}

// ---------- helpers ----------
const say = (state, entry) => { state.transcript.push({ id: ++state.seq, ...entry }); };
const cites = (keys, ctx) => keys.map((k) => ({ key: k, title: ctx.byKey.get(k)?.title || '' }));
const upheldPoints = (state) => DEPARTMENTS.map((d) => state.points[d])
  .filter((p) => p && p.status === 'open').map((p) => ({ department: p.department, text: p.text }));

function canCall(state, category) {
  return state.mode === 'ai' && state.calls.total < MAX_CALLS && state.calls[category] < CAPS[category];
}

async function callAi(state, deps, category, request) {
  state.calls.total += 1;
  state.calls[category] += 1;
  return (await deps.ai.generate(request)).json;
}

function toRules(state, error) {
  state.mode = 'rules';
  state.modeNote = error?.kind === 'auth' ? 'The AI key was refused. Rules-only trial from here.' : error?.kind === 'rate-limit'
    ? 'The free AI limit was reached. Rules-only trial from here.'
    : 'The AI is unavailable right now. Rules-only trial from here.';
  say(state, { speaker: 'Court', kind: 'system', text: state.modeNote });
}

// Turns a validated pitch draft into a clean pitch. Unknown fields are ignored.
export function cleanPitch(draft = {}) {
  const num = (v, [lo, hi]) => { const n = Number(v); return Number.isFinite(n) && n > lo - 1 && n <= hi && n > 0 ? Math.round(n) : undefined; };
  const pitch = {
    title: String(draft.title || '').trim().slice(0, 120),
    text: String(draft.text || '').trim().slice(0, 1000),
    weeks: num(draft.weeks, PITCH_LIMITS.weeks),
    budget: num(draft.budget, PITCH_LIMITS.budget),
    team: String(draft.team || '').trim().slice(0, 60),
    usesCustomerData: Boolean(draft.usesCustomerData),
    linked: [...new Set((draft.linked || []).map(String))].slice(0, 20),
    mergedWith: [...new Set((draft.mergedWith || []).map(String))].slice(0, 20),
  };
  for (const k of Object.keys(pitch)) if (pitch[k] === undefined || pitch[k] === '') delete pitch[k];
  return pitch;
}

export function missingFact(pitch) {
  if (!pitch.title) return 'What is the idea called?';
  if (!pitch.weeks) return 'How many weeks do you plan for it?';
  if (!pitch.budget) return 'What budget are you asking for, in dollars?';
  if (!pitch.team) return 'Which team would build it?';
  return '';
}

// Rules-only intake: a simple reading of the words, no AI.
export function readPitch(words, teams = []) {
  const s = String(words || '');
  const weeks = s.match(/(\d+)\s*(?:weeks?|wks?)/i);
  const money = s.match(/\$\s?(\d[\d,]*(?:\.\d+)?)\s*(k|m|thousand|million)?/i) || s.match(/(\d[\d,]*(?:\.\d+)?)\s*(k|m|thousand|million)?\s*(?:dollars|usd)/i);
  let budget;
  if (money) {
    budget = Number(money[1].replace(/,/g, ''));
    const unit = (money[2] || '').toLowerCase();
    if (unit === 'k' || unit === 'thousand') budget *= 1e3;
    if (unit === 'm' || unit === 'million') budget *= 1e6;
  }
  const team = teams.find((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(s));
  const first = s.split(/[.!?\n]/)[0].replace(/^(i want to|we should|let's|lets|i'd like to|my idea is( to)?)\s+/i, '').trim();
  return cleanPitch({
    title: first.charAt(0).toUpperCase() + first.slice(1, 80),
    text: s.trim(), weeks: weeks && Number(weeks[1]), budget, team,
    usesCustomerData: /customer|client|personal|invoice|billing|payment|card|account/i.test(s),
  });
}

// ---------- user actions ----------
export async function intake(state, words, deps) {
  if (state.phase !== 'intake') throw new Error('The trial has already started.');
  const teams = [...new Set(deps.ctx.records.map((r) => r.team).filter(Boolean))];
  let draft = null;
  if (canCall(state, 'intake')) {
    try {
      const out = await callAi(state, deps, 'intake', P.intakePrompt(String(words).slice(0, 3000), teams));
      draft = cleanPitch({ ...out, team: teams.includes(out.team) ? out.team : '' });
    } catch (e) { toRules(state, e); }
  }
  if (!draft) draft = readPitch(words, teams);
  state.pitch = draft;
  state.question = missingFact(draft);
  return state;
}

export function start(state, draft, ctx) {
  if (state.phase !== 'intake') throw new Error('The trial has already started.');
  const pitch = cleanPitch(draft);
  const gap = missingFact(pitch);
  if (gap) throw new Error(gap);
  pitch.linked = (pitch.linked || []).filter((k) => ctx.byKey.has(k));
  state.pitch = pitch;
  state.question = '';
  state.phase = 'openings';
  say(state, { speaker: 'Court', kind: 'system', text: `The court will hear "${pitch.title}". ${state.mode === 'ai' ? 'Every claim is checked by the Clerk.' : 'Rules-only trial.'}` });
  state.queue = DEPARTMENTS.flatMap((d) => [{ kind: 'search', dept: d }, { kind: 'argue', dept: d }]);
  return state;
}

// defence = { department, text, link, change: { weeks, budget, ... }, cutScope: 'new description', accept }
export function defend(state, defence, ctx) {
  if (state.phase !== 'defence') throw new Error('Wait for the court to finish speaking.');
  const dept = DEPARTMENTS.includes(defence.department) ? defence.department : null;
  const point = dept && state.points[dept];
  if (!point || point.status !== 'open') throw new Error('Pick an open objection to answer.');
  const pitch = { ...state.pitch, linked: [...(state.pitch.linked || [])], mergedWith: [...(state.pitch.mergedWith || [])] };
  const change = {};
  const text = String(defence.text || '').trim().slice(0, 1000);
  let link = String(defence.link || '').trim().toUpperCase();
  if (link && !ctx.byKey.has(link)) {
    say(state, { speaker: 'Clerk', kind: 'struck', text: `${link} was not found, or you cannot see it.`, problems: [] });
    link = '';
  }
  if (link && !pitch.linked.includes(link)) pitch.linked.push(link);
  // Linking work already in progress means "we will coordinate with it".
  const linkedRecord = link && ctx.byKey.get(link);
  if (linkedRecord?.type === 'project' && linkedRecord.status === 'In progress' && !pitch.mergedWith.includes(link)) pitch.mergedWith.push(link);
  if (defence.coordinate && ctx.byKey.has(defence.coordinate)) pitch.mergedWith.push(defence.coordinate);
  for (const [field, value] of Object.entries(defence.change || {})) {
    if (!EDITABLE.includes(field) || ['title'].includes(field)) continue;
    const clean = cleanPitch({ ...pitch, [field]: value });
    if (clean[field] !== undefined && clean[field] !== pitch[field]) { change[field] = clean[field]; pitch[field] = clean[field]; }
  }
  if (defence.cutScope) {
    const cut = String(defence.cutScope).trim().slice(0, 1000);
    if (cut) { change.text = cut; pitch.text = cut; }
  }
  if (defence.accept) {
    point.status = 'accepted';
    say(state, { speaker: 'You', kind: 'user', text: text || `I accept the ${dept} point.`, to: dept });
    return state;
  }
  if (!text && !link && !Object.keys(change).length) throw new Error('Say something, link a record, or change the plan.');
  const weeksFrom = state.pitch.weeks;
  state.pitch = pitch;
  // Only evidence or a change to the plan can win a point; words alone are heard but cannot overrule it.
  if (link || Object.keys(change).length) point.defended = true;
  say(state, { speaker: 'You', kind: 'user', to: dept, text: text || 'I have new evidence.', link: link || undefined,
    change: Object.keys(change).length ? change : undefined, cites: link ? cites([link], ctx) : [] });
  state.phase = 'replies';
  state.queue.push({ kind: 'reply', dept, defence: { text, link }, change: Object.keys(change).length ? change : null });
  const finance = state.points.Finance;
  if (change.weeks && dept !== 'Finance' && !(finance && ['withdrawn', 'accepted'].includes(finance.status))) {
    state.queue.push({ kind: 'finance-react', dept: 'Finance', from: weeksFrom, to: change.weeks });
  }
  return state;
}

// "Test the Clerk": a deliberately false claim, clearly labelled as a demonstration, goes through the real check.
// No AI call: it takes a true figure from the records and doubles it.
export function demoFalseClaim(state, ctx) {
  if (!['defence', 'done'].includes(state.phase)) throw new Error('Wait for the court to finish speaking.');
  const found = runTool(ctx, state.pitch, { tool: 'project_stats' });
  const done = found.records.filter((r) => r.actualWeeks);
  const keys = done.map((r) => r.key).slice(0, 3);
  const median = keys.length ? found.stats.medianActualWeeks : null;
  const claim = median
    ? { stance: 'object', text: `Similar projects usually took ${median * 2} weeks, so this plan is hopeless.`, citations: keys,
      numbers: [{ value: median * 2, unit: 'weeks', statistic: 'median', field: 'actualWeeks', recordKeys: keys }] }
    : { stance: 'object', text: 'NOPE-404 proves this idea failed before.', citations: ['NOPE-404'], numbers: [] };
  const result = checkClaim(claim, ctx, state.pitch);
  say(state, { speaker: 'Software', kind: result.verdict === 'struck' ? 'struck' : 'claim', demo: true, text: claim.text,
    problems: result.problems, cites: cites(claim.citations.filter((k) => ctx.byKey.has(k)), ctx) });
  return state;
}

export function rest(state) {
  if (state.phase !== 'defence') throw new Error('Wait for the court to finish speaking.');
  state.phase = 'verdict';
  state.queue = [{ kind: 'verdict' }];
  return state;
}

// ---------- automatic steps ----------
export async function advance(state, deps) {
  const step = state.queue.shift();
  if (!step) {
    if (state.phase === 'openings' || state.phase === 'replies') state.phase = 'defence';
    return state;
  }
  try {
    await runStep(state, step, deps);
    if (state.mode === 'ai') state.aiFailures = 0;
  } catch (e) {
    if (e?.name !== 'AiError' && !e?.kind) throw e;
    state.aiFailures = (state.aiFailures || 0) + 1;
    // A quota limit, or two failures in a row, ends AI for this trial. One hiccup only affects this turn.
    if (e.kind === 'rate-limit' || e.kind === 'auth' || state.aiFailures >= 2) {
      toRules(state, e);
      await runStep(state, step, deps);
    } else {
      state.mode = 'rules';
      await runStep(state, step, deps); // just this turn, from the rules engine
      state.mode = 'ai';
    }
  }
  if (!state.queue.length && (state.phase === 'openings' || state.phase === 'replies')) state.phase = 'defence';
  if (state.phase === 'defence' && !DEPARTMENTS.some((d) => state.points[d]?.status === 'open')) {
    say(state, { speaker: 'Court', kind: 'system', text: 'No objections remain. You may rest your case.' });
  }
  return state;
}

async function runStep(state, step, deps) {
  const { ctx } = deps;
  if (step.kind === 'verdict') return verdict(state, deps);
  if (step.kind === 'search') {
    if (!canCall(state, 'openings')) { step.rulesOnly = true; return; }
    say(state, { speaker: step.dept, kind: 'activity', text: `${step.dept} is searching the records.` });
    const call = await callAi(state, deps, 'openings', P.searchPrompt(step.dept, state.pitch, upheldPoints(state)));
    if (!AGENTS[step.dept].tools.includes(call.tool)) call.tool = 'search_records';
    const found = runTool(ctx, state.pitch, call);
    state.scratch[step.dept] = found;
    say(state, { speaker: 'Clerk', kind: 'activity', text: `${step.dept} found ${found.records.length} relevant record${found.records.length === 1 ? '' : 's'}.` });
    return;
  }
  if (step.kind === 'argue') {
    if (!canCall(state, 'openings')) return rulesOpening(state, step.dept, ctx);
    const req = P.arguePrompt(step.dept, state.pitch, upheldPoints(state), evidenceFor(state, step.dept, ctx));
    return claimStep(state, step, deps, 'openings', req);
  }
  if (step.kind === 'reply' || step.kind === 'finance-react') {
    if (!canCall(state, 'replies')) return rulesReply(state, step.dept, ctx);
    const point = state.points[step.dept];
    const evidence = evidenceFor(state, step.dept, ctx);
    const req = step.kind === 'finance-react'
      ? P.financeReactPrompt(state.pitch, upheldPoints(state), evidence, step)
      : P.replyPrompt(step.dept, state.pitch, upheldPoints(state), evidence, { objection: point?.text || '', defence: step.defence, change: step.change });
    return claimStep(state, step, deps, 'replies', req);
  }
  if (step.kind === 'retry') {
    if (state.mode === 'rules') return step.of === 'argue' ? rulesOpening(state, step.dept, ctx) : rulesReply(state, step.dept, ctx);
    if (!canCall(state, 'retries')) return giveUp(state, step);
    return claimStep(state, step, deps, 'retries', P.retryPrompt(step.request, step.problems));
  }
}

// The records an agent may see: its own search, fresh stats, and anything the user linked.
function evidenceFor(state, dept, ctx) {
  const own = state.scratch[dept]?.records || [];
  const stats = runTool(ctx, state.pitch, { tool: 'project_stats' });
  const linked = [...(state.pitch.linked || []), ...(state.pitch.mergedWith || [])].map((k) => ctx.byKey.get(k)).filter(Boolean).map(summarize);
  const seen = new Set();
  const records = [...own, ...linked, ...stats.records].filter((r) => !seen.has(r.key) && seen.add(r.key));
  return { figures: keyFigures(ctx, state.pitch), records };
}

async function claimStep(state, step, deps, category, request) {
  const { ctx } = deps;
  const claim = await callAi(state, deps, category, request);
  // Being "satisfied" with an objection already on the record is a withdrawal, and is checked as one.
  if (claim && typeof claim === 'object' && claim.stance === 'satisfied' && state.points[step.dept]?.status === 'open') claim.stance = 'withdraw';
  const pitchChanged = step.kind === 'finance-react' || Boolean(step.change || step.of === 'finance-react' || step.ofChange);
  const result = checkClaim(claim, ctx, state.pitch, { pitchChanged });
  const dept = step.dept;
  const citations = [...new Set((claim?.citations || []).map(String))].filter((k) => ctx.byKey.has(k));
  if (result.verdict === 'struck') {
    say(state, { speaker: dept, kind: 'struck', text: String(claim?.text || '(no text)').slice(0, 500), problems: result.problems, cites: cites(citations, ctx) });
    if (step.kind !== 'retry' && canCall(state, 'retries')) {
      state.queue.unshift({ kind: 'retry', dept, of: step.kind, ofChange: Boolean(step.change), request, problems: result.problems });
    } else giveUp(state, step);
    return;
  }
  const stance = claim.stance;
  const existing = state.points[dept];
  say(state, { speaker: dept, kind: stance === 'withdraw' ? 'withdraw' : stance === 'satisfied' ? 'satisfied' : 'claim',
    text: claim.text, fix: stance === 'object' ? claim.fix : undefined, checked: result.checked, cites: cites(citations, ctx) });
  if (stance === 'object') {
    const isNew = !existing || existing.status !== 'open';
    state.points[dept] = {
      department: dept, status: 'open', text: claim.text, fix: String(claim.fix || '').slice(0, 300),
      severity: ['high', 'medium'].includes(claim.severity) ? claim.severity : AGENTS[dept].severity,
      citations, defended: isNew ? false : existing.defended,
    };
    for (const w of witnessesFor(citations, ctx).filter((w) => !state.transcript.some((e) => e.kind === 'witness' && e.key === w.key)).slice(0, 2)) {
      say(state, { speaker: w.key, kind: 'witness', key: w.key, title: w.title, text: w.lines.join(' ') });
    }
  } else if (stance === 'withdraw' && existing?.status === 'open') {
    existing.status = 'withdrawn';
    existing.reason = claim.text;
  } else if (!existing) {
    state.points[dept] = { department: dept, status: 'satisfied', text: claim.text, citations };
  }
}

function giveUp(state, step) {
  const existing = state.points[step.dept];
  say(state, { speaker: 'Clerk', kind: 'system', text: existing?.status === 'open'
    ? `${step.dept}'s reply is struck from the record. The earlier objection still stands.`
    : `${step.dept}'s claim is struck from the record. It will not count.` });
  if (!existing) state.points[step.dept] = { department: step.dept, status: 'struck', text: '', citations: [] };
}

// ---------- rules-only versions ----------
function rulesOpening(state, dept, ctx) {
  const objections = runTrial(state.pitch, ctx).objections.filter((o) => o.department === dept);
  if (!objections.length) {
    say(state, { speaker: dept, kind: 'satisfied', text: `${dept} has no objection. The records show no problem.`, rules: true });
    state.points[dept] = { department: dept, status: 'satisfied', text: '', citations: [] };
    return;
  }
  const o = objections[0];
  say(state, { speaker: dept, kind: 'claim', text: o.claim, fix: o.fix, cites: cites(o.evidence, ctx), rules: true });
  state.points[dept] = { department: dept, status: 'open', text: o.claim, fix: o.fix, severity: o.severity, citations: o.evidence, ruleId: o.id, defended: false };
  for (const w of witnessesFor(o.evidence, ctx).filter((w) => !state.transcript.some((e) => e.kind === 'witness' && e.key === w.key)).slice(0, 2)) {
    say(state, { speaker: w.key, kind: 'witness', key: w.key, title: w.title, text: w.lines.join(' ') });
  }
}

function rulesReply(state, dept, ctx) {
  const point = state.points[dept];
  if (!point || point.status !== 'open') return;
  const now = runTrial(state.pitch, ctx).objections.filter((o) => o.department === dept);
  const still = point.ruleId ? now.find((o) => o.id === point.ruleId) : now[0];
  if (!still) {
    point.status = 'withdrawn';
    point.reason = 'Your evidence or change answers this objection.';
    say(state, { speaker: dept, kind: 'withdraw', text: `${dept} withdraws: your evidence or change answers this objection.`, rules: true });
  } else {
    point.text = still.claim;
    say(state, { speaker: dept, kind: 'claim', text: `That does not answer it. ${still.claim}`, fix: still.fix, cites: cites(still.evidence, ctx), rules: true });
  }
}

// ---------- verdict ----------
async function verdict(state, deps) {
  const open = DEPARTMENTS.map((d) => state.points[d]).filter((p) => p && p.status === 'open');
  let judged = null;
  if (open.length && canCall(state, 'verdict')) {
    const defences = (d) => state.transcript.filter((e) => e.kind === 'user' && e.to === d).map((e) => e.text);
    judged = await callAi(state, deps, 'verdict', P.judgePrompt(state.pitch,
      open.map((p) => ({ department: p.department, objection: p.text, userDefences: defences(p.department), canOverrule: Boolean(p.defended) }))));
  }
  const rulings = DEPARTMENTS.map((d) => {
    const p = state.points[d];
    if (!p || p.status === 'satisfied') return { department: d, ruling: 'no objection', reason: 'The records showed no problem.' };
    if (p.status === 'struck') return { department: d, ruling: 'struck', reason: 'The claim failed the Clerk\'s check and does not count.' };
    if (p.status === 'withdrawn') return { department: d, ruling: 'withdrawn', reason: p.reason || 'Withdrawn after your evidence.' };
    if (p.status === 'accepted') return { department: d, ruling: 'sustained', reason: 'You accepted this point.', severity: p.severity, fix: p.fix };
    // The Judge may weigh an open point, but may only overrule one the user actually answered,
    // and its words are checked like any claim: no invented figures.
    const j = (judged?.points || []).find((x) => x.department === d);
    const reasonOk = j && typeof j.reason === 'string' && j.reason.trim() && !numbersIn(j.reason).length;
    const ruling = j?.ruling === 'overruled' && p.defended ? 'overruled' : 'sustained';
    return { department: d, ruling, severity: p.severity, fix: p.fix,
      reason: reasonOk && (j.ruling === ruling) ? j.reason.slice(0, 300) : ruling === 'sustained' ? 'The objection stands on the evidence.' : 'Your defence answered this point.' };
  });
  const score = Math.max(0, 100 - rulings.filter((r) => r.ruling === 'sustained').reduce((s, r) => s + (SEVERITY_COST[r.severity] || 8), 0));
  // The summary's facts are written by code from the final rulings, so it can never contradict them.
  // The Judge only adds one sentence of advice, checked for invented numbers.
  const sustained = rulings.filter((r) => r.ruling === 'sustained');
  const named = (rs) => rs.map((r) => r.department).join(', ');
  const cleared = rulings.filter((r) => ['withdrawn', 'overruled'].includes(r.ruling));
  const facts = [sustained.length ? `${sustained.length === 1 ? 'One objection stands' : `${sustained.length} objections stand`}: ${named(sustained)}.` : 'No objection stands.',
    cleared.length ? `Answered: ${named(cleared)}.` : ''].filter(Boolean).join(' ');
  const advice = judged && typeof judged.advice === 'string' && judged.advice.trim() && !numbersIn(judged.advice).length ? judged.advice.trim().slice(0, 240) : '';
  const summary = `${facts} ${advice || (sustained.length ? 'Similar projects usually struggle on these points, so fix them before you pitch.' : 'On the evidence, the idea is ready to pitch.')}`;
  const gaps = sustained.filter((r) => r.fix).map((r) => ({ department: r.department, fix: r.fix }));
  state.verdict = { score, summary, rulings, gaps, mode: state.mode, comparison: compare(state.previous, { score, rulings }) };
  say(state, { speaker: 'Judge', kind: 'verdict', text: summary, score });
  state.phase = 'done';
}

export function compare(before, after) {
  if (!before) return null;
  const standing = (v) => new Set(v.rulings.filter((r) => r.ruling === 'sustained').map((r) => r.department));
  const [b, a] = [standing(before), standing(after)];
  return { from: before.score, to: after.score, resolved: [...b].filter((d) => !a.has(d)), remaining: [...b].filter((d) => a.has(d)), added: [...a].filter((d) => !b.has(d)) };
}

// What the browser may see: no scratch data, no prompts, no queue internals.
export function publicView(state) {
  const { scratch, queue, ...rest } = state;
  return { ...rest, waiting: queue.length > 0, nextSpeaker: queue[0]?.dept || (queue[0]?.kind === 'verdict' ? 'Judge' : null),
    callsLeft: Math.max(0, MAX_CALLS - state.calls.total) };
}
