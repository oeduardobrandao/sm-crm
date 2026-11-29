import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HubContext } from '../../HubContext';

const svc = vi.hoisted(() => ({
  fetchPostReferences: vi.fn(),
  uploadPostReference: vi.fn(),
  addPostReferenceLink: vi.fn(),
  updatePostReferenceNote: vi.fn(),
  removePostReference: vi.fn(),
}));
vi.mock('../../services/postReferences', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/postReferences')>()),
  ...svc,
}));

import { usePostReferences } from '../usePostReferences';

function wrapperFor(readOnly: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>
      <HubContext.Provider value={{ readOnly } as never}>{children}</HubContext.Provider>
    </QueryClientProvider>
  );
}

const DATA = {
  can_add: true,
  items: [{ id: 1, kind: 'file', name: 'a.jpg', can_remove: true }],
};

describe('usePostReferences in read-only mode', () => {
  beforeEach(() => {
    Object.values(svc).forEach((f) => f.mockReset());
    svc.fetchPostReferences.mockResolvedValue(DATA);
  });

  it('lists the references but every write is inert', async () => {
    const { result } = renderHook(() => usePostReferences('t', 9), { wrapper: wrapperFor(true) });
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    expect(result.current.canAdd).toBe(false);

    const file = new File([new Uint8Array(1)], 'a.jpg', { type: 'image/jpeg' });
    let uploaded: unknown[] = [];
    await act(async () => {
      uploaded = await result.current.startUploads([file]);
    });
    expect(uploaded).toEqual([]);
    expect(result.current.uploads).toEqual([]);

    await expect(result.current.addLink({ url: 'https://x.com' } as never)).rejects.toThrow();
    await expect(result.current.updateNote(1, 'n')).rejects.toThrow();
    await expect(result.current.remove(1)).rejects.toThrow();

    expect(svc.uploadPostReference).not.toHaveBeenCalled();
    expect(svc.addPostReferenceLink).not.toHaveBeenCalled();
    expect(svc.updatePostReferenceNote).not.toHaveBeenCalled();
    expect(svc.removePostReference).not.toHaveBeenCalled();
  });

  it('keeps the server-driven can_add for the client', async () => {
    const { result } = renderHook(() => usePostReferences('t', 9), { wrapper: wrapperFor(false) });
    await waitFor(() => expect(result.current.canAdd).toBe(true));
  });
});
