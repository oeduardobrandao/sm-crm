import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(__dirname, '..');

/**
 * Every file allowed to hit the network directly, with how many network call sites it has (a
 * textual count: a comment that spells one counts too). Anything else must go through api.ts, and
 * a new call in an allowlisted file fails until the count is raised here on purpose.
 * Staff mode is read only (assertCanWrite in lib/staffMode.ts), so each entry says how it honours it.
 * This is a textual scan of apps/hub/src, not a guarantee: it catches the usual spellings only.
 */
const ALLOWED = new Map<string, number>([
  // The guard itself: request() calls assertCanWrite() before any non-GET to a function other than hub-auth.
  ['api.ts', 1],
  // GET only: downloads media bytes for the "Geral" share sheet; never writes. (One call, one comment.)
  ['lib/geralDownload.ts', 2],
  // call() runs assertCanWrite() before any non-GET; putWithProgress() before the presigned PUT.
  ['services/postReferences.ts', 2],
  // putToR2() (also used by ideiaAudio and briefingAudio) runs assertCanWrite() before the presigned PUT.
  ['services/ideiaMedia.ts', 1],
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

// A direct call (fetch(, window.fetch(, globalThis.fetch(, fetch?.(, fetch.call/apply/bind),
// an alias (= fetch, { fetch } = window), XMLHttpRequest, or sendBeacon in any form.
const NETWORK_PATTERNS: RegExp[] = [
  // No space before the paren: prettier never writes one, and prose like "a fetch (see …)" has one.
  /(^|[^\w$])fetch(\?\.)?\(/g,
  /(^|[^\w$])fetch\s*\.\s*(call|apply|bind)\b/g,
  /=\s*(?:(?:window|globalThis|self)\s*\.\s*)?fetch\b(?!\s*\()/g,
  /\{[^}]*\bfetch\b[^}]*\}\s*=\s*(?:window|globalThis|self)\b/g,
  /XMLHttpRequest/g,
  /sendBeacon\b/g,
];

function networkSites(source: string): number {
  return NETWORK_PATTERNS.reduce((n, re) => n + (source.match(re)?.length ?? 0), 0);
}

describe('network allowlist', () => {
  it('the matcher catches the usual spellings and skips refetch or fetchPosts', () => {
    for (const hit of [
      'await window.fetch(url)',
      'globalThis.fetch(url)',
      'fetch(url)',
      'fetch?.(url)',
      'fetch.call(window, url)',
      'fetch.apply(null, [url])',
      'const f = fetch',
      'const f = window.fetch;',
      'const { fetch } = window',
      'const { fetch: f } = globalThis',
      'navigator.sendBeacon(u, d)',
      'const b = navigator.sendBeacon',
      'new XMLHttpRequest()',
    ]) {
      expect(networkSites(hit), hit).toBeGreaterThan(0);
    }
    for (const miss of [
      'query.refetch()',
      'const p = fetchPosts(token)',
      'const x = fetchBootstrap',
      'refetch: () => void 0',
      'const prefetch = 1',
    ]) {
      expect(networkSites(miss), miss).toBe(0);
    }
  });

  it('no file under apps/hub/src calls the network outside the allowlist', () => {
    const offenders = walk(SRC)
      .map((f) => path.relative(SRC, f).split(path.sep).join('/'))
      .filter((rel) => !ALLOWED.has(rel))
      .filter((rel) => networkSites(readFileSync(path.join(SRC, rel), 'utf8')) > 0);
    expect(offenders).toEqual([]);
  });

  it('each allowlisted file has exactly the expected number of network call sites', () => {
    const counts = Object.fromEntries(
      [...ALLOWED.keys()].map((rel) => [
        rel,
        networkSites(readFileSync(path.join(SRC, rel), 'utf8')),
      ]),
    );
    expect(counts).toEqual(Object.fromEntries(ALLOWED));
  });
});
