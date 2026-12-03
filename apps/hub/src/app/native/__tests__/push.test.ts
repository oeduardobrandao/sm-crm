import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The shell bridge (window.Capacitor with MesaasHubNative) is stubbed for real, so mode.ts,
// hubNative.ts and keychainStore.ts run unmocked; only the push plugin and api are fakes.
const { plugin, thenSpy, listeners, api, events } = vi.hoisted(() => {
  const events: string[] = [];
  const listeners = new Map<string, (arg: unknown) => void>();
  const methods = {
    checkPermissions: vi.fn(),
    requestPermissions: vi.fn(),
    register: vi.fn(async () => {
      events.push('register');
    }),
    unregister: vi.fn(async () => {
      events.push('unregister');
    }),
    addListener: vi.fn(async (name: string, fn: (arg: unknown) => void) => {
      listeners.set(name, fn);
      return {
        remove: vi.fn(async () => {
          listeners.delete(name);
        }),
      };
    }),
  };
  // Shaped like Capacitor's registerPlugin() proxy: ANY other property, `then` included, is a
  // native call whose promise never settles. Awaiting this object would hang.
  const thenSpy = vi.fn(() => new Promise(() => {}));
  const plugin = new Proxy(methods, {
    get(target, prop) {
      if (prop === 'then') return thenSpy;
      if (prop in target) return target[prop as keyof typeof target];
      if (prop === '$$typeof') return undefined;
      return () => new Promise(() => {});
    },
  }) as typeof methods;
  const api = {
    registerPushDevice: vi.fn(async (_s: string, d: { token: string }) => {
      events.push(`api:register:${d.token}`);
    }),
    unregisterPushDevice: vi.fn(async (_s: string, token: string) => {
      events.push(`api:unregister:${token}`);
    }),
  };
  return { plugin, thenSpy, listeners, api, events };
});

vi.mock('@capacitor/push-notifications', () => ({ PushNotifications: plugin }));
vi.mock('../../../api', () => api);

import type * as PushModule from '../push';
import { KEYCHAIN_PUSH_TOKEN } from '../../hubNative';

type Keychain = Map<string, string>;

function makeNative(keychain: Keychain) {
  return {
    keychainGet: vi.fn(async ({ key }: { key: string }) => ({ value: keychain.get(key) ?? null })),
    keychainSet: vi.fn(async ({ key, value }: { key: string; value: string }) => {
      keychain.set(key, value);
    }),
    keychainRemove: vi.fn(async ({ key }: { key: string }) => {
      keychain.delete(key);
    }),
    deviceInfo: vi.fn(async () => ({
      pushEnvironment: 'sandbox' as const,
      appVersion: '1.2.0',
    })),
    openSettings: vi.fn(async () => {}),
    openUrl: vi.fn(async () => {}),
  };
}

function setBridge(native: ReturnType<typeof makeNative> | null) {
  (window as unknown as { Capacitor?: unknown }).Capacitor = {
    isNativePlatform: () => true,
    getPlatform: () => 'ios',
    isPluginAvailable: (name: string) => name === 'PushNotifications',
    Plugins: native ? { MesaasHubNative: native } : {},
  };
}

let push: typeof PushModule;
let keychain: Keychain;
let native: ReturnType<typeof makeNative>;
let session: string | null;
let client: boolean;

const deps = () => ({
  getSession: () => session,
  canReceive: vi.fn(async () => client),
});

let warnSpy: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  // Failure paths warn on purpose; silenced so the run stays clean, asserted where it matters.
  warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  events.length = 0;
  listeners.clear();
  keychain = new Map();
  native = makeNative(keychain);
  setBridge(native);
  session = 'sess';
  client = true;
  plugin.checkPermissions.mockResolvedValue({ receive: 'prompt' });
  plugin.requestPermissions.mockResolvedValue({ receive: 'granted' });
  push = await import('../push');
});

