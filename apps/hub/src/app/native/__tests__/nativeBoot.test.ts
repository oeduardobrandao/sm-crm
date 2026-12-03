import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';

const { plugin, listeners, api, events } = vi.hoisted(() => {
  const events: string[] = [];
  const listeners = new Map<string, (arg: unknown) => void>();
  const methods = {
    checkPermissions: vi.fn(),
    requestPermissions: vi.fn(),
    register: vi.fn(async () => {}),
    unregister: vi.fn(async () => {}),
    addListener: vi.fn(async (name: string, fn: (arg: unknown) => void) => {
      events.push(`listen:${name}`);
      listeners.set(name, fn);
      return { remove: vi.fn(async () => {}) };
    }),
  };
  const plugin = new Proxy(methods, {
    get(target, prop) {
      if (prop in target) return target[prop as keyof typeof target];
      if (prop === '$$typeof') return undefined;
      return () => new Promise(() => {});
    },
  }) as typeof methods;
  const api = {
    registerPushDevice: vi.fn(async (_s: string, _d: unknown) => {}),
    unregisterPushDevice: vi.fn(async (_s: string, _t: string) => {}),
    logoutHub: vi.fn(async (_s?: string) => ({ ok: true as const })),
    fetchAccountHubs: vi.fn(),
  };
  return { plugin, listeners, api, events };
});

vi.mock('@capacitor/push-notifications', () => ({ PushNotifications: plugin }));
vi.mock('../../../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../api')>()),
  ...api,
}));

import type * as BootModule from '../nativeBoot';
import type * as SessionModule from '../../appSession';
import type * as TapModule from '../pushTap';
import { KEYCHAIN_PENDING_LOGOUT, KEYCHAIN_PUSH_TOKEN, KEYCHAIN_SESSION } from '../../hubNative';
import type { HubAccountHubs } from '../../../types';

const TOKEN = '0123456789abcdef0123456789abcdef';

function hubs(role: 'client' | 'staff' = 'client'): HubAccountHubs {
  return {
    person_email: 'a@b.c',
    staff: role === 'staff',
    hubs: [
      {
        cliente_id: 7,
        client_name: 'C',
        workspace_name: 'W',
        workspace_slug: 'agencia',
        brand_color: null,
        logo_url: null,
        state: 'open',
        role,
        token: TOKEN,
      },
    ],
  };
}

let keychain: Map<string, string>;
let boot: typeof BootModule;
let session: typeof SessionModule;
let tap: typeof TapModule;
let queryClient: QueryClient;
let navigate: ReturnType<typeof vi.fn>;

function setBridge() {
  const native = {
    keychainGet: vi.fn(async ({ key }: { key: string }) => ({ value: keychain.get(key) ?? null })),
    keychainSet: vi.fn(async ({ key, value }: { key: string; value: string }) => {
      keychain.set(key, value);
    }),
    keychainRemove: vi.fn(async ({ key }: { key: string }) => {
      keychain.delete(key);
    }),
    deviceInfo: vi.fn(async () => ({ pushEnvironment: 'production' as const, appVersion: '1.0' })),
  };
  (window as unknown as { Capacitor?: unknown }).Capacitor = {
    isNativePlatform: () => true,
    isPluginAvailable: (n: string) => n === 'PushNotifications',
    Plugins: { MesaasHubNative: native },
  };
}

const flush = async () => {
  for (let i = 0; i < 10; i += 1) await new Promise((r) => setTimeout(r, 0));
};

let warnSpy: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  events.length = 0;
  listeners.clear();
  keychain = new Map();
  setBridge();
  plugin.checkPermissions.mockResolvedValue({ receive: 'granted' });
  plugin.requestPermissions.mockResolvedValue({ receive: 'granted' });
  api.fetchAccountHubs.mockResolvedValue(hubs());
  session = await import('../../appSession');
  tap = await import('../pushTap');
  boot = await import('../nativeBoot');
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  navigate = vi.fn();
});

