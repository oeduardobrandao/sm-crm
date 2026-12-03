import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PostReferenceError } from '../../services/postReferences';
import { makePostReferencesStub, makeReferenceItem } from './postReferencesStub';
import { useReferenceAdd } from '../useReferenceAdd';

describe('useReferenceAdd', () => {
  it('addFiles forwards the item id, the source and onAdded', () => {
    const refs = makePostReferencesStub();
    const onAdded = vi.fn();
    const { result } = renderHook(() =>
      useReferenceAdd({ refs, source: 'tab', materialItemId: 11, onAdded }),
    );
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    act(() => result.current.addFiles([file]));
    expect(refs.startUploads).toHaveBeenCalledWith([file], {
      onUploaded: onAdded,
      source: 'tab',
      materialItemId: 11,
    });
  });

  it('addFiles skips an empty list and omits materialItemId when absent', () => {
    const refs = makePostReferencesStub();
    const { result } = renderHook(() => useReferenceAdd({ refs, source: 'composer' }));
    act(() => result.current.addFiles(null));
    act(() => result.current.addFiles([]));
    expect(refs.startUploads).not.toHaveBeenCalled();
    const file = new File(['x'], 'a.jpg');
    act(() => result.current.addFiles([file]));
    expect(refs.startUploads).toHaveBeenCalledWith([file], {
      onUploaded: undefined,
      source: 'composer',
    });
  });

  it('addLink adds the item id, then reports onAdded', async () => {
    const item = makeReferenceItem(3);
    const refs = makePostReferencesStub({ addLink: vi.fn(async () => item) });
    const onAdded = vi.fn();
    const { result } = renderHook(() =>
      useReferenceAdd({ refs, source: 'tab', materialItemId: 5, onAdded }),
    );
    await act(async () => {
      expect(await result.current.addLink({ url: 'https://x.com' })).toBe(item);
    });
    expect(refs.addLink).toHaveBeenCalledWith({ url: 'https://x.com', materialItemId: 5 });
    expect(onAdded).toHaveBeenCalledWith(item);
  });

  it('maps post_not_pending to request_closed only for an item', async () => {
    const fail = vi.fn(async () => {
      throw new PostReferenceError('post_not_pending');
    });
    const forItem = renderHook(() =>
      useReferenceAdd({
        refs: makePostReferencesStub({ addLink: fail }),
        source: 'tab',
        materialItemId: 5,
      }),
    );
    await expect(forItem.result.current.addLink({ url: 'https://x.com' })).rejects.toMatchObject({
      code: 'request_closed',
    });
    const forPost = renderHook(() =>
      useReferenceAdd({ refs: makePostReferencesStub({ addLink: fail }), source: 'tab' }),
    );
    await expect(forPost.result.current.addLink({ url: 'https://x.com' })).rejects.toMatchObject({
      code: 'post_not_pending',
    });
  });
});
