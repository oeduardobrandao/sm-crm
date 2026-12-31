// Part 4, chapter 4: back in the CRM. The bell's notification opens the linha; each row shows
// the client's answer ("Aprovado", "Ajuste pedido", "Pendente"), the rail and the header the
// progress. "Ajuste pedido" opens the row's comments; the team replies, edits the row and sends
// it again (approved rows stay approved). The client approves the rest in the Hub and the linha
// becomes "Aprovada"; "Enviar de novo" lives in its menu.
import { CRM, chapter, settle } from '../lib.mjs';
import { sql } from '../db.mjs';
import { openLinha, linhaRects, wide, unscroll } from './p4ch1.mjs';
import { AJUSTE, openHubLinha, linhaItem, hubRects, rowRects, scrollTo, resetScroll } from './p4ch3.mjs';

export const RESPOSTA = 'Combinado! Vamos trocar por um vídeo curto.';
export const NOVA_DIRECAO = 'Vídeo curto: o café sendo servido na mesa, com a luz da manhã.';

// A CRM row by its title (the Título cell is an input while the row is not converted).
export async function crmRow(page, titulo) {
  const i = await page.evaluate((t) => {
    const rows = [...document.querySelectorAll('tr.linha-row')];
    return rows.findIndex((r) => {
      const inp = r.querySelector('[data-col="titulo"], input[aria-label="Título"]');
      const v = inp ? inp.value : r.querySelector('td.linha-td--titulo')?.textContent;
      return (v || '').includes(t);
    });
  }, titulo);
  if (i < 0) throw new Error(`row not found: ${titulo}`);
  return page.locator('tr.linha-row').nth(i);
}

export const chipRects = (page) => ({
  chips: page.locator('td.linha-td--titulo .linha-aprovacao'),
  aprovado: page.locator('.linha-aprovacao', { hasText: 'Aprovado' }).first(),
  ajusteChip: page.getByRole('button', { name: 'Ajuste pedido' }),
  pendente: page.locator('.linha-aprovacao', { hasText: 'Pendente' }).first(),
  bubble: page.locator('.linha-bubble').first(),
});