afterEach(() => {
  warnSpy.mockRestore();
  (window as unknown as { Capacitor?: unknown }).Capacitor = undefined;
  localStorage.clear();
});

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('loadPushPlugin', () => {
  it('resolves to { plugin } and never touches plugin.then (proxy trap)', async () => {
    const loaded = await push.loadPushPlugin();
    expect(loaded).not.toBeNull();
    expect(loaded!.plugin).toBe(plugin);
    expect(thenSpy).not.toHaveBeenCalled();
    expect(push.isHubPushAvailable()).toBe(true);
  });

  it('is null outside the Hub shell', async () => {
    setBridge(null);
    expect(push.isHubPushAvailable()).toBe(false);
    expect(await push.loadPushPlugin()).toBeNull();
  });
});

describe('syncPush', () => {
  it('without a session sends nothing and never calls register()', async () => {
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'T');
    plugin.checkPermissions.mockResolvedValue({ receive: 'granted' });
    session = null;
    const d = deps();
    await push.syncPush(d);
    expect(api.registerPushDevice).not.toHaveBeenCalled();
    expect(plugin.register).not.toHaveBeenCalled();
    expect(d.canReceive).not.toHaveBeenCalled();
  });

  it('a staff-only account (no client entry) never registers', async () => {
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'T');
    plugin.checkPermissions.mockResolvedValue({ receive: 'granted' });
    client = false;
    await push.syncPush(deps());
    expect(api.registerPushDevice).not.toHaveBeenCalled();
    expect(plugin.register).not.toHaveBeenCalled();
  });

  it('registers the Keychain token with deviceInfo, and skips register() without permission', async () => {
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'T');
    await push.syncPush(deps());
    expect(api.registerPushDevice).toHaveBeenCalledTimes(1);
    expect(api.registerPushDevice).toHaveBeenCalledWith('sess', {
      token: 'T',
      platform: 'ios',
      environment: 'sandbox',
      appVersion: '1.2.0',
    });
    expect(plugin.register).not.toHaveBeenCalled();
  });

  it('with permission, calls register() after the listener exists', async () => {
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'T');
    plugin.checkPermissions.mockResolvedValue({ receive: 'granted' });
    await push.syncPush(deps());
    expect(plugin.register).toHaveBeenCalledTimes(1);
    expect(listeners.has('registration')).toBe(true);
  });

  it('with no stored token sends nothing but still refreshes when granted', async () => {
    plugin.checkPermissions.mockResolvedValue({ receive: 'granted' });
    await push.syncPush(deps());
    expect(api.registerPushDevice).not.toHaveBeenCalled();
    expect(plugin.register).toHaveBeenCalledTimes(1);
  });

  it('the registration event for the same token sends no second call in this start', async () => {
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'T');
    plugin.checkPermissions.mockResolvedValue({ receive: 'granted' });
    await push.syncPush(deps());
    listeners.get('registration')!({ value: 'T' });
    await flush();
    await push.syncPush(deps());
    await flush();
    expect(api.registerPushDevice).toHaveBeenCalledTimes(1);
  });

  it('two concurrent syncs send one register_device', async () => {
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'T');
    await Promise.all([push.syncPush(deps()), push.syncPush(deps())]);
    expect(api.registerPushDevice).toHaveBeenCalledTimes(1);
  });

  it('a new start sends the same token once more', async () => {
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'T');
    await push.syncPush(deps());
    vi.resetModules();
    push = await import('../push');
    await push.syncPush(deps());
    await push.syncPush(deps());
    expect(api.registerPushDevice).toHaveBeenCalledTimes(2);
  });

  it('a new session registers the same token again (the old device row cascaded)', async () => {
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'T');
    await push.syncPush(deps());
    session = 'sess-2';
    await push.syncPush(deps());
    expect(api.registerPushDevice.mock.calls.map((c) => c[0])).toEqual(['sess', 'sess-2']);
  });

  it('a session that changed while canReceive was pending sends nothing', async () => {
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'T');
    const d = {
      getSession: () => session,
      canReceive: vi.fn(async () => {
        session = 'other';
        return true;
      }),
    };
    await push.syncPush(d);
    expect(api.registerPushDevice).not.toHaveBeenCalled();
  });

  it('a failed register_device is retried by the next sync', async () => {
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'T');
    api.registerPushDevice.mockRejectedValueOnce(new Error('offline'));
    await push.syncPush(deps());
    await push.syncPush(deps());
    expect(api.registerPushDevice).toHaveBeenCalledTimes(2);
  });
});

