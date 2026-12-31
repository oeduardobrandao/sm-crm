// Part 4, chapter 2: sending the linha. "Enviar ao cliente" turns the draft into "Enviada" (the
// client sees it in the Hub), and "Link do Hub" copies the client's link straight to the tab.
import { chapter, settle } from '../lib.mjs';
import { sql } from '../db.mjs';
import { openLinha, linhaRects, wide } from './p4ch1.mjs';

export default async function ({ state, ownerPage }) {
  const C = chapter('p4ch2');
  sql(`truncate rate_limit_log`);
  const { ctx, page } = await ownerPage();
  await wide(ctx);
  await openLinha(page, state);
  await C.shot(page, 'pronta', { rects: linhaRects(page) });

  await page.getByRole('button', { name: 'Enviar ao cliente' }).click();
  const ok = page.getByText('Linha enviada ao cliente.');
  await ok.waitFor();
  await page.getByRole('button', { name: 'Link do Hub' }).waitFor();
  await page.waitForTimeout(500);
  await page.mouse.move(1430, 800);
  await C.shot(page, 'enviada', { settleMs: 0, rects: { ...linhaRects(page), toast: ok } });
  await ok.waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});
  await settle(page, 200);
  await C.shot(page, 'enviada-limpa', { rects: linhaRects(page) });

  await page.getByRole('button', { name: 'Link do Hub' }).click();
  const copiado = page.getByText('Link do Hub copiado.');
  await copiado.waitFor();
  await page.waitForTimeout(300);
  await C.shot(page, 'copiado', { settleMs: 0, rects: { ...linhaRects(page), toast: copiado } });
  state.hub_link = await page.evaluate(() => navigator.clipboard.readText()).catch(() => null);
  await ctx.close();
}
