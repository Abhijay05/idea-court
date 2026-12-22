// Idea Court courtroom (Custom UI). Plain JavaScript, bundled with @forge/bridge by scripts/build-ui.mjs.
// Everything shown here has already been checked on the server by the Clerk. Voices stay off until "Start trial".
import { invoke } from '@forge/bridge';

const DEPTS = ['Sales', 'Finance', 'Legal', 'Business', 'Software'];
const SPEAK_KINDS = new Set(['claim', 'struck', 'withdraw', 'satisfied', 'witness', 'verdict', 'system']);
const S = {
  boot: null, project: '', trial: null, error: '', info: '', busy: false,
  muted: false, captions: true, voicesUnlocked: false, spoken: new Set(), caption: null, speaking: null,
  words: '', draft: null, defence: { department: '', text: '', link: '', weeks: '', budget: '', cut: '' },
  keyMap: {}, preview: null, running: false,
};

// ---------- tiny DOM helpers (all server text goes through textContent, never innerHTML) ----------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = Boolean(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const money = (n) => (Number.isFinite(Number(n)) ? `$${Math.round(n).toLocaleString('en-US')}` : '');

async function call(name, payload = {}) {
  const r = await invoke(name, payload);
  if (!r || !r.ok) throw new Error(r?.error || 'Something went wrong.');
  return r.data;
}
async function act(fn) {
  S.busy = true; S.error = ''; render();
  try { await fn(); } catch (e) { S.error = e.message || String(e); } finally { S.busy = false; render(); }
}

// ---------- voices ----------
// Gentle differences only: big pitch shifts make browser voices sound robotic.
const VOICE = {
  Sales: { pitch: 1.05, rate: 1.03 }, Finance: { pitch: 0.95, rate: 0.98 }, Legal: { pitch: 1.0, rate: 0.95 },
  Business: { pitch: 1.02, rate: 1.0 }, Software: { pitch: 0.98, rate: 1.05 }, Judge: { pitch: 0.92, rate: 0.92 },
  Clerk: { pitch: 1.0, rate: 1.05 }, Court: { pitch: 1.0, rate: 1.0 }, witness: { pitch: 0.95, rate: 0.95 },
};
const canSpeak = () => 'speechSynthesis' in window;
const SPEECH_PACE = /[?&]pace=speech\b/.test(location.search);
// macOS lists joke voices (Bad News, Bubbles, Wobble...) as English. Never use them; prefer natural ones.
const NOVELTY = /bad news|bahh|bells|boing|bubbles|cellos|wobble|jester|organ|trinoids|whisper|zarvox|superstar|good news|junior|ralph|fred|albert|kathy|grandma|grandpa|rocko|eddy|flo|reed|sandy|shelley/i;
const PREFERRED = [/google uk english female/i, /google us english/i, /google uk english male/i, /premium/i, /enhanced/i, /natural/i, /neural/i,
  /samantha/i, /daniel/i, /karen/i, /moira/i, /tessa/i, /ava/i, /allison/i, /susan/i, /tom/i, /alex/i, /rishi/i, /veena/i, /serena/i, /fiona/i];
let voicePool = null;
function goodVoices() {
  if (voicePool && voicePool.length) return voicePool;
  const all = canSpeak() ? speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang) && !NOVELTY.test(v.name)) : [];
  const rank = (v) => { const i = PREFERRED.findIndex((re) => re.test(v.name)); return i < 0 ? 99 : i; };
  voicePool = all.sort((a, b) => rank(a) - rank(b) || (b.localService === a.localService ? 0 : a.localService ? 1 : -1));
  return voicePool;
}
const ROLE_ORDER = ['Judge', 'Sales', 'Finance', 'Legal', 'Business', 'Software', 'witness', 'Clerk', 'Court'];
function voiceFor(who) {
  const voices = goodVoices();
  if (!voices.length) return null;
  return voices[Math.max(0, ROLE_ORDER.indexOf(who)) % voices.length]; // a different good voice per role, best voices first
}
function speak(who, text) {
  // Muted: keep each caption up long enough to read.
  // Recording hook: a demo recorder can listen for each spoken line (no effect in normal use).
  if (typeof window.__icSpeak === 'function' && text) { try { window.__icSpeak(JSON.stringify({ role: who, text })); } catch { /* ignore */ } }
  // Muted: keep each caption up long enough to read (?pace=speech paces it like real speech, for recordings).
  if (S.muted || !S.voicesUnlocked || !canSpeak() || !text) return sleep(S.muted ? (SPEECH_PACE ? 700 + String(text).length * 68 : Math.min(6000, 1200 + String(text).length * 35)) : 300);
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    const v = voiceFor(who); if (v) u.voice = v;
    Object.assign(u, VOICE[who] || VOICE.Court);
    const done = () => { clearTimeout(t); resolve(); };
    const t = setTimeout(done, 2500 + text.length * 90); // never hang if the browser drops the event
    u.onend = done; u.onerror = done;
    speechSynthesis.speak(u);
  });
}
function stopSpeaking() { if (canSpeak()) speechSynthesis.cancel(); }

