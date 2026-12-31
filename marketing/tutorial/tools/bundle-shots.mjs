// Bundles every .work/shots/<chapter>/manifest.json into .work/shots.js
// (window.SHOTS) so the film page can run from file:// without fetch().
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, '.work', 'shots');
const out = {};
for (const ch of readdirSync(dir)) {
  const m = path.join(dir, ch, 'manifest.json');
  if (existsSync(m)) out[ch] = JSON.parse(readFileSync(m, 'utf8'));
}
writeFileSync(path.join(root, '.work', 'shots.js'), `window.SHOTS = ${JSON.stringify(out)};\n`);
const n = Object.values(out).reduce((a, m) => a + Object.keys(m.shots).length, 0);
console.log(`${Object.keys(out).length} chapters, ${n} shots -> .work/shots.js`);
