// Gives the agents real voices in the demo video: every line the courtroom spoke during the recording
// (logged by record-demo.mjs) is voiced with a different ElevenLabs voice per role, then fitted to its moment.
// Falls back to macOS voices if ElevenLabs is unavailable or out of credits.
// Usage: node scripts/agent-voices.mjs   (then node scripts/assemble-demo.mjs)
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from './local-trial.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WORK = join(ROOT, 'video', 'work');
const KEY = loadEnv().ELEVENLABS_API_KEY;
const MODEL = process.env.AGENT_MODEL || 'eleven_flash_v2_5'; // half the credits of the narration model
const meta = JSON.parse(readFileSync(join(WORK, 'meta.json'), 'utf8'));
const lines = meta.speech || [];
if (!lines.length) { console.log('No spoken lines recorded. Re-record with: node scripts/record-demo.mjs'); process.exit(1); }

// Premade ElevenLabs voices to try per role (the narrator uses Sarah, so agents don't).
const CANDIDATES = {
  Judge: [['George', 'JBFqnCBsd6RMkjVDRZzb'], ['Bill', 'pqHfZKP75CvOlQylNhV4'], ['Brian', 'nPczCjzI2devNBz1zQrb']],
  Sales: [['Jessica', 'cgSgspJ2msm6clMCkdW9'], ['Laura', 'FGY2WhTYpPnrIDTdsKH5'], ['Alice', 'Xb7hH8MSUJpSbSDYk0k2']],
  Finance: [['Brian', 'nPczCjzI2devNBz1zQrb'], ['Roger', 'CwhRBWXzGAHq8TQ4Fs17'], ['Bill', 'pqHfZKP75CvOlQylNhV4']],
  Legal: [['Matilda', 'XrExE9yKIg1WjnnlVkGX'], ['Alice', 'Xb7hH8MSUJpSbSDYk0k2'], ['Charlotte', 'XB0fDUnXU5powFXDhCwa']],
  Business: [['Eric', 'cjVigY5qzO86Huf0OWal'], ['Chris', 'iP95p4xoKVk53GoZ742B'], ['Will', 'bIHbv24MWmeRgasZH58o']],
  Software: [['Liam', 'TX3LPaxmHKxFdv7VOQHJ'], ['Charlie', 'IKne3meq5aSn9XLyUdCD'], ['Will', 'bIHbv24MWmeRgasZH58o']],
  Clerk: [['Daniel', 'onwK4e9ZLuTAKqWW03F9'], ['Callum', 'N2lVS1w4EtoT3dr4eOWO'], ['River', 'SAz9YHcvj6GT2YYXdXww']],
  witness: [['Lily', 'pFZP5JQG7iQjIQuC4Bku'], ['Callum', 'N2lVS1w4EtoT3dr4eOWO'], ['Charlotte', 'XB0fDUnXU5powFXDhCwa']],
  Court: [['Daniel', 'onwK4e9ZLuTAKqWW03F9'], ['River', 'SAz9YHcvj6GT2YYXdXww']],
};
const MAC = { Judge: 'Reed (English (UK))', Sales: 'Karen', Finance: 'Daniel', Legal: 'Tara', Business: 'Rishi', Software: 'Aman', Clerk: 'Samantha', witness: 'Shelley (English (UK))', Court: 'Samantha' };

async function tts(voiceId, text, outFile) {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
    method: 'POST', headers: { 'xi-api-key': KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, model_id: MODEL, voice_settings: { stability: 0.45, similarity_boost: 0.75, style: 0.2, use_speaker_boost: true } }),
  });
  if (!res.ok) { const e = new Error(`ElevenLabs ${res.status}`); e.status = res.status; throw e; }
  if (outFile) writeFileSync(outFile, Buffer.from(await res.arrayBuffer()));
  return true;
}

const voices = {}; const used = new Set();
let eleven = Boolean(KEY);
for (const role of [...new Set(lines.map((l) => l.role))]) {
  if (!eleven) break;
  for (const [name, id] of CANDIDATES[role] || CANDIDATES.Court) {
    if (used.has(id) && role !== 'Court') continue;
    try { await tts(id, 'Hi.'); voices[role] = { name, id }; used.add(id); break; } catch (e) { if (e.status === 401 || e.status === 429) { eleven = false; break; } }
  }
}
console.log('Voices:', Object.entries(voices).map(([r, v]) => `${r}=${v.name}`).join(', ') || '(macOS fallback)');

let chars = 0;
for (const [i, line] of lines.entries()) {
  const mp3 = join(WORK, `speech-${i}.mp3`);
  const aiff = join(WORK, `speech-${i}.aiff`);
  let ok = false;
  if (eleven && voices[line.role]) {
    try { await tts(voices[line.role].id, line.text, mp3); ok = true; chars += line.text.length; } catch (e) { if (e.status === 401 || e.status === 402 || e.status === 429) eleven = false; }
  }
  if (!ok) execFileSync('say', ['-v', MAC[line.role] || 'Samantha', '-r', '185', '-o', mp3.replace('.mp3', '.say.aiff'), line.text]);
  const src = ok ? mp3 : mp3.replace('.mp3', '.say.aiff');
  const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', src]).toString().trim());
  // Fit the line into its moment: it must end before the next line starts (speed up at most 35%).
  const next = lines[i + 1];
  const room = next ? Math.max(0.8, next.at - line.at - 0.15) : Infinity;
  const tempo = Math.min(1.35, Math.max(1, dur / room));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-af', `atempo=${tempo.toFixed(3)},loudnorm=I=-19:TP=-2`, '-ar', '44100', '-ac', '1', aiff]);
  line.file = `speech-${i}.aiff`;
  line.dur = Math.min(dur / tempo, room);
  process.stdout.write(`  ${String(i).padStart(2)} ${line.role.padEnd(8)} ${line.dur.toFixed(1)}s${tempo > 1.01 ? ` (x${tempo.toFixed(2)})` : ''}${ok ? '' : ' [mac voice]'}\n`);
}
writeFileSync(join(WORK, 'meta.json'), JSON.stringify(meta));
console.log(`Voiced ${lines.length} lines; about ${chars} characters on ElevenLabs (${MODEL}).`);
