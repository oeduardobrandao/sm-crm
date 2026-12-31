// Part 5 (TikTok), chapter 1: connecting the client's TikTok. Seeds part 5 first
// (seed-tiktok.mjs: Instagram history, two more clients, Trigo Dourado's TikTok) on top of
// ch0..ch2. Clientes -> Aurora -> Redes sociais -> "Conectar com o TikTok". TikTok's own
// consent page is not filmed: what its callback writes is seeded, then the app's return URL
// (?tt_connected=1) shows the toast, the account card, the follower chart and the videos.
import { CRM, chapter, settle, navLink } from '../lib.mjs';
import { seedP5Base, seedAuroraTikTok } from '../seed-tiktok.mjs';
import { sql } from '../db.mjs';

export const ttRects = (page) => ({
  container: page.locator('#tiktok-container'),
  connectCard: page.locator('#tiktok-container').locator('div', { has: page.getByRole('heading', { name: 'Conectar TikTok' }) }).last(),
  connectBtn: page.getByRole('button', { name: 'Conectar com o TikTok' }),
  sync: page.locator('#tiktok-container [title="Sincronizar Dados"], #tiktok-container [aria-label="Sincronizar Dados"]'),
  disconnect: page.locator('#tiktok-container [title="Desconectar"], #tiktok-container [aria-label="Desconectar"]'),
  seguidores: page.locator('#tiktok-container').getByText('Seguidores', { exact: true }),
  curtidas: page.locator('#tiktok-container').getByText('Curtidas', { exact: true }),
  videosKpi: page.locator('#tiktok-container').getByText('Vídeos', { exact: true }),
  chart: page.locator('#tiktok-container').getByText(/Crescimento de Seguidores/),
  videos: page.locator('#tiktok-container').getByText('Últimos Vídeos'),
  table: page.locator('#tiktok-container table'),
  tabs: page.locator('nav, [role="tablist"]').filter({ hasText: 'Redes sociais' }).first(),
  tab: page.getByRole('link', { name: 'Redes sociais' }).or(page.getByRole('tab', { name: 'Redes sociais' })).first(),
});

export async function toTikTok(page) {
  await page.locator('#tiktok-container').waitFor({ timeout: 20000 });
  await settle(page, 400);
  await page.locator('#tiktok-container').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.locator('main.main-content').evaluate((m) => m.scrollBy(0, -24)).catch(() => {});
  await settle(page, 300);
}

export default async function ({ state, saveState, ownerPage }) {
  await seedP5Base(state);
  saveState();
  sql(`truncate rate_limit_log`);
  const C = chapter('p5ch1');
  const { page, ctx } = await ownerPage();

  // ---- Clientes -> Aurora
  await page.goto(CRM + '/clientes');
  await settle(page, 600);
  const row = page.getByText('Aurora Café', { exact: true }).first();
  await page.mouse.move(1000, 600);
  await C.shot(page, 'clientes', { rects: { aurora: row, clientes: navLink(page, 'Clientes') } });

  await page.goto(`${CRM}/clientes/${state.cliente_id}/redes-sociais`);
  await page.waitForURL(/redes-sociais/);
  await settle(page, 600);
  await page.mouse.move(1300, 700);
  await C.shot(page, 'redes', { rects: ttRects(page) });

  await toTikTok(page);
  const btn = page.getByRole('button', { name: 'Conectar com o TikTok' });
  await btn.hover();
  await page.waitForTimeout(250);
  await C.shot(page, 'conectar', { rects: ttRects(page) });

  // ---- what TikTok's callback leaves behind, then the app's return URL
  await seedAuroraTikTok(state);
  saveState();
  await page.goto(`${CRM}/clientes/${state.cliente_id}?tt_connected=1`);
  const ok = page.getByText('Conta do TikTok conectada.');
  await ok.waitFor({ timeout: 15000 });
  await page.mouse.move(1300, 760);
  await C.shot(page, 'conectado', { settleMs: 200, rects: { ...ttRects(page), toast: ok } });
  await ok.waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});

  await toTikTok(page);
  await page.mouse.move(1300, 760);
  await C.shot(page, 'conta', { rects: ttRects(page) });

  await page.locator('#tiktok-container').getByText('Últimos Vídeos').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await settle(page, 400);
  await C.shot(page, 'videos', { rects: ttRects(page) });
  await ctx.close();
}
