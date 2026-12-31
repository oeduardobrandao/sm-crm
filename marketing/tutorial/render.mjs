// Deterministic frame renderer for the tutorial (index.html, 1920x1080).
// The page exposes window.__render(tSeconds) and window.__ready (Promise).
// Every visual is a pure function of t, so frames can be rendered out of
// order, in parallel, and with sub-frame sampling for real motion blur.
//
//   node render.mjs --out DIR [--fps 60] [--sub 4] [--shutter 0.5] [--workers 6]
//   node render.mjs --stream | ffmpeg -f image2pipe ...   (frames in order on stdout)
//   node render.mjs --out DIR --stills 0.4,1.2,3   (single PNGs at those times)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? def : argv[i + 1];
};

const OUT = path.resolve(opt('out', path.join(here, 'frames')));
const FPS = Number(opt('fps', 60));
const SUB = Number(opt('sub', 1));
const SHUTTER = Number(opt('shutter', 0.5)); // fraction of the frame interval the shutter is open
const WORKERS = Number(opt('workers', 6));
const DURATION = Number(opt('duration', 0)); // 0 = ask the page (window.__duration)
const FROM = Number(opt('from', 0));
let TO = Number(opt('to', 0));
const STILLS = opt('stills', null);
const FORMAT = opt('format', 'png');
const STREAM = argv.includes('--stream');
// stdout may be carrying frames: every message goes to stderr.
const log = (s) => process.stderr.write(s);
const PAGE = pathToFileURL(path.join(here, opt('page', 'index.html'))).href;

if (!STREAM) mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--force-color-profile=srgb', '--disable-lcd-text', '--font-render-hinting=none', '--hide-scrollbars'],
});

// Length of the film: --to, or the page's own window.__duration.
if (!STILLS && !TO) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const pg = await ctx.newPage();
  await pg.goto(PAGE);
  await pg.evaluate(() => window.__ready);
  await pg.evaluate(() => window.__render(0));
  TO = DURATION || (await pg.evaluate(() => window.__duration));
  await ctx.close();
  log(`duration ${TO.toFixed(2)}s\n`);
}

// Build the job list: [{t, file}]
const jobs = [];
if (STILLS) {
  for (const s of STILLS.split(',')) {
    const t = Number(s);
    jobs.push({ t, file: path.join(OUT, `still_${t.toFixed(3).padStart(7, '0')}.${FORMAT}`) });
  }
} else {
  const first = Math.round(FROM * FPS);
  const last = Math.round(TO * FPS);
  for (let f = first; f < last; f++) {
    for (let k = 0; k < SUB; k++) {
      // Sub-samples are spread across the open-shutter window, centred on the frame time.
      const off = SUB === 1 ? 0 : ((k + 0.5) / SUB - 0.5) * SHUTTER;
      const t = (f + off) / FPS;
      const idx = f * SUB + k;
      jobs.push({ t: Math.max(0, t), file: path.join(OUT, `f_${String(idx).padStart(6, '0')}.${FORMAT}`) });
    }
  }
}

let next = 0;
let done = 0;

// --stream: workers finish out of order, so frames wait here until their turn. A worker
// that gets too far ahead of the writer pauses, which keeps the buffer small.
const ready = new Map();
let written = 0;
let writing = Promise.resolve();
const AHEAD = WORKERS * 6;
function push(i, buf) {
  ready.set(i, buf);
  writing = writing.then(async () => {
    while (ready.has(written)) {
      const b = ready.get(written);
      ready.delete(written);
      written++;
      if (!process.stdout.write(b)) await new Promise((r) => process.stdout.once('drain', r));
    }
  });
}
const started = Date.now();

async function worker() {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') console.error('console', m.text());
  });
  await page.goto(PAGE);
  await page.evaluate(() => window.__ready);
  while (next < jobs.length) {
    if (STREAM && next - written > AHEAD) {
      await new Promise((r) => setTimeout(r, 5));
      continue;
    }
    const i = next++;
    const job = jobs[i];
    await page.evaluate((t) => window.__render(t), job.t);
    const buf = await page.screenshot({
      ...(STREAM ? {} : { path: job.file }),
      type: FORMAT === 'jpg' ? 'jpeg' : 'png',
      ...(FORMAT === 'jpg' ? { quality: 96 } : {}),
      animations: 'disabled',
      caret: 'hide',
    });
    if (STREAM) push(i, buf);
    done++;
    if (done % 60 === 0 || done === jobs.length) {
      const el = (Date.now() - started) / 1000;
      log(`\r${done}/${jobs.length}  ${(done / el).toFixed(1)} fps  eta ${((jobs.length - done) / (done / el)).toFixed(0)}s   `);
    }
  }
  await ctx.close();
}

await Promise.all(Array.from({ length: Math.min(WORKERS, jobs.length) }, worker));
await writing;
await browser.close();
log(`\ndone ${jobs.length} frames in ${((Date.now() - started) / 1000).toFixed(1)}s -> ${STREAM ? 'stdout' : OUT}\n`);