describe('onRegistration', () => {
  it('a different token registers the new, unregisters the old, then stores the new', async () => {
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'OLD');
    native.keychainSet.mockImplementation(async ({ key, value }) => {
      events.push(`keychain:${value}`);
      keychain.set(key, value);
    });
    await push.onRegistration('NEW', deps());
    expect(events).toEqual(['api:register:NEW', 'api:unregister:OLD', 'keychain:NEW']);
    expect(api.unregisterPushDevice).toHaveBeenCalledWith('sess', 'OLD');
    expect(keychain.get(KEYCHAIN_PUSH_TOKEN)).toBe('NEW');
  });

  it('a failed register of the new token never unregisters the old, and still stores the new', async () => {
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'OLD');
    api.registerPushDevice.mockRejectedValueOnce(new Error('offline'));
    await push.onRegistration('NEW', deps());
    expect(api.registerPushDevice).toHaveBeenCalledTimes(1);
    expect(api.unregisterPushDevice).not.toHaveBeenCalled();
    expect(keychain.get(KEYCHAIN_PUSH_TOKEN)).toBe('NEW');
    expect(warnSpy).toHaveBeenCalledWith('[hub-push] register_device failed', expect.any(Error));
    // The next sync registers the stored new token.
    await push.syncPush(deps());
    expect(api.registerPushDevice).toHaveBeenLastCalledWith(
      'sess',
      expect.objectContaining({ token: 'NEW' }),
    );
  });

  it('a first token registers and is stored', async () => {
    await push.onRegistration('T', deps());
    expect(api.registerPushDevice).toHaveBeenCalledTimes(1);
    expect(api.unregisterPushDevice).not.toHaveBeenCalled();
    expect(keychain.get(KEYCHAIN_PUSH_TOKEN)).toBe('T');
  });

  it('staff or no session: stores the token, calls no server', async () => {
    client = false;
    await push.onRegistration('T', deps());
    session = null;
    await push.onRegistration('U', deps());
    expect(api.registerPushDevice).not.toHaveBeenCalled();
    expect(api.unregisterPushDevice).not.toHaveBeenCalled();
    expect(keychain.get(KEYCHAIN_PUSH_TOKEN)).toBe('U');
  });

  it('a failing unregister of the old token still stores the new', async () => {
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'OLD');
    api.unregisterPushDevice.mockRejectedValueOnce(new Error('offline'));
    await expect(push.onRegistration('NEW', deps())).resolves.toBeUndefined();
    expect(keychain.get(KEYCHAIN_PUSH_TOKEN)).toBe('NEW');
  });

  it('the registration listener uses the latest deps', async () => {
    const first = deps();
    await push.attachPushListeners(() => {}, first);
    session = 'sess-2';
    plugin.checkPermissions.mockResolvedValue({ receive: 'granted' });
    await push.syncPush({ getSession: () => 'sess-2', canReceive: async () => true });
    listeners.get('registration')!({ value: 'T' });
    await flush();
    await flush();
    expect(api.registerPushDevice).toHaveBeenCalledWith('sess-2', expect.anything());
  });
});

describe('attachPushListeners', () => {
  it('forwards the tap data and detaches', async () => {
    const onTap = vi.fn();
    const detach = await push.attachPushListeners(onTap, deps());
    listeners.get('pushNotificationActionPerformed')!({
      notification: { data: { cliente_id: 7, path: 'agenda' } },
    });
    expect(onTap).toHaveBeenCalledWith({ cliente_id: 7, path: 'agenda' });
    await detach();
    expect(listeners.has('pushNotificationActionPerformed')).toBe(false);
  });
});

