import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HUB_APP_SESSION_KEY,
  appSessionSettled,
  clearAppSession,
  getAppSession,
  loadAppSession,
  resetAppSessionForTests,
  setAppSession,
  subscribeAppSession,
} from '../appSession';
import { KEYCHAIN_SESSION } from '../hubNative';

type CapWindow = { Capacitor?: unknown };

const TOMB = `mesaas.hub.keychainTombstone:${KEYCHAIN_SESSION}`;

function fakeKeychain(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const calls: string[] = [];
  return {
    data,
    calls,
    keychainGet: vi.fn(async ({ key }: { key: string }) => {
      calls.push(`get:${key}`);
      return { value: data.get(key) ?? null };
    }),
    keychainSet: vi.fn(async ({ key, value }: { key: string; value: string }) => {
      calls.push(`set:${value}`);
      data.set(key, value);
    }),
    keychainRemove: vi.fn(async ({ key }: { key: string }) => {
      calls.push('remove');
      data.delete(key);
    }),
  };
}

function installShell(kc: ReturnType<typeof fakeKeychain>) {
  (window as unknown as CapWindow).Capacitor = {
    isNativePlatform: () => true,
    Plugins: { MesaasHubNative: kc },
    PluginHeaders: [{ name: 'MesaasHubNative', methods: [] }],
  };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('app session in the Hub shell (Keychain)', () => {
  let kc: ReturnType<typeof fakeKeychain>;

  beforeEach(() => {
    kc = fakeKeychain();
    installShell(kc);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (window as unknown as CapWindow).Capacitor;
    window.localStorage.clear();
    resetAppSessionForTests();
  });

  it('loads from the Keychain, not localStorage', async () => {
    kc.data.set(KEYCHAIN_SESSION, 'from-keychain');
    window.localStorage.setItem(HUB_APP_SESSION_KEY, 'from-local');
    await loadAppSession();
    expect(getAppSession()).toBe('from-keychain');
    expect(kc.keychainGet).toHaveBeenCalledWith({ key: KEYCHAIN_SESSION });
  });

  it('moves a session stored by the browser build into the Keychain once', async () => {
    window.localStorage.setItem(HUB_APP_SESSION_KEY, 'old-web');
    await loadAppSession();
    expect(getAppSession()).toBe('old-web');
    expect(kc.data.get(KEYCHAIN_SESSION)).toBe('old-web');
    expect(window.localStorage.getItem(HUB_APP_SESSION_KEY)).toBeNull();
  });

  it('a hanging keychainGet resolves to no session after 3 s, deleting nothing', async () => {
    vi.useFakeTimers();
    kc.data.set(KEYCHAIN_SESSION, 'kept');
    kc.keychainGet.mockImplementation(() => new Promise(() => {}));
    let done = false;
    const p = loadAppSession().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(2999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(done).toBe(true);
    expect(getAppSession()).toBeNull();
    expect(kc.keychainRemove).not.toHaveBeenCalled();
    expect(kc.data.get(KEYCHAIN_SESSION)).toBe('kept');
    expect(window.localStorage.getItem(TOMB)).toBeNull();
  });

  it('a late Keychain read after the timeout never fills memory', async () => {
    vi.useFakeTimers();
    let release!: (v: { value: string | null }) => void;
    kc.keychainGet.mockImplementation(
      () =>
        new Promise((r) => {
          release = r;
        }),
    );
    const p = loadAppSession();
    await vi.advanceTimersByTimeAsync(3000);
    await p;
    release({ value: 'late' });
    await vi.advanceTimersByTimeAsync(0);
    expect(getAppSession()).toBeNull();
  });

  it('a set made while the load is pending wins over the read', async () => {
    let release!: (v: { value: string | null }) => void;
    kc.keychainGet.mockImplementationOnce(
      () =>
        new Promise((r) => {
          release = r;
        }),
    );
    const p = loadAppSession();
    setAppSession('B');
    release({ value: 'A' });
    await p;
    expect(getAppSession()).toBe('B');
  });

  it('a read that ends after a set never migrates the browser value over it', async () => {
    window.localStorage.setItem(HUB_APP_SESSION_KEY, 'old-web');
    let release!: (v: { value: string | null }) => void;
    kc.keychainGet.mockImplementationOnce(
      () =>
        new Promise((r) => {
          release = r;
        }),
    );
    const p = loadAppSession();
    setAppSession('B');
    await appSessionSettled();
    release({ value: null });
    await p;
    await appSessionSettled();
    expect(kc.calls.filter((c) => c.startsWith('set:'))).toEqual(['set:B']);
    expect(kc.data.get(KEYCHAIN_SESSION)).toBe('B');
    expect(getAppSession()).toBe('B');
  });

  it('a read that ends after the timeout never migrates the browser value', async () => {
    vi.useFakeTimers();
    window.localStorage.setItem(HUB_APP_SESSION_KEY, 'old-web');
    let release!: (v: { value: string | null }) => void;
    kc.keychainGet.mockImplementationOnce(
      () =>
        new Promise((r) => {
          release = r;
        }),
    );
    const p = loadAppSession();
    await vi.advanceTimersByTimeAsync(3000);
    await p;
    release({ value: null });
    await vi.advanceTimersByTimeAsync(0);
    expect(kc.keychainSet).not.toHaveBeenCalled();
    // Left for the next launch's read to move.
    expect(window.localStorage.getItem(HUB_APP_SESSION_KEY)).toBe('old-web');
  });

  it('loadAppSession resolves when the Keychain rejects', async () => {
    kc.keychainGet.mockRejectedValue(new Error('locked'));
    await expect(loadAppSession()).resolves.toBeUndefined();
    expect(getAppSession()).toBeNull();
  });

  it('set, clear, set lands in call order: B in memory and in the Keychain', async () => {
    const gate = deferred();
    kc.keychainSet.mockImplementationOnce(async ({ key, value }) => {
      kc.calls.push(`set:${value}`);
      await gate.promise;
      kc.data.set(key, value);
    });

    setAppSession('A');
    clearAppSession();
    setAppSession('B');
    expect(getAppSession()).toBe('B');

    await Promise.resolve();
    await Promise.resolve();
    // The remove waits for the first write to finish.
    expect(kc.keychainRemove).not.toHaveBeenCalled();
    gate.resolve();
    await appSessionSettled();

    expect(kc.calls).toEqual(['set:A', 'remove', 'set:B']);
    expect(kc.data.get(KEYCHAIN_SESSION)).toBe('B');
    expect(getAppSession()).toBe('B');
  });

  it('set then clear right away ends empty', async () => {
    setAppSession('A');
    clearAppSession();
    await appSessionSettled();
    expect(kc.data.has(KEYCHAIN_SESSION)).toBe(false);
    expect(getAppSession()).toBeNull();
  });

  it('writes nothing to localStorage while the Keychain works', async () => {
    setAppSession('A');
    await appSessionSettled();
    expect(window.localStorage.getItem(HUB_APP_SESSION_KEY)).toBeNull();
    expect(kc.data.get(KEYCHAIN_SESSION)).toBe('A');
  });

  it('a failed remove leaves a tombstone and the next load returns null', async () => {
    kc.data.set(KEYCHAIN_SESSION, 'A');
    await loadAppSession();
    expect(getAppSession()).toBe('A');
    kc.keychainRemove.mockRejectedValue(new Error('locked'));

    clearAppSession();
    await appSessionSettled();
    expect(window.localStorage.getItem(TOMB)).toBe('1');
    expect(kc.data.get(KEYCHAIN_SESSION)).toBe('A');

    // Next launch.
    resetAppSessionForTests();
    await loadAppSession();
    expect(getAppSession()).toBeNull();
  });

  it('clear with nothing in memory deletes nothing (a timed-out load keeps the stored session)', async () => {
    kc.data.set(KEYCHAIN_SESSION, 'kept');
    clearAppSession();
    await appSessionSettled();
    expect(kc.keychainRemove).not.toHaveBeenCalled();
    expect(kc.data.get(KEYCHAIN_SESSION)).toBe('kept');
  });

  it('appSessionSettled resolves even when the Keychain write rejects', async () => {
    kc.keychainSet.mockRejectedValue(new Error('locked'));
    kc.keychainRemove.mockRejectedValue(new Error('locked'));
    setAppSession('A');
    await expect(appSessionSettled()).resolves.toBeUndefined();
    expect(getAppSession()).toBe('A');
  });
});

describe('subscribeAppSession', () => {
  afterEach(() => {
    delete (window as unknown as CapWindow).Capacitor;
    window.localStorage.clear();
    resetAppSessionForTests();
  });

  it('hears set and clear in the shell', async () => {
    installShell(fakeKeychain());
    const cb = vi.fn();
    const off = subscribeAppSession(cb);
    setAppSession('A');
    clearAppSession();
    expect(cb.mock.calls).toEqual([['A'], [null]]);
    off();
    setAppSession('B');
    expect(cb).toHaveBeenCalledTimes(2);
    await appSessionSettled();
  });

  it('hears set and clear in the browser, synchronously', () => {
    const cb = vi.fn();
    subscribeAppSession(cb);
    setAppSession('A');
    expect(cb).toHaveBeenLastCalledWith('A');
    clearAppSession();
    expect(cb).toHaveBeenLastCalledWith(null);
  });

  it('does not notify a clear when nothing was held, nor a set of the same token', () => {
    const cb = vi.fn();
    subscribeAppSession(cb);
    clearAppSession();
    setAppSession('A');
    setAppSession('A');
    expect(cb.mock.calls).toEqual([['A']]);
  });

  it('a throwing subscriber never breaks set, nor the others', () => {
    const good = vi.fn();
    subscribeAppSession(() => {
      throw new Error('boom');
    });
    subscribeAppSession(good);
    expect(() => setAppSession('A')).not.toThrow();
    expect(getAppSession()).toBe('A');
    expect(good).toHaveBeenCalledWith('A');
  });

  it('is not notified on load', async () => {
    window.localStorage.setItem(HUB_APP_SESSION_KEY, 'stored');
    const cb = vi.fn();
    subscribeAppSession(cb);
    await loadAppSession();
    expect(cb).not.toHaveBeenCalled();
  });

  it('reset drops subscribers', () => {
    const cb = vi.fn();
    subscribeAppSession(cb);
    resetAppSessionForTests();
    setAppSession('A');
    expect(cb).not.toHaveBeenCalled();
  });
});
