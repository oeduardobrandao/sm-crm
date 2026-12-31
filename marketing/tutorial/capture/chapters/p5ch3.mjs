// Part 5, chapter 3: one post, two platforms. In the fluxo from p5ch2: Novo post -> title ->
// "Vídeo vertical" -> the video -> Destinos (both on, from the fluxo) -> the Instagram caption,
// then the TikTok tab (its own caption, "Limites do TikTok", Prévia, Capa via "Usar este frame",
// Privacidade, interactions, commercial disclosure). Then a carousel with 12 images: posting to
// both caps it at 10.
import path from 'node:path';
import { CRM, ROOT, chapter, settle } from '../lib.mjs';
import { sql, one, accounts } from '../db.mjs';
import { routeUploads } from '../upload-routes.mjs';
import { FLUXO5 } from './p5ch2.mjs';
import { hideToasts } from './p5ch1.mjs';

export const VIDEO_POST = {
  titulo: 'Do grão à xícara',
  ig: 'Do grão à xícara, tudo feito aqui na Aurora ☕ Torra toda semana, moagem na hora de passar. Vem provar! #auroracafe #cafeespecial',
  tt: 'Do grão à xícara em 15 segundos ☕ #cafe #cafeespecial #baristatiktok',
};
export const CAROUSEL_IMAGES = [
  'ig-01.jpg', 'ig-02.jpg', 'ig-03.jpg', 'ig-04.jpg', 'ig-05.jpg', 'ig-06.jpg',
  'ig-07.jpg', 'ig-08.jpg', 'ig-09.jpg', 'post-latte.jpg', 'post-bastidores.jpg', 'post-cafe-da-manha.jpg',
];

export async function openDrawer(page) {
  await page.goto(CRM + '/entregas');
  const card = page.locator('[data-tour="wf-card"]').filter({ hasText: FLUXO5 });
  await card.waitFor({ timeout: 20000 });
  await card.locator('.board-card-title').click();
  const drawer = page.locator('.drawer-panel');
  await drawer.locator('button.drawer-add-post-btn').waitFor();
  await settle(page, 400);
  return { drawer, card };
}

export const postRects = (exp) => ({
  row: exp.locator('.drawer-post-trigger'),
  titulo: exp.locator('input.drawer-input[placeholder="Título do post"]'),
  tipo: exp.locator('button[aria-label="Imagem"]').locator('..'),
  tipoVideo: exp.locator('button[aria-label="Vídeo vertical"]'),
  tipoCarrossel: exp.locator('button[aria-label="Carrossel"]'),
  destinos: exp.locator('.drawer-post-field--destinos'),
  dIg: exp.locator('.drawer-post-field--destinos button[aria-label="Instagram"]'),
  dTt: exp.locator('.drawer-post-field--destinos button[aria-label="TikTok"]'),
  dGeral: exp.locator('.drawer-post-field--destinos button[aria-label="Geral"]'),
  tabs: exp.getByRole('tablist').first(),
  tabIg: exp.getByRole('tab', { name: /Instagram/ }),
  tabTt: exp.getByRole('tab', { name: /TikTok/ }),
  tabGeral: exp.getByRole('tab', { name: /Geral/ }),
  formato: exp.getByText(/^Formato:/).first(),
});

const ttRects = (exp, id) => ({
  publicando: exp.getByText(/Publicando como/),
  limites: exp.locator('section[aria-label="Limites do TikTok"]'),
  previa: exp.locator('section[aria-label="Prévia"]'),
  capa: exp.locator('section[aria-label="Capa do TikTok"]'),
  editarMini: exp.getByRole('button', { name: 'Editar miniatura' }),
  privacidade: exp.getByText('Privacidade', { exact: true }),
  privSelect: exp.getByRole('combobox').filter({ hasText: /privacidade|Todos|Seguidores|Somente eu|Amigos/ }),
  comentarios: exp.locator(`label[for="tt-comment-${id}"]`),
  dueto: exp.locator(`label[for="tt-duet-${id}"]`),
  stitch: exp.locator(`label[for="tt-stitch-${id}"]`),
  disclosure: exp.locator(`#tt-disclosure-${id}`),
  disclosureLabel: exp.locator(`label[for="tt-disclosure-${id}"]`),
  suaMarca: exp.locator(`label[for="tt-brand-organic-${id}"]`),
  conteudoMarca: exp.locator(`label[for="tt-brand-content-${id}"]`),
  rotulo: exp.getByText(/Seu post será rotulado/),
  aigc: exp.locator(`label[for="tt-aigc-${id}"]`),
  caption: exp.locator('textarea:visible').first(),
  fallback: exp.getByText('Usando a legenda do Instagram até você editar aqui.'),
});

