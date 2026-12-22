// Phase 0 check: one tiny real call to each AI provider, using the keys in .env.
// Run it yourself: node scripts/check-ai.mjs
// It prints only OK or the error type. It never prints the keys.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gemini, groq, MODELS } from '../src/ai/providers.js';

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
const env = Object.fromEntries(readFileSync(envFile, 'utf8').split('\n')
  .map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*["']?(.*?)["']?\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]));
const schema = { type: 'object', properties: { verdict: { type: 'string' }, weeks: { type: 'number' } }, required: ['verdict', 'weeks'] };
const ask = { system: 'Reply with JSON only.', prompt: 'A project was planned for 6 weeks and took 13. Reply {"verdict": "late" or "on time", "weeks": actual weeks}.', schema, maxTokens: 200 };

for (const [name, make, key] of [['Gemini', gemini, env.GEMINI_API_KEY], ['Groq', groq, env.GROQ_API_KEY]]) {
  if (!key) { console.log(`${name}: no key in .env, skipped`); continue; }
  const t = Date.now();
  try {
    const out = await make({ apiKey: key, fetch }).generate(ask);
    console.log(`${name} (${MODELS[name.toLowerCase()]}): OK in ${Date.now() - t} ms ->`, JSON.stringify(out.json));
  } catch (e) {
    console.log(`${name} (${MODELS[name.toLowerCase()]}): FAILED (${e.kind || 'error'}${e.status ? `, HTTP ${e.status}` : ''})`);
  }
}
