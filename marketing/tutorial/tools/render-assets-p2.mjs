// Part 2: renders the older feed posts (previous two months) that fill the metrics pages and
// the monthly report, from the same templates as render-assets.mjs (assets-src/posts.html).
// Output: .work/assets/p2-<key>.jpg, keys from capture/seed-p2.mjs (P2_POSTS).
import { chromium } from 'playwright';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { P2_POSTS } from '../capture/seed-p2-data.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, '.work', 'assets');
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: 1200, height: 1400 }, deviceScaleFactor: 1 });
await p.goto(pathToFileURL(path.join(root, 'assets-src', 'posts.html')).href);
await p.evaluate(() => document.fonts.ready);
const jpg = { type: 'jpeg', quality: 90 };
for (const post of P2_POSTS) {
  const { key, art } = post;
  const [id, kick, h, sub, price] = art;
  await p.evaluate(
    ({ id, kick, h, sub, price }) => {
      const el = document.getElementById(id);
      el.querySelector('.kick').textContent = kick;
      el.querySelector('.h').innerHTML = h;
      if (el.querySelector('.sub')) el.querySelector('.sub').textContent = sub || '';
      if (price && el.querySelector('.price b')) el.querySelector('.price b').textContent = price;
    },
    { id, kick, h, sub, price },
  );
  await p.locator('#' + id).screenshot({ path: path.join(out, `p2-${key}.jpg`), ...jpg });
}
await b.close();
console.log(`${P2_POSTS.length} part-2 post images ->`, out);
