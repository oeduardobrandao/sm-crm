// Stills for the stories article and pop-up: the 16:9 art plus crops of the p6 captures.
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'out', 'stories');
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.25 });
for (const [name, q] of [['popup-stories', ''], ['capa-stories', '?capa']]) {
  await p.goto(pathToFileURL(path.join(root, 'assets-src/stories-art.html')).href + q);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: path.join(out, `${name}.jpg`), type: 'jpeg', quality: 90 });
}
await b.close();
const dir = path.join(root, '.work/shots/p6');
const shots = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')).shots;
const crop = (id, r, name) =>
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', path.join(dir, `${id}.png`), '-vf',
    `crop=${Math.round(r.w * 2)}:${Math.round(r.h * 2)}:${Math.round(r.x * 2)}:${Math.round(r.y * 2)},scale='min(1600,iw)':-2`, '-q:v', '3', path.join(out, name)]);
const dlg = shots.form.rects.dialog;
crop('story', dlg, 'gatilho-story.jpg');
crop('pronto', dlg, 'mensagem-e-botao.jpg');
crop('historico', { x: 282, y: 18, w: 1140, h: 580 }, 'historico-de-envios.jpg');