export default async function ({ state, ownerPage, clientPage }) {
  const C = chapter('p4ch4');
  sql(`truncate rate_limit_log`);
  let { ctx, page } = await ownerPage();
  await wide(ctx);

  // ---- the bell
  await page.goto(CRM + '/dashboard');
  await settle(page, 800);
  await page.mouse.move(1430, 800);
  const bell = page.getByRole('button', { name: 'Notificações' }).first();
  await C.shot(page, 'dash', { rects: { bell } });
  await bell.click();
  const pop = page.getByRole('dialog', { name: 'Notificações' });
  await pop.waitFor();
  const item = pop.getByText(/linha editorial/).first();
  await item.waitFor();
  await settle(page, 300);
  await C.shot(page, 'notif', { rects: { bell, pop, item, body: pop.getByText(/com ajuste/).first() } });
  await item.click();
  await page.waitForURL(/view=linha/);
  await page.locator('tr.linha-row').nth(7).waitFor({ timeout: 20000 });
  await settle(page, 600);
  await page.mouse.move(1430, 800);
  await unscroll(page);
  const ajusteRow = await crmRow(page, AJUSTE);
  await C.shot(page, 'ajustes', { rects: { ...linhaRects(page), ...chipRects(page), ajusteRow } });

  // ---- the row's comments
  await page.getByRole('button', { name: 'Ajuste pedido' }).click();
  const panel = page.locator('.linha-panel');
  await panel.waitFor();
  await settle(page, 300);
  const panelRects = () => ({
    panel,
    gerais: panel.getByRole('region', { name: 'Comentários gerais' }),
    doPost: panel.getByRole('region', { name: 'Comentários do post' }),
    alvo: panel.locator('#linha-resposta-alvo'),
    texto: panel.locator('#linha-resposta'),
    responder: panel.getByRole('button', { name: 'Responder' }),
  });
  await C.shot(page, 'painel', { rects: panelRects() });
  await C.typeShots(page, panel.locator('#linha-resposta'), RESPOSTA, 'type-resposta', { every: 2 });
  await panel.getByRole('button', { name: 'Responder' }).click();
  await panel.getByText(RESPOSTA).first().waitFor();
  await settle(page, 300);
  await C.shot(page, 'respondido', { rects: { ...panelRects(), resposta: panel.getByText(RESPOSTA).first() } });
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'hidden' });
  await page.waitForTimeout(300);

  // ---- edit the row: Formato + Direção
  const r = await crmRow(page, AJUSTE);
  await r.getByRole('button', { name: 'Formato' }).click();
  const fmenu = page.getByRole('menu');
  await fmenu.waitFor();
  await unscroll(page);
  await C.shot(page, 'formato', {
    rects: { ajusteRow: r, fmenu, reels: fmenu.getByRole('menuitem').filter({ hasText: /Vídeo|Reels/ }), formato: r.getByRole('button', { name: 'Formato' }) },
  });
  await fmenu.getByRole('menuitem').filter({ hasText: /Vídeo|Reels/ }).first().click();
  await page.waitForTimeout(500);
  const dir = r.getByLabel('Direção do conteúdo', { exact: true });
  await C.typeShots(page, dir, NOVA_DIRECAO, 'type-direcao', {
    every: 3,
    region: await dir.boundingBox().then((b) => ({ x: b.x, y: b.y, width: b.width, height: b.height + 40 })),
  });
  await dir.blur();
  await page.waitForTimeout(900);
  await page.mouse.move(1430, 800);
  await unscroll(page);
  await C.shot(page, 'editado', { rects: { ...linhaRects(page), ...chipRects(page), ajusteRow: r, direcao: dir } });

  // ---- send it again
  await page.getByRole('button', { name: 'Enviar ao cliente' }).click();
  const ok = page.getByText('Linha enviada ao cliente.');
  await ok.waitFor();
  await page.getByRole('button', { name: 'Link do Hub' }).waitFor();
  await page.waitForTimeout(600);
  await page.mouse.move(1430, 800);
  await unscroll(page);
  await C.shot(page, 'reenviada', {
    settleMs: 0,
    rects: { ...linhaRects(page), ...chipRects(page), ajusteRow: await crmRow(page, AJUSTE), toast: ok },
  });
  await ctx.close();

  // ---- the client, second round
  ({ ctx, page } = await clientPage());
  await openHubLinha(page, state);
  const li = linhaItem(page, AJUSTE);
  await scrollTo(li, 'center');
  await page.waitForTimeout(300);
  await C.shot(page, 'hub2', { rects: { ...hubRects(page), ...rowRects(page, AJUSTE, 'r3') } });
  await li.getByRole('button', { name: 'Aprovar', exact: true }).click();
  await li.getByText('Aprovado', { exact: true }).waitFor();
  await page.waitForTimeout(300);
  await C.shot(page, 'hub2-ok', { rects: { ...hubRects(page), ...rowRects(page, AJUSTE, 'r3') } });
  await page.getByRole('button', { name: 'Aprovar linha editorial' }).click();
  await page.getByText(/Aprovada em/).first().waitFor();
  await resetScroll(page);
  await settle(page, 500);
  await C.shot(page, 'hub2-aprovada', { rects: { ...hubRects(page), estado: page.getByText(/Aprovada em/).first() } });
  await ctx.close();

  // ---- CRM: approved
  ({ ctx, page } = await ownerPage());
  await wide(ctx);
  await openLinha(page, state);
  await unscroll(page);
  await C.shot(page, 'aprovada', { rects: { ...linhaRects(page), ...chipRects(page) } });
  await page.getByRole('button', { name: 'Mais ações' }).click();
  const menu = page.getByRole('menu');
  await menu.waitFor();
  await C.shot(page, 'mais', { rects: { ...linhaRects(page), menu, deNovo: menu.getByRole('menuitem', { name: 'Enviar de novo' }) } });
  await page.keyboard.press('Escape');
  await ctx.close();
}