function voiceKey(e) { return e.kind === 'witness' ? 'witness' : DEPTS.includes(e.speaker) || ['Judge', 'Clerk', 'Court'].includes(e.speaker) ? e.speaker : 'Court'; }
function spokenText(e) {
  if (e.kind === 'struck') return e.speaker === 'Clerk' ? e.text : `${e.demo ? 'Demonstration. ' : ''}${e.text}. Clerk: Struck from the record.`;
  if (e.kind === 'witness') return `${e.key} takes the stand. ${e.text}`;
  if (e.kind === 'verdict') return `The court rules. Score ${e.score} out of 100. ${e.text}`;
  return e.text;
}
// Plays new record entries one by one. It runs alongside the court loop, so the next agent is already
// thinking while this one speaks. An entry appears in the record only when it is played.
function playNew() {
  if (S.playing) return S.playing;
  const run = (async () => {
    await null; // start after S.playing is set, so finishing instantly can't leave a stale "busy" marker
    try {
      for (;;) {
        const e = (S.trial?.transcript || []).find((x) => !S.spoken.has(x.id));
        if (!e) break;
        S.spoken.add(e.id);
        if (!SPEAK_KINDS.has(e.kind)) { render(); continue; }
        S.speaking = e.kind === 'witness' ? 'witness' : e.speaker;
        S.caption = { who: e.kind === 'witness' ? `${e.key} (witness)` : e.speaker, text: e.kind === 'struck' && e.speaker !== 'Clerk' ? `${e.text} — STRUCK FROM THE RECORD` : e.text };
        render();
        await speak(voiceKey(e), spokenText(e));
      }
    } finally { S.speaking = null; if (S.playing === run) S.playing = null; render(); }
  })();
  S.playing = run;
  return run;
}

// ---------- dictation ----------
function dictate(onText) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { S.error = 'Dictation is not available in this browser. Please type instead.'; render(); return; }
  const rec = new SR();
  rec.lang = 'en-US'; rec.interimResults = false; rec.continuous = false;
  S.listening = true; render();
  rec.onresult = (ev) => { onText([...ev.results].map((r) => r[0].transcript).join(' ')); };
  rec.onerror = (ev) => { S.error = ev.error === 'not-allowed' ? 'The microphone is blocked here. Please type instead.' : `Dictation stopped (${ev.error}).`; };
  rec.onend = () => { S.listening = false; render(); };
  try { rec.start(); } catch { S.listening = false; render(); }
}
const micButton = (onText) => h('button', { type: 'button', class: `mic${S.listening ? ' listening' : ''}`, onclick: () => dictate(onText), 'aria-label': 'Speak instead of typing' }, S.listening ? '● Listening…' : '🎤 Speak');

// ---------- the court loop: one server step at a time ----------
async function runCourt() {
  if (S.running || !S.trial) return;
  S.running = true;
  try {
    for (let i = 0; i < 80 && S.trial && (S.trial.waiting || ['openings', 'replies', 'verdict'].includes(S.trial.phase)); i++) {
      S.trial = await call('advance', { trialId: S.trial.id });
      playNew(); // don't wait: the next turn is fetched while this one is spoken
    }
  } catch (e) { S.error = e.message; } finally { S.running = false; render(); }
}

// ---------- confirm dialog ----------
function confirmBox(message, yes = 'Yes, continue') {
  return new Promise((resolve) => {
    const d = h('dialog', { 'aria-label': 'Please confirm' },
      h('p', {}, message),
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => { d.close(); resolve(false); } }, 'Cancel'),
        h('button', { type: 'button', class: 'primary', onclick: () => { d.close(); resolve(true); } }, yes)));
    d.addEventListener('close', () => { d.remove(); resolve(false); });
    document.body.append(d); d.showModal();
  });
}

// ---------- views ----------
function statusBar() {
  const el = document.getElementById('status');
  el.replaceChildren();
  const t = S.trial;
  if (t) {
    el.append(h('span', { class: `badge ${t.mode === 'ai' ? 'ai' : 'rules'}` }, t.mode === 'ai' ? 'AI trial · checked by the Clerk' : 'Rules-only trial'));
    if (t.mode === 'ai') el.append(h('span', { class: 'badge' }, `${t.callsLeft} AI calls left`));
  } else if (S.boot) {
    el.append(h('span', { class: 'badge' }, S.boot.aiConfigured ? `AI ready · ${S.boot.aiTrialsLeft} AI trials left today` : 'No AI key yet · rules-only'));
  }
  const mute = document.getElementById('mute');
  mute.textContent = S.muted ? '🔇 Voices off' : '🔊 Voices on'; mute.setAttribute('aria-pressed', String(S.muted));
  const cap = document.getElementById('captions');
  cap.textContent = S.captions ? 'Captions on' : 'Captions off'; cap.setAttribute('aria-pressed', String(S.captions));
}

function messages() {
  return [S.error && h('div', { class: 'error', role: 'alert' }, S.error), S.info && h('div', { class: 'note', role: 'status' }, S.info)];
}

function setupView() {
  const b = S.boot;
  const projects = b.projects || [];
  if (!S.project) S.project = b.settings.sampleProject || projects[0]?.key || '';
  const isSample = S.project && S.project === b.settings.sampleProject;
  const latest = b.latest && b.latest.phase !== 'done' && b.latest.phase !== 'intake' ? b.latest : null;
  return h('div', {},
    h('div', { class: 'card' },
      h('h2', {}, `Hello ${b.user}. Which records should the court use?`),
      projects.length ? null : h('p', { class: 'note' }, 'You cannot see any Jira projects yet. Create a project in Jira first (any template), then reload this page.'),
      h('div', { class: 'row' },
        h('div', {}, h('label', { for: 'project' }, 'Jira project'),
          h('select', { id: 'project', onchange: (e) => { S.project = e.target.value; S.preview = null; render(); } },
            projects.map((p) => h('option', { value: p.key, selected: p.key === S.project ? true : undefined }, `${p.name} (${p.key})${p.key === b.settings.sampleProject ? ' · sample company' : ''}`)))),
        h('button', { type: 'button', disabled: !S.project || S.busy, onclick: loadSampleFlow }, isSample ? 'Refresh sample company' : 'Load sample company'),
        isSample ? h('button', { type: 'button', class: 'danger', disabled: S.busy, onclick: removeSampleFlow }, 'Remove sample company') : null),
      h('p', { class: 'muted' }, 'The sample company is an invented business with past projects, customer requests, a policy and reviews. Loading it creates real Jira issues labelled ', h('code', {}, 'idea-court-sample'), '. Removing it deletes only those issues.'),
      Object.keys(S.keyMap).length ? sampleKeys() : null,
      aiNotice(isSample)),
    latest ? h('div', { class: 'card' }, h('h2', {}, 'Resume your trial'), h('p', {}, `"${latest.pitch?.title || 'Untitled'}" is still in session.`),
      h('button', { type: 'button', onclick: () => { S.trial = latest; for (const e of latest.transcript) S.spoken.add(e.id); S.voicesUnlocked = true; render(); runCourt(); } }, 'Resume')) : null,
    h('div', { class: 'card' }, h('h2', {}, 'Put an idea on trial'),
      h('p', { class: 'muted' }, 'Five departments search your Jira history and argue against your idea. You argue back. Plain code (the Clerk) checks every number they cite, and a Judge rules.'),
      h('button', { type: 'button', class: 'primary', disabled: !S.project || S.busy, onclick: () => act(newTrialFlow) }, 'New trial')),
    b.isAdmin ? adminCard() : null);
}

