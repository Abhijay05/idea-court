// Builds the courtroom page.
//   npm run build          -> static/courtroom/build  (served by Forge, see manifest.yml)
//   node scripts/build-ui.mjs --local -> static/courtroom/local (served by scripts/local-server.mjs)
// esbuild bundles our script into one file. No remote fonts, no CDNs.
import { build } from 'esbuild';
import { mkdir, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const local = process.argv.includes('--local');
const src = new URL('../static/courtroom/src/', import.meta.url);
const out = new URL(`../static/courtroom/${local ? 'local' : 'build'}/`, import.meta.url);
await mkdir(out, { recursive: true });
await build({
  entryPoints: [fileURLToPath(new URL('main.js', src))], bundle: true, minify: !local, format: 'iife', target: 'es2020',
  outfile: fileURLToPath(new URL('main.js', out)),
  ...(local ? { alias: { '@forge/bridge': fileURLToPath(new URL('./lib/local-bridge.js', import.meta.url)) } } : {}),
});
for (const f of ['index.html', 'styles.css']) await copyFile(new URL(f, src), new URL(f, out));
console.log(`Built static/courtroom/${local ? 'local' : 'build'}`);
