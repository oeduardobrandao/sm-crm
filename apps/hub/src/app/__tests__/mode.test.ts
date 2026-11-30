import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HUB_APP_FLAG_KEY,
  appNavigate,
  enterAppModeFromPath,
  isHubAppMode,
  isHubAppNative,
  resetAppModeForTests,
  setAppNavigator,
} from '../mode';

type CapWindow = {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: Record<string, unknown>;
    PluginHeaders?: { name: string }[];
  };
};

describe('app mode', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
    delete (window as unknown as CapWindow).Capacitor;
    setAppNavigator(null);
    resetAppModeForTests();
  });

  it('pins the literal flag key the CRM mirrors (apps/crm/src/lib/hubStaffSession.ts)', () => {
    expect(HUB_APP_FLAG_KEY).toBe('mesaas:hub-app-mode');
  });

  it('is off on a fresh tab', () => {
    expect(isHubAppMode()).toBe(false);
    expect(isHubAppNative()).toBe(false);
  });

  it('turns on for the app entry and anything under it', () => {
    enterAppModeFromPath('/hub/app');
    expect(isHubAppMode()).toBe(true);
    expect(window.sessionStorage.getItem(HUB_APP_FLAG_KEY)).toBe('1');
    window.sessionStorage.clear();
    enterAppModeFromPath('/hub/app/ajustes');
    expect(isHubAppMode()).toBe(true);
  });

  it('stays off for a Hub link and lookalike paths', () => {
    for (const p of ['/x/hub/abc', '/hub/application', '/hub/entrar', '/', '/hub']) {
      enterAppModeFromPath(p);
      expect(isHubAppMode(), p).toBe(false);
    }
  });

  it('is on in the Hub app shell without the flag (plugin in Plugins)', () => {
    (window as unknown as CapWindow).Capacitor = {
      isNativePlatform: () => true,
      Plugins: { MesaasHubNative: {} },
    };
    expect(isHubAppNative()).toBe(true);
    expect(isHubAppMode()).toBe(true);
  });

  it('is on in the Hub app shell when the plugin is only in PluginHeaders', () => {
    (window as unknown as CapWindow).Capacitor = {
      isNativePlatform: () => true,
      PluginHeaders: [{ name: 'Other' }, { name: 'MesaasHubNative' }],
    };
    expect(isHubAppNative()).toBe(true);
    expect(isHubAppMode()).toBe(true);
  });

  it('the staff app shell (MesaasNative only) is not the Hub app', () => {
    (window as unknown as CapWindow).Capacitor = {
      isNativePlatform: () => true,
      Plugins: { MesaasNative: {} },
      PluginHeaders: [{ name: 'MesaasNative' }],
    };
    expect(isHubAppNative()).toBe(false);
    expect(isHubAppMode()).toBe(false);
  });

  it('a bare native bridge with no plugin is not the Hub app', () => {
    (window as unknown as CapWindow).Capacitor = { isNativePlatform: () => true };
    expect(isHubAppMode()).toBe(false);
  });

  it('a native bridge that says web does not count', () => {
    (window as unknown as CapWindow).Capacitor = { isNativePlatform: () => false };
    expect(isHubAppMode()).toBe(false);
  });

  it('reads as off and never throws when sessionStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => enterAppModeFromPath('/hub/app')).not.toThrow();
  });

  it('with both storages blocked, the app entry still turns app mode on for this page', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(isHubAppMode()).toBe(false);
    enterAppModeFromPath('/hub/app');
    expect(isHubAppMode()).toBe(true);
  });

  it('appNavigate goes through the registered navigator, and is a no-op without one', () => {
    expect(() => appNavigate('/hub/app')).not.toThrow();
    const nav = vi.fn();
    setAppNavigator(nav);
    appNavigate('/hub/app', { fromHub: true });
    expect(nav).toHaveBeenCalledWith('/hub/app', { fromHub: true });
    setAppNavigator(null);
    appNavigate('/hub/app');
    expect(nav).toHaveBeenCalledTimes(1);
  });
});
