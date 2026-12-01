import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MensagemFeedItem } from '../../types';

const api = vi.hoisted(() => ({
  fetchMensagens: vi.fn(),
  sendHubMensagem: vi.fn(),
  markMensagensSeen: vi.fn(),
  submitApproval: vi.fn(),
}));
vi.mock('../../api', () => api);

import { useMensagensFeed } from '../useMensagensFeed';

function row(id: number, at: string): MensagemFeedItem {
  return {
    source: 'mensagem',
    item_id: id,
    cliente_id: 1,
    cliente_nome: 'C',
    post_id: null,
    workflow_id: null,
    post_titulo: null,
    action: null,
    content: `m${id}`,
    is_workspace_user: false,
    author_user_id: null,
    author_name: null,
    author_avatar_url: null,
    created_at: at,
  };
}

function setup(opts: { enabled: boolean; markSeen: boolean }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const spy = vi.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const hook = renderHook(() => useMensagensFeed('tok', opts), { wrapper });
  return { ...hook, spy };
}

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.markMensagensSeen.mockResolvedValue({});
  api.sendHubMensagem.mockResolvedValue({});
  api.submitApproval.mockResolvedValue({});
});

describe('useMensagensFeed', () => {
  it('sorts items oldest first and has no older page under 50', async () => {
    api.fetchMensagens.mockResolvedValue({
      items: [row(2, '2026-11-30T10:00:00Z'), row(1, '2026-11-30T09:00:00Z')],
      unread: 0,
    });
    const { result } = setup({ enabled: true, markSeen: false });
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(result.current.items.map((i) => i.item_id)).toEqual([1, 2]);
    expect(result.current.hasOlder).toBe(false);
  });

  it('loads older pages with a cursor from the last item of a full page', async () => {
    const full = Array.from({ length: 50 }, (_, i) =>
      row(100 - i, `2026-11-30T10:${String(59 - i).padStart(2, '0')}:00Z`),
    );
    api.fetchMensagens
      .mockResolvedValueOnce({ items: full, unread: 0 })
      .mockResolvedValueOnce({ items: [row(1, '2026-11-01T00:00:00Z')], unread: 0 });
    const { result } = setup({ enabled: true, markSeen: false });
    await waitFor(() => expect(result.current.hasOlder).toBe(true));
    act(() => result.current.loadOlder());
    await waitFor(() => expect(result.current.items).toHaveLength(51));
    const last = full[49];
    expect(api.fetchMensagens).toHaveBeenLastCalledWith('tok', {
      before: last.created_at,
      beforeSource: last.source,
      beforeItemId: last.item_id,
    });
    expect(result.current.items[0].item_id).toBe(1);
    expect(result.current.hasOlder).toBe(false);
  });

  it('marks seen once on mount then invalidates the count key', async () => {
    api.fetchMensagens.mockResolvedValue({ items: [], unread: 0 });
    const { spy } = setup({ enabled: true, markSeen: true });
    await waitFor(() =>
      expect(spy).toHaveBeenCalledWith({ queryKey: ['hub-mensagens-count', 'tok'] }),
    );
    expect(api.markMensagensSeen).toHaveBeenCalledTimes(1);
    expect(api.markMensagensSeen).toHaveBeenCalledWith('tok');
  });

  it('never marks seen when markSeen is false', async () => {
    api.fetchMensagens.mockResolvedValue({ items: [], unread: 0 });
    const { result } = setup({ enabled: true, markSeen: false });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    act(() => result.current.markSeenNow());
    expect(api.markMensagensSeen).not.toHaveBeenCalled();
  });

  it('markSeenNow marks seen again when markSeen is true', async () => {
    api.fetchMensagens.mockResolvedValue({ items: [], unread: 0 });
    const { result } = setup({ enabled: true, markSeen: true });
    await waitFor(() => expect(api.markMensagensSeen).toHaveBeenCalledTimes(1));
    act(() => result.current.markSeenNow());
    await waitFor(() => expect(api.markMensagensSeen).toHaveBeenCalledTimes(2));
  });

  it('send routes by reply post id and invalidates the feed on success', async () => {
    api.fetchMensagens.mockResolvedValue({ items: [], unread: 0 });
    const { result, spy } = setup({ enabled: true, markSeen: false });
    await act(() => result.current.send('oi', 7));
    expect(api.submitApproval).toHaveBeenCalledWith('tok', 7, 'mensagem', 'oi');
    await act(() => result.current.send('ola', null));
    expect(api.sendHubMensagem).toHaveBeenCalledWith('tok', 'ola');
    expect(spy).toHaveBeenCalledWith({ queryKey: ['hub-mensagens', 'tok'] });
  });

  it('a failed send rejects and does not invalidate the feed', async () => {
    api.fetchMensagens.mockResolvedValue({ items: [], unread: 0 });
    api.sendHubMensagem.mockRejectedValue(new Error('boom'));
    const { result, spy } = setup({ enabled: true, markSeen: false });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    spy.mockClear();
    await expect(act(() => result.current.send('x', null))).rejects.toThrow('boom');
    expect(spy).not.toHaveBeenCalledWith({ queryKey: ['hub-mensagens', 'tok'] });
    await waitFor(() => expect(result.current.isSending).toBe(false));
  });
});
