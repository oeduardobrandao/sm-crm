// Part 5, chapter 5: approval and publishing. The video post (Instagram + TikTok) and the Geral
// post go to the client; in the Hub each shows its platform label and the client approves. Back
// in the CRM: "Agendar publicação" (with TikTok's music declaration) schedules both at once.
// Publishing itself is the cron's job and never runs locally: its outcome is written through
// the same RPCs the publishers call (mark_target_published / mark_target_failed): Instagram
// published, TikTok refused for the account's daily limit. "Tentar novamente" re-queues only
// TikTok (real requeue_target). The Geral post shows "Disponível".
import { CRM, HUB, chapter, settle } from '../lib.mjs';
import { sql, one } from '../db.mjs';
import { FLUXO5 } from './p5ch2.mjs';
import { hideToasts } from './p5ch1.mjs';
import { openDrawer, postRects, VIDEO_POST } from './p5ch3.mjs';
import { GERAL_POST } from './p5ch4.mjs';

// Three days from now, 18:00 in São Paulo (21:00 UTC).
const postAt = () => {
  const d = new Date(Date.now() + 3 * 86400e3);
  return `${d.toISOString().slice(0, 10)}T21:00:00Z`;
};
const top = (loc, off = 90) =>
  loc.evaluate((el, off) => {
    const body = el.closest('.drawer-body');
    if (!body) return;
    body.scrollTop += el.getBoundingClientRect().top - body.getBoundingClientRect().top - off;
  }, off);

async function expandPost(drawer, titulo) {
  const item = drawer.locator('.drawer-post-item').filter({ has: drawer.locator('.drawer-post-titulo', { hasText: titulo }) }).first();
  if (!(await item.evaluate((el) => el.classList.contains('expanded')))) await item.locator('.drawer-post-trigger').click();
  await item.locator('.drawer-post-field--destinos').waitFor();
  return item;
}

