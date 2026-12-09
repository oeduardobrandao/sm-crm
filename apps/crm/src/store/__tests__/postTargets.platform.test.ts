import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockFrom } = vi.hoisted(() => ({ mockFrom: vi.fn() }));

vi.mock('../core', () => ({
  supabase: { from: mockFrom, rpc: vi.fn() },
}));

import { setPostPlatformTargets } from '../postTargets';

const calls: string[] = [];

beforeEach(() => {
  calls.length = 0;
  mockFrom.mockReset();
  mockFrom.mockImplementation(() => ({
    insert: vi.fn(async (row: { platform: string }) => {
      calls.push(`add:${row.platform}`);
      return { error: null };
    }),
    delete: vi.fn(() => {
      const chain = {
        eq: vi.fn((col: string, val: string) => {
          if (col === 'platform') {
            calls.push(`remove:${val}`);
            return Promise.resolve({ error: null });
          }
          return chain;
        }),
      };
      return chain;
    }),
  }));
});

const args = (from: 'instagram' | 'tiktok' | 'both', to: 'instagram' | 'tiktok' | 'both') => ({
  postId: 1,
  contaId: 'c1',
  from,
  to,
});

describe('setPostPlatformTargets', () => {
  it('instagram→both adds tiktok only', async () => {
    await setPostPlatformTargets(args('instagram', 'both'));
    expect(calls).toEqual(['add:tiktok']);
  });

  it('both→tiktok removes instagram only', async () => {
    await setPostPlatformTargets(args('both', 'tiktok'));
    expect(calls).toEqual(['remove:instagram']);
  });

  it('tiktok→instagram adds before it removes', async () => {
    await setPostPlatformTargets(args('tiktok', 'instagram'));
    expect(calls).toEqual(['add:instagram', 'remove:tiktok']);
  });
});