function sampleKeys() {
  const want = [['LEG-52', 'finished privacy review'], ['CRM-44', 'portal already in progress'], ['DOC-31', 'business case after the cancellation'], ['PAY-88', 'past billing project']];
  return h('p', { class: 'note' }, 'Sample tips for your defence: ', want.filter(([k]) => S.keyMap[k]).map(([k, what], i) => [i ? ' · ' : '', h('b', {}, S.keyMap[k]), ` is the ${what}`]));
}

function aiNotice(isSample) {
  const b = S.boot;
  if (!b.aiConfigured) return h('p', { class: 'note' }, 'No AI key is set yet, so trials use the rules engine (labelled "Rules-only trial"). The app owner adds a key with forge variables.');
  if (isSample || b.settings.aiForRealProjects) return h('p', { class: 'muted' }, `AI is on for this project. ${b.aiTrialsLeft} of 5 AI trials left on this site today.`);
  return h('p', { class: 'note' }, 'AI is off for real projects, so this trial will use the rules engine. A Jira admin can turn AI on below. The Rovo agent works either way.');
}

function adminCard() {
  const on = S.boot.settings.aiForRealProjects;
  return h('div', { class: 'card' }, h('h2', {}, 'Admin: AI on real projects'),
    h('p', {}, 'Idea Court calls the free Gemini API (and Groq as a backup) from the server. On free tiers these providers may use what is sent to improve their products. With this on, trials on real projects send each issue\'s title, the first 500 characters of its description, its status and Idea Court figures to them. With this off, real projects use the rules engine, and only sample-company data is sent.'),
    h('label', {}, h('input', { type: 'checkbox', checked: on, style: { width: 'auto' }, onchange: (e) => act(async () => { S.boot.settings = await call('setAiForRealProjects', { on: e.target.checked }); }) }), ' Allow AI on real projects'));
}

async function loadSampleFlow() {
  await act(async () => {
    const p = await call('previewSample', { projectKey: S.project });
    S.keyMap = p.keyMap || S.keyMap;
    if (!p.toCreate) { S.info = `The sample company is already in ${S.project} (${p.existing} issues). Nothing to add.`; S.boot.settings.sampleProject = S.project; await call('loadSample', { projectKey: S.project, confirm: true }); return; }
    if (!(await confirmBox(`This will create ${p.toCreate} issues in ${S.project}, labelled idea-court-sample. Continue?`, `Create ${p.toCreate} issues`))) return;
    const r = await call('loadSample', { projectKey: S.project, confirm: true });
    S.keyMap = r.keyMap || {};
    S.boot.settings.sampleProject = S.project;
    S.info = `Created ${r.created} sample issues in ${S.project}.${r.failed ? ` ${r.failed} could not be created.` : ''}`;
  });
}
async function removeSampleFlow() {
  if (!(await confirmBox(`Delete the sample company's issues from ${S.project}? Only issues with the idea-court-sample label and Idea Court data are deleted.`, 'Delete sample issues'))) return;
  await act(async () => {
    const r = await call('removeSample', { projectKey: S.project, confirm: true });
    S.boot.settings.sampleProject = ''; S.keyMap = {};
    S.info = `Deleted ${r.deleted} sample issues.`;
  });
}
async function newTrialFlow(prefill) {
  S.trial = await call('newTrial', { projectKey: S.project });
  S.spoken = new Set(S.trial.transcript.map((e) => e.id));
  S.draft = prefill ? { ...prefill, linked: (prefill.linked || []).join(', ') } : null;
  S.info = '';
}

function intakeView() {
  const t = S.trial;
  const d = S.draft;
  return h('div', {},
    t.modeNote ? h('p', { class: 'note' }, t.modeNote) : null,
    h('div', { class: 'card' },
      h('h2', {}, 'Tell the court your idea'),
      h('p', { class: 'muted' }, 'Speak or type it the way you would pitch it: what it is, how many weeks, the budget and the team.'),
      h('label', { for: 'words' }, 'Your idea'),
      h('textarea', { id: 'words', value: S.words, oninput: (e) => { S.words = e.target.value; } }),
      h('div', { class: 'row' },
        micButton((text) => { S.words = `${S.words} ${text}`.trim(); render(); }),
        h('button', { type: 'button', class: 'primary', disabled: S.busy, onclick: () => act(async () => {
          if (!S.words.trim()) throw new Error('Type or speak your idea first.');
          S.trial = await call('intake', { trialId: t.id, words: S.words });
          S.draft = { ...S.trial.pitch, linked: (S.trial.pitch.linked || []).join(', ') };
        }) }, S.busy ? 'Reading…' : 'Read my idea'),
        h('button', { type: 'button', onclick: () => { const p = S.boot.samplePitch; S.words = `${p.title}. ${p.text}. ${p.weeks} weeks, $${p.budget.toLocaleString('en-US')}, ${p.team} team.`; S.draft = { ...p, linked: '' }; render(); } }, 'Use the sample pitch')),
      h('p', { class: 'muted' }, 'Dictation uses your browser\'s own speech service, which may send your audio to its provider (for example Google in Chrome). You can always type instead.')),
    d ? pitchForm(d) : null);
}