export default async function ({ state, ownerPage, clientPage }) {
  const C = chapter('p5ch5');
  const v = state.p5_video_post;
  const g = state.p5_geral_post;
  const conta = state.conta_id;
  // Clean slate for the two posts: internal approval done, date set, nothing scheduled.
  sql(`truncate rate_limit_log;
       update clientes set auto_publish_on_approval = false where id = ${state.cliente_id};
       update workflow_posts set status = 'aprovado_interno', scheduled_at = '${postAt()}' where id in (${v}, ${g});
       update workflow_posts set status = 'rascunho' where workflow_id = ${state.p5_workflow} and id not in (${v}, ${g});
       update post_targets set status = 'pendente', error = null, error_code = null, permalink = null, external_id = null,
         published_at = null, retry_count = 0, processing_at = null where post_id in (${v}, ${g}) and platform <> 'geral';`);
  sql(`update client_hub_tokens set is_active = false where cliente_id = ${state.cliente_id}`);
  state.hub_token = one(`insert into client_hub_tokens (cliente_id, conta_id) values (${state.cliente_id}, '${conta}') returning token`).token;
  state.hub_slug = one(`select slug from workspaces where id = '${conta}'`).slug;

  // ---- CRM: send to the client
  let { ctx, page } = await ownerPage();
  let { drawer } = await openDrawer(page);
  const send = drawer.locator('button.drawer-send-btn');
  await send.waitFor({ timeout: 15000 });
  await page.mouse.move(1300, 760);
  await C.shot(page, 'enviar', { rects: { send } });
  await send.click();
  const sent = page.getByText(/posts? enviados? ao cliente/).first();
  await sent.waitFor({ timeout: 15000 });
  await C.shot(page, 'enviado', { settleMs: 200, rects: { toast: sent, send } });
  await ctx.close();

  // ---- Hub: the client approves
  ({ ctx, page } = await clientPage());
  await page.goto(`${HUB}/${state.hub_slug}/hub/${state.hub_token}/aprovacoes`);
  await page.getByRole('heading', { name: 'Aprovações' }).waitFor({ timeout: 20000 });
  await settle(page, 800);
  const tileV = page.getByRole('button', { name: `Abrir ${VIDEO_POST.titulo}` });
  const tileG = page.getByRole('button', { name: `Abrir ${GERAL_POST.titulo}` });
  await page.mouse.move(1300, 760);
  await C.shot(page, 'hub-lista', {
    rects: { tileV, tileG, badgeV: tileV.getByText(/Instagram \+ TikTok/), badgeG: tileG.getByText('Geral', { exact: true }) },
  });
  for (const [tile, key] of [[tileV, 'v'], [tileG, 'g']]) {
    await tile.click();
    const dlg = page.getByRole('dialog');
    const aprovar = dlg.getByRole('button', { name: 'Aprovar' });
    await aprovar.waitFor();
    await settle(page, 500);
    await C.shot(page, `hub-${key}`, {
      rects: { dialog: dlg, aprovar, plat: dlg.getByText(/^(Instagram \+ TikTok|Geral)$/).first(), legenda: dlg.getByRole('tab', { name: 'Legenda' }) },
    });
    await aprovar.click();
    await page.getByText(/Post aprovado/).first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(600);
    if (key === 'v') await C.shot(page, 'hub-aprovado', { settleMs: 200 });
    await dlg.waitFor({ state: 'hidden', timeout: 8000 }).catch(() => page.keyboard.press('Escape'));
    await settle(page, 400);
  }
  const after = one(`select status from workflow_posts where id = ${v}`).status;
  console.log('  video post after Hub approval:', after);
  await ctx.close();

  // ---- CRM: schedule both platforms
  ({ ctx, page } = await ownerPage());
  ({ drawer } = await openDrawer(page));
  let item = await expandPost(drawer, VIDEO_POST.titulo);
  const agendar = item.getByRole('button', { name: /Agendar publicação/ });
  await agendar.waitFor({ timeout: 15000 });
  await top(agendar, 260);
  await settle(page, 300);
  const decl = item.getByText(/Confirmação de Uso de Música do TikTok/).first();
  await page.mouse.move(1300, 760);
  await C.shot(page, 'agendar', { rects: { ...postRects(item), agendar, decl, agora: item.getByRole('button', { name: /Publicar agora/ }) } });
  await agendar.click();
  const ok = page.getByText(/agendado para publicação no Instagram e no TikTok/).first();
  await ok.waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  await C.shot(page, 'agendado', { settleMs: 200, rects: { ...postRects(item), toast: ok } });
  await ok.waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});
  await hideToasts(page);
  await top(postRects(item).tabs, 120);
  await settle(page, 300);
  await C.shot(page, 'agendado-tabs', { rects: postRects(item) });

  // Geral: nothing to schedule, it is available to download.
  const gItem = await expandPost(drawer, GERAL_POST.titulo);
  await top(postRects(gItem).tabs, 160);
  await settle(page, 400);
  await C.shot(page, 'geral-disponivel', { rects: { ...postRects(gItem), pill: gItem.getByText('Disponível').first() } });
  await ctx.close();

  // ---- the publishers' outcome: Instagram published, TikTok refused
  sql(`select begin_target_publish(${v}, 'instagram', 'cron', null);
       select mark_target_published(${v}, 'instagram', '{"permalink":"https://www.instagram.com/reel/DEMOaurora1/","external_id":"18050000000000001"}'::jsonb, 'cron', null);
       select begin_target_publish(${v}, 'tiktok', 'cron', null);
       select mark_target_failed(${v}, 'tiktok',
         'Esta conta atingiu o limite diário de publicações do TikTok. Tente novamente amanhã.',
         'spam_risk_too_many_posts', false, 'cron', null);`);
  console.log('  after outcome:', JSON.stringify(one(`select status from workflow_posts where id = ${v}`)));

  ({ ctx, page } = await ownerPage());
  ({ drawer } = await openDrawer(page));
  item = await expandPost(drawer, VIDEO_POST.titulo);
  const retry = item.getByRole('button', { name: /Tentar novamente/ }).first();
  await retry.waitFor({ timeout: 15000 });
  await top(retry, 300);
  await settle(page, 300);
  await page.mouse.move(1300, 760);
  await C.shot(page, 'falha', {
    rects: { ...postRects(item), retry, so: item.getByText(/Só o TikTok será reenviado/).first(), erro: item.getByText(/limite diário/).first() },
  });
  await retry.click();
  const re = page.getByText(/reenviad|Reenviando|agendad/i).first();
  await re.waitFor({ timeout: 15000 }).catch(() => console.warn('  no retry toast'));
  await page.waitForTimeout(800);
  await C.shot(page, 'reenviado', { settleMs: 200, rects: { ...postRects(item), toast: re } });
  await hideToasts(page);
  await top(postRects(item).tabs, 120);
  await settle(page, 300);
  await C.shot(page, 'reenviado-tabs', { rects: postRects(item) });
  await ctx.close();
}
