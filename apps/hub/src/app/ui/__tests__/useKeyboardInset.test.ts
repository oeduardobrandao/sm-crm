import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useKeyboardInset } from '../useKeyboardInset';

type Listener = () => void;

function stubViewport(height: number, offsetTop = 0) {
  const listeners: Record<string, Set<Listener>> = { resize: new Set(), scroll: new Set() };
  const vv = {
    height,
    offsetTop,
    addEventListener: vi.fn((type: string, fn: Listener) => listeners[type]?.add(fn)),
    removeEventListener: vi.fn((type: string, fn: Listener) => listeners[type]?.delete(fn)),
  };
  vi.stubGlobal('visualViewport', vv);
  const fire = (type: 'resize' | 'scroll') => listeners[type].forEach((fn) => fn());
  return { vv, listeners, fire };
}

function setLayoutHeight(px: number) {
  Object.defineProperty(document.documentElement, 'clientHeight', {
    configurable: true,
    get: () => px,
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  // Drop the own property so the prototype getter is back.
  delete (document.documentElement as unknown as { clientHeight?: number }).clientHeight;
});

describe('useKeyboardInset', () => {
  it('is 0 without visualViewport', () => {
    vi.stubGlobal('visualViewport', undefined);
    setLayoutHeight(800);
    const { result } = renderHook(() => useKeyboardInset());
    expect(result.current).toBe(0);
  });

  it('is 0 when the visual viewport fills the layout viewport', () => {
    setLayoutHeight(800);
    stubViewport(800);
    const { result } = renderHook(() => useKeyboardInset());
    expect(result.current).toBe(0);
  });

  it('is the part of the layout viewport below the visual one, and follows resize and scroll', () => {
    setLayoutHeight(800);
    const { vv, fire } = stubViewport(800);
    const { result } = renderHook(() => useKeyboardInset());
    expect(result.current).toBe(0);

    act(() => {
      vv.height = 460;
      fire('resize');
    });
    expect(result.current).toBe(340);

    act(() => {
      vv.offsetTop = 40;
      fire('scroll');
    });
    expect(result.current).toBe(300);
  });

  it('never goes negative', () => {
    setLayoutHeight(600);
    stubViewport(700, 10);
    const { result } = renderHook(() => useKeyboardInset());
    expect(result.current).toBe(0);
  });

  it('removes its listeners on unmount', () => {
    setLayoutHeight(800);
    const { vv, listeners } = stubViewport(800);
    const { unmount } = renderHook(() => useKeyboardInset());
    expect(listeners.resize.size).toBe(1);
    expect(listeners.scroll.size).toBe(1);
    unmount();
    expect(vv.removeEventListener).toHaveBeenCalledWith('resize', expect.any(Function));
    expect(vv.removeEventListener).toHaveBeenCalledWith('scroll', expect.any(Function));
    expect(listeners.resize.size).toBe(0);
    expect(listeners.scroll.size).toBe(0);
  });
});
