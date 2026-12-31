// Part 5, chapter 4: Geral, content to download. The fluxo gets Geral (kebab -> Editar), then a
// new post: a 9:16 image for the client's WhatsApp. With Instagram on, the image is out of
// Instagram's ratio; with only Geral on, nothing checks size or ratio (Geral is never published).
// The Geral tab: its caption, "Copiar legenda", the download button on the tile.
import path from 'node:path';
import { ROOT, chapter, settle } from '../lib.mjs';
import { sql, one } from '../db.mjs';
import { routeUploads } from '../upload-routes.mjs';
import { FLUXO5, chipRects } from './p5ch2.mjs';
import { hideToasts } from './p5ch1.mjs';
import { openDrawer, postRects } from './p5ch3.mjs';

export const GERAL_POST = {
  titulo: 'Cardápio de inverno (WhatsApp)',
  legenda: 'Chegou o cardápio de inverno da Aurora ☕ Mocha de avelã, chocolate quente e pão de queijo recheado. Peça pelo link!',
};

const top = (loc, off = 90) =>
  loc.evaluate((el, off) => {
    const body = el.closest('.drawer-body');
    if (!body) return;
    body.scrollTop += el.getBoundingClientRect().top - body.getBoundingClientRect().top - off;
  }, off);

export default async function ({ state, saveState, ownerPage }) {
  const C = chapter('p5ch4');
  sql(`truncate rate_limit_log`);
  sql(`update workflows set plataformas = '{instagram,tiktok}' where id = ${state.p5_workflow}`);
  sql(`delete from workflow_posts where workflow_id = ${state.p5_workflow} and titulo = ${"'" + GERAL_POST.titulo.replace(/'/g, "''") + "'"}`);
  const { ctx, page } = await ownerPage();
  await routeUploads(page, { contaId: state.conta_id, userId: state.user_id });

  // ---- the fluxo gets Geral
  const { drawer, card } = await openDrawer(page);
  await page.keyboard.press('Escape');
  await drawer.waitFor({ state: 'hidden' }).catch(() => {});
  await card.locator('.board-card-kebab').click();
  await page.getByRole('menuitem', { name: 'Editar' }).click();
  const ed = page.getByRole('dialog', { name: 'Editar Fluxo' });
  await ed.waitFor();
  await settle(page, 300);
  await C.shot(page, 'editar', { rects: { dialog: ed, ...chipRects(ed) } });
  await ed.getByRole('button', { name: /^Geral/ }).click();
  await page.mouse.move(1300, 760);
  await page.waitForTimeout(300);
  const salvar = ed.getByRole('button', { name: /^Salvar/ });
  await C.shot(page, 'editar-geral', { rects: { dialog: ed, salvar, ...chipRects(ed) } });
  await salvar.click();
  await ed.waitFor({ state: 'hidden', timeout: 15000 });
  await hideToasts(page);

  // ---- a new post with Geral
  await card.locator('.board-card-title').click();
  await drawer.locator('button.drawer-add-post-btn').waitFor();
  await drawer.locator('.drawer-post-item.expanded .drawer-post-trigger').first().click().catch(() => {});
  await drawer.locator('button.drawer-add-post-btn').click();
  const exp = drawer.locator('.drawer-post-item.expanded').last();
  await exp.waitFor();
  state.p5_geral_post = one(`select id from workflow_posts where workflow_id = ${state.p5_workflow} order by id desc limit 1`).id;
  saveState();
  await postRects(exp).titulo.fill(GERAL_POST.titulo);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(600);
  await top(exp.locator('.drawer-post-trigger'), 20);
  await page.mouse.move(1300, 760);
  await C.shot(page, 'post', { rects: postRects(exp) });
  await exp.locator('.drawer-post-field--destinos button[aria-label="Geral"]').click();
  await page.waitForTimeout(1200);
  await page.mouse.move(1300, 760);
  await C.shot(page, 'geral-on', { rects: postRects(exp) });

  await exp.locator('input[type=file][accept="image/*,video/*"]').setInputFiles(path.join(ROOT, '.work', 'assets', 'tt-geral.jpg'));
  const done = page.getByText('Upload concluído');
  await done.waitFor({ timeout: 60000 });
  await settle(page, 800);
  await hideToasts(page);
  const aviso = exp.getByText(/Proporção da imagem fora do permitido/).first();
  await C.shot(page, 'imagem-ig', { rects: { ...postRects(exp), aviso, tile: exp.locator('img[alt="tt-geral.jpg"]').first() } });

  // Only Geral: Instagram and TikTok off.
  await exp.locator('.drawer-post-field--destinos button[aria-label="Instagram"]').click();
  await page.waitForTimeout(1200);
  await exp.locator('.drawer-post-field--destinos button[aria-label="TikTok"]').click();
  await page.waitForTimeout(1500);
  await hideToasts(page);
  await page.mouse.move(1300, 760);
  await C.shot(page, 'so-geral', {
    rects: { ...postRects(exp), aviso, tile: exp.locator('img[alt="tt-geral.jpg"]').first(), baixar: exp.getByRole('button', { name: /Baixar arquivo/ }).first() },
  });

  // ---- the Geral tab
  const tab = exp.getByRole('tab', { name: /Geral/ });
  await top(tab, 90);
  await settle(page, 300);
  const cap = exp.getByPlaceholder('Legenda que acompanha o conteúdo para baixar.');
  const gR = () => ({
    ...postRects(exp),
    cap,
    label: exp.getByText('Legenda (Geral)'),
    hint: exp.getByText('Geral não é publicado automaticamente: o conteúdo fica disponível para baixar.'),
    copiar: exp.getByRole('button', { name: /Copiar legenda/ }),
  });
  await C.shot(page, 'geral-tab', { rects: gR() });
  const box = await cap.boundingBox();
  await C.typeShots(page, cap, GERAL_POST.legenda, 'type-geral', {
    every: 3,
    region: { x: box.x, y: box.y, width: box.width, height: box.height + 40 },
  });
  await page.waitForTimeout(2200);
  await page.mouse.move(1300, 760);
  await C.shot(page, 'geral-ok', { rects: gR() });
  await ctx.close();
}
