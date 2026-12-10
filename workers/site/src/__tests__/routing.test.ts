// @vitest-environment node
import { describe, expect, test } from 'vitest';
import vercelJson from '../../../../vercel.json';
import {
  compileSource,
  matchRedirect,
  matchRewrite,
  renderAssetHeadersFile,
  resolveHeaders,
  UnsupportedPatternError,
  type VercelConfig,
} from '../routing';

const cfg = vercelJson as VercelConfig;

describe('compileSource', () => {
  test('every source in vercel.json compiles', () => {
    for (const s of [...cfg.headers, ...cfg.redirects, ...cfg.rewrites].map((r) => r.source)) {
      expect(() => compileSource(s), s).not.toThrow();
    }
  });

  test('unsupported syntax fails loudly', () => {
    expect(() => compileSource('/a/*')).toThrow(UnsupportedPatternError);
    expect(() => compileSource('/a/:id(\\d+)')).toThrow(UnsupportedPatternError);
    expect(() => compileSource('/a/{b}')).toThrow(UnsupportedPatternError);
    expect(() => compileSource('/a?')).toThrow(UnsupportedPatternError);
  });

  test('a dot outside a group is literal', () => {
    expect(compileSource('/(.*).html').test('/fooXhtml')).toBe(false);
    expect(compileSource('/(.*).html').test('/foo.html')).toBe(true);
  });

  test('case-sensitive, like live Vercel (/Precos is a 404 there)', () => {
    expect(compileSource('/precos').test('/precos')).toBe(true);
    expect(compileSource('/precos').test('/Precos')).toBe(false);
  });

  test('anchored on both ends', () => {
    expect(compileSource('/precos').test('/precos/x')).toBe(false);
    expect(compileSource('/precos').test('/x/precos')).toBe(false);
  });

  test('hub params do not cross segments', () => {
    expect(compileSource('/:workspace/hub/:token').test('/acme/hub/tok')).toBe(true);
    expect(compileSource('/:workspace/hub/:token').test('/acme/hub/tok/postagens')).toBe(false);
    expect(compileSource('/:workspace/hub/:token/(.*)').test('/acme/hub/tok/postagens')).toBe(true);
  });
});

describe('matchRewrite', () => {
  test('blog slug rewrite substitutes the param', () => {
    expect(matchRewrite(cfg, '/blog/meu-post')).toEqual({
      destination: '/blog/meu-post.html',
      external: false,
    });
  });

  test('print rewrites to hub, not the app shell', () => {
    expect(matchRewrite(cfg, '/relatorios/print/9')?.destination).toBe('/hub/index.html');
  });

  test('other relatorios paths go to the app shell', () => {
    expect(matchRewrite(cfg, '/relatorios/9')?.destination).toBe('/app.html');
  });

  test('oauth callback is external and wins over the app-shell regex', () => {
    expect(matchRewrite(cfg, '/oauth/google/callback')).toEqual({
      destination: expect.stringMatching(/^https:\/\/.*supabase\.co\//),
      external: true,
    });
  });

  test('admin deep links go to the admin shell', () => {
    expect(matchRewrite(cfg, '/admin/workspaces')?.destination).toBe('/admin/index.html');
  });

  test('unknown path has no rewrite', () => {
    expect(matchRewrite(cfg, '/nao-existe')).toBeNull();
  });
});

describe('matchRedirect', () => {
  test('/en/ redirects 308 to /en', () => {
    expect(matchRedirect(cfg, '/en/')).toEqual({ location: '/en', status: 308 });
  });

  test('non-permanent redirects are 307', () => {
    const c: VercelConfig = {
      headers: [],
      rewrites: [],
      redirects: [{ source: '/a', destination: '/b', permanent: false }],
    };
    expect(matchRedirect(c, '/a')).toEqual({ location: '/b', status: 307 });
  });

  test('no redirect for other paths', () => {
    expect(matchRedirect(cfg, '/en')).toBeNull();
  });
});

describe('resolveHeaders', () => {
  test('last matching header rule wins', () => {
    expect(resolveHeaders(cfg, '/oaiq-frame.html').get('x-frame-options')).toBe('SAMEORIGIN');
    expect(resolveHeaders(cfg, '/precos').get('x-frame-options')).toBe('DENY');
    expect(resolveHeaders(cfg, '/acme/hub/tok/ideias').get('permissions-policy')).toContain(
      'microphone=(self)',
    );
    expect(resolveHeaders(cfg, '/dashboard').get('permissions-policy')).toBe(
      'camera=(), microphone=(), geolocation=()',
    );
  });

  test('starts from the Vercel static defaults', () => {
    const h = resolveHeaders(cfg, '/precos');
    expect(h.get('cache-control')).toBe('public, max-age=0, must-revalidate');
    expect(h.get('access-control-allow-origin')).toBe('*');
  });

  test('app routes are noindex, marketing routes are not', () => {
    expect(resolveHeaders(cfg, '/clientes/1').get('x-robots-tag')).toBe('noindex, nofollow');
    expect(resolveHeaders(cfg, '/precos').get('x-robots-tag')).toBeNull();
  });

  test('hashed assets are immutable and keep security headers', () => {
    const h = resolveHeaders(cfg, '/hub/assets/a.js');
    expect(h.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(h.get('strict-transport-security')).toContain('preload');
  });
});

describe('renderAssetHeadersFile', () => {
  test('has the three asset prefixes with immutable caching', () => {
    const f = renderAssetHeadersFile(cfg);
    for (const p of ['/assets/*', '/hub/assets/*', '/admin/assets/*'])
      expect(f).toContain(`${p}\n`);
    expect(f).toContain('  Cache-Control: public, max-age=31536000, immutable');
    expect(f).toContain('  X-Frame-Options: DENY');
  });
});
