// Scratch probe for part 5: opens the fluxo drawer, adds a post and dumps screenshots + text
// of the expanded post, so the chapter scripts can be written against the real UI.
//   node capture/explore-p5.mjs <outdir>
import path from 'node:path';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { launch, newPage, CRM, ROOT, settle } from './lib.mjs';
import { routeUploads } from './upload-routes.mjs';
import { routeP5 } from './p5-routes.mjs';
import { refreshOwnerSession } from './p5-login.mjs';

const out = process.argv[2];
mkdirSync(out, { recursive: true });
const state = JSON.parse(readFileSync(path.join(ROOT, '.work', 'state.json'), 'utf8'));
await refreshOwnerSession();
const browser = await launch();
const { ctx, page } = await newPage(browser, { storage: path.join(ROOT, '.work', 'owner-state.json') });
await routeP5(ctx);
await routeUploads(page, { contaId: state.conta_id, userId: state.user_id });
let n = 0;
const snap = async (name) => {
  await page.screenshot({ path: path.join(out, `${String(n++).padStart(2, '0')}-${name}.png`) });
};
await page.goto(CRM + '/entregas');
const card = page.locator('[data-tour="wf-card"]').first();
await card.waitFor({ timeout: 20000 });
await card.locator('.board-card-title').click();
const drawer = page.locator('.drawer-panel');
await drawer.locator('button.drawer-add-post-btn').click();
const exp = drawer.locator('.drawer-post-item.expanded');
await exp.waitFor();
await settle(page, 600);
await snap('new');
writeFileSync(path.join(out, 'text-new.txt'), await exp.innerText());
const html = await exp.evaluate((el) => el.outerHTML.length);
console.log('expanded html', html);
// Scroll through the expanded post.
const scroller = await exp.evaluate((el) => {
  let p = el;
  while (p && !(p.scrollHeight > p.clientHeight + 10 && getComputedStyle(p).overflowY !== 'visible')) p = p.parentElement;
  return p ? p.className : null;
});
console.log('scroller', scroller);
for (let i = 1; i <= 8; i++) {
  await page.mouse.move(900, 500);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(400);
  await snap('scroll' + i);
}
await browser.close();
