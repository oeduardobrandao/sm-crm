import type { PluginListenerHandle } from '@capacitor/core';
import type { ActionPerformed, PushNotificationsPlugin } from '@capacitor/push-notifications';
import { registerPushDevice, unregisterPushDevice } from '../../api';
import { KEYCHAIN_PENDING_LOGOUT, KEYCHAIN_PUSH_TOKEN, getHubNative } from '../hubNative';
import { createKeychainStore, type KeychainStore } from '../keychainStore';
import { isHubAppNative } from '../mode';

// Push notifications in the Mesaas Hub app, a trimmed copy of apps/crm/src/native/push.ts.
// Lazy chunk: only `import()`ed in the shell (main.tsx via nativeBoot, app/signOut.ts, the
// pre-prompt), so the web Hub never loads @capacitor/push-notifications. Nothing runs at module
// scope. Every exported async function resolves: a failure here must never break login, logout
// or a page.
//
// Staff never registers: the server accepts a staff member's e-mail + code session, so the gate
// (`deps.canReceive`, an app_hubs entry with role 'client') is client side.

export type PushPermission = 'granted' | 'denied' | 'prompt';

export const PRE_PROMPT_SNOOZE_KEY = 'mesaas:hub-app-push-snooze';
export const PRE_PROMPT_SNOOZE_MS = 604_800_000;

export interface PushDeps {
  getSession(): string | null;
  /** An app_hubs entry with role 'client' exists for the current session. */
  canReceive(): Promise<boolean>;
}

function warn(message: string, error?: unknown): void {
  console.warn(`[hub-push] ${message}`, error);
}

// ---- Keychain (push token, pending logout) -----------------------------------------

let store: KeychainStore | null = null;

function keychain(): KeychainStore {
  if (!store) {
    store = createKeychainStore(() => getHubNative(), {
      getItem: (k) => window.localStorage.getItem(k),
      setItem: (k, v) => window.localStorage.setItem(k, v),
      removeItem: (k) => window.localStorage.removeItem(k),
    });
  }
  return store;
}

async function safeGet(key: string): Promise<string | null> {
  try {
    const value = await keychain().getItem(key);
    return value && value !== '' ? value : null;
  } catch {
    return null;
  }
}

async function safeSet(key: string, value: string): Promise<void> {
  try {
    await keychain().setItem(key, value);
  } catch {
    // The store never rejects; belt and braces.
  }
}

async function safeRemove(key: string): Promise<void> {
  try {
    await keychain().removeItem(key);
  } catch {
    // Same.
  }
}

/** This device's APNs token, kept across the people who sign in on the phone. */
export function readStoredPushToken(): Promise<string | null> {
  return safeGet(KEYCHAIN_PUSH_TOKEN);
}

/** Logout, after `unregister_device` succeeded. */
export function forgetStoredPushToken(): Promise<void> {
  return safeRemove(KEYCHAIN_PUSH_TOKEN);
}

/** A session whose server logout failed; `startNativeShell` retries it on the next start. */
export function readPendingLogout(): Promise<string | null> {
  return safeGet(KEYCHAIN_PENDING_LOGOUT);
}

export function savePendingLogout(session: string): Promise<void> {
  return safeSet(KEYCHAIN_PENDING_LOGOUT, session);
}

export function clearPendingLogout(): Promise<void> {
  return safeRemove(KEYCHAIN_PENDING_LOGOUT);
}

// ---- Plugin ------------------------------------------------------------------------

/** Inside the Hub shell, with the push plugin in the running binary. */
export function isHubPushAvailable(): boolean {
  try {
    if (!isHubAppNative() || getHubNative() === null) return false;
    const cap = (
      window as unknown as { Capacitor?: { isPluginAvailable?: (n: string) => boolean } }
    ).Capacitor;
    return cap?.isPluginAvailable?.('PushNotifications') === true;
  } catch {
    return false;
  }
}

let pluginModule: Promise<typeof import('@capacitor/push-notifications')> | null = null;

// Wrapped on purpose: a Capacitor plugin is a proxy that turns ANY property into a native call,
// `then` included, so resolving an async function with the bare plugin calls `plugin.then(...)`
// and never settles. Never return (or await) a plugin object itself.
export async function loadPushPlugin(): Promise<{ plugin: PushNotificationsPlugin } | null> {
  if (!isHubPushAvailable()) return null;
  try {
    pluginModule ??= import('@capacitor/push-notifications');
    const mod = await pluginModule;
    return { plugin: mod.PushNotifications };
  } catch (error) {
    pluginModule = null;
    warn('plugin load failed', error);
    return null;
  }
}

