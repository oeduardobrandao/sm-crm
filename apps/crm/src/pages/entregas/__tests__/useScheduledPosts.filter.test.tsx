import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { ScheduledPost } from '../../../store';

const posts = [
  {
    id: 1,
    tipo: 'carrossel',
    status: 'agendado',
    cliente_id: 1,
    scheduled_at: '2026-12-05T15:00:00',
  },
  { id: 2, tipo: 'reels', status: 'agendado', cliente_id: 1, scheduled_at: '2026-12-05T18:00:00' },
  {
    id: 3,
    tipo: 'carrossel',
    status: 'postado',
    cliente_id: 1,
    scheduled_at: '2026-12-09T10:00:00',
  },
] as unknown as ScheduledPost[];

vi.mock('../../../store', () => ({
  getScheduledPosts: vi.fn(async () => posts),
  getInstagramAccountStatuses: vi.fn(async () => new Map()),
}));

import { useScheduledPosts } from '../hooks/useScheduledPosts';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

const month = new Date(2026, 11, 1);

describe('useScheduledPosts filterPosts', () => {
  it('buckets every post without a filter', async () => {
    const { result } = renderHook(() => useScheduledPosts(month, true), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.byDay.get('2026-11-5')?.map((p) => p.id)).toEqual([1, 2]);
    expect(result.current.byDay.get('2026-11-9')?.map((p) => p.id)).toEqual([3]);
  });

  it('buckets only the posts the filter keeps', async () => {
    const onlyCarrossel = (ps: ScheduledPost[]) => ps.filter((p) => p.tipo === 'carrossel');
    const { result } = renderHook(() => useScheduledPosts(month, true, onlyCarrossel), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.byDay.get('2026-11-5')?.map((p) => p.id)).toEqual([1]);
    expect(result.current.byDay.get('2026-11-9')?.map((p) => p.id)).toEqual([3]);
  });
});
