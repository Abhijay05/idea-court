// Clicks through a whole trial in an invisible Chrome window, like a person would, and reports what it saw.
// Needs the local server running (npm run local) and Google Chrome installed.
// Usage: node scripts/ui-check.mjs
// Uses a throwaway Chrome profile; your own Chrome is not touched.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL_ = process.env.COURT_URL || 'http://localhost:5173/';
const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'idea-court-chrome-'));
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, 'about:blank'], { stdio: 'ignore' });

let ws; let id = 0; const pending = new Map(); const errors = [];
async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = pages.find((p) => p.type === 'page');
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); break; }
    } catch { /* not up yet */ }
    await sleep(200);
  }
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  ws.addEventListener('message', (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value || a.description).join(' '));
  });
}
const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const text = () => js('document.body.innerText');
async function waitFor(pred, label, ms = 240000) {
  const t = Date.now();
  while (Date.now() - t < ms) { if (await js(pred)) return true; await sleep(700); }
  throw new Error(`Timed out waiting for: ${label}`);
}
const click = (label) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(label)}) && !x.disabled); if (b) b.click(); return Boolean(b); })()`);
const type = (selector, value) => js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input')); return true; })()`);
const T0 = Date.now();
const step = (msg) => console.log(`• [${((Date.now() - T0) / 1000).toFixed(0)}s] ${msg}`);
// Set SHOTS=/some/folder to save screenshots of each stage.
async function shot(name) {
  if (!process.env.SHOTS) return;
  const { writeFileSync } = await import('node:fs');
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  writeFileSync(join(process.env.SHOTS, `${name}.png`), Buffer.from(r.result.data, 'base64'));
}

try {
  await connect();
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: URL_ });
  await waitFor(`document.body.innerText.includes('Which records should the court use?')`, 'setup screen', 15000);
  step('Setup screen shown');
  await shot('1-setup');
  await click('🔊'); // mute voices so the check runs quickly
  await js(`(() => { const s = document.querySelector('#project'); s.value = 'ICS'; s.dispatchEvent(new Event('change')); return true; })()`);
  await click('Load sample company');
  await waitFor(`document.querySelector('dialog[open]')`, 'confirm dialog', 15000);
  step(`Confirm says: "${await js(`document.querySelector('dialog[open] p').textContent`)}"`);
  await click('Create');
  await waitFor(`document.body.innerText.includes('Created')`, 'sample loaded', 30000);
  const tip = await js(`[...document.querySelectorAll('.note')].find((n) => n.textContent.includes('finished privacy review'))?.querySelector('b')?.textContent || ''`);
  step(`Sample loaded. Tip shows the finished review as ${tip}`);
  await click('New trial');
  await waitFor(`document.body.innerText.includes('Tell the court your idea')`, 'intake', 30000);
  await type('#words', 'I want a self-service billing portal so customers manage invoices and cards. 6 weeks, $40,000, Payments team.');
  await click('Read my idea');
  await waitFor(`document.body.innerText.includes('Your pitch')`, 'intake read by AI', 60000);
  step(`Intake filled: title="${await js(`document.querySelector('#f-title').value`)}", weeks=${await js(`document.querySelector('#f-weeks').value`)}, budget=${await js(`document.querySelector('#f-budget').value`)}, team="${await js(`document.querySelector('#f-team').value`)}"`);
  await js(`(() => { const c = [...document.querySelectorAll('input[type=checkbox]')].find((x) => x.parentElement.textContent.includes('Uses customer data')); if (c && !c.checked) c.click(); return true; })()`);
  await shot('2-pitch');
  await click('Start trial');
  step('Trial started. Waiting for the five openings…');
  // Watch for the record panel jumping back to the top (it should only ever move down smoothly).
  await js(`(() => { window.__jumps = 0; let max = 0; setInterval(() => { const r = document.querySelector('.record'); if (!r) return; max = Math.max(max, r.scrollTop); if (max > 200 && r.scrollTop < 20) { window.__jumps++; max = 0; } }, 40); return true; })()`);
  await waitFor(`[...document.querySelectorAll('h2')].some((x) => /^(Your defence|No objections remain)/.test(x.textContent))`, 'defence', 300000);
  const opening = await js(`[...document.querySelectorAll('.entry')].map((e) => e.className.replace('entry ', '') + ' | ' + e.innerText.replace(/\\s+/g, ' ').slice(0, 160)).join('\\n')`);
  console.log(opening.split('\n').map((l) => `    ${l}`).join('\n'));
  await shot('3-defence');
  step(`Seats: ${await js(`[...document.querySelectorAll('.seat .state')].map((t) => t.textContent).join(' / ')`)}`);
  const legalOpen = await js(`Boolean([...document.querySelectorAll('input[name=dept]')].find((r) => r.value === 'Legal'))`);
  if (legalOpen && tip) {
    await js(`(() => { const r = [...document.querySelectorAll('input[name=dept]')].find((x) => x.value === 'Legal'); r.click(); r.dispatchEvent(new Event('change')); return true; })()`);
    await type('#def-text', 'Our privacy review for billing self-service is finished.');
    await type('#def-link', tip);
    await click('Answer');
    step(`Answered Legal with ${tip}`);
    await sleep(1500);
    await waitFor(`[...document.querySelectorAll('h2')].some((x) => /^(Your defence|No objections remain)/.test(x.textContent))`, 'Legal reply', 120000);
    step(`Legal now: ${await js(`[...document.querySelectorAll('.entry')].filter((e) => e.innerText.startsWith('Legal')).at(-1)?.innerText.replace(/\\s+/g, ' ').slice(0, 200)`)}`);
  }
  await click('Test the Clerk');
  await waitFor(`document.querySelector('.entry.struck .stamp')`, 'struck stamp', 20000);
  await js(`document.querySelector('.record').scrollTop = 1e6`);
  await shot('4-struck');
  step(`Test the Clerk: "${await js(`[...document.querySelectorAll('.entry.struck')].at(-1).innerText.replace(/\\s+/g, ' ').slice(0, 200)`)}"`);
  for (let i = 0; i < 40 && !(await click('Rest my case')) && !(await click('Hear the verdict')); i++) await sleep(500);
  await waitFor(`document.body.innerText.includes('The verdict')`, 'verdict', 120000);
  step(`Verdict: ${await js(`document.querySelector('.score').textContent`)} — ${await js(`document.querySelector('.score').nextElementSibling.textContent`)}`);
  await shot('5-verdict');
  step(`Rulings: ${await js(`[...document.querySelectorAll('.rulings tbody tr')].map((r) => r.children[0].textContent + '=' + r.children[1].textContent).join(', ')`)}`);
  step(`Badge: ${await js(`document.querySelector('#status').innerText.replace(/\\s+/g, ' ')`)}`);
  step(`Record panel jumped to the top ${await js('window.__jumps')} time(s) (should be 0)`);
  console.log(errors.length ? `\nPAGE ERRORS:\n${errors.join('\n')}` : '\nNo page errors.');
} catch (e) {
  console.log(`\nFAILED: ${e.message}`);
  console.log((await text().catch(() => '')).slice(-1500));
  if (errors.length) console.log(`PAGE ERRORS:\n${errors.join('\n')}`);
  process.exitCode = 1;
} finally {
  ws?.close(); chrome.kill(); await sleep(300); rmSync(profile, { recursive: true, force: true });
}
