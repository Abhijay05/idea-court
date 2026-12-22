// Turns a recording from record-demo.mjs (video/work) into video/idea-court-demo.mp4.
// Parts with no narration play faster (SPEED), so waiting for the AI doesn't drag. Narrated parts stay at normal speed.
// Usage: node scripts/assemble-demo.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WORK = join(ROOT, 'video', 'work');
const OUT = join(ROOT, 'video', 'idea-court-demo.mp4');
const SPEED = Number(process.env.SPEED || 2.5);
const W = 1600; const H = 900;
const meta = JSON.parse(readFileSync(join(WORK, 'meta.json'), 'utf8')); // { cues: [{key, at, dur}], frames: [{file, at}], end }

// Narrated windows (with a little padding) play at 1x; everything else at SPEED.
// Agents' spoken lines (if voiced by agent-voices.mjs) also play at normal speed.
const speech = (meta.speech || []).filter((l) => l.file && existsSync(join(WORK, l.file)));
const windows = [...meta.cues.map((c) => [Math.max(0, c.at - 0.6), c.at + c.dur + 0.8]), ...speech.map((l) => [Math.max(0, l.at - 0.3), l.at + l.dur + 0.4])]
  .sort((a, b) => a[0] - b[0]).reduce((acc, w) => { const last = acc.at(-1); if (last && w[0] <= last[1]) last[1] = Math.max(last[1], w[1]); else acc.push([...w]); return acc; }, []);
function mapTime(t) {
  let out = 0; let cur = 0;
  for (const [a, b] of windows) {
    if (t <= a) return out + (t - cur) / SPEED;
    if (a > cur) { out += (a - cur) / SPEED; cur = a; }
    if (t <= b) return out + (t - cur);
    if (b > cur) { out += b - cur; cur = b; }
  }
  return out + (t - cur) / SPEED;
}

const frames = meta.frames;
let list = '';
frames.forEach((f, i) => {
  const next = i + 1 < frames.length ? frames[i + 1].at : meta.end;
  list += `file '${f.file}'\nduration ${Math.max(0.001, mapTime(next) - mapTime(f.at)).toFixed(3)}\n`;
});
list += `file '${frames.at(-1).file}'\n`;
writeFileSync(join(WORK, 'frames-timed.txt'), list);
const total = mapTime(meta.end);

// The on-screen label, drawn by Chrome (this ffmpeg build has no text filter).
const labelPng = join(WORK, 'label.png');
if (!existsSync(labelPng)) {
  const html = `<html><body style="margin:0;background:transparent"><div style="display:inline-block;font:17px -apple-system,Helvetica,Arial,sans-serif;color:#fff;background:rgba(0,0,0,.5);padding:6px 12px;border-radius:6px">Idea Court courtroom · same build as the Jira app, shown with sample data</div></body></html>`;
  writeFileSync(join(WORK, 'label.html'), html);
  execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--hide-scrollbars',
    '--default-background-color=00000000', '--window-size=700,40', `--screenshot=${labelPng}`, `file://${join(WORK, 'label.html')}`], { stdio: 'ignore' });
}

const inputs = []; const delays = [];
meta.cues.forEach((c, i) => {
  const ms = Math.round(mapTime(c.at) * 1000);
  inputs.push('-i', join(WORK, `${c.key}.aiff`));
  delays.push(`[${i + 2}:a]adelay=${ms}|${ms}[a${i}]`);
});
// Agents' voices: each line delayed to its moment, mixed, then ducked whenever the narrator speaks.
const base = 2 + meta.cues.length;
speech.forEach((l, j) => {
  const ms = Math.round(mapTime(l.at) * 1000);
  inputs.push('-i', join(WORK, l.file));
  delays.push(`[${base + j}:a]atrim=duration=${l.dur.toFixed(2)},afade=t=out:st=${Math.max(0, l.dur - 0.15).toFixed(2)}:d=0.15,adelay=${ms}|${ms}[s${j}]`);
});
const narration = `${meta.cues.map((_, i) => `[a${i}]`).join('')}amix=inputs=${meta.cues.length}:normalize=0`;
const audio = speech.length
  ? `${narration},asplit=2[narr1][narr2];${speech.map((_, j) => `[s${j}]`).join('')}amix=inputs=${speech.length}:normalize=0,volume=0.9[agents];`
    + `[agents][narr1]sidechaincompress=threshold=0.02:ratio=9:attack=15:release=350:makeup=1[ducked];[ducked][narr2]amix=inputs=2:normalize=0,alimiter=limit=0.95[aout];`
  : `${narration}[aout];`;
const filter = `${delays.join(';')};${audio}`
  + `[0:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0xfbf8f2[bg];`
  + `[1:v]format=rgba[lbl];[bg][lbl]overlay=W-w-4:H-h-8,format=yuv420p[vout]`;
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(WORK, 'frames-timed.txt'), '-i', labelPng, ...inputs,
  '-filter_complex', filter, '-map', '[vout]', '-map', '[aout]', '-r', '30', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20',
  '-c:a', 'aac', '-b:a', '160k', '-t', total.toFixed(2), OUT], { cwd: WORK, stdio: 'inherit' });
const length = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', OUT]).toString().trim());
console.log(`Video: ${OUT}\nLength: ${Math.floor(length / 60)}:${String(Math.round(length % 60)).padStart(2, '0')}`);
