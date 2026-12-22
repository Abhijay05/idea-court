// Local courtroom: http://localhost:5173 — the real app code, a fake in-memory Jira, and the real AI keys from .env.
// Only reachable from this Mac. Keys stay in this process and are never sent to the browser.
// Everything resets when you stop the server (Ctrl+C).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { makeApp } from '../src/app.js';
import { memoryKvs } from '../src/services/store.js';
import { fakeJira } from './lib/fake-jira.mjs';
import { loadEnv } from './local-trial.mjs';

const PORT = Number(process.env.PORT || 5173);
const env = loadEnv();
const jira = fakeJira();
jira.addReal('REAL', 'Customer loyalty points');
jira.addReal('REAL', 'Warehouse route planning');
const app = makeApp({ client: jira, kvs: memoryKvs(), keys: { gemini: env.GEMINI_API_KEY || '', groq: env.GROQ_API_KEY || '' }, fetch });
const ALLOWED = new Set(['bootstrap', 'previewSample', 'loadSample', 'removeSample', 'setAiForRealProjects', 'newTrial', 'intake', 'start', 'advance', 'defend', 'testClerk', 'rest', 'createGapTasks']);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const root = new URL('../static/courtroom/local/', import.meta.url);

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const name = decodeURIComponent(url.pathname.slice(5));
      let body = '';
      for await (const chunk of req) body += chunk;
      let out;
      try {
        if (!ALLOWED.has(name)) throw new Error('Unknown action.');
        out = { ok: true, data: await app[name](JSON.parse(body || '{}'), 'local-user') };
      } catch (e) { out = { ok: false, error: e.message || 'Something went wrong.' }; console.log(`  ${name} failed: ${e.kind || e.message}`); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(out));
    }
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (!/^[\w.-]+$/.test(file)) { res.writeHead(404); return res.end(); }
    const data = await readFile(new URL(file, root));
    res.writeHead(200, { 'Content-Type': TYPES[file.slice(file.lastIndexOf('.'))] || 'application/octet-stream' });
    res.end(data);
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Idea Court (local) is running: http://localhost:${PORT}`);
  console.log(`AI: ${env.GEMINI_API_KEY ? 'Gemini' : 'no Gemini key'}${env.GROQ_API_KEY ? ' + Groq backup' : ''}. Fake Jira projects: ICS (empty, load the sample company), REAL.`);
  console.log('Press Ctrl+C to stop.');
});
