// AI provider adapter. No Forge imports: `fetch` is passed in, so tests use fake replies and never spend the free quota.
// Never log keys, prompts or record text here. Errors carry only a kind and an HTTP status.

// Change models here only. Checked 17 Dec 2026 on the official model pages.
export const MODELS = {
  gemini: 'gemini-3.5-flash-lite', // stable, free tier; paid: $0.30 in / $2.50 out per 1M tokens
  groq: 'openai/gpt-oss-20b', // production model, supports JSON schema; paid: $0.17 in / $0.36 out per 1M tokens
};
export const HOSTS = { gemini: 'generativelanguage.googleapis.com', groq: 'api.groq.com' };
const CALL_TIMEOUT_MS = 9000;

export class AiError extends Error {
  constructor(kind, status) {
    super(`AI ${kind}${status ? ` (${status})` : ''}`);
    this.kind = kind; // 'rate-limit' | 'unavailable' | 'auth' | 'bad-output' | 'timeout'
    this.status = status;
  }
}

// Model replies sometimes wrap JSON in ``` fences or add a sentence. Take the outermost object.
export function parseJson(text) {
  const s = String(text || '').replace(/```(?:json)?/gi, '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) throw new AiError('bad-output');
  try { return JSON.parse(s.slice(a, b + 1)); } catch { throw new AiError('bad-output'); }
}

const kindFor = (status) => (status === 429 ? 'rate-limit' : status === 401 || status === 403 ? 'auth' : 'unavailable');

async function post(fetchFn, url, headers, body, timeoutMs) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl && setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctrl?.signal });
    if (!res.ok) throw new AiError(kindFor(res.status), res.status);
    return await res.json();
  } catch (e) {
    if (e instanceof AiError) throw e;
    throw new AiError(e?.name === 'AbortError' ? 'timeout' : 'unavailable');
  } finally { if (timer) clearTimeout(timer); }
}

export function gemini({ apiKey, fetch: fetchFn, model = MODELS.gemini }) {
  return {
    name: 'gemini',
    async generate({ system, prompt, schema, maxTokens = 900, timeoutMs = CALL_TIMEOUT_MS }) {
      const url = `https://${HOSTS.gemini}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const body = {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', maxOutputTokens: maxTokens, ...(schema ? { responseJsonSchema: schema } : {}) },
      };
      const data = await post(fetchFn, url, { 'x-goog-api-key': apiKey }, body, timeoutMs);
      const parts = data?.candidates?.[0]?.content?.parts || [];
      return { json: parseJson(parts.filter((p) => !p.thought).map((p) => p.text || '').join('')), tokens: data?.usageMetadata?.totalTokenCount || 0 };
    },
  };
}

export function groq({ apiKey, fetch: fetchFn, model = MODELS.groq }) {
  return {
    name: 'groq',
    async generate({ system, prompt, schema, maxTokens = 900, timeoutMs = CALL_TIMEOUT_MS }) {
      const body = {
        model,
        messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
        // gpt-oss "thinks" before answering; low effort plus headroom keeps the JSON from being cut off.
        reasoning_effort: 'low',
        max_completion_tokens: Math.max(1200, maxTokens),
        response_format: schema
          ? { type: 'json_schema', json_schema: { name: 'reply', strict: false, schema } }
          : { type: 'json_object' },
      };
      const data = await post(fetchFn, `https://${HOSTS.groq}/openai/v1/chat/completions`, { Authorization: `Bearer ${apiKey}` }, body, timeoutMs);
      return { json: parseJson(data?.choices?.[0]?.message?.content), tokens: data?.usage?.total_tokens || 0 };
    },
  };
}

// Tries each provider in order. On a rate limit it waits once, then moves on.
// Throws AiError('rate-limit' | 'unavailable') when every provider failed: the court then switches to the rules engine.
export function createAi({ keys = {}, fetch: fetchFn, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), deadlineMs = 20000, now = Date.now }) {
  const providers = [
    keys.gemini && gemini({ apiKey: keys.gemini, fetch: fetchFn }),
    keys.groq && groq({ apiKey: keys.groq, fetch: fetchFn }),
  ].filter(Boolean);
  if (!providers.length) return null;
  return {
    providers: providers.map((p) => p.name),
    async generate(req) {
      const start = now();
      const left = () => deadlineMs - (now() - start);
      let last = new AiError('unavailable');
      let waited = false;
      for (const p of providers) {
        for (let attempt = 0; attempt < 2; attempt++) {
          if (left() < 3000) throw last;
          try {
            const out = await p.generate({ ...req, timeoutMs: Math.min(CALL_TIMEOUT_MS, left() - 1000) });
            return { ...out, provider: p.name };
          } catch (e) {
            last = e instanceof AiError ? e : new AiError('unavailable');
            // Rate limits and brief overloads (503, timeouts) get one short wait and a second try.
            const brief = last.kind === 'rate-limit' || last.kind === 'timeout' || (last.kind === 'unavailable' && (!last.status || last.status >= 500));
            if (brief && !waited && left() > 6000) { waited = true; await sleep(2000); continue; }
            break; // try the next provider
          }
        }
      }
      throw last;
    },
  };
}
