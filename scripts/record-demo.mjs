// Records a demo video of the courtroom with a spoken voiceover.
// Needs: the local server (LOCAL_USER_NAME=Priya npm run local), Google Chrome, ffmpeg, macOS `say`.
// Usage: node scripts/record-demo.mjs        -> video/idea-court-demo.mp4
// The footage is the local courtroom (same code as the Jira app, sample data); a label says so on screen.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'video');
const WORK = join(OUT, 'work');
const VOICE = process.env.VOICE || 'Samantha';
const RATE = process.env.RATE || '178';
const W = 1600; const H = 900;
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9334;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
rmSync(WORK, { recursive: true, force: true });
mkdirSync(join(WORK, 'frames'), { recursive: true });

// ---------- narration ----------
import { LINES } from './lib/narration.mjs';
const dur = {};
for (const [k, text] of Object.entries(LINES)) {
  const f = join(WORK, `${k}.aiff`);
  execFileSync('say', ['-v', VOICE, '-r', RATE, '-o', f, text]);
  dur[k] = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim());
}

// ---------- browser ----------
const profile = mkdtempSync(join(tmpdir(), 'idea-court-rec-'));
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
let ws; let id = 0; const pending = new Map(); const frames = []; const errors = [];
for (let i = 0; i < 60 && !ws; i++) {
  try { const p = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((x) => x.type === 'page'); if (p) ws = new WebSocket(p.webSocketDebuggerUrl); } catch { /* starting */ }
  if (!ws) await sleep(200);
}
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
ws.addEventListener('message', (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === 'Page.screencastFrame') {
    const n = frames.length;
    writeFileSync(join(WORK, 'frames', `f${String(n).padStart(6, '0')}.jpg`), Buffer.from(msg.params.data, 'base64'));
    frames.push(msg.params.metadata.timestamp);
    send('Page.screencastFrameAck', { sessionId: msg.params.sessionId });
  }
  if (msg.method === 'Runtime.bindingCalled' && msg.params.name === '__icSpeak') {
    try { const d = JSON.parse(msg.params.payload); speech.push({ at: (Date.now() - t0) / 1000, role: d.role, text: d.text }); } catch { /* ignore */ }
  }
  if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails?.exception?.description);
});
const js = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const waitFor = async (pred, label, ms = 240000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(pred)) return; await sleep(500); } throw new Error(`Timed out: ${label}`); };
const click = (label) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(label)}) && !x.disabled); if (b) b.click(); return Boolean(b); })()`);
const type = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('input')); return true; })()`);
const scrollTo = (sel) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); return Boolean(el); })()`);
const pick = (dept) => js(`(() => { const r = [...document.querySelectorAll('input[name=dept]')].find((x) => x.value === ${JSON.stringify(dept)}); if (!r) return false; r.click(); r.dispatchEvent(new Event('change')); return true; })()`);
const isOpen = (dept) => js(`Boolean([...document.querySelectorAll('input[name=dept]')].find((x) => x.value === ${JSON.stringify(dept)}))`);
const inDefence = `[...document.querySelectorAll('h2')].some((x) => /^(Your defence|No objections remain)/.test(x.textContent))`;

// Narration cues: each line starts when its moment begins, never overlapping the previous line.
const t0 = Date.now(); const cues = []; const speech = []; let freeAt = 0;
async function say(key) {
  const now = (Date.now() - t0) / 1000;
  if (now < freeAt) await sleep((freeAt - now) * 1000);
  const at = (Date.now() - t0) / 1000;
  cues.push({ key, at }); freeAt = at + dur[key] + 0.5;
  console.log(`  ${at.toFixed(1)}s  ${key}`);
}
const holdNarration = async () => { const left = freeAt - (Date.now() - t0) / 1000; if (left > 0) await sleep(left * 1000); };

try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Runtime.addBinding', { name: '__icSpeak' }); // the courtroom reports each spoken line (agents' voices are added afterwards)
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://localhost:5173/?pace=speech' });
  await waitFor(`document.body.innerText.includes('Which records should the court use?')`, 'setup');
  await click('🔊'); // in-app voices off: the narration speaks instead, captions stay on screen
  await send('Page.startScreencast', { format: 'jpeg', quality: 82, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  await sleep(600);
  await say('intro'); await sleep(dur.intro * 1000 * 0.8);
  await say('sample');
  await js(`(() => { const s = document.querySelector('#project'); s.value = 'ICS'; s.dispatchEvent(new Event('change')); return true; })()`);
  await sleep(1500); await click('Load sample company');
  await waitFor(`document.querySelector('dialog[open]')`, 'confirm'); await sleep(2500);
  await click('Create'); await waitFor(`document.body.innerText.includes('Created')`, 'loaded'); await holdNarration();
  await click('New trial'); await waitFor(`document.body.innerText.includes('Tell the court your idea')`, 'intake');
  await say('intake');
  const words = 'I want to build a self-service billing portal so customers can manage invoices, cards and billing without contacting us. Six weeks, $40,000, with the Payments team.';
  for (let i = 10; i <= words.length; i += 10) { await type('#words', words.slice(0, i)); await sleep(60); }
  await type('#words', words); await sleep(500);
  await click('Read my idea'); await waitFor(`document.body.innerText.includes('Your pitch')`, 'pitch', 60000);
  await js(`(() => { const c = [...document.querySelectorAll('input[type=checkbox]')].find((x) => x.parentElement.textContent.includes('Uses customer data')); if (c && !c.checked) c.click(); return true; })()`);
  await scrollTo('#f-title'); await holdNarration(); await sleep(800);
  await click('Start trial');
  await waitFor(`document.querySelector('.scene')`, 'court', 20000); await js('window.scrollTo(0, 0)');
  await say('openings');
  await waitFor(`document.querySelector('.entry.witness')`, 'witness', 180000); await say('witness');
  await waitFor(`document.querySelector('.checks')`, 'checks', 180000); await say('clerk');
  await waitFor(inDefence, 'defence', 300000); await holdNarration();
  await scrollTo('.points'); await sleep(2500);
  if (await isOpen('Software')) {
    await say('weeks');
    await pick('Software'); await type('#def-text', 'Fair point. We will plan for 14 weeks.'); await type('#def-weeks', '14'); await sleep(1200);
    await click('Answer'); await sleep(1500); await js('window.scrollTo(0, 0)');
    await waitFor(inDefence, 'reply', 180000); await sleep(1500); await holdNarration();
    await scrollTo('.points'); await sleep(1500);
  }
  const tip = await js(`(() => { const n = [...document.querySelectorAll('.note')].find((x) => x.textContent.includes('finished privacy review')); return n?.querySelector('b')?.textContent || document.querySelector('#def-link')?.placeholder || ''; })()`);
  if (await isOpen('Legal') && tip) {
    await say('legal');
    await pick('Legal'); await type('#def-text', 'Our privacy review for billing self-service is finished.'); await type('#def-link', tip); await sleep(1200);
    await click('Answer'); await sleep(1500); await js('window.scrollTo(0, 0)');
    await waitFor(inDefence, 'legal reply', 180000); await sleep(1500); await holdNarration();
  }
  await scrollTo('.points'); await sleep(800);
  await say('struck');
  await click('Test the Clerk'); await sleep(800); await js('window.scrollTo(0, 0)');
  await waitFor(`document.querySelector('.entry.struck .stamp')`, 'stamp', 20000);
  await js(`document.querySelector('.record').scrollTop = 1e6`); await holdNarration(); await sleep(800);
  await scrollTo('.points'); await sleep(600);
  for (let i = 0; i < 40 && !(await click('Rest my case')) && !(await click('Hear the verdict')); i++) await sleep(500);
  await waitFor(`document.body.innerText.includes('The verdict')`, 'verdict', 120000);
  await say('verdict'); await sleep(2500); await scrollTo('.score');
  await sleep(dur.verdict * 1000 * 0.6); await js(`window.scrollBy({ top: 350, behavior: 'smooth' })`);
  await holdNarration();
  await js('window.scrollTo({ top: 0, behavior: "smooth" })');
  await say('outro'); await holdNarration(); await sleep(1500);
  await send('Page.stopScreencast'); await sleep(500);
} catch (e) {
  console.log(`FAILED: ${e.message}`); process.exitCode = 1;
} finally {
  ws?.close(); chrome.kill(); await sleep(300); rmSync(profile, { recursive: true, force: true });
}
if (errors.length) console.log(`Page errors:\n${errors.join('\n')}`);
if (process.exitCode) process.exit();

// ---------- save, then assemble ----------
const first = frames[0];
const offset = first - t0 / 1000; // seconds between t0 and the first frame
const meta = {
  cues: cues.map((c) => ({ key: c.key, at: c.at - offset, dur: dur[c.key] })),
  frames: frames.map((ts, i) => ({ file: `frames/f${String(i).padStart(6, '0')}.jpg`, at: ts - first })),
  speech: speech.map((x) => ({ ...x, at: x.at - offset })),
};
meta.end = Math.max(frames.at(-1) - first + 1.5, ...meta.cues.map((c) => c.at + c.dur + 1));
writeFileSync(join(WORK, 'meta.json'), JSON.stringify(meta));
execFileSync('node', [join(ROOT, 'scripts', 'assemble-demo.mjs')], { stdio: 'inherit' });
