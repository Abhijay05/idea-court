// Replaces the demo video's voiceover with ElevenLabs voices, then rebuilds the video. No re-recording needed.
// Needs ELEVENLABS_API_KEY in .env (never printed). Uses about 1,700 characters of the monthly allowance.
// Usage: node scripts/voiceover-elevenlabs.mjs [voice name, default: first good premade narrator]
// Options via env: MODEL (default eleven_multilingual_v2)
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LINES } from './lib/narration.mjs';
import { loadEnv } from './local-trial.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WORK = join(ROOT, 'video', 'work');
const ENV = loadEnv();
const KEY = ENV.ELEVENLABS_API_KEY;
const MODEL = process.env.MODEL || 'eleven_multilingual_v2';
if (!KEY) { console.log('Add ELEVENLABS_API_KEY=... to .env first.'); process.exit(1); }
const api = async (path, opts = {}) => {
  const res = await fetch(`https://api.elevenlabs.io${path}`, { ...opts, headers: { 'xi-api-key': KEY, ...(opts.headers || {}) } });
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res;
};

// Use the voice chosen in .env (ELEVENLABS_VOICE_ID) if the plan allows it, else a calm premade narrator.
// Long-standing premade voices, tried directly when the key may not list voices (needs only text-to-speech permission).
const KNOWN = [['Rachel', '21m00Tcm4TlvDq8ikWAM'], ['Sarah', 'EXAVITQu4vr4xnSDxMaL'], ['Alice', 'Xb7hH8MSUJpSbSDYk0k2'], ['Matilda', 'XrExE9yKIg1WjnnlVkGX'],
  ['Brian', 'nPczCjzI2devNBz1zQrb'], ['George', 'JBFqnCBsd6RMkjVDRZzb'], ['Daniel', 'onwK4e9ZLuTAKqWW03F9']].map(([name, voice_id]) => ({ name, voice_id }));
let voices = [];
try { voices = (await (await api('/v2/voices?category=premade&page_size=100')).json()).voices || []; } catch { voices = []; }
if (!voices.length) {
  for (const v of KNOWN) {
    const probe = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${v.voice_id}?output_format=mp3_22050_32`, {
      method: 'POST', headers: { 'xi-api-key': KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Hi.', model_id: MODEL }) });
    if (probe.ok) { voices.push(v); break; }
  }
}
let chosen = null;
if (ENV.ELEVENLABS_VOICE_ID && process.env.SKIP_CHOSEN !== '1') {
  const probe = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${ENV.ELEVENLABS_VOICE_ID}?output_format=mp3_22050_32`, {
    method: 'POST', headers: { 'xi-api-key': KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Hi.', model_id: MODEL }) });
  if (probe.ok) chosen = { voice_id: ENV.ELEVENLABS_VOICE_ID, name: 'your chosen voice (ELEVENLABS_VOICE_ID)' };
  else console.log(`Your chosen voice can't be used on this plan (HTTP ${probe.status}); using a premade voice instead.`);
}
const wanted = [process.argv[2], 'Rachel', 'Sarah', 'Alice', 'Matilda', 'Brian', 'George', 'Daniel', 'Adam'].filter(Boolean).map((n) => n.toLowerCase());
const voice = chosen || wanted.map((n) => voices.find((v) => v.name.toLowerCase().startsWith(n))).find(Boolean) || voices[0];
if (!voice) throw new Error('No voices available on this account.');
console.log(`Voice: ${voice.name} · model: ${MODEL} · other options: ${voices.slice(0, 12).map((v) => v.name.split(' ')[0]).join(', ')}`);

const meta = JSON.parse(readFileSync(join(WORK, 'meta.json'), 'utf8'));
mkdirSync(join(WORK, 'mac-voice'), { recursive: true });
const keys = meta.cues.map((c) => c.key);
let chars = 0;
for (const [i, cue] of meta.cues.entries()) {
  const text = LINES[cue.key];
  chars += text.length;
  const aiff = join(WORK, `${cue.key}.aiff`);
  if (existsSync(aiff) && !existsSync(join(WORK, 'mac-voice', `${cue.key}.aiff`))) copyFileSync(aiff, join(WORK, 'mac-voice', `${cue.key}.aiff`));
  const res = await api(`/v1/text-to-speech/${voice.voice_id}?output_format=mp3_44100_128`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, model_id: MODEL, voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.15, use_speaker_boost: true },
      previous_text: i ? LINES[keys[i - 1]] : undefined, next_text: i + 1 < keys.length ? LINES[keys[i + 1]] : undefined }),
  });
  const mp3 = join(WORK, `${cue.key}.mp3`);
  writeFileSync(mp3, Buffer.from(await res.arrayBuffer()));
  const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp3]).toString().trim());
  // Each line must finish before the next moment starts; speed up slightly (at most 20%) only if it would overlap.
  const next = meta.cues[i + 1];
  const room = next ? next.at - cue.at - 0.3 : Infinity;
  const tempo = Math.min(1.2, Math.max(1, dur / room));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', mp3, '-af', `atempo=${tempo.toFixed(3)},loudnorm=I=-16:TP=-1.5`, '-ar', '44100', aiff]);
  cue.dur = dur / tempo;
  console.log(`  ${cue.key.padEnd(9)} ${cue.dur.toFixed(1)}s${tempo > 1 ? ` (sped up ${Math.round((tempo - 1) * 100)}% to fit)` : ''}`);
}
writeFileSync(join(WORK, 'meta.json'), JSON.stringify(meta));
console.log(`Used about ${chars} characters.`);
execFileSync('node', [join(ROOT, 'scripts', 'assemble-demo.mjs')], { stdio: 'inherit' });
