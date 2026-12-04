// @vitest-environment node
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test, vi } from 'vitest';
import worker, { type Env } from '../index';

const FILES: Record<string, { body: string; type: string }> = {
  '/index.html': { body: '<html><title>landing</title></html>', type: 'text/html' },
  '/app.html': { body: '<html><title>app</title></html>', type: 'text/html' },
  '/hub/index.html': { body: '<html><title>hub</title></html>', type: 'text/html' },
  '/admin/index.html': { body: '<html><title>admin</title></html>', type: 'text/html' },
  '/precos.html': { body: '<html><title>precos</title></html>', type: 'text/html' },
  '/404.html': { body: '<html><title>404</title></html>', type: 'text/html' },
  '/oaiq-frame.html': { body: '<!doctype html><title></title>', type: 'text/html' },
  '/ig-collab-probe.jpg': { body: 'JPEG', type: 'image/jpeg' },
};

const assetCalls: Request[] = [];

function env(): Env {
  return {
    CANONICAL_HOST: 'www.mesaas.com.br',
    APEX_HOST: 'mesaas.com.br',
    ASSETS: {
      async fetch(req: Request) {
        assetCalls.push(req);
        const file = FILES[new URL(req.url).pathname];
        if (!file) return new Response('not found', { status: 404 });
        if (req.headers.get('if-none-match') === '"etag-1"') {
          return new Response(null, { status: 304, headers: { etag: '"etag-1"' } });
        }
        return new Response(file.body, {
          status: 200,
          headers: { 'content-type': file.type, etag: '"etag-1"' },
        });
      },
    },
  };
}

function get(url: string, headers: Record<string, string> = {}): Promise<Response> {
  return worker.fetch(new Request(url, { headers }), env());
}

async function title(res: Response): Promise<string | undefined> {
  return /<title>([^<]*)<\/title>/.exec(await res.text())?.[1];
}

const WWW = 'https://www.mesaas.com.br';

afterEach(() => {
  assetCalls.length = 0;
  vi.unstubAllGlobals();
});

describe('redirects', () => {
  test('apex redirects 308 with path and query', async () => {
    const res = await get('https://mesaas.com.br/precos?a=1');
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('https://www.mesaas.com.br/precos?a=1');
  });

  test('apex redirect carries HSTS (preload needs it on the apex)', async () => {
    const res = await get('https://mesaas.com.br/');
    expect(res.headers.get('strict-transport-security')).toBe(
      'max-age=63072000; includeSubDomains; preload',
    );
  });

  test('/en/ -> 308 /en, query kept', async () => {
    const res = await get(`${WWW}/en/?x=1`);
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('/en?x=1');
  });
});