function pitchForm(d) {
  const t = S.trial;
  const field = (key, label, type = 'text') => h('div', {}, h('label', { for: `f-${key}` }, label),
    h('input', { id: `f-${key}`, type, value: d[key] ?? '', oninput: (e) => { d[key] = type === 'number' ? Number(e.target.value) || '' : e.target.value; } }));
  return h('div', { class: 'card' },
    h('h2', {}, 'Your pitch'),
    t.question ? h('p', { class: 'note' }, h('b', {}, 'Intake asks: '), t.question) : null,
    field('title', 'Title'),
    h('label', { for: 'f-text' }, 'Description'), h('textarea', { id: 'f-text', value: d.text || '', oninput: (e) => { d.text = e.target.value; } }),
    h('div', { class: 'row' }, field('weeks', 'Weeks', 'number'), field('budget', 'Budget (US dollars)', 'number'), field('team', 'Team')),
    h('label', {}, h('input', { type: 'checkbox', checked: d.usesCustomerData, style: { width: 'auto' }, onchange: (e) => { d.usesCustomerData = e.target.checked; } }), ' Uses customer data'),
    field('linked', 'Evidence to link now (Jira keys, comma separated, optional)'),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', disabled: S.busy, onclick: startFlow }, 'Start trial')),
    h('p', { class: 'muted' }, 'Voices start when you click Start trial. Press ', h('kbd', {}, 'M'), ' to mute, ', h('kbd', {}, 'Esc'), ' to skip a line.'));
}

async function startFlow() {
  // Unlock speech inside this click, as browsers require.
  S.voicesUnlocked = true;
  if (canSpeak()) { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance('')); }
  await act(async () => {
    const d = S.draft;
    S.trial = await call('start', { trialId: S.trial.id, pitch: { ...d, weeks: Number(d.weeks), budget: Number(d.budget),
      linked: String(d.linked || '').split(/[\s,]+/).map((k) => k.trim().toUpperCase()).filter(Boolean) } });
  });
  runCourt();
}

