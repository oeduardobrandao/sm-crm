import { afterEach, describe, expect, it } from 'vitest';
import {
  KEYCHAIN_PENDING_LOGOUT,
  KEYCHAIN_PUSH_TOKEN,
  KEYCHAIN_SESSION,
  getHubNative,
  hasHubNativeMethod,
} from '../hubNative';

type CapWindow = {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: Record<string, unknown>;
    PluginHeaders?: { name: string; methods?: { name: string }[] }[];
  };
};

const setCapacitor = (cap: CapWindow['Capacitor']) => {
  (window as unknown as CapWindow).Capacitor = cap;
};

const plugin = { keychainGet: () => Promise.resolve({ value: null }) };

describe('hubNative bridge', () => {
  afterEach(() => {
    delete (window as unknown as CapWindow).Capacitor;
  });

  it('pins the Keychain accounts the Swift side and later tasks use', () => {
    expect(KEYCHAIN_SESSION).toBe('mesaas.hub.session');
    expect(KEYCHAIN_PUSH_TOKEN).toBe('mesaas.hub.pushToken');
    expect(KEYCHAIN_PENDING_LOGOUT).toBe('mesaas.hub.pendingLogout');
  });

  it('is null on the web', () => {
    expect(getHubNative()).toBeNull();
    expect(hasHubNativeMethod('keychainGet')).toBe(false);
  });

  it('is null in the staff app (only MesaasNative registered)', () => {
    setCapacitor({
      isNativePlatform: () => true,
      Plugins: { MesaasNative: plugin },
      PluginHeaders: [{ name: 'MesaasNative', methods: [{ name: 'keychainGet' }] }],
    });
    expect(getHubNative()).toBeNull();
    expect(hasHubNativeMethod('keychainGet')).toBe(false);
  });

  it('is null without isNativePlatform, even with the plugin present', () => {
    setCapacitor({ Plugins: { MesaasHubNative: plugin } });
    expect(getHubNative()).toBeNull();
    setCapacitor({ isNativePlatform: () => false, Plugins: { MesaasHubNative: plugin } });
    expect(getHubNative()).toBeNull();
  });

  it('returns the plugin object in the Hub shell', () => {
    setCapacitor({
      isNativePlatform: () => true,
      Plugins: { MesaasHubNative: plugin },
      PluginHeaders: [{ name: 'MesaasHubNative', methods: [{ name: 'keychainGet' }] }],
    });
    expect(getHubNative()).toBe(plugin);
  });

  it('is null when only the headers list the plugin (no proxy to call)', () => {
    setCapacitor({
      isNativePlatform: () => true,
      Plugins: {},
      PluginHeaders: [{ name: 'MesaasHubNative', methods: [{ name: 'keychainGet' }] }],
    });
    expect(getHubNative()).toBeNull();
  });

  it('hasHubNativeMethod reads the MesaasHubNative plugin headers', () => {
    setCapacitor({
      isNativePlatform: () => true,
      Plugins: { MesaasHubNative: plugin },
      PluginHeaders: [
        { name: 'MesaasNative', methods: [{ name: 'shareFiles' }] },
        { name: 'MesaasHubNative', methods: [{ name: 'keychainGet' }, { name: 'openUrl' }] },
      ],
    });
    expect(hasHubNativeMethod('keychainGet')).toBe(true);
    expect(hasHubNativeMethod('openUrl')).toBe(true);
    expect(hasHubNativeMethod('shareFiles')).toBe(false);
  });

  it('never throws when the Capacitor global throws', () => {
    Object.defineProperty(window, 'Capacitor', {
      configurable: true,
      get() {
        throw new Error('bridge gone');
      },
    });
    expect(getHubNative()).toBeNull();
    expect(hasHubNativeMethod('keychainGet')).toBe(false);
  });
});