afterEach(() => {
  warnSpy.mockRestore();
  (window as unknown as { Capacitor?: unknown }).Capacitor = undefined;
  localStorage.clear();
  sessionStorage.clear();
  queryClient.clear();
});

async function start() {
  await session.loadAppSession();
  await boot.startNativeShell({ queryClient, navigate });
  await flush();
}

describe('startNativeShell', () => {
  it('retries a pending logout once and clears it on success', async () => {
    keychain.set(KEYCHAIN_PENDING_LOGOUT, 'old-sess');
    await start();
    expect(api.logoutHub).toHaveBeenCalledTimes(1);
    expect(api.logoutHub).toHaveBeenCalledWith('old-sess');
    expect(keychain.has(KEYCHAIN_PENDING_LOGOUT)).toBe(false);
  });

  it('keeps the pending logout when the retry fails, and never rejects', async () => {
    keychain.set(KEYCHAIN_PENDING_LOGOUT, 'old-sess');
    api.logoutHub.mockRejectedValueOnce(new Error('offline'));
    await expect(start()).resolves.toBeUndefined();
    expect(keychain.get(KEYCHAIN_PENDING_LOGOUT)).toBe('old-sess');
    expect(warnSpy).toHaveBeenCalledWith(
      '[hub-native] pending logout retry failed',
      expect.any(Error),
    );
  });

  it('without a pending logout calls nothing', async () => {
    await start();
    expect(api.logoutHub).not.toHaveBeenCalled();
  });

  it('consumes a parked tap before attaching the tap listener', async () => {
    keychain.set(KEYCHAIN_SESSION, 'sess');
    queryClient.setQueryData(['hub-account-hubs'], hubs());
    tap.parkPushTap({ clienteId: 7, path: 'agenda', at: Date.now() });
    navigate.mockImplementation((to: string) => {
      events.push(`navigate:${to}`);
    });
    await start();
    const nav = events.indexOf(`navigate:/agencia/hub/${TOKEN}/agenda`);
    const listen = events.indexOf('listen:pushNotificationActionPerformed');
    expect(nav).toBeGreaterThanOrEqual(0);
    expect(listen).toBeGreaterThan(nav);
    expect(tap.readParkedTap(Date.now())).toBeNull();
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('a parked tap whose Hubs fetch never settles (offline) does not stall the boot', async () => {
    keychain.set(KEYCHAIN_SESSION, 'sess');
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'T');
    // Cached list without cliente 99: the parked tap falls to the fresh fetch, which hangs.
    queryClient.setQueryData(['hub-account-hubs'], hubs());
    api.fetchAccountHubs.mockReturnValue(new Promise(() => {}));
    tap.parkPushTap({ clienteId: 99, path: '', at: Date.now() });
    await session.loadAppSession();
    void boot.startNativeShell({ queryClient, navigate });
    await flush();
    expect(events).toContain('listen:pushNotificationActionPerformed');
    expect(api.registerPushDevice).toHaveBeenCalledWith('sess', expect.anything());
    expect(navigate).not.toHaveBeenCalled();
  });

  it('a received tap holds the push-tap signal until its navigation settles', async () => {
    keychain.set(KEYCHAIN_SESSION, 'sess');
    queryClient.setQueryData(['hub-account-hubs'], hubs());
    let settle!: () => void;
    navigate.mockImplementation(() => new Promise<void>((r) => (settle = r)));
    await start();
    const mode = await import('../../mode');
    listeners.get('pushNotificationActionPerformed')!({
      notification: { data: { cliente_id: '7', path: 'aprovacoes/12' } },
    });
    expect(mode.isPushTapInProgress()).toBe(true);
    await flush();
    expect(navigate).toHaveBeenCalledWith(`/agencia/hub/${TOKEN}/aprovacoes/12`);
    expect(mode.isPushTapInProgress()).toBe(true);
    settle();
    await flush();
    expect(mode.isPushTapInProgress()).toBe(false);
  });

  it('a tap parks, routes as a push and clears', async () => {
    keychain.set(KEYCHAIN_SESSION, 'sess');
    queryClient.setQueryData(['hub-account-hubs'], hubs());
    await start();
    listeners.get('pushNotificationActionPerformed')!({
      notification: { data: { cliente_id: '7', path: 'aprovacoes/12', event_id: 'e' } },
    });
    await flush();
    expect(navigate).toHaveBeenCalledWith(`/agencia/hub/${TOKEN}/aprovacoes/12`);
    expect(tap.readParkedTap(Date.now())).toBeNull();
  });

  it('a tap with an unsafe path is ignored', async () => {
    keychain.set(KEYCHAIN_SESSION, 'sess');
    queryClient.setQueryData(['hub-account-hubs'], hubs());
    await start();
    listeners.get('pushNotificationActionPerformed')!({
      notification: { data: { cliente_id: 7, path: '//evil.com' } },
    });
    await flush();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('syncs once at start with the stored session', async () => {
    keychain.set(KEYCHAIN_SESSION, 'sess');
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'T');
    await start();
    expect(api.registerPushDevice).toHaveBeenCalledTimes(1);
    expect(api.registerPushDevice).toHaveBeenCalledWith('sess', {
      token: 'T',
      platform: 'ios',
      environment: 'production',
      appVersion: '1.0',
    });
  });

  it('a session change to non-null syncs push; a clear does not', async () => {
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'T');
    await start();
    expect(api.registerPushDevice).not.toHaveBeenCalled();
    session.setAppSession('new-sess');
    await flush();
    expect(api.registerPushDevice).toHaveBeenCalledWith('new-sess', expect.anything());
    api.registerPushDevice.mockClear();
    session.clearAppSession();
    await flush();
    expect(api.registerPushDevice).not.toHaveBeenCalled();
  });

  it('a staff-only account never registers on a session change', async () => {
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'T');
    api.fetchAccountHubs.mockResolvedValue(hubs('staff'));
    await start();
    session.setAppSession('staff-sess');
    await flush();
    expect(api.registerPushDevice).not.toHaveBeenCalled();
    expect(plugin.register).not.toHaveBeenCalled();
  });

  it('after a 401 cleared the session and a new login, the stored token registers again, no prompt', async () => {
    keychain.set(KEYCHAIN_SESSION, 'sess-1');
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'T');
    queryClient.setQueryData(['hub-account-hubs'], hubs());
    await start();
    expect(api.registerPushDevice).toHaveBeenCalledTimes(1);

    // handleAppLoginRequired on a 401: clears the session (the device row cascaded server side).
    session.clearAppSession();
    queryClient.removeQueries({ queryKey: ['hub-account-hubs'] });
    session.setAppSession('sess-2');
    await flush();

    expect(api.registerPushDevice.mock.calls.map((c) => c[0])).toEqual(['sess-1', 'sess-2']);
    expect(api.registerPushDevice.mock.calls[1][1]).toMatchObject({ token: 'T' });
    expect(plugin.requestPermissions).not.toHaveBeenCalled();
    expect(api.unregisterPushDevice).not.toHaveBeenCalled();
  });

  it('a new session never trusts the previous person’s cached Hubs', async () => {
    keychain.set(KEYCHAIN_SESSION, 'sess-1');
    keychain.set(KEYCHAIN_PUSH_TOKEN, 'T');
    queryClient.setQueryData(['hub-account-hubs'], hubs('client'));
    await start();
    api.fetchAccountHubs.mockResolvedValue(hubs('staff'));
    session.setAppSession('staff-sess');
    await flush();
    expect(api.registerPushDevice.mock.calls.map((c) => c[0])).toEqual(['sess-1']);
  });
});
