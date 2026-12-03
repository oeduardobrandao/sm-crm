import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installAppAppearance, isAppDark } from '../appAppearance';

type Listener = (e: { matches: boolean }) => void;

function stubMatchMedia(initialDark: boolean) {
  const listeners = new Set<Listener>();
  const mql = {
    matches: initialDark,
    media: '(prefers-color-scheme: dark)',
    addEventListener: (_: string, l: Listener) => listeners.add(l),
    removeEventListener: (_: string, l: Listener) => listeners.delete(l),
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => mql),
  );
  return {
    set(dark: boolean) {
      mql.matches = dark;
      for (const l of [...listeners]) l({ matches: dark });
    },
    listeners,
  };
}

describe('installAppAppearance', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.documentElement.removeAttribute('data-hub-app');
    document.documentElement.removeAttribute('data-theme');
  });

  it('marks <html> as the app, follows the system theme, and uninstalls cleanly', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const mm = stubMatchMedia(true);
    const html = document.documentElement;

    const uninstall = installAppAppearance();
    expect(html.hasAttribute('data-hub-app')).toBe(true);
    expect(html.getAttribute('data-theme')).toBe('dark');
    expect(isAppDark()).toBe(true);

    mm.set(false);
    expect(html.hasAttribute('data-theme')).toBe(false);
    expect(html.hasAttribute('data-hub-app')).toBe(true);
    expect(isAppDark()).toBe(false);

    mm.set(true);
    expect(html.getAttribute('data-theme')).toBe('dark');

    uninstall();
    expect(html.hasAttribute('data-hub-app')).toBe(false);
    expect(html.hasAttribute('data-theme')).toBe(false);
    expect(mm.listeners.size).toBe(0);

    expect(getItem).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
  });

  it('works without matchMedia (light)', () => {
    vi.stubGlobal('matchMedia', undefined);
    const uninstall = installAppAppearance();
    expect(document.documentElement.hasAttribute('data-hub-app')).toBe(true);
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(isAppDark()).toBe(false);
    uninstall();
    expect(document.documentElement.hasAttribute('data-hub-app')).toBe(false);
  });
});

describe('installAppAppearance viewport', () => {
  const ORIGINAL = 'width=device-width, initial-scale=1.0';
  let meta: HTMLMetaElement;
  const uninstalls: (() => void)[] = [];

  const install = () => {
    const u = installAppAppearance();
    uninstalls.push(u);
    return u;
  };

  beforeEach(() => {
    vi.stubGlobal('matchMedia', undefined);
    meta = document.createElement('meta');
    meta.name = 'viewport';
    meta.content = ORIGINAL;
    document.head.appendChild(meta);
  });

  afterEach(() => {
    while (uninstalls.length) uninstalls.pop()?.();
    meta.remove();
    vi.unstubAllGlobals();
    document.documentElement.removeAttribute('data-hub-app');
    document.documentElement.removeAttribute('data-theme');
  });

  it('appends viewport-fit=cover and keeps the other parts', () => {
    install();
    expect(meta.content).toBe(`${ORIGINAL}, viewport-fit=cover`);
  });

  it('adds it once across repeated installs', () => {
    install();
    install();
    expect(meta.content.match(/viewport-fit=cover/g)).toHaveLength(1);
    expect(meta.content).toBe(`${ORIGINAL}, viewport-fit=cover`);
  });

  it('leaves a meta that already has viewport-fit=cover alone', () => {
    meta.content = 'width=device-width, viewport-fit=cover';
    install();
    expect(meta.content).toBe('width=device-width, viewport-fit=cover');
  });

  it('the cleanup restores the original content, even after repeated installs', () => {
    const first = install();
    const second = install();
    second();
    first();
    uninstalls.length = 0;
    expect(meta.content).toBe(ORIGINAL);
  });

  it('does nothing without a viewport meta', () => {
    meta.remove();
    expect(() => install()()).not.toThrow();
    uninstalls.length = 0;
    expect(document.head.querySelector('meta[name="viewport"]')).toBeNull();
  });
});
