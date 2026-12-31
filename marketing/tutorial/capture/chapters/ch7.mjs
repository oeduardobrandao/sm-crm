// Chapter 7: schedule the first post. The client's approval arrives as a notification; the
// post is now "Aprovado pelo cliente", so "Agendar publicação" appears. Never "Publicar agora".
import { CRM, chapter } from '../lib.mjs';
import { sql, one } from '../db.mjs';
import { POST } from './ch5.mjs';
import { FLUXO } from './ch4.mjs';

export default async function ({ state, ownerPage, OWNER_STATE }) {
  const C = chapter('ch7');
  // Re-runnable: back to "approved by the client".
  sql(`update workflow_posts set status = 'aprovado_cliente' where id = ${state.post_id} and status = 'agendado'`);
  const { ctx, page } = await ownerPage();

  await page.goto(CRM + '/dashboard');
  const bell = page.getByRole('button', { name: 'Notificações' });
  await bell.waitFor();
  await page.waitForTimeout(1500);
  await C.shot(page, 'bell', { settleMs: 400, rects: { bell } });
  await bell.click();
  const item = page.getByText('Post aprovado', { exact: true }).first();
  await item.waitFor({ timeout: 15000 });
  await C.shot(page, 'notif', {
    rects: { bell, item, body: page.getByText(new RegExp(POST.titulo)).first() },
  });

  await item.click();
  await page.waitForURL(/\/entregas/);
  const drawer = page.locator('.drawer-panel');
  await drawer.waitFor();
  const row = drawer.locator('.drawer-post-item').filter({ hasText: POST.titulo });
  await row.waitFor();
  if (!(await row.evaluate((el) => el.classList.contains('expanded')))) await row.locator('.drawer-post-trigger').click();
  const exp = drawer.locator('.drawer-post-item.expanded');
  const agendar = exp.getByRole('button', { name: 'Agendar publicação' });
  await agendar.waitFor({ timeout: 15000 });
  await page.waitForFunction((el) => !el.disabled, await agendar.elementHandle(), { timeout: 15000 });
  await page.mouse.move(700, 790);
  const status = exp.locator('.drawer-post-field:has(> label:text-is("Status")) select');
  await C.shot(page, 'drawer-aprovado', {
    settleMs: 500,
    rects: {
      row: exp.locator('.drawer-post-trigger'),
      chip: exp.locator('.drawer-post-trigger').getByText('Aprovado pelo cliente'),
      status,
      data: exp.locator('.drawer-post-field:has(label:text-is("Data de postagem")) button:not(.suggest-time-trigger)').first(),
    },
  });

  await agendar.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const publicar = exp.getByRole('button', { name: 'Publicar agora' });
  await C.shot(page, 'agendar', {
    settleMs: 400,
    rects: { agendar, publicar, caption: exp.getByPlaceholder('Texto exato que será publicado no Instagram. Suporta emojis e hashtags.') },
  });

  await agendar.click();
  const ok = page.getByText('Post agendado para publicação no Instagram');
  await ok.waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  await C.shot(page, 'agendado', {
    settleMs: 300,
    rects: { toast: ok, area: exp.locator('.drawer-post-trigger') },
  });
  const st = one(`select status from workflow_posts where id = ${state.post_id}`).status;
  if (st !== 'agendado') throw new Error(`post status after scheduling: ${st}`);
  await ok.waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});

  // What the scheduled post looks like (and how to cancel it).
  const trig = exp.locator('.drawer-post-trigger');
  await trig.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(300);
  await C.shot(page, 'agendado-row', {
    rects: {
      row: trig,
      chip: trig.getByText('Agendado'),
      data: exp.locator('.drawer-post-field:has(label:text-is("Data de postagem")) button:not(.suggest-time-trigger)').first(),
      cancelar: exp.getByRole('button', { name: /Cancelar agendamento/ }),
    },
  });

  // Entregas > Calendário: the post on its day.
  await page.goto(CRM + '/entregas');
  await page.locator('[data-tour="wf-card"]').filter({ hasText: FLUXO }).waitFor();
  const views = page.getByRole('tablist', { name: 'Modos de visualização' });
  const cal = views.getByRole('tab', { name: 'Calendário' });
  await cal.click();
  await page.waitForTimeout(1200);
  const inCal = page.getByText(POST.titulo).first();
  if (!(await inCal.isVisible().catch(() => false))) {
    const next = page.getByRole('button', { name: /próximo|seguinte|next/i }).first();
    if (await next.isVisible().catch(() => false)) await next.click();
  }
  await inCal.waitFor({ timeout: 10000 }).catch(() => {});
  await C.shot(page, 'calendario', { settleMs: 800, rects: { cal, post: inCal, views } });

  await ctx.storageState({ path: OWNER_STATE });
  await ctx.close();
}
