import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PostReferenceError } from '../../services/postReferences';
import { makePostReferencesStub, makeReferenceItem } from './postReferencesStub';
import type { PostReferencesState } from '../usePostReferences';

vi.mock('../../services/materialRequests', async (orig) => ({
  ...(await orig<typeof import('../../services/materialRequests')>()),
  closeMaterialRequest: vi.fn(),
}));
let refsStub: PostReferencesState;
vi.mock('../usePostReferences', async (orig) => ({
  ...(await orig<typeof import('../usePostReferences')>()),
  usePostReferences: () => refsStub,
}));

import { closeMaterialRequest, type HubMaterialRequest } from '../../services/materialRequests';
import { MAX_REFERENCES_PER_POST } from '../../services/postReferences';
import { HUB_MATERIAL_KEY } from '../../queries';
import { useMaterialRequestState } from '../useMaterialRequestState';

const entry = {
  post_id: 7,
  request: {
    items: [
      { id: 11, done: true },
      { id: 12, done: false },
    ],
  },
  files_by_item: { 11: [makeReferenceItem(1, { material_item_id: 11 })] },
} as unknown as HubMaterialRequest;

function setup(over: { closed?: boolean } = {}) {
  const qc = new QueryClient();
  const invalidate = vi.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const hook = renderHook(
    () => useMaterialRequestState({ token: 'tok', entry, closed: over.closed ?? false }),
    { wrapper },
  );
  return { ...hook, invalidate };
}

describe('useMaterialRequestState', () => {
  beforeEach(() => {
    vi.mocked(closeMaterialRequest).mockReset();
    refsStub = makePostReferencesStub({ data: undefined as never });
  });

  it('trusts the server until the per-post list loads, then follows the list', () => {
    refsStub = makePostReferencesStub({ data: undefined as never, items: [] });
    const before = setup().result.current;
    expect(before.total).toBe(2);
    expect(before.done).toBe(1);
    expect(before.isDone(11, true)).toBe(true);
    expect(before.filesFor(11)).toHaveLength(1);

    refsStub = makePostReferencesStub({ items: [makeReferenceItem(2, { material_item_id: 12 })] });
    const after = setup().result.current;
    expect(after.filesFor(11)).toEqual([]);
    expect(after.isDone(11, true)).toBe(false);
    expect(after.isDone(12, false)).toBe(true);
    expect(after.done).toBe(1);
  });

  it('uploadsFor filters by item and maps post_not_pending to request_closed', () => {
    refsStub = makePostReferencesStub({
      uploads: [
        { localId: 'a', materialItemId: 11, error: 'post_not_pending', status: 'error' },
        { localId: 'b', materialItemId: 12, status: 'uploading' },
      ] as never,
    });
    const { result } = setup();
    expect(result.current.uploadsFor(11).map((u) => u.error)).toEqual(['request_closed']);
    expect(result.current.uploadsFor(12)).toHaveLength(1);
  });

  it('atCap counts in-flight uploads', () => {
    const items = Array.from({ length: MAX_REFERENCES_PER_POST - 1 }, (_, i) =>
      makeReferenceItem(i + 1),
    );
    refsStub = makePostReferencesStub({ items });
    expect(setup().result.current.atCap).toBe(false);
    refsStub = makePostReferencesStub({
      items,
      uploads: [{ localId: 'u', status: 'uploading' }] as never,
    });
    expect(setup().result.current.atCap).toBe(true);
  });

  it('close resolves true after closing and invalidating both lists', async () => {
    vi.mocked(closeMaterialRequest).mockResolvedValue(undefined as never);
    const { result, invalidate } = setup();
    let ok = false;
    await act(async () => {
      ok = await result.current.close();
    });
    expect(ok).toBe(true);
    expect(closeMaterialRequest).toHaveBeenCalledWith('tok', 7);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [HUB_MATERIAL_KEY, 'tok'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['hub-post-references', 7] });
    expect(result.current.closeErrorCode).toBeNull();
  });

  it('close with request_closed re-invalidates the requests and resolves false', async () => {
    vi.mocked(closeMaterialRequest).mockRejectedValue(new PostReferenceError('request_closed'));
    const { result, invalidate } = setup();
    let ok = true;
    await act(async () => {
      ok = await result.current.close();
    });
    expect(ok).toBe(false);
    expect(result.current.closeErrorCode).toBe('request_closed');
    expect(result.current.closing).toBe(false);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [HUB_MATERIAL_KEY, 'tok'] });
  });

  it('removeFile removes and always reinvalidates the requests', async () => {
    const remove = vi.fn().mockRejectedValue(new Error('x'));
    refsStub = makePostReferencesStub({ remove });
    const { result, invalidate } = setup();
    await act(async () => {
      await expect(result.current.removeFile(1)).rejects.toThrow();
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [HUB_MATERIAL_KEY, 'tok'] });
  });
});
