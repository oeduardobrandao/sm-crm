import { describe, expect, test } from 'vitest';
import vercelConfig from '../../../../../vercel.json';
import { APP_ROUTE_PREFIXES, PUBLIC_ROUTES } from '../site-meta';

const rewrites = vercelConfig.rewrites as Array<{ source: string; destination: string }>;
const headers = vercelConfig.headers as Array<{
  source: string;
  headers: Array<{ key: string; value: string }>;
}>;

describe('vercel.json routing contract', () => {
  test('every app-route prefix is captured by the app-shell rewrite', () => {
    const appShell = rewrites.find((r) => r.destination === '/app.html');
    expect(appShell).toBeDefined();
    for (const prefix of APP_ROUTE_PREFIXES) {
      expect(appShell!.source, `prefix ${prefix} missing from app-shell rewrite`).toContain(prefix);
    }
  });

  test('every prerendered route has an explicit rewrite (or is the filesystem root)', () => {
    for (const r of PUBLIC_ROUTES.filter((r) => r.file && r.path !== '/')) {
      expect(
        rewrites.some((w) => w.source === r.path && w.destination === `/${r.file}`),
        `missing rewrite for ${r.path}`,
      ).toBe(true);
    }
  });

  test('no broad SPA catch-all remains (unknown URLs must 404)', () => {
    expect(rewrites.some((r) => r.source.includes('(?!hub/'))).toBe(false);
  });

  test('app shell and app routes carry X-Robots-Tag noindex', () => {
    const noindexSources = headers
      .filter((h) => h.headers.some((x) => x.key === 'X-Robots-Tag' && /noindex/.test(x.value)))
      .map((h) => h.source);
    const appShell = rewrites.find((r) => r.destination === '/app.html');
    expect(appShell).toBeDefined();

    expect(noindexSources).toContain('/app.html');
    expect(noindexSources).toContain(appShell!.source);
    expect(noindexSources).toContain('/admin(/.*)?');
    // Hub URLs need TWO exact header entries — a single `:token(/.*)?` source
    // does not match real hub URLs under Vercel's path-to-regexp routing, so
    // both the bare and nested-path shapes (mirroring the hub rewrites) must
    // be present.
    expect(noindexSources).toContain('/:workspace/hub/:token');
    expect(noindexSources).toContain('/:workspace/hub/:token/(.*)');
  });

  test('print do relatorio reescreve para o hub ANTES do app-shell (que captura relatorios/*)', () => {
    const printIdx = rewrites.findIndex((r) => r.source === '/relatorios/print/:docId');
    const appShellIdx = rewrites.findIndex((r) => r.destination === '/app.html');
    expect(printIdx).toBeGreaterThanOrEqual(0);
    expect(rewrites[printIdx].destination).toBe('/hub/index.html');
    expect(printIdx).toBeLessThan(appShellIdx);
  });

  test('print do relatorio carrega noindex', () => {
    const noindexSources = headers
      .filter((h) => h.headers.some((x) => x.key === 'X-Robots-Tag' && /noindex/.test(x.value)))
      .map((h) => h.source);
    expect(noindexSources).toContain('/relatorios/print/:docId');
  });

  test('login sem link do Hub (/hub/entrar) reescreve para o hub, com noindex', () => {
    const idx = rewrites.findIndex((r) => r.source === '/hub/entrar');
    const appShellIdx = rewrites.findIndex((r) => r.destination === '/app.html');
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(rewrites[idx].destination).toBe('/hub/index.html');
    expect(idx).toBeLessThan(appShellIdx);
    const noindexSources = headers
      .filter((h) => h.headers.some((x) => x.key === 'X-Robots-Tag' && /noindex/.test(x.value)))
      .map((h) => h.source);
    expect(noindexSources).toContain('/hub/entrar');
  });

  test('convite de agenda reescreve para o hub ANTES do app-shell', () => {
    const conviteIdx = rewrites.findIndex((r) => r.source === '/convite/:token');
    const appShellIdx = rewrites.findIndex((r) => r.destination === '/app.html');
    expect(conviteIdx).toBeGreaterThanOrEqual(0);
    expect(rewrites[conviteIdx].destination).toBe('/hub/index.html');
    expect(conviteIdx).toBeLessThan(appShellIdx);
  });

  test('convite de agenda carrega noindex', () => {
    const noindexSources = headers
      .filter((h) => h.headers.some((x) => x.key === 'X-Robots-Tag' && /noindex/.test(x.value)))
      .map((h) => h.source);
    expect(noindexSources).toContain('/convite/:token');
  });

  test('blog index and post rewrites exist', () => {
    expect(rewrites).toContainEqual({ source: '/blog', destination: '/blog.html' });
    expect(rewrites).toContainEqual({ source: '/blog/:slug', destination: '/blog/:slug.html' });
  });

  test('the blog is public — never covered by a noindex header', () => {
    const noindexSources = headers
      .filter((h) => h.headers.some((x) => x.key === 'X-Robots-Tag' && /noindex/.test(x.value)))
      .map((h) => h.source);
    for (const source of noindexSources) expect(source).not.toContain('blog');
    expect(APP_ROUTE_PREFIXES as readonly string[]).not.toContain('blog');
  });
});

// Rough model of Vercel's source matching, enough for the sources this file uses: `:name` is one
// path segment, the rest is already a regex (`(a|b)(/.*)?`, `(.*)`), anchored on both ends.
function sourceMatches(source: string, path: string): boolean {
  return new RegExp(`^${source.replace(/:\w+/g, '[^/]+')}$`).test(path);
}

