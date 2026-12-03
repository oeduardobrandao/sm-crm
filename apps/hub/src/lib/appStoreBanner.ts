import { isHubAppMode } from '../app/mode';

/** App Store listing of the Mesaas Hub app. Empty = no banner (ships dark until the listing exists). */
export const HUB_APP_STORE_URL = '';
export const APP_BANNER_DISMISSED_KEY = 'mesaas:hub-app-banner-dismissed';

const APP_STORE_URL_RE =
  /^https:\/\/apps\.apple\.com\/([a-z]{2}\/)?app\/([a-z0-9-]+\/)?id\d{6,12}$/;

/** The URL when it is a plain App Store app link, else null. */
export function appStoreUrl(raw: string): string | null {
  return APP_STORE_URL_RE.test(raw) ? raw : null;
}

export function isIosBrowser(nav: {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
}): boolean {
  if (/iPhone|iPad|iPod/.test(nav.userAgent)) return true;
  // iPadOS 13+ reports a Mac.
  return nav.platform === 'MacIntel' && nav.maxTouchPoints > 1;
}

/** Installed to the home screen, or running inside any Capacitor shell (the staff app shares the origin). */
export function isStandaloneOrNative(win: Window): boolean {
  try {
    if ((win.navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  } catch {
    /* ignore */
  }
  try {
    if (win.matchMedia('(display-mode: standalone)').matches) return true;
  } catch {
    /* ignore */
  }
  try {
    const cap = (win as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    if (cap?.isNativePlatform?.() === true) return true;
  } catch {
    /* ignore */
  }
  return false;
}

export function readBannerDismissed(): boolean {
  try {
    return window.localStorage.getItem(APP_BANNER_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeBannerDismissed(): void {
  try {
    window.localStorage.setItem(APP_BANNER_DISMISSED_KEY, '1');
  } catch {
    /* hidden for this page load only, by the caller */
  }
}

export function shouldShowAppBanner(i: {
  url: string | null;
  hasPerson: boolean;
  readOnly: boolean;
  appMode: boolean;
  standaloneOrNative: boolean;
  ios: boolean;
  dismissed: boolean;
}): boolean {
  return (
    i.url !== null &&
    i.hasPerson &&
    !i.readOnly &&
    !i.appMode &&
    !i.standaloneOrNative &&
    i.ios &&
    !i.dismissed
  );
}

/** Reads the browser; call at render, never at module scope. */
export function readBannerEnvironment(): {
  appMode: boolean;
  standaloneOrNative: boolean;
  ios: boolean;
} {
  let ios = false;
  try {
    ios = isIosBrowser(window.navigator);
  } catch {
    ios = false;
  }
  return { appMode: isHubAppMode(), standaloneOrNative: isStandaloneOrNative(window), ios };
}