// ---------- the courtroom ----------
// ---------- the courtroom scene ----------
// Original artwork: simple icons per role, all static strings (no record text goes into innerHTML unescaped).
const ICONS = {
  Sales: '<path d="M-9 -3 L5 -9 V9 L-9 3 Z M-12 -3 H-9 V3 H-12 Z M-6 3 L-4 10 H-1 L-3 4 Z" fill="#fff"/>',
  Finance: '<text y="9" font-size="26" font-weight="800" fill="#fff" text-anchor="middle" font-family="-apple-system,Helvetica,Arial">$</text>',
  Legal: '<g stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"><path d="M0 -10 V9 M-7 9 H7 M-10 -6 H10"/></g><path d="M-10 -6 L-13.5 2 H-6.5 Z M10 -6 L6.5 2 H13.5 Z" fill="#fff"/>',
  Business: '<g fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"><rect x="-10" y="-5" width="20" height="14" rx="2.5"/><path d="M-4 -5 V-8.5 H4 V-5 M-10 1 H10"/></g>',
  Software: '<text y="4.5" font-size="13" font-weight="800" fill="#fff" text-anchor="middle" font-family="Menlo,monospace">&lt;/&gt;</text>',
  Judge: '<g fill="#fff" transform="rotate(-35)"><rect x="-9" y="-10" width="14" height="8" rx="2"/><rect x="-3.5" y="-3" width="3" height="15" rx="1.5"/></g><rect x="-2" y="9" width="12" height="3" rx="1.5" fill="#fff"/>',
  Clerk: '<path d="M-8 0 L-2 6 L9 -7" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  witness: '<g fill="#fff"><circle cy="-5" r="5"/><path d="M-9.5 10 Q0 -6 9.5 10 Z"/></g>',
  You: '<text y="4" font-size="10" font-weight="800" fill="#fff" text-anchor="middle" font-family="-apple-system,Helvetica,Arial">YOU</text>',
  Court: '<g stroke="#fff" stroke-width="2" fill="none"><path d="M0 -10 V9 M-8 9 H8 M-10 -5 H10"/></g>',
};
const ROLE_COLOR = { Judge: '#1d2433', Clerk: '#6b7280', witness: 'var(--witness)', You: 'var(--You)', Court: '#6b7280' };
const roleOf = (e) => (e.kind === 'witness' ? 'witness' : DEPTS.includes(e.speaker) || ['Judge', 'Clerk', 'You', 'Court'].includes(e.speaker) ? e.speaker : 'Court');
const colorOf = (role) => ROLE_COLOR[role] || `var(--${role})`;
function avatar(role, size = 34) {
  const el = h('span', { class: 'avatar', style: { '--c': colorOf(role), width: `${size}px`, height: `${size}px` }, 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="-16 -16 32 32" width="${size}" height="${size}"><circle r="16" fill="${colorOf(role)}"/>${ICONS[role] || ICONS.Court}</svg>`;
  return el;
}
function seatState(dept) {
  const ruling = !S.playing && S.trial?.verdict?.rulings?.find((r) => r.department === dept);
  if (ruling) return ruling.ruling;
  const p = S.trial?.points?.[dept];
  // Only show a department's state once its line has been played.
  if (!p || !(S.trial?.transcript || []).some((e) => e.speaker === dept && S.spoken.has(e.id) && ['claim', 'struck', 'withdraw', 'satisfied'].includes(e.kind))) return '';
  return { open: 'objects', withdrawn: 'withdrew', satisfied: 'no objection', struck: 'struck', accepted: 'point accepted' }[p.status] || p.status;
}
const PILL = { objects: '#b3261e', sustained: '#b3261e', withdrew: '#1e7b45', withdrawn: '#1e7b45', 'no objection': '#1e7b45', overruled: '#1e7b45', struck: '#6b7280', 'point accepted': '#a16207' };
function pill(x, y, label) {
  if (!label) return `<text class="state" x="${x}" y="${y + 14}">waiting</text>`;
  const w = Math.max(64, label.length * 7.4 + 22);
  return `<rect x="${x - w / 2}" y="${y}" width="${w}" height="21" rx="10.5" fill="${PILL[label] || '#6b7280'}"/>
    <text x="${x}" y="${y + 14.5}" class="pill-text">${esc(label)}</text>`;
}
const waves = (x, y) => `<g class="waves" transform="translate(${x} ${y})">${[-8, -2.5, 3, 8.5].map((dx, i) => `<rect x="${dx}" y="-7" width="3" height="14" rx="1.5" style="animation-delay:${i * 0.12}s"/>`).join('')}</g>`;
const dots = (x, y) => `<g class="dots" transform="translate(${x} ${y})">${[-8, 0, 8].map((dx, i) => `<circle cx="${dx}" r="3" style="animation-delay:${i * 0.18}s"/>`).join('')}</g>`;
function thinkingRole() {
  const t = S.trial;
  return S.running && t?.waiting && t.nextSpeaker && t.nextSpeaker !== S.speaking ? t.nextSpeaker : null;
}
function sceneSvg() {
  const t = S.trial;
  const thinking = thinkingRole();
  const seats = DEPTS.map((d, i) => {
    const x = 100 + i * 150; const y = 196;
    const state = seatState(d);
    const cls = `seat${S.speaking === d ? ' speaking' : ''}${thinking === d ? ' thinking' : ''}${state && !['objects', 'sustained'].includes(state) ? ' settled' : ''}`;
    return `<g class="${cls}" aria-label="${d}: ${esc(state || 'waiting')}">
      <g class="lift">
        <rect class="podium" x="${x - 64}" y="${y}" width="128" height="104" rx="14" style="stroke:var(--${d})"/>
        <g transform="translate(${x} ${y + 30})"><circle r="25" fill="var(--${d})"/><g transform="scale(1.25)">${ICONS[d]}</g></g>
        <text x="${x}" y="${y + 74}" class="seat-name">${d}</text>
        ${S.speaking === d ? waves(x, y - 10) : thinking === d ? dots(x, y - 10) : ''}
      </g>
      ${pill(x, y + 82, state)}</g>`;
  }).join('');
  const lastWitness = [...(t?.transcript || [])].reverse().find((e) => e.kind === 'witness' && S.spoken.has(e.id));
  const small = (role, x, y, title, sub, on) => `<g class="seat${S.speaking === role ? ' speaking' : ''}">
      <g class="lift"><rect class="podium" x="${x - 62}" y="${y}" width="124" height="70" rx="12" style="stroke:${colorOf(role)}"/>
      ${on ? `<g transform="translate(${x} ${y + 24})"><circle r="17" fill="${colorOf(role)}"/>${ICONS[role]}</g>` : ''}
      <text x="${x}" y="${y + (on ? 56 : 40)}" class="seat-name small">${esc(title)}</text>
      ${S.speaking === role ? waves(x, y - 9) : ''}</g>
      <text class="state" x="${x}" y="${y + 88}">${esc(sub)}</text></g>`;
  return `<svg viewBox="0 0 800 430" role="img" aria-label="The courtroom">
    <defs><linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6eedf"/><stop offset="1" stop-color="#eadbc0"/></linearGradient>
      <linearGradient id="wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a26d43"/><stop offset="1" stop-color="#7a4d2c"/></linearGradient></defs>
    <rect width="800" height="430" fill="url(#wall)"/>
    <rect y="330" width="800" height="100" fill="#d8c29d"/><path d="M0 330 H800" stroke="#b89a6c" stroke-width="3"/>
    ${[100, 250, 400, 550, 700].map((x) => `<path d="M${x} 330 V430" stroke="#c9ae83" stroke-width="1"/>`).join('')}
    <circle cx="400" cy="62" r="54" fill="#efe2c4" stroke="#c9a227" stroke-width="2"/>
    <g class="seat${S.speaking === 'Judge' ? ' speaking' : ''}${thinking === 'Judge' ? ' thinking' : ''}"><g class="lift">
      <g transform="translate(400 52)"><circle r="27" fill="#1d2433"/><g transform="scale(1.3)">${ICONS.Judge}</g></g>
      <rect x="282" y="84" width="236" height="58" rx="10" fill="url(#wood)"/>
      <text x="400" y="119" class="bench-text">THE JUDGE</text>
      ${S.speaking === 'Judge' ? waves(400, 14) : thinking === 'Judge' ? dots(400, 14) : ''}</g></g>
    ${small('witness', 92, 46, 'Witness stand', lastWitness ? `${lastWitness.key} testifies` : 'empty', Boolean(lastWitness))}
    ${small('Clerk', 708, 46, 'The Clerk', 'checks every claim', true)}
    ${seats}
    <g class="seat${S.speaking === 'You' ? ' speaking' : ''}"><g class="lift">
      <rect class="podium" x="336" y="352" width="128" height="62" rx="12" style="stroke:var(--You)"/>
      <g transform="translate(372 383)"><circle r="18" fill="var(--You)"/>${ICONS.You}</g>
      <text x="420" y="388" class="seat-name">You</text></g></g>
  </svg>`;
}
function renderScene() {
  const box = document.getElementById('scene');
  if (!box) return;
  box.innerHTML = sceneSvg(); // built only from our own strings and escaped values
  const cap = document.getElementById('caption');
  if (cap) {
    cap.className = `caption${S.captions ? '' : ' hidden'}`;
    const role = S.speaking && S.caption ? (S.speaking === 'witness' ? 'witness' : S.speaking) : null;
    const think = thinkingRole();
    cap.replaceChildren(...(S.caption && S.speaking ? [avatar(role, 30), h('span', {}, h('b', {}, `${S.caption.who}: `), S.caption.text)]
      : think ? [avatar(think, 30), h('span', { class: 'thinking-text' }, `${think} is ${think === 'Judge' ? 'weighing the points' : 'preparing an argument'}…`)]
        : S.trial?.phase === 'done' && S.trial.verdict ? [avatar('Judge', 30), h('span', {}, h('b', {}, 'The court has ruled: '), `${S.trial.verdict.score}/100. ${S.trial.verdict.summary}`)]
          : [h('span', { class: 'muted' }, S.trial?.phase === 'defence' ? 'Your turn: answer an objection below.' : ' ')]));
  }
}

const FIELD_WORDS = { actualWeeks: 'actual weeks', plannedWeeks: 'planned weeks', actualCost: 'actual cost', budget: 'budget', weeks: 'weeks' };
function checkWords(c) {
  const f = FIELD_WORDS[c.field] || c.field;
  const of = c.recordKeys.length ? ` of ${c.recordKeys.join(', ')}` : '';
  return {
    value: `${f}${of}`, median: `median ${f}${of}`, mean: `average ${f}${of}`, min: `lowest ${f}${of}`, max: `highest ${f}${of}`,
    count: `number of records (${c.recordKeys.join(', ')})`, distinct_customers: `customers asking${of}`,
    median_overrun_pct: `median % over plan (${c.field})${of}`, median_cost_per_week: `median cost per week${of}`,
    pitch: `your pitch's ${f}`, projected_cost: `median cost per week${of} × your weeks`,
  }[c.statistic] || `${c.statistic}${of}`;
}
function entryView(e) {
  const role = roleOf(e);
  if (e.kind === 'system' || e.kind === 'activity') return h('div', { class: `entry ${e.kind}` }, e.text);
  const who = e.kind === 'witness' ? `${e.key} · witness` : e.to ? `You → ${e.to}` : e.speaker;
  const tag = { claim: 'objects', withdraw: 'withdraws', satisfied: 'no objection', struck: 'struck', witness: e.title, verdict: `score ${e.score}/100` }[e.kind];
  return h('div', { class: `entry ${e.kind}`, style: { '--c': colorOf(role) } },
    avatar(role, 34),
    h('div', { class: 'body' },
      h('div', { class: 'who' }, who, tag ? h('span', { class: 'tag' }, tag) : null, e.rules ? h('span', { class: 'rules-tag' }, 'rules engine') : null,
        e.demo ? h('span', { class: 'rules-tag' }, 'demonstration: a deliberately false claim') : null),
      h('div', { class: 'text' }, e.kind === 'witness' ? `“${e.text}”` : e.text),
      e.change ? h('div', { class: 'fix' }, `Changed the plan: ${Object.entries(e.change).map(([k, v]) => `${k} → ${k === 'budget' ? money(v) : v}`).join(', ')}`) : null,
      e.fix ? h('div', { class: 'fix' }, h('b', {}, 'To answer this: '), e.fix) : null,
      e.checked?.length ? h('div', { class: 'clerkbox' }, h('div', { class: 'clerkhead' }, avatar('Clerk', 16), ' Clerk verified'),
        h('ul', { class: 'checks', 'aria-label': 'Checked by the Clerk' }, e.checked.map((c) => h('li', {}, h('b', {}, `${c.value.toLocaleString('en-US')}`), ` = ${checkWords(c)}`)))) : null,
      e.cites?.length ? h('div', { class: 'evidence', 'aria-label': 'Evidence' }, e.cites.map((c) => h('span', { class: 'ev' }, h('b', {}, c.key), ` ${c.title}`))) : null,
      e.kind === 'struck' ? [h('div', { class: 'stamp', role: 'status' }, 'Struck from the record'),
        e.problems?.length ? h('ul', { class: 'problems' }, e.problems.map((p) => h('li', {}, p.message))) : null] : null));
}

const STEPS = [['Pitch', ['intake']], ['Openings', ['openings']], ['Your defence', ['defence', 'replies']], ['Verdict', ['verdict', 'done']]];
function stepper(phase) {
  const at = STEPS.findIndex(([, ps]) => ps.includes(phase));
  return h('ol', { class: 'stepper', 'aria-label': 'Trial progress' }, STEPS.map(([label], i) =>
    h('li', { class: i < at ? 'done' : i === at ? 'current' : '' , 'aria-current': i === at ? 'step' : undefined }, h('span', { class: 'num' }, i < at ? '✓' : String(i + 1)), label)));
}

function courtView() {
  const t = S.trial;
  const busy = S.running || Boolean(S.playing);
  const think = !S.playing && thinkingRole();
  const record = recordPanel(t, think);
  const view = h('div', {},
    stepper(t.phase),
    t.modeNote ? h('p', { class: 'note' }, t.modeNote) : null,
    h('div', { class: 'court' },
      h('div', {}, h('div', { class: 'scene', id: 'scene' }), h('div', { id: 'caption', class: 'caption', 'aria-hidden': 'true' })),
      h('div', { class: 'card recordcard' }, h('h2', {}, 'The record', h('span', { class: 'muted' }, ` · ${t.pitch?.title || ''}`)), record)),
    t.phase === 'defence' && !busy ? defenceView() : t.phase === 'done' && !busy ? verdictView() : h('div', { class: 'card session' },
      h('p', {}, busy ? 'The court is in session. Every claim is checked by the Clerk before it appears.' : 'Waiting for the court.'),
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: stopSpeaking }, 'Skip this line (Esc)'),
        !busy ? h('button', { type: 'button', class: 'primary', onclick: runCourt }, 'Continue') : null)));
  setTimeout(renderScene);
  return view;
}

