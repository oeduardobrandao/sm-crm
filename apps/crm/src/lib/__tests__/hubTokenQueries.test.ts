import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));
vi.mock('@/store', () => ({ getHubToken: vi.fn() }));

import { hubTokenRowQuery, usableHubTokenQuery } from '@/lib/hubTokenQueries';

const SRC = path.resolve(__dirname, '../..');
const OWNERS = new Set([
  'lib/hubTokenQueries.ts',
  // invalidateHubTokenQueries: invalidates the whole family by prefix, caches nothing.
  'store/hub.ts',
]);

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'test') continue;
      out.push(...sourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('hub-token query family', () => {
  // Two components once cached different shapes under ['hub-token', id] (the token row and the
  // bare token string); the post drawer read the row as a string and copied
  // /hub/[object Object]/postagens/<id> links. Only the factories may name this key.
  it('is only ever keyed by lib/hubTokenQueries.ts', () => {
    const offenders = sourceFiles(SRC)
      .map((file) => path.relative(SRC, file).split(path.sep).join('/'))
      .filter((rel) => !OWNERS.has(rel))
      .filter((rel) => /['"]hub-token['"]/.test(readFileSync(path.join(SRC, rel), 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('gives each shape its own key under the client prefix', () => {
    const row = hubTokenRowQuery(42).queryKey;
    const usable = usableHubTokenQuery(42).queryKey;
    expect(row.slice(0, 2)).toEqual(['hub-token', 42]);
    expect(usable.slice(0, 2)).toEqual(['hub-token', 42]);
    expect(row).not.toEqual(usable);
    // Neither may be the bare prefix: that one is only an invalidation target.
    expect(row).toHaveLength(3);
    expect(usable).toHaveLength(3);
  });
});
