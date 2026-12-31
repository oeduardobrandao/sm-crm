// Chapter 5: create a post inside the Fluxo (drawer -> Novo Post): title, owner, image,
// content, Instagram caption, posting date, then approve internally and send to the client.
import path from 'node:path';
import { CRM, ROOT, chapter } from '../lib.mjs';
import { sql, one, accounts } from '../db.mjs';
import { routeUploads } from '../upload-routes.mjs';
import { FLUXO } from './ch4.mjs';

export const POST = {
  titulo: 'Latte de doce de leite',
  conteudo: 'Lançamento do latte de doce de leite. Foto no balcão com luz natural, tom acolhedor.',
  legenda:
    'Chegou o latte de doce de leite ☕🍯 Cremoso, docinho na medida e perfeito para o fim de tarde. Vem provar! #cafeaurora #latte #docedeleite',
};

// Posting date: three days from today at 18:00 (São Paulo).
function postDate() {
  const d = new Date(Date.now() + 3 * 86400e3);
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
  return f.format(d); // YYYY-MM-DD
}

export default async function ({ state, ownerPage, OWNER_STATE }) {
  const C = chapter('ch5');
  sql(`delete from workflow_posts where workflow_id = ${state.workflow_id}`);
  const { ctx, page } = await ownerPage();
  await routeUploads(page, { contaId: state.conta_id, userId: state.user_id, finalizeDelayMs: 2500 });

  await page.goto(CRM + '/entregas');
  const card = page.locator('[data-tour="wf-card"]').filter({ hasText: FLUXO });
  await card.waitFor();
  await C.shot(page, 'board', { settleMs: 600, rects: { card, titulo: card.locator('.board-card-title') } });

  await card.locator('.board-card-title').click();
  const drawer = page.locator('.drawer-panel');
  const novoPost = drawer.locator('button.drawer-add-post-btn');
  await novoPost.waitFor();
  await C.shot(page, 'drawer', {
    settleMs: 500,
    rects: {
      drawer,
      title: drawer.locator('.drawer-header-title'),
      subtitle: drawer.locator('.drawer-header-subtitle'),
      tabs: drawer.locator('.drawer-view-toggle'),
      novo: novoPost,
      empty: drawer.getByText(/Nenhum post ainda/),
    },
  });

  await novoPost.click();
  const exp = drawer.locator('.drawer-post-item.expanded');
  await exp.waitFor();
  const field = (label) => exp.locator(`.drawer-post-field:has(> label:text-is("${label}"))`);
  const titulo = exp.locator('input.drawer-input[placeholder="Título do post"]');
  const tipo = field('Tipo').locator('select');
  const status = field('Status').locator('select');
  const resp = field('Responsável do post').locator('select');
  const dateBtn = exp.locator('.drawer-post-field:has(label:text-is("Data de postagem")) button').first();
  await titulo.waitFor();
  state.post_id = one(`select id from workflow_posts where workflow_id = ${state.workflow_id} order by id desc limit 1`).id;
  await C.shot(page, 'post-new', {
    rects: {
      row: exp.locator('.drawer-post-trigger'),
      badge: exp.locator('.post-tipo-badge'),
      titulo,
      tipo,
      status,
      resp,
      data: dateBtn,
      fields: exp.locator('.drawer-post-field').first().locator('..'),
    },
  });

  await C.typeShots(page, titulo, POST.titulo, 'type-titulo');
  await page.keyboard.press('Tab');
  await resp.selectOption({ label: accounts().member.nome });
  await page.waitForTimeout(800);
  await C.shot(page, 'post-campos', {
    rects: { titulo, tipo, status, resp, rowTitle: exp.locator('.drawer-post-titulo'), data: dateBtn },
  });

  // Media: the "Adicionar" tile (click or drag files onto it).
  const adicionar = exp.locator('label', { hasText: 'Adicionar' }).first();
  await adicionar.scrollIntoViewIfNeeded();
  await adicionar.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await C.shot(page, 'media-before', {
    rects: { adicionar, escolher: exp.getByRole('button', { name: 'Escolher' }) },
  });
  await exp.locator('input[type=file][accept="image/*,video/*"]').setInputFiles(path.join(ROOT, '.work', 'assets', 'post-latte.jpg'));
  await exp.getByText('Enviando…').first().waitFor({ timeout: 10000 });
  await C.shot(page, 'media-uploading', { settleMs: 150, rects: { adicionar, progress: exp.getByText(/post-latte\.jpg/).first() } });
  const done = page.getByText('Upload concluído');
  await done.waitFor({ timeout: 20000 });
  const tile = exp.locator('img[alt="post-latte.jpg"]').first();
  await tile.waitFor();
  await page.waitForFunction((el) => el.complete && el.naturalWidth > 0, await tile.elementHandle());
  await C.shot(page, 'media-ok', {
    settleMs: 300,
    rects: { tile, capa: exp.getByText('capa', { exact: true }).first(), toast: done, adicionar },
  });
  await done.waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});

  // Working text of the post (internal brief / copy).
  const editor = exp.locator('.post-editor-content .ProseMirror');
  await editor.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await C.shot(page, 'content-before', { rects: { editor } });
  await C.typeShots(page, editor, POST.conteudo, 'type-conteudo', { every: 2, clear: false });
  await page.waitForTimeout(2200);
  await C.shot(page, 'content-ok', { rects: { editor } });

  // Instagram caption: the exact text that gets published.
  const caption = exp.getByPlaceholder('Texto exato que será publicado no Instagram. Suporta emojis e hashtags.');
  await caption.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const capBox = await caption.boundingBox();
  const capField = caption.locator('xpath=ancestor::*[contains(., "Legenda do Instagram")][1]');
  await C.shot(page, 'caption-before', { rects: { caption, field: capField, label: exp.getByText('Legenda do Instagram') } });
  await C.typeShots(page, caption, POST.legenda, 'type-legenda', {
    every: 3,
    region: { x: capBox.x, y: capBox.y, width: capBox.width, height: capBox.height + 60 },
  });
  await page.waitForTimeout(2200);
  await C.shot(page, 'caption-ok', { rects: { caption, field: capField, counter: exp.getByText(/\/ 2200/).last() } });

  // Posting date.
  await dateBtn.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const suggest = exp.locator('.suggest-time-trigger');
  const hasSuggest = await suggest.isVisible().catch(() => false);
  await C.shot(page, 'date-before', { rects: { data: dateBtn, ...(hasSuggest ? { suggest } : {}) } });
  await dateBtn.click();
  const pop = page.locator('[data-radix-popper-content-wrapper]').filter({ hasText: 'Horário:' });
  await pop.waitFor();
  const day = postDate();
  let dayBtn = pop.locator(`[data-day="${day}"] button`);
  if (!(await dayBtn.isVisible().catch(() => false))) {
    await pop.locator('button[aria-label*="next" i], button[aria-label*="próximo" i], button[aria-label*="seguinte" i]').first().click();
    dayBtn = pop.locator(`[data-day="${day}"] button`);
  }
  await dayBtn.waitFor();
  await C.shot(page, 'date-open', { rects: { pop, day: dayBtn } });
  await dayBtn.click();
  const [hh, mm] = pop.locator('select').all ? await pop.locator('select').all() : [];
  await hh.selectOption('18');
  await mm.selectOption('0');
  await page.waitForTimeout(400);
  await C.shot(page, 'date-picked', { rects: { pop, day: pop.locator(`[data-day="${day}"] button`), hora: hh } });
  await page.keyboard.press('Escape');
  await pop.waitFor({ state: 'hidden' });
  await page.waitForTimeout(500);
  await C.shot(page, 'date-ok', { rects: { data: dateBtn, rowDate: exp.locator('.drawer-post-trigger') } });

  // Approve internally, then send to the client (it shows up in the client's portal).
  await status.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await C.shot(page, 'status-before', { rects: { status } });
  await status.selectOption('aprovado_interno');
  const send = drawer.locator('button.drawer-send-btn');
  await send.waitFor();
  await page.waitForTimeout(500);
  await C.shot(page, 'status-ok', { rects: { status, send } });
  await send.click();
  const sent = page.getByText('1 post enviado ao cliente!');
  await sent.waitFor({ timeout: 15000 });
  await page.waitForTimeout(600);
  await C.shot(page, 'sent', { settleMs: 200, rects: { toast: sent, status, row: exp.locator('.drawer-post-trigger') } });

  await ctx.storageState({ path: OWNER_STATE });
  await ctx.close();
}
