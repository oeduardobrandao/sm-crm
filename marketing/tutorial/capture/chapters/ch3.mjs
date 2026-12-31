// Chapter 3: connect the client's Instagram through the client link.
// CRM: Redes sociais -> Gerar link para o cliente -> copy / email. Client: /conectar/<token>
// -> Conectar Instagram. Meta's own login/consent screen is never shown or imitated: the
// navigation to instagram.com is intercepted, the rows the OAuth callback would write are
// seeded (seed-ig.mjs), and the page lands on its real "Tudo certo" state.
import { CRM, chapter } from '../lib.mjs';
import { sql, one } from '../db.mjs';
import { seedInstagram, IG } from '../seed-ig.mjs';

const CORS = {
  'Access-Control-Allow-Origin': CRM,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
};
const fulfillJson = (route, body) =>
  route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 200, headers: CORS })
    : route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });

export default async function ({ state, ownerPage, clientPage, OWNER_STATE }) {
  const C = chapter('ch3');
  const id = state.cliente_id;
  sql(`delete from instagram_accounts where client_id = ${id};
       delete from instagram_connect_links where cliente_id = ${id};
       delete from notifications where workspace_id = '${state.conta_id}' and type = 'instagram_connected_by_client';`);

  // ---- CRM: the empty Redes sociais tab and the client link.
  let { ctx, page } = await ownerPage();
  await page.goto(`${CRM}/clientes/${id}/visao-geral`);
  const tabs = page.getByRole('navigation', { name: 'Navegação da página' });
  const redes = tabs.getByRole('link', { name: 'Redes sociais' });
  await redes.waitFor();
  await C.shot(page, 'tab', {
    rects: { redes, tabs, gCanais: tabs.locator('.cliente-tabs-nav__label', { hasText: 'Canais e análise' }) },
  });

  await redes.click();
  const ig = page.locator('#ig-container');
  const connect = page.locator('#btn-ig-connect');
  const gerar = ig.getByRole('button', { name: 'Gerar link para o cliente' });
  await connect.waitFor();
  await gerar.waitFor();
  await C.shot(page, 'redes-empty', {
    settleMs: 700,
    rects: {
      card: ig.locator('.card').filter({ has: connect }),
      title: ig.getByRole('heading', { name: 'Conectar Instagram' }),
      connect,
      trust: ig.locator('.instagram-connect__trust'),
      gerar,
    },
  });

  await gerar.click();
  const dlg = page.getByRole('dialog', { name: 'Link de conexão do Instagram' });
  await dlg.waitFor();
  const linkInput = dlg.locator('input[readonly]');
  const copiar = dlg.getByRole('button', { name: 'Copiar link' });
  const email = dlg.getByPlaceholder('email@cliente.com.br');
  const enviar = dlg.getByRole('button', { name: 'Enviar' });
  const validade = dlg.getByText(/Link de conexão ativo até/);
  const token = one(`select token from instagram_connect_links where cliente_id = ${id} and revoked_at is null`).token;
  state.ig_link_token = token;
  // The input shows APP_BASE_URL (mesaas.com.br) + the token; keep the frame free of the focus selection.
  await page.evaluate(() => document.activeElement?.blur?.());
  await C.shot(page, 'link-dlg', {
    rects: { dialog: dlg, link: linkInput, copiar, email, enviar, validade, revogar: dlg.getByRole('button', { name: 'Revogar' }) },
  });

  await copiar.click();
  const copied = page.getByText('Link copiado');
  await copied.waitFor();
  await C.shot(page, 'link-copied', { settleMs: 150, rects: { toast: copied, copiar, dialog: dlg } });
  await copied.waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});

  // Emailing needs Resend, which the local stack does not have: answer as the function would.
  await page.route('**/functions/v1/instagram-connect-link/email', (r) => fulfillJson(r, { ok: true }));
  await enviar.click();
  const sent = page.getByText('E-mail enviado');
  await sent.waitFor();
  await C.shot(page, 'link-sent', { settleMs: 150, rects: { toast: sent, enviar, email, dialog: dlg } });
  await sent.waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});

  await page.keyboard.press('Escape');
  await dlg.waitFor({ state: 'hidden' });
  await C.shot(page, 'link-row', {
    rects: {
      row: ig.getByText(/Link de conexão ativo até/),
      reabrir: ig.getByRole('button', { name: 'Link de conexão do Instagram' }),
      revogar: ig.getByRole('button', { name: 'Revogar' }),
      card: ig.locator('.card').filter({ has: connect }),
    },
  });
  await ctx.close();

  // ---- The client opens the link (no Mesaas login).
  ({ ctx, page } = await clientPage());
  await page.goto(`${CRM}/conectar/${token}`);
  const h1 = page.getByRole('heading', { level: 1, name: 'Conectar Instagram' });
  await h1.waitFor();
  const cta = page.getByRole('button', { name: 'Conectar Instagram' });
  await C.shot(page, 'conectar', {
    rects: {
      h1,
      pedido: page.getByText(/pediu para conectar o Instagram de/),
      senha: page.getByText(/Sua senha não é vista nem armazenada/),
      cta,
      trust: page.getByText(/Integração via API oficial do Instagram/),
    },
  });

  // Hold the start call a moment so the button's loading label can be filmed.
  await page.route('**/instagram-connect-link/public/*/start', async (r) => {
    if (r.request().method() === 'POST') await new Promise((res) => setTimeout(res, 2500));
    await r.continue();
  });
  // Instagram's authorize page: seed what the callback writes, then return like the callback does.
  await page.route(/^https:\/\/(www\.)?instagram\.com\//, async (r) => {
    await seedInstagram({ clienteId: id, contaId: state.conta_id, linkToken: token });
    await r.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<script>location.replace(${JSON.stringify(`${CRM}/conectar/${token}?ig_connected=new`)})</script>`,
    });
  });
  await cta.click();
  const opening = page.getByRole('button', { name: /Abrindo o Instagram/ });
  await opening.waitFor();
  await C.shot(page, 'conectar-abrindo', { settleMs: 100, rects: { cta: opening } });

  const ok = page.getByRole('heading', { level: 1, name: 'Tudo certo' });
  await ok.waitFor({ timeout: 20000 });
  await C.shot(page, 'conectar-ok', { rects: { h1: ok, msg: page.getByText(`A conta @${IG.username} foi conectada`, { exact: false }) } });
  await ctx.close();

  // ---- Back in the CRM: the notification and the connected account.
  ({ ctx, page } = await ownerPage());
  await page.goto(`${CRM}/clientes/${id}/redes-sociais`);
  const bell = page.getByRole('button', { name: 'Notificações' });
  const profile = page.locator('.instagram-overview__profile');
  await profile.waitFor({ timeout: 15000 });
  await C.shot(page, 'bell', { settleMs: 700, rects: { bell } });
  await bell.click();
  const notif = page.getByText('Instagram conectado pelo cliente');
  await notif.waitFor();
  await C.shot(page, 'notif', {
    rects: { bell, notif, item: page.locator('[role=dialog], [data-radix-popper-content-wrapper]').filter({ has: notif }).first() },
  });
  await page.keyboard.press('Escape');

  const scrollTo = (loc, offset = 70) =>
    loc.evaluate((el, off) => {
      const y = el.getBoundingClientRect().top + window.scrollY - off;
      window.scrollTo(0, y);
      document.querySelector('main')?.scrollTo?.(0, el.getBoundingClientRect().top + (document.querySelector('main')?.scrollTop || 0) - off);
    }, offset);

  const metrics = page.locator('.kpi-grid').last();
  await C.shot(page, 'ig-profile', {
    rects: {
      profile,
      avatar: profile.locator('img').first(),
      username: page.locator('.instagram-overview__metadata h3'),
      badge: page.locator('.instagram-overview__token-badge'),
      kpis: page.locator('.instagram-overview__account-kpis'),
      metrics,
      sync: page.locator('#btn-ig-sync'),
    },
  });

  const chart = page.locator('canvas#ig-follower-chart');
  await scrollTo(chart, 140);
  await C.shot(page, 'ig-chart', { settleMs: 600, rects: { chart, metrics } });

  const posts = page.locator('section.instagram-post-carousel');
  await posts.locator('article').first().waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('section.instagram-post-carousel img')].every((i) => i.complete && i.naturalWidth > 0));
  await scrollTo(posts, 90);
  await C.shot(page, 'ig-posts', {
    settleMs: 500,
    rects: { posts, first: posts.locator('article').first(), analytics: page.getByRole('button', { name: 'Ver Analytics Completo →' }) },
  });

  const auto = ig.locator('[role=switch]');
  await scrollTo(auto, 420);
  await C.shot(page, 'ig-auto', {
    rects: {
      auto,
      autoCard: ig.locator('.card').filter({ has: auto }),
      analytics: page.getByRole('button', { name: 'Ver Analytics Completo →' }),
    },
  });

  // The client list now uses the Instagram picture as the client's avatar.
  await page.goto(`${CRM}/clientes`);
  const row = page.getByRole('row', { name: /Café Aurora/ });
  await row.waitFor();
  await C.shot(page, 'clientes-ig', { rects: { row } });

  await ctx.storageState({ path: OWNER_STATE });
  await ctx.close();
}
