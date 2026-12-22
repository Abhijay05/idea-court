// Forge entry point: the only file that imports Forge packages. Everything else is plain, tested JavaScript.
// Jira is always called as the signed-in user (asUser), so people only see records they are allowed to see.
// The AI keys come from encrypted Forge variables and are never logged, returned or sent to the browser.
import ResolverModule from '@forge/resolver';
import api, { route, fetch } from '@forge/api';
import { kvs } from '@forge/kvs';
import { makeApp } from './app.js';

async function jira(path, method = 'GET', body) {
  const res = await api.asUser().requestJira(path, {
    method,
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (res.status === 204) return {};
  if (!res.ok) throw new Error(res.status === 403 || res.status === 401 ? 'Jira says you do not have permission for this.' : `Jira returned an error (${res.status}).`);
  return res.json();
}

const client = {
  searchJql: (body) => jira(route`/rest/api/3/search/jql`, 'POST', body),
  createBulk: (body) => jira(route`/rest/api/3/issue/bulk`, 'POST', body),
  deleteIssue: (key) => jira(route`/rest/api/3/issue/${key}`, 'DELETE'),
  getProject: (key) => jira(route`/rest/api/3/project/${key}`),
  listProjects: async () => ((await jira(route`/rest/api/3/project/search?maxResults=50&orderBy=name`)).values || []).map((p) => ({ key: p.key, name: p.name })),
  myself: () => jira(route`/rest/api/3/myself`),
  myPermissions: (permission) => jira(route`/rest/api/3/mypermissions?permissions=${permission}`),
};

const app = () => makeApp({
  client, kvs, fetch,
  keys: { gemini: process.env.GEMINI_API_KEY || '', groq: process.env.GROQ_API_KEY || '' },
});

// Errors are shown as plain messages. Nothing about prompts, records or keys is logged.
const friendly = (e) => (e && typeof e.message === 'string' && e.message.length < 200 ? e.message : 'Something went wrong. Please try again.');

// Works whether or not the bundler unwraps the package's CommonJS default export.
const Resolver = ResolverModule.default || ResolverModule;
const resolver = new Resolver();
for (const name of ['bootstrap', 'previewSample', 'loadSample', 'removeSample', 'setAiForRealProjects',
  'newTrial', 'intake', 'start', 'advance', 'defend', 'testClerk', 'rest', 'createGapTasks']) {
  resolver.define(name, async ({ payload, context }) => {
    try {
      return { ok: true, data: await app()[name](payload || {}, context.accountId) };
    } catch (e) {
      console.error(`resolver ${name} failed: ${e?.kind || e?.name || 'error'}`);
      return { ok: false, error: friendly(e) };
    }
  });
}
export const handler = resolver.getDefinitions();

// Rovo actions (also listed as MCP tools). accountId always comes from the Forge context, never from inputs.
const action = (name) => async (payload, context) => {
  const accountId = context?.accountId || payload?.context?.accountId;
  try { return await app()[name](payload || {}, accountId); } catch (e) { return `Could not complete this: ${friendly(e)}`; }
};
export const checkClaimAction = action('checkClaim');
export const findWitnessesAction = action('findWitnesses');
export const getTrialAction = action('getTrial');