describe('filesystem and rewrites', () => {
  test('/ serves index.html with must-revalidate', async () => {
    const res = await get(`${WWW}/`);
    expect(res.status).toBe(200);
    expect(await title(res)).toBe('landing');
    expect(res.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
  });

  test('/precos serves precos.html after a filesystem miss', async () => {
    const res = await get(`${WWW}/precos`);
    expect(res.status).toBe(200);
    expect(await title(res)).toBe('precos');
  });

  test('/precos.html is served directly, not redirected', async () => {
    const res = await get(`${WWW}/precos.html`);
    expect(res.status).toBe(200);
    expect(await title(res)).toBe('precos');
  });

  test('app route serves app.html with noindex', async () => {
    const res = await get(`${WWW}/clientes/12`);
    expect(await title(res)).toBe('app');
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
  });

  test('hub link serves hub shell with the microphone allowed', async () => {
    const res = await get(`${WWW}/acme/hub/tok/ideias`);
    expect(await title(res)).toBe('hub');
    expect(res.headers.get('permissions-policy')).toContain('microphone=(self)');
  });

  test('/admin, /admin/ and /admin/x serve the admin shell', async () => {
    for (const p of ['/admin', '/admin/', '/admin/workspaces']) {
      const res = await get(`${WWW}${p}`);
      expect(res.status, p).toBe(200);
      expect(await title(res), p).toBe('admin');
    }
  });

  test('a revalidating revisit of a 404 still gets the 404 page body', async () => {
    const res = await get(`${WWW}/nao-existe`, { 'if-none-match': '"etag-1"' });
    expect(res.status).toBe(404);
    expect(await title(res)).toBe('404');
  });

  test('unknown path -> 404 status with the 404.html body', async () => {
    const res = await get(`${WWW}/nao-existe`);
    expect(res.status).toBe(404);
    expect(await title(res)).toBe('404');
  });

  test('navigation headers do not change the result', async () => {
    const nav = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };
    for (const [p, status, t] of [
      ['/precos', 200, 'precos'],
      ['/nao-existe', 404, '404'],
      ['/clientes/1', 200, 'app'],
    ] as const) {
      const res = await get(`${WWW}${p}`, nav);
      expect(res.status, p).toBe(status);
      expect(await title(res), p).toBe(t);
    }
  });

  test('If-None-Match is forwarded so 304 passes through', async () => {
    const res = await get(`${WWW}/precos`, { 'if-none-match': '"etag-1"' });
    expect(res.status).toBe(304);
  });

  test('frame headers: oaiq frame is SAMEORIGIN, everything else DENY', async () => {
    expect((await get(`${WWW}/oaiq-frame.html`)).headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect((await get(`${WWW}/precos`)).headers.get('x-frame-options')).toBe('DENY');
  });

  test('response bodies pass through byte-identical', async () => {
    const res = await get(`${WWW}/oaiq-frame.html`);
    expect(await res.text()).toBe(FILES['/oaiq-frame.html'].body);
  });

  test('images keep their content type', async () => {
    const res = await get(`${WWW}/ig-collab-probe.jpg`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/jpeg');
  });
});

describe('external proxy', () => {
  test('oauth callback proxies with query, no redirect follow, Set-Cookie kept', async () => {
    const upstream = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(null, {
          status: 302,
          headers: {
            location: 'https://www.mesaas.com.br/configuracao?google=ok',
            'set-cookie': 'g=1; Path=/; HttpOnly',
          },
        }),
    );
    vi.stubGlobal('fetch', upstream);
    const res = await get(`${WWW}/oauth/google/callback?code=c&state=s`, {
      'cf-connecting-ip': '203.0.113.9',
    });
    const [input, init] = upstream.mock.calls[0];
    expect(String(input)).toMatch(
      /^https:\/\/[a-z0-9]+\.supabase\.co\/functions\/v1\/google-integration\/callback\?code=c&state=s$/,
    );
    expect(init?.redirect).toBe('manual');
    expect(new Headers(init?.headers).get('x-forwarded-for')).toBe('203.0.113.9');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://www.mesaas.com.br/configuracao?google=ok');
    expect(res.headers.get('set-cookie')).toBe('g=1; Path=/; HttpOnly');
    expect(res.headers.get('strict-transport-security')).toContain('preload');
    // Filesystem first, as on Vercel: only misses reached ASSETS, never the rewrite target.
    expect(assetCalls.length).toBeGreaterThan(0);
    expect(assetCalls.every((r) => new URL(r.url).pathname.startsWith('/oauth/'))).toBe(true);
  });
});

describe('external proxy headers', () => {
  test('rule headers fill only what upstream did not send', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('{}', {
            status: 404,
            headers: {
              'content-type': 'application/json',
              'access-control-allow-origin': 'https://mesaas.com.br',
            },
          }),
      ),
    );
    const res = await get(`${WWW}/oauth/google/callback?state=x`);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://mesaas.com.br');
    expect(res.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
  });

  test('vercel.json rules override upstream; the static ACAO default is never added', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(null, {
            status: 404,
            headers: {
              'strict-transport-security': 'max-age=31536000; includeSubDomains; preload',
            },
          }),
      ),
    );
    const res = await get(`${WWW}/oauth/google/callback?state=x`);
    expect(res.headers.get('strict-transport-security')).toBe(
      'max-age=63072000; includeSubDomains; preload',
    );
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  test('an upstream Cache-Control is kept', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(null, { status: 302, headers: { 'cache-control': 'no-store' } }),
      ),
    );
    const res = await get(`${WWW}/oauth/google/callback?state=x`);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
});

describe('case', () => {
  test('/Precos is a 404, like Vercel', async () => {
    expect((await get(`${WWW}/Precos`)).status).toBe(404);
  });
});

describe('hosts', () => {
  test('non-canonical hosts are noindex, www marketing pages are not', async () => {
    expect((await get('https://cf.mesaas.com.br/precos')).headers.get('x-robots-tag')).toBe(
      'noindex, nofollow',
    );
    expect((await get(`${WWW}/precos`)).headers.get('x-robots-tag')).toBeNull();
  });
});

describe('wrangler.jsonc', () => {
  test('keeps the routing invariants', () => {
    const raw = readFileSync(new URL('../../../../wrangler.jsonc', import.meta.url), 'utf8');
    const cfg = JSON.parse(raw.replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1'));
    expect(cfg.main).toBe('workers/site/src/index.ts');
    expect(cfg.workers_dev).toBe(false);
    expect(cfg.preview_urls).toBe(false);
    expect(cfg.assets.html_handling).toBe('none');
    expect(cfg.assets.not_found_handling).toBe('none');
    expect(cfg.assets.binding).toBe('ASSETS');
    expect(cfg.assets.directory).toBe('./dist');
    expect(cfg.assets.run_worker_first).toEqual(
      expect.arrayContaining(['/*', '!/assets/*', '!/hub/assets/*', '!/admin/assets/*']),
    );
    expect(cfg.vars).toEqual({ CANONICAL_HOST: 'www.mesaas.com.br', APEX_HOST: 'mesaas.com.br' });
  });
});
