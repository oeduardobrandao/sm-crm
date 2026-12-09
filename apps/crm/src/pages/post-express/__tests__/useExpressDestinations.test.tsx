import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const addPostDestination = vi.fn();
const removePostDestination = vi.fn();
const getPostTargets = vi.fn();
const toastError = vi.fn();

vi.mock('../../../store', () => ({
  addPostDestination: (...a: unknown[]) => addPostDestination(...a),
  removePostDestination: (...a: unknown[]) => removePostDestination(...a),
  getPostTargets: (...a: unknown[]) => getPostTargets(...a),
}));
vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => toastError(...a) } }));

import { useExpressDestinations } from '../useExpressDestinations';

beforeEach(() => {
  vi.clearAllMocks();
  addPostDestination.mockResolvedValue(undefined);
  removePostDestination.mockResolvedValue(undefined);
  getPostTargets.mockResolvedValue([]);
});

describe('useExpressDestinations', () => {
  it('init to TikTok adds tiktok before removing instagram', async () => {
    const { result } = renderHook(() => useExpressDestinations());
    await act(() => result.current.init({ postId: 7, contaId: 'c1' }, ['tiktok']));
    expect(addPostDestination).toHaveBeenCalledWith({
      postId: 7,
      contaId: 'c1',
      platform: 'tiktok',
      seedCaption: null,
    });
    expect(removePostDestination).toHaveBeenCalledWith(7, 'instagram');
    expect(addPostDestination.mock.invocationCallOrder[0]).toBeLessThan(
      removePostDestination.mock.invocationCallOrder[0],
    );
    expect(result.current.destinations).toEqual(['tiktok']);
    expect(result.current.pending).toBe(false);
  });

  it('init to Instagram writes nothing', async () => {
    const { result } = renderHook(() => useExpressDestinations());
    await act(() => result.current.init({ postId: 7, contaId: 'c1' }, ['instagram']));
    expect(addPostDestination).not.toHaveBeenCalled();
    expect(removePostDestination).not.toHaveBeenCalled();
    expect(result.current.destinations).toEqual(['instagram']);
  });

  it('turning TikTok on adds the row', async () => {
    const { result } = renderHook(() => useExpressDestinations());
    await act(() => result.current.init({ postId: 7, contaId: 'c1' }, ['instagram']));
    await act(() => result.current.setDestinations(['instagram', 'tiktok']));
    expect(addPostDestination).toHaveBeenCalledWith({
      postId: 7,
      contaId: 'c1',
      platform: 'tiktok',
      seedCaption: null,
    });
    expect(removePostDestination).not.toHaveBeenCalled();
    expect(result.current.destinations).toEqual(['instagram', 'tiktok']);
  });

  it('a failed write reconciles from getPostTargets', async () => {
    addPostDestination.mockRejectedValue(new Error('falhou'));
    getPostTargets.mockResolvedValue([{ platform: 'instagram', id: 1, post_id: 7 }]);
    const { result } = renderHook(() => useExpressDestinations());
    await act(() => result.current.init({ postId: 7, contaId: 'c1' }, ['instagram']));
    await act(() => result.current.setDestinations(['instagram', 'tiktok']));
    expect(toastError).toHaveBeenCalledWith('falhou');
    expect(result.current.destinations).toEqual(['instagram']);
  });

  it('ignores a settle for a stale postId', async () => {
    let rejectOld: (e: Error) => void = () => {};
    addPostDestination.mockImplementationOnce(
      () => new Promise((_, rej) => (rejectOld = rej as (e: Error) => void)),
    );
    getPostTargets.mockResolvedValue([{ platform: 'instagram', id: 1, post_id: 7 }]);
    const { result } = renderHook(() => useExpressDestinations());
    await act(() => result.current.init({ postId: 7, contaId: 'c1' }, ['instagram']));
    let old: Promise<void> = Promise.resolve();
    act(() => {
      old = result.current.setDestinations(['instagram', 'tiktok']);
    });
    await act(() => result.current.init({ postId: 8, contaId: 'c1' }, ['tiktok']));
    await act(async () => {
      rejectOld(new Error('velho'));
      await old;
    });
    expect(result.current.destinations).toEqual(['tiktok']);
    expect(toastError).not.toHaveBeenCalled();
  });
});
