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
  vi.resetAllMocks();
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

  it('a throw inside the failure handler never stalls the queue', async () => {
    addPostDestination.mockRejectedValueOnce(new Error('falhou'));
    toastError.mockImplementationOnce(() => {
      throw new Error('toast quebrou');
    });
    const { result } = renderHook(() => useExpressDestinations());
    await act(() => result.current.init({ postId: 7, contaId: 'c1' }, ['instagram']));
    await act(async () => {
      await result.current.setDestinations(['instagram', 'tiktok']).catch(() => {});
    });
    await act(async () => {
      await result.current.setDestinations(['tiktok']).catch(() => {});
    });
    expect(removePostDestination).toHaveBeenCalledWith(7, 'instagram');
    expect(result.current.pending).toBe(false);
    await act(async () => {
      await result.current.flush();
    });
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
    await act(async () => {
      await Promise.resolve();
    });
    await act(() => result.current.init({ postId: 8, contaId: 'c1' }, ['tiktok']));
    await act(async () => {
      rejectOld(new Error('velho'));
      await old;
    });
    expect(result.current.destinations).toEqual(['tiktok']);
    expect(toastError).not.toHaveBeenCalled();
  });

  it('pending is true while a write is in flight', async () => {
    let release: () => void = () => {};
    addPostDestination.mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
    const { result } = renderHook(() => useExpressDestinations());
    await act(() => result.current.init({ postId: 7, contaId: 'c1' }, ['instagram']));
    let p: Promise<void> = Promise.resolve();
    act(() => {
      p = result.current.setDestinations(['instagram', 'tiktok']);
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.pending).toBe(true);
    await act(async () => {
      release();
      await p;
    });
    expect(result.current.pending).toBe(false);
  });

  it('reset makes an in-flight settle a no-op', async () => {
    let rejectOld: (e: Error) => void = () => {};
    addPostDestination.mockImplementationOnce(
      () => new Promise((_, rej) => (rejectOld = rej as (e: Error) => void)),
    );
    const { result } = renderHook(() => useExpressDestinations());
    await act(() => result.current.init({ postId: 7, contaId: 'c1' }, ['instagram']));
    let p: Promise<void> = Promise.resolve();
    act(() => {
      p = result.current.setDestinations(['instagram', 'tiktok']);
    });
    await act(async () => {
      await Promise.resolve();
    });
    act(() => result.current.reset());
    await act(async () => {
      rejectOld(new Error('x'));
      await p;
    });
    expect(result.current.destinations).toEqual([]);
    expect(toastError).not.toHaveBeenCalled();
    expect(getPostTargets).not.toHaveBeenCalled();
  });

  it('a failing remove reconciles to both rows', async () => {
    removePostDestination.mockRejectedValue(new Error('P0409'));
    getPostTargets.mockResolvedValue([
      { platform: 'instagram', id: 1, post_id: 7 },
      { platform: 'tiktok', id: 2, post_id: 7 },
    ]);
    const { result } = renderHook(() => useExpressDestinations());
    await act(() => result.current.init({ postId: 7, contaId: 'c1' }, ['instagram', 'tiktok']));
    await act(() => result.current.setDestinations(['instagram']));
    expect(toastError).toHaveBeenCalledWith('P0409');
    expect(result.current.destinations).toEqual(['instagram', 'tiktok']);
  });

  it('serializes overlapping calls: remove waits for the earlier add', async () => {
    let release: () => void = () => {};
    addPostDestination.mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
    const { result } = renderHook(() => useExpressDestinations());
    await act(() => result.current.init({ postId: 7, contaId: 'c1' }, ['instagram']));
    let p1: Promise<void> = Promise.resolve();
    let p2: Promise<void> = Promise.resolve();
    act(() => {
      p1 = result.current.setDestinations(['instagram', 'tiktok']);
      p2 = result.current.setDestinations(['instagram']);
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(removePostDestination).not.toHaveBeenCalled();
    await act(async () => {
      release();
      await Promise.all([p1, p2]);
    });
    expect(removePostDestination).toHaveBeenCalledWith(7, 'tiktok');
    expect(addPostDestination.mock.invocationCallOrder[0]).toBeLessThan(
      removePostDestination.mock.invocationCallOrder[0],
    );
    expect(result.current.destinations).toEqual(['instagram']);
  });

  it('flush resolves only after the queued writes drained', async () => {
    let release: () => void = () => {};
    addPostDestination.mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
    const { result } = renderHook(() => useExpressDestinations());
    await act(() => result.current.init({ postId: 7, contaId: 'c1' }, ['instagram']));
    act(() => {
      void result.current.setDestinations(['instagram', 'tiktok']);
      void result.current.setDestinations(['instagram']);
    });
    let flushed = false;
    let f: Promise<void> = Promise.resolve();
    act(() => {
      f = result.current.flush().then(() => {
        flushed = true;
      });
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(flushed).toBe(false);
    await act(async () => {
      release();
      await f;
    });
    expect(flushed).toBe(true);
    expect(removePostDestination).toHaveBeenCalledWith(7, 'tiktok');
  });

  it('flush with nothing queued resolves right away', async () => {
    const { result } = renderHook(() => useExpressDestinations());
    await act(() => result.current.flush());
    await act(() => result.current.init({ postId: 7, contaId: 'c1' }, ['instagram']));
    await act(() => result.current.flush());
    expect(addPostDestination).not.toHaveBeenCalled();
  });

  it('setDestinations([]) writes nothing', async () => {
    const { result } = renderHook(() => useExpressDestinations());
    await act(() => result.current.init({ postId: 7, contaId: 'c1' }, ['instagram']));
    await act(() => result.current.setDestinations([]));
    expect(removePostDestination).not.toHaveBeenCalled();
    expect(result.current.destinations).toEqual(['instagram']);
  });
});
