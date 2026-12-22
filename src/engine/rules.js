// One entry per objection a department can raise.
// check() returns null (no objection) or { claim, fix, evidence }. Evidence is never empty:
// runTrial drops any objection that cannot cite a record.
import { findSimilar, tokens } from './similar.js';

export const DEPARTMENTS = ['Sales', 'Finance', 'Legal', 'Business', 'Software'];
export const MIN_HISTORY = 3; // fewer comparable projects than this = stay silent

export const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
const records = (matches) => matches.map((m) => m.record);
const linked = (pitch, ctx, type) =>
  (pitch.linked || []).map((k) => ctx.byKey.get(k)).filter((r) => r && r.type === type);
// Linked evidence only counts if it shares at least one meaningful word with the pitch.
const relevant = (pitch) => {
  const words = new Set(tokens(`${pitch.title} ${pitch.text || ''}`));
  return (r) => tokens(`${r.title} ${r.text || ''}`).some((t) => words.has(t));
};
const pastProjects = (pitch, ctx, status) =>
  records(findSimilar(ctx.index, pitch, { type: 'project' })).filter((r) => r.status === status);

export const RULES = [
  {
    id: 'sales-demand', department: 'Sales', severity: 'high',
    check(pitch, ctx) {
      const requests = ctx.records.filter((r) => r.type === 'request');
      const customers = (list) => new Set(list.map((r) => r.customer));
      const mine = records(findSimilar(ctx.index, pitch, { type: 'request' }));
      const forPitch = new Set([...customers(mine), ...customers(linked(pitch, ctx, 'request').filter(relevant(pitch)))]);
      const topics = new Map();
      for (const r of requests) topics.set(r.topic, [...(topics.get(r.topic) || []), r]);
      const mineKeys = new Set(mine.map((r) => r.key));
      const rival = [...topics.entries()]
        .filter(([, list]) => !list.some((r) => mineKeys.has(r.key)))
        .sort((a, b) => customers(b[1]).size - customers(a[1]).size)[0];
      if (!rival) return null;
      const [topic, list] = rival;
      const n = customers(list).size;
      if (forPitch.size * 2 >= n) return null;
      return {
        claim: `${forPitch.size} customer${forPitch.size === 1 ? ' has' : 's have'} asked for this. ${n} have asked for ${topic}. Why should this come first?`,
        fix: 'Link more customer requests for this idea.',
        evidence: [...mine, ...list],
      };
    },
  },
  {
    id: 'finance-overrun', department: 'Finance', severity: 'high',
    check(pitch, ctx) {
      const past = pastProjects(pitch, ctx, 'Done').filter((r) => r.budget && r.actualCost);
      if (!pitch.budget || past.length < MIN_HISTORY) return null;
      const ratio = median(past.map((r) => r.actualCost / r.budget));
      const typical = median(past.map((r) => r.actualCost));
      if (ratio < 1.15 || pitch.budget >= typical * 0.9) return null;
      return {
        claim: `You asked for ${money(pitch.budget)}. ${past.length} similar projects typically cost ${money(typical)}, about ${Math.round((ratio - 1) * 100)}% over their budgets.`,
        fix: `Raise the budget to about ${money(typical)}.`,
        evidence: past,
      };
    },
  },
  {
    id: 'finance-cancelled', department: 'Finance', severity: 'medium',
    check(pitch, ctx) {
      const stopped = pastProjects(pitch, ctx, 'Cancelled');
      if (!stopped.length) return null;
      const last = stopped.map((r) => r.updated).sort().at(-1);
      // Answered by a lessons-learned or business-case page written after the last cancellation.
      if (linked(pitch, ctx, 'case').filter(relevant(pitch)).some((r) => r.updated > last)) return null;
      return {
        claim: `We already stopped ${stopped.length} project${stopped.length > 1 ? 's' : ''} like this${stopped[0].reason ? ` (${stopped[0].reason})` : ''}. What is different now?`,
        fix: 'Link a business case written since then.',
        evidence: stopped,
      };
    },
  },
  {
    id: 'legal-data-review', department: 'Legal', severity: 'high',
    check(pitch, ctx) {
      if (!pitch.usesCustomerData) return null;
      const policy = ctx.records.filter((r) => r.type === 'policy' && r.covers === 'customer-data');
      if (!policy.length) return null;
      const reviews = linked(pitch, ctx, 'review').filter(relevant(pitch));
      if (reviews.some((r) => r.status === 'Done')) return null;
      return {
        claim: reviews.length
          ? `Your legal review ${reviews[0].key} is still ${reviews[0].status.toLowerCase()}. Our policy requires it to be finished.`
          : 'You are using customer data and have no legal review. Our policy requires one.',
        fix: 'Link a completed legal review.',
        evidence: [...reviews, ...policy],
      };
    },
  },
  {
    id: 'business-duplicate', department: 'Business', severity: 'high',
    check(pitch, ctx) {
      const active = records(findSimilar(ctx.index, pitch, { type: 'project', min: 0.3 }))
        .filter((r) => r.status === 'In progress' && !(pitch.mergedWith || []).includes(r.key));
      if (!active.length) return null;
      return {
        claim: `${active[0].team} is already working on "${active[0].title}". Are we paying for the same thing twice?`,
        fix: `Agree how this fits with ${active[0].key}, then mark it as coordinated.`,
        evidence: active,
      };
    },
  },
  {
    id: 'business-goal', department: 'Business', severity: 'medium',
    check(pitch, ctx) {
      const goals = ctx.records.filter((r) => r.type === 'goal');
      if (!goals.length || linked(pitch, ctx, 'goal').length) return null;
      if (findSimilar(ctx.index, pitch, { type: 'goal', min: 0.12 }).length) return null;
      return {
        claim: `This does not match any of our ${goals.length} current goals. Which one does it help?`,
        fix: 'Link the goal this supports.',
        evidence: goals,
      };
    },
  },
  {
    id: 'software-timeline', department: 'Software', severity: 'high',
    check(pitch, ctx) {
      const past = pastProjects(pitch, ctx, 'Done').filter((r) => r.actualWeeks);
      if (!pitch.weeks || past.length < MIN_HISTORY) return null;
      const typical = median(past.map((r) => r.actualWeeks));
      if (pitch.weeks >= typical * 0.8) return null;
      return {
        claim: `You said ${pitch.weeks} weeks. ${past.length} similar projects typically took ${typical}.`,
        fix: `Plan for about ${typical} weeks, or cut the scope.`,
        evidence: past,
      };
    },
  },
  {
    id: 'software-capacity', department: 'Software', severity: 'medium',
    check(pitch, ctx) {
      const limit = ctx.settings.maxActiveProjects;
      const active = ctx.records.filter((r) => r.type === 'project' && r.status === 'In progress' && r.team === pitch.team);
      if (!pitch.team || active.length < limit || linked(pitch, ctx, 'staffing').length) return null;
      return {
        claim: `The ${pitch.team} team already has ${active.length} active projects and our limit is ${limit}. Which one stops?`,
        fix: 'Choose another team, or link an approved staffing plan.',
        evidence: active,
      };
    },
  },
];
