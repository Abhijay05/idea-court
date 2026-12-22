import { makeContext, runTrial, defend, compareTrials } from './src/engine/trial.js';
import { records, pitch } from './src/sample/company.js';
const ctx = makeContext(records);
const show = (t, name) => { console.log(`\n== ${name}: ${t.score}/100`);
  for (const o of t.objections) console.log(`[${o.department}] ${o.claim}\n    evidence: ${o.evidence.join(', ')}`);
  if (t.silent.length) console.log(`No objection: ${t.silent.join(', ')}`); };
const first = runTrial(pitch, ctx); show(first, 'First trial');
let p = pitch; console.log('\n== Defence');
for (const [id, d] of [['legal-data-review', { link: 'LEG-60' }], ['legal-data-review', { link: 'LEG-52' }], ['software-timeline', { change: { weeks: 14 } }],
  ['finance-overrun', { change: { budget: 76000 } }], ['finance-cancelled', { link: 'DOC-31' }], ['business-duplicate', { coordinate: 'CRM-44' }], ['software-capacity', { accept: true }]]) {
  const r = defend(p, id, d, ctx); p = r.pitch; console.log(`${id} ${JSON.stringify(d)} -> ${r.ruling}: ${r.reason}`); }
const second = runTrial(p, ctx); show(second, 'Retrial'); console.log('\n', compareTrials(first, second));
