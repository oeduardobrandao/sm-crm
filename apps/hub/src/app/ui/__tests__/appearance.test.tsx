import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contrastRatio, readableOnDark, readablePrimary } from '../../../theme';
import { applyAppTint, useAppDark } from '../appearance';

type Listener = (e: { matches: boolean }) => void;

function mockMatchMedia(initial: boolean) {
  let matches = initial;
  const listeners = new Set<Listener>();
  window.matchMedia = vi.fn().mockImplementation(() => ({
    get matches() {
      return matches;
    },
    addEventListener: (_: string, l: Listener) => listeners.add(l),
    removeEventListener: (_: string, l: Listener) => listeners.delete(l),
  })) as unknown as typeof window.matchMedia;
  return (next: boolean) => {
    matches = next;
    listeners.forEach((l) => l({ matches }));
  };
}

const html = () => document.documentElement;

describe('useAppDark', () => {
  beforeEach(() => {
    html().removeAttribute('data-theme');
    html().removeAttribute('data-hub-app');
  });

  it('follows matchMedia and writes no attribute', () => {
    const setDark = mockMatchMedia(false);
    const { result } = renderHook(() => useAppDark());
    expect(result.current).toBe(false);
    act(() => setDark(true));
    expect(result.current).toBe(true);
    act(() => setDark(false));
    expect(result.current).toBe(false);
    expect(html().hasAttribute('data-theme')).toBe(false);
    expect(html().hasAttribute('data-hub-app')).toBe(false);
  });
});

describe('applyAppTint', () => {
  afterEach(() => {
    html().style.removeProperty('--hub-app-tint');
    html().style.removeProperty('--hub-app-on-tint');
  });

  it('light: readablePrimary of the brand color', () => {
    applyAppTint('#0b1f3a', false);
    const want = readablePrimary('#0b1f3a');
    expect(html().style.getPropertyValue('--hub-app-tint')).toBe(want.primary);
    expect(html().style.getPropertyValue('--hub-app-on-tint')).toBe(want.fg);
  });

  it('light: a near-white brand color is clamped, so the tint is readable on white', () => {
    applyAppTint('#ffffff', false);
    const tint = html().style.getPropertyValue('--hub-app-tint');
    expect(contrastRatio(tint, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });

  it('dark: readableOnDark of the brand color', () => {
    applyAppTint('#0b1f3a', true);
    const want = readableOnDark('#0b1f3a');
    expect(html().style.getPropertyValue('--hub-app-tint')).toBe(want.primary);
    expect(html().style.getPropertyValue('--hub-app-on-tint')).toBe(want.fg);
  });

  it('null removes both properties', () => {
    applyAppTint('#0b1f3a', false);
    applyAppTint(null, false);
    expect(html().style.getPropertyValue('--hub-app-tint')).toBe('');
    expect(html().style.getPropertyValue('--hub-app-on-tint')).toBe('');
  });
});