// ---- Registration with the server --------------------------------------------------
//
// At most one `register_device` per distinct token per session per app start (the device
// actions share 30 per 10 min per IP). Keyed by session too: a new login needs the stored token
// registered again, because the device row cascaded with the previous session.

let registeredFor: string | null = null;
const registered = new Map<string, Promise<boolean>>();

function registerOnce(session: string, token: string): Promise<boolean> {
  if (registeredFor !== session) {
    registeredFor = session;
    registered.clear();
  }
  const existing = registered.get(token);
  if (existing) return existing;
  const attempt = (async () => {
    try {
      const native = getHubNative();
      if (!native) return false;
      // The environment comes from the build (#if DEBUG), never guessed here.
      const { pushEnvironment, appVersion } = await native.deviceInfo();
      await registerPushDevice(session, {
        token,
        platform: 'ios',
        environment: pushEnvironment,
        appVersion,
      });
      return true;
    } catch (error) {
      warn('register_device failed', error);
      return false;
    }
  })();
  registered.set(token, attempt);
  void attempt.then((ok) => {
    // A failure is forgotten so the next sync retries it.
    if (!ok && registered.get(token) === attempt) registered.delete(token);
  });
  return attempt;
}

/** The session, when it has a client entry and is still current after the check. */
async function receivingSession(deps: PushDeps): Promise<string | null> {
  let session: string | null;
  try {
    session = deps.getSession();
  } catch {
    return null;
  }
  if (!session) return null;
  let ok = false;
  try {
    ok = (await deps.canReceive()) === true;
  } catch {
    ok = false;
  }
  if (!ok) return null;
  try {
    return deps.getSession() === session ? session : null;
  } catch {
    return null;
  }
}

// ---- Listeners ---------------------------------------------------------------------
//
// APNs answers register() with a `registration` event the bridge does not retain, so the
// listener must exist before any register() call. Module singleton; it always uses the deps of
// the latest caller.

let latestDeps: PushDeps | null = null;
let registrationListeners: Promise<PluginListenerHandle[]> | null = null;

function ensureRegistrationListeners(
  plugin: PushNotificationsPlugin,
): Promise<PluginListenerHandle[]> {
  if (!registrationListeners) {
    let pending: Promise<PluginListenerHandle[]>;
    try {
      pending = Promise.all([
        plugin.addListener('registration', (token) => {
          if (latestDeps) void onRegistration(token?.value ?? '', latestDeps);
        }),
        plugin.addListener('registrationError', (error) =>
          warn('registration error', error?.error),
        ),
      ]);
    } catch (error) {
      pending = Promise.reject(error);
    }
    registrationListeners = pending;
    pending.catch(() => {
      if (registrationListeners === pending) registrationListeners = null;
    });
  }
  return registrationListeners;
}

/**
 * APNs gave this device a token. Same as the stored one: register it if this session has not
 * yet. Different: register the new, best-effort unregister the old, then store the new. Without
 * a session or a client entry the token is only stored (the next sync registers it).
 */
export async function onRegistration(token: string, deps: PushDeps): Promise<void> {
  if (!token) return;
  try {
    const stored = await readStoredPushToken();
    const session = await receivingSession(deps);
    if (session) {
      const ok = await registerOnce(session, token);
      // The old token is dropped on the server only once the new one is registered, so a failed
      // register never leaves the device with no row; the next sync registers the stored new one.
      if (ok && stored && stored !== token) {
        try {
          await unregisterPushDevice(session, stored);
        } catch (error) {
          warn('unregister_device of the old token failed', error);
        }
      }
    }
    if (stored !== token) await safeSet(KEYCHAIN_PUSH_TOKEN, token);
  } catch (error) {
    warn('registration handling failed', error);
  }
}

function tapDataOf(action: ActionPerformed | undefined): unknown {
  return action?.notification?.data ?? null;
}

/**
 * Adds the registration pair and the tap listener. Resolves to a detach function. Never rejects.
 */
