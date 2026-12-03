import { isHubAppNative } from './mode';

/**
 * The Hub app's own Capacitor plugin (apps/mobile-hub/ios/App/App/MesaasHubNativePlugin.swift,
 * jsName `MesaasHubNative`). Method names and shapes must match the Swift side
 * (`mobileHubProject.test.ts` compares the names). Import-free on purpose: the entry reaches this
 * file through the app session, so it reads `window.Capacitor` and never imports `@capacitor/*`.
 */
export interface HubNativePlugin {
  keychainGet(options: { key: string }): Promise<{ value: string | null }>;
  keychainSet(options: { key: string; value: string }): Promise<void>;
  keychainRemove(options: { key: string }): Promise<void>;
  /** `pushEnvironment` comes from the build (#if DEBUG), never guessed in JS. */
  deviceInfo(): Promise<{ pushEnvironment: 'sandbox' | 'production'; appVersion: string }>;
  openSettings(): Promise<void>;
  /** Opens an https URL outside the web view (Safari). */
  openUrl(options: { url: string }): Promise<void>;
  /**
   * Downloads the files natively and opens the share sheet with them; resolves when the sheet
   * closes. Rejects with "HTTP <status>" when the server refuses one.
   */
  shareFiles(options: {
    files: { url: string; filename: string }[];
  }): Promise<{ completed: boolean }>;
  /**
   * Opens the system "New Event" screen filled with the event; resolves `{ saved }` when it
   * closes. All-day events pass `startDay`/`endDay` (yyyy-mm-dd, end exclusive); timed ones
   * `start`/`end` (ISO instants). Rejects with code DENIED on iOS 16 when access is refused.
   */
  addCalendarEvent(options: {
    title: string;
    notes?: string;
    location?: string;
    url?: string;
    allDay: boolean;
    startDay?: string;
    endDay?: string;
    start?: string;
    end?: string;
  }): Promise<{ saved: boolean }>;
}

/** Keychain accounts (service `br.com.mesaas.hub`), the same strings as the Swift side. */
export const KEYCHAIN_SESSION = 'mesaas.hub.session';
export const KEYCHAIN_PUSH_TOKEN = 'mesaas.hub.pushToken';
export const KEYCHAIN_PENDING_LOGOUT = 'mesaas.hub.pendingLogout';

const PLUGIN_NAME = 'MesaasHubNative';

interface CapacitorPluginsBridge {
  Plugins?: Record<string, unknown>;
  PluginHeaders?: { name?: unknown; methods?: { name?: unknown }[] }[];
}

function capacitor(): CapacitorPluginsBridge | undefined {
  return (window as unknown as { Capacitor?: CapacitorPluginsBridge }).Capacitor;
}

/**
 * The plugin proxy the shell's bridge injects at document start, or null on the web, in the
 * staff app (plugin `MesaasNative`) and when the proxy is missing. Synchronous: the session read
 * at boot goes through it and must never wait on a network chunk. The proxy answers every
 * property (`then` included): never return it from an async function nor `await` it.
 */
export function getHubNative(): HubNativePlugin | null {
  try {
    if (!isHubAppNative()) return null;
    return (capacitor()?.Plugins?.[PLUGIN_NAME] as HubNativePlugin | undefined) ?? null;
  } catch {
    return null;
  }
}

/**
 * Whether this app binary implements `method`. The proxy answers every name, so a method an
 * older binary lacks only fails when called; the plugin headers list what Swift registered.
 */
export function hasHubNativeMethod(method: keyof HubNativePlugin): boolean {
  try {
    if (getHubNative() === null) return false;
    const headers = capacitor()?.PluginHeaders;
    if (!Array.isArray(headers)) return false;
    const header = headers.find((h) => h?.name === PLUGIN_NAME);
    return Array.isArray(header?.methods) && header.methods.some((m) => m?.name === method);
  } catch {
    return false;
  }
}
