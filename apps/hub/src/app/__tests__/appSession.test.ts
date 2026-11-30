import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HUB_APP_SESSION_KEY,
  clearAppSession,
  getAppSession,
  loadAppSession,
  resetAppSessionForTests,
  setAppSession,
} from '../appSession';

describe('app session store', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    resetAppSessionForTests();
  });

  it('is null before load, even with a stored token', async () => {
    window.localStorage.setItem(HUB_APP_SESSION_KEY, 'stored');
    expect(getAppSession()).toBeNull();
    await loadAppSession();
    expect(getAppSession()).toBe('stored');
  });

  it('set then get returns the token and writes the key; clear removes it', () => {
    setAppSession('tok-1');
    expect(getAppSession()).toBe('tok-1');
    expect(window.localStorage.getItem(HUB_APP_SESSION_KEY)).toBe('tok-1');
    clearAppSession();
    expect(getAppSession()).toBeNull();
    expect(window.localStorage.getItem(HUB_APP_SESSION_KEY)).toBeNull();
  });

  it('clear leaves a newer session another tab stored, and still empties memory', () => {
    setAppSession('T1');
    window.localStorage.setItem(HUB_APP_SESSION_KEY, 'T2');
    clearAppSession();
    expect(getAppSession()).toBeNull();
    expect(window.localStorage.getItem(HUB_APP_SESSION_KEY)).toBe('T2');
  });

  it('keeps the token in memory when storage refuses the write', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => setAppSession('tok-2')).not.toThrow();
    expect(getAppSession()).toBe('tok-2');
  });

  it('loadAppSession resolves when storage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    await expect(loadAppSession()).resolves.toBeUndefined();
    expect(getAppSession()).toBeNull();
  });

  it('clear never throws when storage throws', () => {
    setAppSession('tok-3');
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => clearAppSession()).not.toThrow();
    expect(getAppSession()).toBeNull();
  });
});