describe('vercel.json: English site (/en)', () => {
  const redirects = (vercelConfig as { redirects?: Array<Record<string, unknown>> }).redirects;
  const EN_ROUTES = [
    { source: '/en', destination: '/en.html' },
    { source: '/en/pricing', destination: '/en/pricing.html' },
    { source: '/en/privacy', destination: '/en/privacy.html' },
    { source: '/en/terms', destination: '/en/terms.html' },
  ];

  test('the source matcher models the existing rules', () => {
    const appShell = rewrites.find((r) => r.destination === '/app.html')!;
    expect(sourceMatches(appShell.source, '/clientes/12')).toBe(true);
    expect(sourceMatches(appShell.source, '/clientesx')).toBe(false);
    expect(sourceMatches('/blog/:slug', '/blog/a-b')).toBe(true);
    expect(sourceMatches('/blog/:slug', '/blog/a/b')).toBe(false);
  });

  test('each /en page rewrites to its prerendered file, before the app shell', () => {
    const appShellIdx = rewrites.findIndex((r) => r.destination === '/app.html');
    for (const route of EN_ROUTES) {
      const idx = rewrites.findIndex(
        (r) => r.source === route.source && r.destination === route.destination,
      );
      expect(idx, `missing rewrite ${route.source}`).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(appShellIdx);
    }
    for (const [idx, r] of rewrites.entries()) {
      if (r.source === '/en' || r.source.startsWith('/en/')) expect(idx).toBeLessThan(appShellIdx);
    }
  });

  test('/en/ redirects permanently to /en', () => {
    expect(redirects).toContainEqual({ source: '/en/', destination: '/en', permanent: true });
  });

  test('an unknown /en path matches no rewrite, so Vercel answers 404.html', () => {
    for (const path of ['/en/whatever', '/en/precos', '/en/pricing/x']) {
      const hit = rewrites.find((r) => sourceMatches(r.source, path));
      expect(hit, `${path} is rewritten by ${hit?.source}`).toBeUndefined();
    }
  });
});

describe('vercel.json Permissions-Policy', () => {
  // O briefing por áudio do Hub usa getUserMedia. Com `microphone=()` o
  // navegador rejeita com NotAllowedError SEM abrir o prompt de permissão
  // (incidente 2026-09-04). O catch-all continua bloqueando o microfone no
  // CRM/Admin/site; só as duas regras do Hub liberam `self`, e elas precisam
  // vir DEPOIS do catch-all porque, com a mesma chave, a última regra que
  // casa é a que vale.
  const HUB_SOURCES = ['/:workspace/hub/:token', '/:workspace/hub/:token/(.*)'];
  // As ideias da agência (Task 11/12) trouxeram gravação de áudio pro CRM por
  // dois caminhos -- a página /ideias e a aba Ideias de /clientes/:id/hub
  // (rota aninhada sob "hub", não direto em /clientes/:id) -- que caíram no
  // mesmo bloqueio do Hub em 2026-09-04 (incidente novo, mesma causa): o
  // catch-all bloqueia o microfone e nenhuma regra do CRM o liberava, então
  // getUserMedia rejeitava sem nem abrir o prompt.
  const CRM_AUDIO_SOURCES = ['/ideias(/.*)?', '/clientes/:id/hub/ideias'];
  const policyOf = (source: string) =>
    headers.find((h) => h.source === source)?.headers.find((x) => x.key === 'Permissions-Policy')
      ?.value;

  test('o catch-all segue bloqueando o microfone fora do Hub e do CRM de ideias', () => {
    expect(policyOf('/(.*)')).toMatch(/microphone=\(\)/);
  });

  test('as duas regras do Hub liberam o microfone para self, depois do catch-all', () => {
    const catchAllIdx = headers.findIndex((h) => h.source === '/(.*)');
    expect(catchAllIdx).toBeGreaterThanOrEqual(0);
    for (const src of HUB_SOURCES) {
      expect(policyOf(src), `${src} não libera o microfone`).toMatch(/microphone=\(self\)/);
      expect(policyOf(src), `${src} libera câmera ou geolocalização`).toMatch(
        /camera=\(\).*geolocation=\(\)/,
      );
      expect(
        headers.findIndex((h) => h.source === src),
        `${src} precisa vir depois do catch-all`,
      ).toBeGreaterThan(catchAllIdx);
    }
  });

  test('as rotas de ideias do CRM liberam o microfone para self, depois do catch-all', () => {
    const catchAllIdx = headers.findIndex((h) => h.source === '/(.*)');
    expect(catchAllIdx).toBeGreaterThanOrEqual(0);
    for (const src of CRM_AUDIO_SOURCES) {
      expect(policyOf(src), `${src} não libera o microfone`).toMatch(/microphone=\(self\)/);
      expect(policyOf(src), `${src} libera câmera ou geolocalização`).toMatch(
        /camera=\(\).*geolocation=\(\)/,
      );
      expect(
        headers.findIndex((h) => h.source === src),
        `${src} precisa vir depois do catch-all`,
      ).toBeGreaterThan(catchAllIdx);
    }
  });

  // Google's OAuth verification only accepts redirect URIs on a verified domain, so the
  // callback is served from mesaas.com.br and proxied to the prod edge function.
  // GOOGLE_REDIRECT_URI on prod must equal https://www.mesaas.com.br/oauth/google/callback.
  test('o callback do Google em mesaas.com.br encaminha para o google-integration de prod', () => {
    const idx = rewrites.findIndex((r) => r.source === '/oauth/google/callback');
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(rewrites[idx].destination).toBe(
      'https://skjzpekeqefvlojenfsw.supabase.co/functions/v1/google-integration/callback',
    );
    const appShellIdx = rewrites.findIndex((r) => r.destination === '/app.html');
    expect(idx).toBeLessThan(appShellIdx);
  });
});
