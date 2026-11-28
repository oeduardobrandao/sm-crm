import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizeAdsEmail, normalizeAdsName, normalizeAdsPhone } from '../openaiAdsLoader';

type Pairs = Array<[string | null, string | null]>;
const fixtures = JSON.parse(
  readFileSync(
    resolve(process.cwd(), 'supabase/functions/_shared/openai-ads-fixtures.json'),
    'utf8',
  ),
) as { email: Pairs; phone: Pairs; name: Pairs };

// The Deno side (_shared/openai-ads.ts) runs the same fixtures: both normalizers must agree, or a
// browser event and a server event for one person would hash differently.
describe('browser normalizers match the shared fixtures', () => {
  it.each([
    ['email', normalizeAdsEmail],
    ['phone', normalizeAdsPhone],
    ['name', normalizeAdsName],
  ] as const)('%s', (kind, fn) => {
    const pairs = fixtures[kind];
    expect(pairs.length).toBeGreaterThan(0);
    for (const [input, expected] of pairs) expect(fn(input)).toBe(expected);
  });
});