const center = (loc) => loc.evaluate((el) => el.scrollIntoView({ block: 'center' }));
const top = (loc, off = 90) =>
  loc.evaluate((el, off) => {
    el.scrollIntoView({ block: 'start' });
    let p = el.parentElement;
    while (p && !(p.scrollHeight > p.clientHeight + 10 && getComputedStyle(p).overflowY !== 'visible')) p = p.parentElement;
    if (p) p.scrollTop -= off;
  }, off);

async function upload(page, exp, files) {
  await exp.locator('input[type=file][accept="image/*,video/*"]').setInputFiles(files.map((f) => path.join(ROOT, '.work', 'assets', f)));
  const done = page.getByText(/Upload concluído|uploads concluídos|arquivos enviados/);
  await done.first().waitFor({ timeout: 90000 });
  await settle(page, 800);
  await done.first().waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});
}

export default async function ({ state, saveState, ownerPage }) {
  const C = chapter('p5ch3');
  sql(`delete from workflow_posts where workflow_id = ${state.p5_workflow}`);
  sql(`truncate rate_limit_log`);
  const { ctx, page } = await ownerPage();
  await routeUploads(page, { contaId: state.conta_id, userId: state.user_id });
  const { drawer } = await openDrawer(page);

  // ---- new post: destinations come from the fluxo
  await drawer.locator('button.drawer-add-post-btn').click();
  const exp = drawer.locator('.drawer-post-item.expanded');
  await exp.waitFor();
  await settle(page, 500);
  state.p5_video_post = one(`select id from workflow_posts where workflow_id = ${state.p5_workflow} order by id desc limit 1`).id;
  saveState();
  const id = state.p5_video_post;
  await page.mouse.move(1300, 700);
  await C.shot(page, 'novo', { rects: { ...postRects(exp), novo: drawer.locator('button.drawer-add-post-btn') } });

  const titulo = postRects(exp).titulo;
  await C.typeShots(page, titulo, VIDEO_POST.titulo, 'type-titulo');
  await page.keyboard.press('Tab');
  await exp.locator('.drawer-post-field:has(> label:text-is("Responsável do post")) select').selectOption({ label: accounts().member.nome });
  await exp.locator('button[aria-label="Vídeo vertical"]').click();
  await page.waitForTimeout(800);
  await page.mouse.move(1300, 700);
  await C.shot(page, 'tipo-video', { rects: postRects(exp) });

  await upload(page, exp, ['tt-video.mp4']);
  await hideToasts(page);
  await C.shot(page, 'video', { rects: { ...postRects(exp), tile: exp.locator('img[alt="tt-video.mp4"], video').first() } });

  // ---- Instagram tab
  const tabs = postRects(exp).tabs;
  await top(tabs);
  await settle(page, 300);
  await C.shot(page, 'tabs', { rects: postRects(exp) });
  const igCap = exp.getByPlaceholder('Texto exato que será publicado no Instagram. Suporta emojis e hashtags.');
  const box = await igCap.boundingBox();
  await C.typeShots(page, igCap, VIDEO_POST.ig, 'type-ig', {
    every: 3,
    region: { x: box.x, y: box.y, width: box.width, height: box.height + 40 },
  });
  await page.waitForTimeout(2200);
  await C.shot(page, 'ig-ok', { rects: postRects(exp) });

  // ---- TikTok tab
  await postRects(exp).tabTt.click();
  await settle(page, 1200);
  await top(tabs);
  await settle(page, 300);
  await page.mouse.move(1300, 760);
  await C.shot(page, 'tt-tab', { rects: { ...postRects(exp), ...ttRects(exp, id) } });
  const ttCap = exp.getByPlaceholder('Texto exato que será publicado no TikTok.');
  await ttCap.fill('');
  const tbox = await ttCap.boundingBox();
  await C.typeShots(page, ttCap, VIDEO_POST.tt, 'type-tt', {
    every: 2,
    clear: false,
    region: { x: tbox.x, y: tbox.y, width: tbox.width, height: tbox.height + 40 },
  });
  await page.waitForTimeout(2200);
  await C.shot(page, 'tt-ok', { rects: { ...postRects(exp), ...ttRects(exp, id) } });

  // ---- limits, preview, cover
  const R = () => ({ ...postRects(exp), ...ttRects(exp, id) });
  await top(exp.locator('section[aria-label="Limites do TikTok"]'), 120);
  await settle(page, 300);
  await C.shot(page, 'limites', { rects: R() });

  await exp.getByRole('button', { name: 'Editar miniatura' }).click();
  const dlg = page.getByRole('dialog', { name: 'Miniatura do vídeo' });
  await dlg.waitFor();
  const video = dlg.locator('video');
  await video.waitFor();
  await page.waitForFunction((v) => v.readyState >= 2, await video.elementHandle(), { timeout: 20000 });
  await settle(page, 300);
  await C.shot(page, 'mini', { rects: { dialog: dlg, video, usar: dlg.getByRole('button', { name: 'Usar este frame' }), salvar: dlg.getByRole('button', { name: 'Salvar miniatura' }) } });
  await video.evaluate(
    (v) =>
      new Promise((res) => {
        v.pause();
        v.addEventListener('seeked', res, { once: true });
        v.currentTime = 12.6;
      }),
  );
  await page.waitForTimeout(400);
  await C.shot(page, 'mini-frame', { rects: { dialog: dlg, video, usar: dlg.getByRole('button', { name: 'Usar este frame' }) } });
  await dlg.getByRole('button', { name: 'Usar este frame' }).click();
  await page.waitForTimeout(800);
  await C.shot(page, 'mini-usado', { rects: { dialog: dlg, video, salvar: dlg.getByRole('button', { name: 'Salvar miniatura' }) } });
  await dlg.getByRole('button', { name: 'Salvar miniatura' }).click();
  await dlg.waitFor({ state: 'hidden', timeout: 30000 });
  await settle(page, 1200);
  await hideToasts(page);
  await top(exp.locator('section[aria-label="Capa do TikTok"]'), 160);
  await settle(page, 300);
  await C.shot(page, 'capa-ok', { rects: R() });

  // ---- privacy, interactions, disclosure
  await top(exp.getByText('Privacidade', { exact: true }), 140);
  await settle(page, 300);
  await C.shot(page, 'priv', { rects: R() });
  const trigger = exp.getByRole('combobox').filter({ hasText: 'Selecione a privacidade' });
  await trigger.click();
  const list = page.getByRole('listbox');
  await list.waitFor();
  await page.waitForTimeout(200);
  await C.shot(page, 'priv-open', { rects: { ...R(), list, todos: page.getByRole('option', { name: /^Todos/ }) } });
  await page.getByRole('option', { name: /^Todos/ }).click();
  await list.waitFor({ state: 'hidden' });
  await exp.locator(`#tt-comment-${id}`).click();
  await page.waitForTimeout(600);
  await page.mouse.move(1300, 760);
  await C.shot(page, 'priv-ok', { rects: R() });

  await exp.locator(`#tt-disclosure-${id}`).click();
  await page.waitForTimeout(500);
  await exp.locator(`#tt-brand-organic-${id}`).click();
  await page.waitForTimeout(800);
  await top(exp.locator(`label[for="tt-disclosure-${id}"]`), 140);
  await settle(page, 300);
  await C.shot(page, 'disclosure', { rects: R() });

  // ---- a carousel for both platforms: TikTok takes up to 10 images when it shares the post
  await page.goto(CRM + '/entregas');
  const { drawer: d2 } = await openDrawer(page);
  await d2.locator('.drawer-post-item.expanded .drawer-post-trigger').first().click().catch(() => {});
  await d2.locator('button.drawer-add-post-btn').click();
  const exp2 = d2.locator('.drawer-post-item.expanded').last();
  await exp2.waitFor();
  state.p5_carousel_post = one(`select id from workflow_posts where workflow_id = ${state.p5_workflow} order by id desc limit 1`).id;
  saveState();
  await postRects(exp2).titulo.fill('Cardápio de inverno');
  await page.keyboard.press('Tab');
  await exp2.locator('button[aria-label="Carrossel"]').click();
  await page.waitForTimeout(800);
  await upload(page, exp2, CAROUSEL_IMAGES);
  await hideToasts(page);
  await postRects(exp2).tabTt.click();
  await settle(page, 1200);
  const cap = page.getByText(/Carrossel no TikTok aceita no máximo/).first();
  await cap.waitFor({ timeout: 15000 }).catch(() => console.warn('  carousel cap message not found'));
  await center(cap).catch(() => {});
  await settle(page, 300);
  await page.mouse.move(1300, 760);
  await C.shot(page, 'carrossel', { rects: { ...postRects(exp2), cap, limites: exp2.locator('section[aria-label="Limites do TikTok"]') } });
  await ctx.close();
}
