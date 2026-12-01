import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  APP_BANNER_DISMISSED_KEY,
  HUB_APP_STORE_URL,
  appStoreUrl,
  isIosBrowser,
  isStandaloneOrNative,
  readBannerDismissed,
  shouldShowAppBanner,
  writeBannerDismissed,
} from '../appStoreBanner';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('appStoreUrl', () => {
  it('accepts App Store app links', () => {
    const a = 'https://apps.apple.com/br/app/mesaas-hub/id6700000000';
    const b = 'https://apps.apple.com/app/id6700000000';
    expect(appStoreUrl(a)).toBe(a);
    expect(appStoreUrl(b)).toBe(b);
  });
  it('refuses everything else', () => {
    for (const bad of [
      '',
      'http://apps.apple.com/app/id6700000000',
      'https://apps.apple.com.evil.com/app/id1234567',
      'javascript:alert(1)',
      'https://apps.apple.com/br/app/mesaas-hub/id6700000000?mt=8',
    ]) {
      expect(appStoreUrl(bad)).toBeNull();
    }
  });
  it('ships dark or valid', () => {
    expect(HUB_APP_STORE_URL === '' || appStoreUrl(HUB_APP_STORE_URL) !== null).toBe(true);
  });
});

describe('isIosBrowser', () => {
  it('detects iPhone, iPad and iPadOS desktop UA', () => {
    expect(
      isIosBrowser({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)',
        platform: 'iPhone',
        maxTouchPoints: 5,
      }),
    ).toBe(true);
    expect(
      isIosBrowser({
        userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0)',
        platform: 'iPad',
        maxTouchPoints: 5,
      }),
    ).toBe(true);
    expect(
      isIosBrowser({
        userAgent: 'Mozilla/5.0 (Macintosh)',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      }),
    ).toBe(true);
  });
  it('rejects Mac, Android and Windows', () => {
    expect(
      isIosBrowser({
        userAgent: 'Mozilla/5.0 (Macintosh)',
        platform: 'MacIntel',
        maxTouchPoints: 0,
      }),
    ).toBe(false);
    expect(
      isIosBrowser({
        userAgent: 'Mozilla/5.0 (Linux; Android 14)',
        platform: 'Linux armv8l',
        maxTouchPoints: 5,
      }),
    ).toBe(false);
    expect(
      isIosBrowser({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0)',
        platform: 'Win32',
        maxTouchPoints: 0,
      }),
    ).toBe(false);
  });
});

describe('isStandaloneOrNative', () => {
  const win = (over: Record<string, unknown> = {}) =>
    ({
      navigator: {},
      matchMedia: () => ({ matches: false }),
      ...over,
    }) as unknown as Window;
  it('is false with no signal', () => {
    expect(isStandaloneOrNative(win())).toBe(false);
  });
  it('reads each signal alone', () => {
    expect(isStandaloneOrNative(win({ navigator: { standalone: true } }))).toBe(true);
    expect(isStandaloneOrNative(win({ matchMedia: () => ({ matches: true }) }))).toBe(true);
    expect(isStandaloneOrNative(win({ Capacitor: { isNativePlatform: () => true } }))).toBe(true);
  });
  it('treats a throwing matchMedia as false', () => {
    expect(
      isStandaloneOrNative(
        win({
          matchMedia: () => {
            throw new Error('nope');
          },
        }),
      ),
    ).toBe(false);
  });
});

describe('shouldShowAppBanner', () => {
  const all = {
    url: 'https://apps.apple.com/app/id6700000000',
    hasPerson: true,
    readOnly: false,
    appMode: false,
    standaloneOrNative: false,
    ios: true,
    dismissed: false,
  };
  it('shows only when every condition holds', () => {
    expect(shouldShowAppBanner(all)).toBe(true);
    expect(shouldShowAppBanner({ ...all, url: null })).toBe(false);
    expect(shouldShowAppBanner({ ...all, hasPerson: false })).toBe(false);
    expect(shouldShowAppBanner({ ...all, readOnly: true })).toBe(false);
    expect(shouldShowAppBanner({ ...all, appMode: true })).toBe(false);
    expect(shouldShowAppBanner({ ...all, standaloneOrNative: true })).toBe(false);
    expect(shouldShowAppBanner({ ...all, ios: false })).toBe(false);
    expect(shouldShowAppBanner({ ...all, dismissed: true })).toBe(false);
  });
});

describe('dismiss helpers', () => {
  it('writes and reads the key', () => {
    window.localStorage.removeItem(APP_BANNER_DISMISSED_KEY);
    expect(readBannerDismissed()).toBe(false);
    writeBannerDismissed();
    expect(window.localStorage.getItem(APP_BANNER_DISMISSED_KEY)).toBe('1');
    expect(readBannerDismissed()).toBe(true);
    window.localStorage.removeItem(APP_BANNER_DISMISSED_KEY);
  });
  it('a throwing getItem reads as not dismissed', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readBannerDismissed()).toBe(false);
  });
  it('a throwing setItem does not throw', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => writeBannerDismissed()).not.toThrow();
  });
});
