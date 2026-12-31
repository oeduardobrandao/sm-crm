// Part 5, chapter 7: TikTok in reports. Analytics -> the client's "Relatórios" tab ->
// "Novo relatório": with Instagram and TikTok connected, "Plataformas" offers both; the system
// layout gives each checked platform its own section. The editor shows the Instagram and TikTok
// sections, and "Adicionar seção" offers Geral (text, images, AI).
import { CRM, chapter, settle } from '../lib.mjs';
import { sql } from '../db.mjs';
import { hideToasts } from './p5ch1.mjs';

const to = (loc, off = 90) =>
  loc.first().evaluate((el, off) => {
    let p = el.parentElement;
    while (p && !(p.scrollHeight > p.clientHeight + 10 && getComputedStyle(p).overflowY !== 'visible')) p = p.parentElement;
    (p || document.scrollingElement).scrollTop += el.getBoundingClientRect().top - off;
  }, off);

export default async function ({ state, ownerPage }) {
  const C = chapter('p5ch7');
  sql(`truncate rate_limit_log; delete from report_documents where cliente_id = ${state.cliente_id};`);
  const { ctx, page } = await ownerPage();

  await page.goto(`${CRM}/analytics/${state.cliente_id}/relatorios`);
  const novo = page.getByRole('button', { name: /Novo relatório/ }).first();
  await novo.waitFor({ timeout: 20000 });
  await settle(page, 600);
  await page.mouse.move(1300, 760);
  await C.shot(page, 'relatorios', { rects: { novo, tab: page.getByRole('tab', { name: 'Relatórios' }).or(page.getByRole('link', { name: 'Relatórios', exact: true })).first() } });

  await novo.click();
  const dlg = page.getByRole('dialog');
  await dlg.waitFor();
  await dlg.getByText('Plataformas').first().waitFor({ timeout: 10000 });
  await settle(page, 400);
  const gerar = dlg.getByRole('button', { name: /Gerar/ }).last();
  const dRects = () => ({
    dialog: dlg,
    plataformas: dlg.getByText('Plataformas').first(),
    ig: dlg.getByRole('checkbox', { name: /Instagram/ }),
    tt: dlg.getByRole('checkbox', { name: /TikTok/ }),
    ajuda: dlg.getByText(/cada plataforma marcada ganha sua seção/),
    gerar,
  });
  await C.shot(page, 'novo', { rects: dRects() });
  const tt = dlg.getByRole('checkbox', { name: /TikTok/ });
  if ((await tt.getAttribute('aria-checked')) !== 'true' && !(await tt.isChecked().catch(() => false))) {
    await tt.click();
    await page.waitForTimeout(300);
  }
  await page.mouse.move(1300, 760);
  await C.shot(page, 'novo-tt', { rects: dRects() });

  await gerar.click();
  await page.waitForURL(/\/relatorios\/[0-9a-f-]+/, { timeout: 60000 });
  await page.waitForTimeout(3000);
  await settle(page, 1200);
  await hideToasts(page);
  await page.mouse.move(1300, 760);
  await C.shot(page, 'editor');

  for (const [key, text] of [['sec-ig', 'Instagram'], ['sec-tt', 'TikTok']]) {
    const h = page.locator('[data-section-kind], .report-section, section').filter({ hasText: text }).first();
    const marker = page.getByText(new RegExp(`^(Seção )?${text}$`)).first();
    const target = (await marker.count()) ? marker : h;
    await to(target, 90).catch(() => console.warn('  no section marker for', text));
    await settle(page, 600);
    await C.shot(page, key, { rects: { marker } });
  }

  const add = page.getByRole('button', { name: /Adicionar seção/ }).first();
  if (await add.count()) {
    await to(add, 300);
    await settle(page, 300);
    await add.click();
    const menu = page.getByRole('menu');
    await menu.waitFor({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(300);
    await C.shot(page, 'add-secao', { rects: { add, menu, geral: page.getByRole('menuitem', { name: /Geral/ }) } });
  } else console.warn('  no "Adicionar seção" button');
  await ctx.close();
}