// The record panel is built once per trial and only grows: new entries are appended (and only they animate),
// so it never jumps back to the top. It follows new entries only while you're at the bottom.
function recordPanel(t, think) {
  if (!S.rec || S.rec.trialId !== t.id) {
    const el = h('div', { class: 'record', role: 'log', 'aria-live': 'polite', 'aria-label': 'The court record' });
    S.rec = { trialId: t.id, el, ids: new Set(), thinking: null, top: 0, atBottom: true, grew: false };
    el.addEventListener('scroll', () => { S.rec.top = el.scrollTop; S.rec.atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40; });
  }
  const rec = S.rec;
  if (rec.thinking) { rec.thinking.remove(); rec.thinking = null; }
  for (const e of t.transcript) {
    if (!S.spoken.has(e.id) || rec.ids.has(e.id)) continue;
    const node = entryView(e);
    node.classList.add('fresh');
    rec.el.append(node); rec.ids.add(e.id); rec.grew = true;
  }
  if (think) {
    rec.thinking = h('div', { class: 'entry thinking', style: { '--c': colorOf(think) } }, avatar(think, 34),
      h('div', { class: 'body' }, h('div', { class: 'who' }, think), h('div', { class: 'text typing' }, think === 'Judge' ? 'weighing the points' : 'searching the records and preparing an argument', h('span', { class: 'typing-dots' }, h('i'), h('i'), h('i')))));
    rec.el.append(rec.thinking); rec.grew = true;
  }
  return rec.el;
}
// Called right after the page is redrawn: put the record back where it was, then follow new entries smoothly.
function settleRecord() {
  const rec = S.rec;
  if (!rec || !rec.el.isConnected) return;
  rec.el.scrollTop = rec.top; // re-attaching a node can reset its scroll position
  if (rec.grew && rec.atBottom) {
    rec.el.scrollTo({ top: rec.el.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  rec.grew = false;
  setTimeout(() => { rec.el.querySelectorAll('.entry.fresh').forEach((n) => n.classList.remove('fresh')); }, 450);
}

function defenceView() {
  const t = S.trial;
  const open = DEPTS.map((d) => t.points[d]).filter((p) => p && p.status === 'open');
  const D = S.defence;
  if (!open.some((p) => p.department === D.department)) D.department = open[0]?.department || '';
  if (D.weeks === '') D.weeks = t.pitch.weeks; if (D.budget === '') D.budget = t.pitch.budget;
  const send = (extra = {}) => act(async () => {
    const change = {};
    if (Number(D.weeks) && Number(D.weeks) !== t.pitch.weeks) change.weeks = Number(D.weeks);
    if (Number(D.budget) && Number(D.budget) !== t.pitch.budget) change.budget = Number(D.budget);
    S.trial = await call('defend', { trialId: t.id, defence: { department: D.department, text: D.text, link: D.link, change, cutScope: D.cut, ...extra } });
    S.defence = { department: '', text: '', link: '', weeks: '', budget: '', cut: '' };
    playNew();
    runCourt();
  });
  return h('div', { class: 'card' },
    h('h2', {}, open.length ? 'Your defence' : 'No objections remain'),
    open.length ? [
      h('p', { class: 'muted' }, 'Words alone do not win. Link a record, change the plan or cut the scope. The department replies, and its reply is checked by the Clerk too.'),
      h('fieldset', { class: 'points', style: { border: '0', padding: '0' } }, h('legend', { class: 'muted' }, 'Answer which objection?'),
        open.map((p) => h('label', { class: 'point' },
          h('input', { type: 'radio', name: 'dept', value: p.department, checked: p.department === D.department, onchange: () => { D.department = p.department; } }),
          h('span', {}, h('span', { class: 'dept', style: { color: `var(--${p.department})` } }, `${p.department}: `), p.text)))),
      h('label', { for: 'def-text' }, 'Your argument'),
      h('textarea', { id: 'def-text', value: D.text, oninput: (e) => { D.text = e.target.value; } }),
      h('div', { class: 'row' },
        micButton((text) => { D.text = `${D.text} ${text}`.trim(); render(); }),
        h('div', {}, h('label', { for: 'def-link' }, 'Link a record (Jira key)'), h('input', { id: 'def-link', value: D.link, placeholder: S.keyMap['LEG-52'] || 'e.g. ABC-12', oninput: (e) => { D.link = e.target.value; } })),
        h('div', {}, h('label', { for: 'def-weeks' }, 'Weeks'), h('input', { id: 'def-weeks', type: 'number', value: D.weeks, oninput: (e) => { D.weeks = e.target.value; } })),
        h('div', {}, h('label', { for: 'def-budget' }, 'Budget ($)'), h('input', { id: 'def-budget', type: 'number', value: D.budget, oninput: (e) => { D.budget = e.target.value; } }))),
      h('details', {}, h('summary', {}, 'Cut the scope'),
        h('label', { for: 'def-cut' }, 'New, smaller description'), h('textarea', { id: 'def-cut', value: D.cut, oninput: (e) => { D.cut = e.target.value; } })),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'primary', disabled: S.busy || !D.department, onclick: () => send() }, 'Answer'),
        h('button', { type: 'button', disabled: S.busy || !D.department, onclick: () => send({ accept: true }) }, 'Accept this point'),
        h('button', { type: 'button', disabled: S.busy, onclick: restFlow }, 'Rest my case'),
        testClerkButton())]
      : h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', disabled: S.busy, onclick: restFlow }, 'Hear the verdict')));
}
// Sends a deliberately false claim (labelled as a demonstration) through the real Clerk.
function testClerkButton() {
  return h('button', { type: 'button', disabled: S.busy, title: 'Sends a deliberately false claim through the Clerk', onclick: () => act(async () => {
    S.trial = await call('testClerk', { trialId: S.trial.id });
    playNew(); // keep the buttons usable while the demonstration is read out
  }) }, 'Test the Clerk');
}
function restFlow() { act(async () => { S.trial = await call('rest', { trialId: S.trial.id }); }).then(runCourt); }

function verdictText(v, t) {
  return [`Idea Court verdict: "${t.pitch.title}" (${v.mode === 'ai' ? 'AI trial' : 'Rules-only trial'})`, `Score: ${v.score}/100`, v.summary, '',
    ...v.rulings.map((r) => `${r.department}: ${r.ruling}. ${r.reason}`),
    ...(v.gaps.length ? ['', 'Gaps to close:', ...v.gaps.map((g) => `- ${g.department}: ${g.fix}`)] : []),
    ...(v.comparison ? ['', `Retrial: ${v.comparison.from} → ${v.comparison.to}`] : [])].join('\n');
}
function scoreRing(score) {
  const el = h('span', { class: 'ring', 'aria-hidden': 'true' });
  const c = 2 * Math.PI * 42; const color = score >= 75 ? '#1e7b45' : score >= 50 ? '#c28a00' : '#b3261e';
  el.innerHTML = `<svg viewBox="0 0 100 100" width="110" height="110"><circle cx="50" cy="50" r="42" fill="none" stroke="#eee6d8" stroke-width="10"/>
    <circle cx="50" cy="50" r="42" fill="none" stroke="${color}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${(c * score / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 50 50)"/>
    <text x="50" y="57" text-anchor="middle" font-size="24" font-weight="800" fill="#1d2433" font-family="-apple-system,Helvetica,Arial">${Number(score)}</text></svg>`;
  return el;
}
function verdictView() {
  const t = S.trial; const v = t.verdict;
  const c = v.comparison;
  return h('div', { class: 'card' },
    h('h2', {}, 'The verdict'),
    h('div', { class: 'verdict-head' }, scoreRing(v.score),
      h('div', {}, h('p', { class: 'score' }, `${v.score}/100`), h('p', { class: 'summary' }, v.summary))),
    c ? h('p', { class: 'compare' }, `Retrial: ${c.from} → ${c.to}. `, c.resolved.length ? `Resolved: ${c.resolved.join(', ')}. ` : '', c.remaining.length ? `Still standing: ${c.remaining.join(', ')}. ` : '', c.added.length ? `New: ${c.added.join(', ')}.` : '') : null,
    h('table', { class: 'rulings' }, h('thead', {}, h('tr', {}, h('th', {}, 'Department'), h('th', {}, 'Ruling'), h('th', {}, 'Why'))),
      h('tbody', {}, v.rulings.map((r) => h('tr', {}, h('td', {}, r.department), h('td', { class: `ruling-${r.ruling.split(' ')[0]}` }, r.ruling), h('td', {}, r.reason))))),
    v.gaps.length ? [h('h3', {}, 'Gaps to close before you pitch'), h('ul', {}, v.gaps.map((g) => h('li', {}, `${g.department}: ${g.fix}`)))] : null,
    t.gapTasks?.length ? h('p', { class: 'note' }, `Created Jira tasks: ${t.gapTasks.join(', ')}`) : null,
    h('div', { class: 'row' },
      v.gaps.length && !t.gapTasks?.length ? h('button', { type: 'button', disabled: S.busy, onclick: async () => {
        if (!(await confirmBox(`Create ${v.gaps.length} task${v.gaps.length > 1 ? 's' : ''} in ${t.projectKey}, one per gap?`, 'Create tasks'))) return;
        act(async () => { const r = await call('createGapTasks', { trialId: t.id, confirm: true }); S.trial = { ...S.trial, gapTasks: r.created }; });
      } }, 'Create gap tasks in Jira') : null,
      h('button', { type: 'button', onclick: () => { const ta = document.getElementById('verdict-text'); ta.hidden = false; ta.select(); try { navigator.clipboard?.writeText(ta.value); S.info = 'Verdict copied.'; } catch { /* selected for manual copy */ } } }, 'Copy verdict'),
      h('button', { type: 'button', class: 'primary', disabled: S.busy, onclick: () => act(async () => { const p = t.pitch; S.project = t.projectKey; await newTrialFlow(p); S.words = ''; }) }, 'Retrial with changes'),
      h('button', { type: 'button', onclick: () => { S.trial = null; S.draft = null; S.words = ''; act(async () => { S.boot = await call('bootstrap'); }); } }, 'New idea')),
    h('textarea', { id: 'verdict-text', hidden: true, readonly: true, value: verdictText(v, t), 'aria-label': 'Verdict text' }));
}

// ---------- render ----------
function render() {
  statusBar();
  const app = document.getElementById('app');
  const view = !S.boot ? h('p', { class: 'loading' }, S.error || 'Opening the court…')
    : !S.trial ? setupView()
      : S.trial.phase === 'intake' ? intakeView()
        : courtView();
  app.replaceChildren(...messages().filter(Boolean), view);
  settleRecord();
}

document.getElementById('mute').addEventListener('click', () => { S.muted = !S.muted; if (S.muted) stopSpeaking(); render(); });
document.getElementById('captions').addEventListener('click', () => { S.captions = !S.captions; render(); });
document.addEventListener('keydown', (e) => {
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.metaKey || e.ctrlKey) return;
  if (e.key === 'm' || e.key === 'M') { S.muted = !S.muted; if (S.muted) stopSpeaking(); render(); }
  if (e.key === 'c' || e.key === 'C') { S.captions = !S.captions; render(); }
  if (e.key === 'Escape') stopSpeaking();
});
if (canSpeak()) speechSynthesis.onvoiceschanged = () => { voicePool = null; };

(async () => {
  try { S.boot = await call('bootstrap'); S.keyMap = S.boot.keyMap || {}; } catch (e) { S.error = `Could not open the court: ${e.message}`; }
  render();
})();