describe('permission', () => {
  it('maps checkPermissions', async () => {
    plugin.checkPermissions.mockResolvedValueOnce({ receive: 'granted' });
    expect(await push.getPushPermission()).toBe('granted');
    plugin.checkPermissions.mockResolvedValueOnce({ receive: 'denied' });
    expect(await push.getPushPermission()).toBe('denied');
    plugin.checkPermissions.mockResolvedValueOnce({ receive: 'prompt-with-rationale' });
    expect(await push.getPushPermission()).toBe('prompt');
  });

  it('enablePush asks, registers when granted, and answers denied otherwise', async () => {
    expect(await push.enablePush(deps())).toBe('granted');
    expect(plugin.register).toHaveBeenCalledTimes(1);
    plugin.requestPermissions.mockResolvedValueOnce({ receive: 'denied' });
    expect(await push.enablePush(deps())).toBe('denied');
    expect(plugin.register).toHaveBeenCalledTimes(1);
  });

  it('enablePush never asks for a staff-only account or without a session', async () => {
    client = false;
    expect(await push.enablePush(deps())).toBe('denied');
    session = null;
    client = true;
    expect(await push.enablePush(deps())).toBe('denied');
    expect(plugin.requestPermissions).not.toHaveBeenCalled();
  });

  it('unregisterLocalPush calls the plugin', async () => {
    await push.unregisterLocalPush();
    expect(plugin.unregister).toHaveBeenCalledTimes(1);
  });
});

describe('pre-prompt rules (same as the CRM)', () => {
  it('shows only for prompt and an expired snooze', () => {
    expect(push.shouldShowPrePrompt('prompt', null, 10)).toBe(true);
    expect(push.shouldShowPrePrompt('prompt', 10, 10)).toBe(true);
    expect(push.shouldShowPrePrompt('prompt', 11, 10)).toBe(false);
    expect(push.shouldShowPrePrompt('granted', null, 10)).toBe(false);
    expect(push.shouldShowPrePrompt('denied', null, 10)).toBe(false);
  });

  it('snoozes 7 days in localStorage', () => {
    expect(push.PRE_PROMPT_SNOOZE_KEY).toBe('mesaas:hub-app-push-snooze');
    expect(push.PRE_PROMPT_SNOOZE_MS).toBe(604_800_000);
    expect(push.readPrePromptSnooze()).toBeNull();
    push.snoozePrePrompt(1000);
    expect(push.readPrePromptSnooze()).toBe(1000 + 604_800_000);
    localStorage.setItem(push.PRE_PROMPT_SNOOZE_KEY, 'nope');
    expect(push.readPrePromptSnooze()).toBeNull();
  });
});

describe('a broken bridge never rejects', () => {
  it('every function resolves', async () => {
    const boom = () => {
      throw new Error('bridge');
    };
    native.keychainGet.mockImplementation(boom);
    native.keychainSet.mockImplementation(boom);
    native.keychainRemove.mockImplementation(boom);
    native.deviceInfo.mockImplementation(boom);
    plugin.checkPermissions.mockImplementation(boom);
    plugin.requestPermissions.mockImplementation(boom);
    plugin.register.mockImplementation(boom);
    plugin.unregister.mockImplementation(boom);
    plugin.addListener.mockImplementation(boom);
    api.registerPushDevice.mockRejectedValue(new Error('x'));
    const d = { getSession: () => 'sess', canReceive: () => Promise.reject(new Error('x')) };

    await expect(push.syncPush(d)).resolves.toBeUndefined();
    expect(warnSpy).not.toHaveBeenCalledWith(
      expect.stringContaining('sync failed'),
      expect.anything(),
    );
    await expect(push.syncPush(deps())).resolves.toBeUndefined();
    await expect(push.onRegistration('T', deps())).resolves.toBeUndefined();
    await expect(push.getPushPermission()).resolves.toBe('denied');
    await expect(push.enablePush(deps())).resolves.toBe('denied');
    await expect(push.unregisterLocalPush()).resolves.toBeUndefined();
    const detach = await push.attachPushListeners(() => {}, deps());
    await expect(detach()).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalledWith('[hub-push] tap listener setup failed', expect.any(Error));
    // The Keychain failed, so onRegistration kept the token in the localStorage fallback.
    await expect(push.readStoredPushToken()).resolves.toBe('T');
    await expect(push.readPendingLogout()).resolves.toBeNull();
  });

  it('a throwing Capacitor global never throws', async () => {
    Object.defineProperty(window, 'Capacitor', {
      configurable: true,
      get() {
        throw new Error('x');
      },
    });
    expect(push.isHubPushAvailable()).toBe(false);
    await expect(push.syncPush(deps())).resolves.toBeUndefined();
    Object.defineProperty(window, 'Capacitor', {
      configurable: true,
      writable: true,
      value: undefined,
    });
  });
});
