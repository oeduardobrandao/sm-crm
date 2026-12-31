// Loads the film page headless and prints its timeline as text (chapters, shots,
// captions, highlights, cards), so overlaps and dead air are visible without rendering.
//   node tools/timeline.mjs                 print the timeline
//   node tools/timeline.mjs --cues out.json write {music, sfx, chapters} for audio.py / build.sh
//   node tools/timeline.mjs --json out.json also dump the whole timeline as JSON
//   --page parte2.html                      another part's film page (default index.html)
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const cuesOut = argv.includes('--cues') ? argv[argv.indexOf('--cues') + 1] : null;
const jsonOut = argv.includes('--json') ? argv[argv.indexOf('--json') + 1] : null;
const pageFile = argv.includes('--page') ? argv[argv.indexOf('--page') + 1] : 'index.html';

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(pathToFileURL(path.join(root, pageFile)).href);
await page.evaluate(() => window.__ready);
await page.evaluate(() => window.__render(0));
const data = await page.evaluate(() => {
  const f = window.__film;
  const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/\*\*|`/g, '');
  return {
    duration: window.__duration,
    chapters: window.__chapters,
    music: window.__music,
    sfx: window.__cues,
    base: f.base.map((b) => ({ t: b.t, key: b.key })),
    caps: f.caps.map((c) => ({ t0: c.t0, t1: c.t1, kind: c.kind, pos: typeof c.pos === 'string' ? c.pos : 'xy', text: strip(c.html) })),
    hls: f.hls.map((h) => ({ t0: h.t0, t1: h.t1 })),
    cards: f.cards.map((c) => ({ t0: c.t0, t1: c.t1, kind: c.kind })),
  };
});
await browser.close();
if (errors.length) {
  console.error('page errors:\n  ' + errors.join('\n  '));
  process.exit(1);
}

if (jsonOut) writeFileSync(jsonOut, JSON.stringify(data));
const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(1).padStart(4, '0')}`;
if (cuesOut) {
  writeFileSync(cuesOut, JSON.stringify({ music: data.music, sfx: data.sfx, chapters: data.chapters }));
  console.log(`duration ${mmss(data.duration)}  ${data.sfx.length} sfx cues -> ${cuesOut}`);
} else {
  const ev = [];
  for (const c of data.chapters) ev.push([c.t0, `== ${c.n}. ${c.title}  (${(c.t1 - c.t0).toFixed(1)}s)`]);
  for (const b of data.base) ev.push([b.t, `   shot ${b.key}`]);
  for (const c of data.cards) ev.push([c.t0, `   card ${c.kind} -> ${mmss(c.t1)}`]);
  for (const c of data.caps) {
    const len = c.text.length;
    const rate = len / (c.t1 - c.t0);
    const flag = c.kind === 'step' && rate > 17 ? '  !! fast' : '';
    ev.push([c.t0, `   ${c.kind.padEnd(4)} ${c.pos.padEnd(6)} ${(c.t1 - c.t0).toFixed(1).padStart(4)}s ${c.text}${flag}`]);
  }
  ev.sort((a, b) => a[0] - b[0]);
  for (const [t, s] of ev) console.log(`${mmss(t)} ${s}`);
  // captions at the same position that overlap in time
  const byPos = {};
  for (const c of data.caps) (byPos[c.pos] ||= []).push(c);
  for (const [pos, list] of Object.entries(byPos)) {
    list.sort((a, b) => a.t0 - b.t0);
    for (let i = 1; i < list.length; i++)
      if (list[i].t0 < list[i - 1].t1 - 0.01)
        console.log(`!! overlap ${pos} at ${mmss(list[i].t0)}: "${list[i - 1].text.slice(0, 40)}" / "${list[i].text.slice(0, 40)}"`);
  }
  // stretches with no caption and no card
  const cover = [...data.caps.map((c) => [c.t0, c.t1]), ...data.cards.map((c) => [c.t0, c.t1])].sort((a, b) => a[0] - b[0]);
  let end = 0;
  for (const [a, b] of cover) {
    if (a - end > 2.5) console.log(`.. ${(a - end).toFixed(1)}s without text at ${mmss(end)}`);
    end = Math.max(end, b);
  }
  console.log(`\nduration ${mmss(data.duration)}  captions ${data.caps.length}  shots ${data.base.length}`);
}
