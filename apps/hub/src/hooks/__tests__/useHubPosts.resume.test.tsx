import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../api', () => ({ fetchPosts: vi.fn(), fetchOlderPosts: vi.fn() }));

import { fetchOlderPosts, fetchPosts } from '../../api';
import { useHubPosts } from '../useHubPosts';

const posts = vi.mocked(fetchPosts);
const older = vi.mocked(fetchOlderPosts);

const shell = {
  posts: [{ id: 1, status: 'enviado_cliente', titulo: 'S1' }],
  postApprovals: [],
  olderCursor: 'c|0',
};

function wrapperFor(qc: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

describe('useHubPosts resumeCursor', () => {
  beforeEach(() => {
    posts.mockReset();
    older.mockReset();
    posts.mockResolvedValue(shell as never);
    older.mockResolvedValue({
      posts: [{ id: 2, status: 'postado', titulo: 'O2' }],
      postApprovals: [],
      nextCursor: null,
    } as never);
  });

  it('restores history from the cache without refetching when the cursor matches', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // First mount: load older posts so the history pages sit in the query cache.
    const first = renderHook(() => useHubPosts('tk', { history: true }), {
      wrapper: wrapperFor(qc),
    });
    await waitFor(() => expect(first.result.current.data).toBeDefined());
    first.result.current.loadOlder();
    await waitFor(() => expect(first.result.current.posts.map((p) => p.id)).toEqual([1, 2]));
    expect(first.result.current.startedCursor).toBe('c|0');
    first.unmount();
    older.mockClear();

    const second = renderHook(() => useHubPosts('tk', { history: true, resumeCursor: 'c|0' }), {
      wrapper: wrapperFor(qc),
    });
    await waitFor(() => expect(second.result.current.posts.map((p) => p.id)).toEqual([1, 2]));
    expect(second.result.current.startedCursor).toBe('c|0');
    expect(older).not.toHaveBeenCalled();
  });

  it('keeps history off when the resume cursor differs from the shell cursor', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(
      () => useHubPosts('tk', { history: true, resumeCursor: 'yesterday|0' }),
      { wrapper: wrapperFor(qc) },
    );
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.posts.map((p) => p.id)).toEqual([1]);
    expect(result.current.hasOlder).toBe(true);
    expect(older).not.toHaveBeenCalled();
  });

  it('without resumeCursor nothing starts and startedCursor is null', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useHubPosts('tk', { history: true }), {
      wrapper: wrapperFor(qc),
    });
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.startedCursor).toBeNull();
    expect(older).not.toHaveBeenCalled();
  });
});
