import { describe, expect, test } from 'vitest';
import { APP_ROUTE_PREFIXES, PUBLIC_ROUTES } from '../../../apps/crm/src/content/site-meta';
import { buildCorpus, compareProbes, fingerprintHtml, type Probe } from '../parity';

const A = 'https://www.mesaas.com.br';
const B = 'https://cf.mesaas.com.br';

const probe = (over: Partial<Probe> = {}): Probe => ({
  status: 200,
  location: null,
  headers: { 'cache-control': 'public, max-age=0, must-revalidate', 'x-frame-options': 'DENY' },
  shell: 'landing|/assets/',
  ...over,
});

describe('fingerprintHtml', () => {
  test('ignores content hashes but not the shell', () => {
    const a = '<title>Hub</title><script type="module" crossorigin src="/hub/assets/index-AAA.js">';
    const b = '<title>Hub</title><script type="module" crossorigin src="/hub/assets/index-BBB.js">';
    const c = '<title>Hub</title><script type="module" crossorigin src="/assets/index-AAA.js">';
    expect(fingerprintHtml(a)).toBe(fingerprintHtml(b));
    expect(fingerprintHtml(a)).not.toBe(fingerprintHtml(c));
  });

  test('a page without a module script still fingerprints by title', () => {
    expect(fingerprintHtml('<title>404</title>')).toBe('404|');
  });
});

describe('compareProbes', () => {
  test('identical probes have no differences', () => {
    expect(compareProbes('/x', probe(), probe(), A, B)).toEqual([]);
  });

  test('reports a status mismatch', () => {
    expect(compareProbes('/x', probe(), probe({ status: 404 }), A, B)).toEqual([
      '/x: status 200 vs 404',
    ]);
  });

  test('reports a header mismatch and a missing header', () => {
    const b = probe({ headers: { 'cache-control': 'no-store' } });
    expect(compareProbes('/x', probe(), b, A, B)).toEqual([
      '/x: cache-control "public, max-age=0, must-revalidate" vs "no-store"',
      '/x: x-frame-options "DENY" vs (missing)',
    ]);
  });

  test('Locations on the two origins compare as equal', () => {
    const a = probe({ status: 308, location: `${A}/precos` });
    const b = probe({ status: 308, location: `${B}/precos` });
    expect(compareProbes('/x', a, b, A, B)).toEqual([]);
  });

  test('reports a shell mismatch', () => {
    expect(compareProbes('/x', probe(), probe({ shell: 'app|/assets/' }), A, B)).toEqual([
      '/x: shell "landing|/assets/" vs "app|/assets/"',
    ]);
  });

  test('the test host may add noindex where the canonical host has none', () => {
    const b = probe({ headers: { ...probe().headers, 'x-robots-tag': 'noindex, nofollow' } });
    expect(compareProbes('/x', probe(), b, A, B, { testHost: true })).toEqual([]);
    expect(compareProbes('/x', probe(), b, A, B)).toHaveLength(1);
  });

  test('the known missing-asset difference is ignored (no HTML body for a JS URL)', () => {
    const url = '/assets/nao-existe-abc123.js';
    const a = probe({ status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
    const b = probe({ status: 404, headers: {} });
    expect(compareProbes(url, a, b, A, B)).toEqual([]);
    expect(compareProbes(`${url} [navigate]`, a, b, A, B)).toEqual([]);
  });
});

describe('compareProbes normalization', () => {
  test('a utf-8 charset suffix on content-type is not a difference', () => {
    const a = probe({ headers: { 'content-type': 'application/json; charset=utf-8' } });
    const b = probe({ headers: { 'content-type': 'application/json' } });
    expect(compareProbes('/x', a, b, A, B)).toEqual([]);
  });

  test('redirects compare status and Location only', () => {
    const a = probe({ status: 308, location: '/en', headers: { 'content-type': 'text/plain' } });
    const b = probe({ status: 308, location: '/en', headers: { 'x-frame-options': 'DENY' } });
    expect(compareProbes('/en/', a, b, A, B)).toEqual([]);
    expect(compareProbes('/en/', a, { ...b, location: '/fr' }, A, B)).toHaveLength(1);
  });
});

describe('buildCorpus', () => {
  test('covers routes, edge cases and every public page', () => {
    const corpus = buildCorpus();
    for (const p of [
      '/',
      '/Precos',
      '/precos/',
      '/admin',
      '/admin/',
      '/assets/nao-existe-abc123.js',
      '/oauth/google/callback?state=parity',
    ])
      expect(corpus).toContain(p);
    for (const r of PUBLIC_ROUTES) expect(corpus).toContain(r.path);
    for (const prefix of APP_ROUTE_PREFIXES) expect(corpus).toContain(`/${prefix}/1`);
    expect(new Set(corpus).size).toBe(corpus.length);
  });
});
