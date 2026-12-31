// Capture helpers: drive the real CRM/Hub with Playwright and save still
// screenshots (DPR 2) plus the rects of the elements the film points at.
// Everything the compositor needs lands in .work/shots/<chapter>/manifest.json.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
export const SHOTS = path.join(ROOT, '.work', 'shots');
export const VIEW = { width: 1440, height: 810 };
export const DPR = 2;
export const CRM = process.env.CRM_URL || 'http://localhost:5173';
export const HUB = process.env.HUB_URL || 'http://localhost:5175';

// No mid-animation frames: every transition/animation finishes instantly.
// The compositor adds its own motion between stills.
const FREEZE_CSS = `
*, *::before, *::after {
  transition-duration: 0s !important; transition-delay: 0s !important;
  animation-duration: 0s !important; animation-delay: 0s !important;
  caret-color: transparent !important;
}
html { scrollbar-width: none !important; }
::-webkit-scrollbar { display: none !important; }
`;

export async function launch() {
  return chromium.launch({
    channel: 'chrome',
    args: ['--force-color-profile=srgb', '--hide-scrollbars', '--font-render-hinting=none'],
  });
}

export async function newPage(browser, { storage } = {}) {
  const ctx = await browser.newContext({
    viewport: VIEW,
    deviceScaleFactor: DPR,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    reducedMotion: 'reduce',
    colorScheme: 'light',
    ...(storage ? { storageState: storage } : {}),
  });
  await ctx.addInitScript((css) => {
    const put = () => {
      if (document.getElementById('__freeze')) return;
      const s = document.createElement('style');
      s.id = '__freeze';
      s.textContent = css;
      (document.head || document.documentElement).appendChild(s);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', put);
    else put();
  }, FREEZE_CSS);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('  [pageerror]', e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') console.error('  [console]', m.text().slice(0, 300));
  });
  return { ctx, page };
}

// Wait until the page is visually settled: fonts, no pending XHR for a beat,
// no skeleton/spinner on screen.
export async function settle(page, ms = 350) {
  await page.evaluate(() => document.fonts.ready);
  try {
    await page.waitForLoadState('networkidle', { timeout: 8000 });
  } catch {}
  await page
    .waitForFunction(
      () => !document.querySelector('[class*="skeleton" i], [class*="spinner" i], .animate-spin, .animate-pulse'),
      null,
      { timeout: 8000 },
    )
    .catch(() => console.warn('  [settle] skeleton/spinner still visible'));
  await page.waitForTimeout(ms);
}

export function chapter(name) {
  const dir = path.join(SHOTS, name);
  mkdirSync(dir, { recursive: true });
  const mfile = path.join(dir, 'manifest.json');
  const manifest = existsSync(mfile) ? JSON.parse(readFileSync(mfile, 'utf8')) : { view: VIEW, dpr: DPR, shots: {} };
  const save = () => writeFileSync(mfile, JSON.stringify(manifest, null, 1));

  async function rectsOf(page, rects) {
    const out = {};
    for (const [k, loc] of Object.entries(rects || {})) {
      if (!loc) continue;
      if (typeof loc === 'object' && 'x' in loc && 'width' in loc) {
        out[k] = { x: loc.x, y: loc.y, w: loc.width, h: loc.height };
        continue;
      }
      const b = await loc.first().boundingBox().catch(() => null);
      if (!b) console.warn(`  [rect] ${k} not found`);
      else out[k] = { x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) };
    }
    return out;
  }

  // Full-viewport still.
  async function shot(page, id, { rects, settleMs, note } = {}) {
    if (settleMs !== 0) await settle(page, settleMs ?? 350);
    const file = `${id}.png`;
    await page.screenshot({ path: path.join(dir, file), animations: 'disabled', caret: 'hide' });
    manifest.shots[id] = { file, rects: await rectsOf(page, rects), ...(note ? { note } : {}) };
    save();
    console.log(`  shot ${name}/${id}`);
    return manifest.shots[id];
  }

  // Types `text` into `input` char by char and saves a crop of `region`
  // (a locator or rect, padded) after every `every` chars: prefix-000..N.
  // The compositor lays the crops over the base shot to animate typing.
  async function typeShots(page, input, text, prefix, { region, pad = 8, every = 1, clear = true } = {}) {
    if (clear) await input.fill('');
    await input.click();
    const box = region && 'x' in region ? region : await (region || input).first().boundingBox();
    const clip = {
      x: Math.max(0, Math.floor(box.x - pad)),
      y: Math.max(0, Math.floor(box.y - pad)),
      width: Math.ceil(box.width + 2 * pad),
      height: Math.ceil(box.height + 2 * pad),
    };
    const frames = [];
    const snap = async (i) => {
      const file = `${prefix}-${String(i).padStart(3, '0')}.png`;
      await page.screenshot({ path: path.join(dir, file), clip, animations: 'disabled', caret: 'hide' });
      frames.push({ file, n: i });
    };
    await snap(0);
    const chars = [...text];
    for (let i = 0; i < chars.length; i++) {
      await page.keyboard.type(chars[i]);
      if ((i + 1) % every === 0 || i === chars.length - 1) {
        await page.waitForTimeout(30);
        await snap(i + 1);
      }
    }
    manifest.shots[prefix] = {
      typing: true,
      clip: { x: clip.x, y: clip.y, w: clip.width, h: clip.height },
      text,
      frames,
    };
    save();
    console.log(`  typed ${name}/${prefix} (${frames.length} crops)`);
    return manifest.shots[prefix];
  }

  return { dir, manifest, shot, typeShots, rectsOf, save };
}