export async function attachPushListeners(
  onTap: (data: unknown) => void,
  deps: PushDeps,
): Promise<() => Promise<void>> {
  latestDeps = deps;
  const plugin = (await loadPushPlugin())?.plugin;
  if (!plugin) return async () => {};

  let tapPending: Promise<PluginListenerHandle>;
  try {
    tapPending = plugin.addListener('pushNotificationActionPerformed', (action) => {
      try {
        onTap(tapDataOf(action));
      } catch (error) {
        warn('tap handler failed', error);
      }
    });
  } catch (error) {
    tapPending = Promise.reject(error);
  }
  const [registration, tapResult] = await Promise.allSettled([
    ensureRegistrationListeners(plugin),
    tapPending,
  ]);
  if (registration.status === 'rejected') warn('listener setup failed', registration.reason);
  if (tapResult.status === 'rejected') warn('tap listener setup failed', tapResult.reason);
  const handles: PluginListenerHandle[] = [];
  if (tapResult.status === 'fulfilled') handles.push(tapResult.value);

  let detached = false;
  return async () => {
    if (detached) return;
    detached = true;
    const removals: Promise<void>[] = [];
    for (const h of handles) {
      try {
        removals.push(h.remove());
      } catch {
        // Already gone.
      }
    }
    const shared = registrationListeners;
    registrationListeners = null;
    if (shared) {
      try {
        for (const h of await shared) removals.push(h.remove());
      } catch {
        // Never attached.
      }
    }
    await Promise.allSettled(removals);
  };
}

// ---- Permission --------------------------------------------------------------------

/** iOS notification permission; 'denied' when the plugin cannot be reached. */
export async function getPushPermission(): Promise<PushPermission> {
  const plugin = (await loadPushPlugin())?.plugin;
  if (!plugin) return 'denied';
  try {
    const { receive } = await plugin.checkPermissions();
    if (receive === 'granted') return 'granted';
    if (receive === 'denied') return 'denied';
    return 'prompt';
  } catch (error) {
    warn('checkPermissions failed', error);
    return 'denied';
  }
}

/** Asks iOS (the system dialog) and registers with APNs when granted. Client sessions only. */
export async function enablePush(deps: PushDeps): Promise<'granted' | 'denied'> {
  latestDeps = deps;
  const plugin = (await loadPushPlugin())?.plugin;
  if (!plugin) return 'denied';
  if (!(await receivingSession(deps))) return 'denied';
  try {
    const { receive } = await plugin.requestPermissions();
    if (receive !== 'granted') return 'denied';
    await ensureRegistrationListeners(plugin);
    await plugin.register();
    return 'granted';
  } catch (error) {
    warn('enable failed', error);
    return 'denied';
  }
}

// Serialized: the start sync and a session-change sync never interleave.
let syncChain: Promise<void> = Promise.resolve();

async function runSync(deps: PushDeps): Promise<void> {
  if (!isHubPushAvailable()) return;
  const session = await receivingSession(deps);
  if (!session) return;
  const stored = await readStoredPushToken();
  if (stored) await registerOnce(session, stored);

  const plugin = (await loadPushPlugin())?.plugin;
  if (!plugin) return;
  try {
    if ((await getPushPermission()) !== 'granted') return;
    await ensureRegistrationListeners(plugin);
    await plugin.register();
  } catch (error) {
    warn('register failed', error);
  }
}

/**
 * At start and on every session change to non-null. With a client entry, the Keychain token is
 * registered under the session whatever the permission; then, with permission, register()
 * refreshes the token (its `registration` event goes through `onRegistration`).
 */
export function syncPush(deps: PushDeps): Promise<void> {
  latestDeps = deps;
  const next = syncChain
    .then(() => runSync(deps))
    .catch((error: unknown) => {
      warn('sync failed', error);
    });
  syncChain = next;
  return next;
}

/** Logout: stops APNs delivery to this install. Never rejects. */
export async function unregisterLocalPush(): Promise<void> {
  const plugin = (await loadPushPlugin())?.plugin;
  if (!plugin) return;
  try {
    await plugin.unregister();
  } catch (error) {
    warn('unregister failed', error);
  }
}

// ---- Pre-prompt --------------------------------------------------------------------

export function shouldShowPrePrompt(
  permission: PushPermission,
  snoozedUntil: number | null,
  now: number,
): boolean {
  if (permission !== 'prompt') return false;
  return snoozedUntil === null || snoozedUntil <= now;
}

export function readPrePromptSnooze(): number | null {
  try {
    const raw = window.localStorage.getItem(PRE_PROMPT_SNOOZE_KEY);
    if (raw === null) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/** "Agora não" and any dismissal: quiet for 7 days. */
export function snoozePrePrompt(now: number): void {
  try {
    window.localStorage.setItem(PRE_PROMPT_SNOOZE_KEY, String(now + PRE_PROMPT_SNOOZE_MS));
  } catch {
    // Storage blocked: the sheet may come back next launch, nothing worse.
  }
}

export function resetPushForTests(): void {
  store = null;
  pluginModule = null;
  registeredFor = null;
  registered.clear();
  latestDeps = null;
  registrationListeners = null;
  syncChain = Promise.resolve();
}
