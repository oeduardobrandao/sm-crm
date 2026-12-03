/**
 * App mode: the Hub running as the Mesaas Hub app (the Capacitor shell, or a tab that entered
 * through `/hub/app`). A normal Hub link never reports it. Read inside functions only, never at
 * module scope: the flag is set by `appBoot.ts` after other modules may already be evaluated.
 */

export const HUB_APP_ENTRY_PATH = '/hub/app';
export const HUB_APP_FLAG_KEY = 'mesaas:hub-app-mode';

const HUB_NATIVE_PLUGIN = 'MesaasHubNative';

type CapacitorWindow = {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: Record<string, unknown>;
    PluginHeaders?: { name?: unknown }[];
  };
};

// "Native" alone is not enough: the staff app (plugin MesaasNative) shares this origin and may load a Hub link.
export function isHubAppNative(): boolean {
  try {
    const cap = (window as unknown as CapacitorWindow).Capacitor;
    if (cap?.isNativePlatform?.() !== true) return false;
    if (cap.Plugins?.[HUB_NATIVE_PLUGIN]) return true;
    const headers = cap.PluginHeaders;
    return Array.isArray(headers) && headers.some((h) => h?.name === HUB_NATIVE_PLUGIN);
  } catch {
    return false;
  }
}

// Memory copy of the entry: keeps app mode on for this page load when storage is blocked.
let entered = false;

export function resetAppModeForTests(): void {
  entered = false;
}

export function isHubAppMode(): boolean {
  if (entered || isHubAppNative()) return true;
  try {
    return window.sessionStorage.getItem(HUB_APP_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

export function enterAppModeFromPath(pathname: string): void {
  if (pathname !== HUB_APP_ENTRY_PATH && !pathname.startsWith(`${HUB_APP_ENTRY_PATH}/`)) return;
  entered = true;
  try {
    window.sessionStorage.setItem(HUB_APP_FLAG_KEY, '1');
  } catch {
    // Storage blocked: `entered` still holds app mode until the page reloads.
  }
}

// queries.ts cannot import the router (it is created after them), so main.tsx registers this.
let registeredNavigator: ((to: string, state?: unknown) => void) | null = null;

export function setAppNavigator(fn: ((to: string, state?: unknown) => void) | null): void {
  registeredNavigator = fn;
}

export function appNavigate(to: string, state?: unknown): void {
  registeredNavigator?.(to, state);
}

// A push tap being routed (native shell only). Set synchronously when a tap is received or a
// parked tap is consumed, before any await, and released when its navigation settles, or
// PUSH_TAP_HOLD_MS after it was created (a Hub lookup that never resolves, offline, never holds
// forever), a bound that restarts when the navigate is issued. A navigate issued after the bound
// still navigates; it just no longer holds. While it is held, Seus Hubs does not auto-skip:
// on a cold start the skip's later replace would interrupt the tap's PUSH to a lazy route.
// Subscribable so Seus Hubs re-evaluates the skip when the hold ends without a navigation.

export const PUSH_TAP_HOLD_MS = 8_000;

let tapHolds = 0;
// Sticky for the page load once a tap issued its navigate: the router commits its state in a
// transition, so a release on the navigate promise can come before React shows the new route.
let tapNavigated = false;
const tapListeners = new Set<() => void>();

function emitTapHold(): void {
  for (const fn of [...tapListeners]) {
    try {
      fn();
    } catch {
      // A listener never breaks the release.
    }
  }
}

export interface PushTapHold {
  /** Restarts the bound from now: call once the navigate is issued. */
  issued(): void;
  /** Idempotent. */
  release(): void;
}

export function holdPushTap(): PushTapHold {
  let released = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let navigated = false;
  tapHolds += 1;
  emitTapHold();
  const release = () => {
    if (released) return;
    released = true;
    if (timer !== null) clearTimeout(timer);
    tapHolds -= 1;
    emitTapHold();
  };
  timer = setTimeout(release, PUSH_TAP_HOLD_MS);
  return {
    issued() {
      if (navigated) return;
      navigated = true;
      // After the bound the navigate still goes out and still counts as navigated; only the hold
      // is not taken again.
      if (!released) {
        if (timer !== null) clearTimeout(timer);
        timer = setTimeout(release, PUSH_TAP_HOLD_MS);
      }
      if (!tapNavigated) {
        tapNavigated = true;
        emitTapHold();
      }
    },
    release,
  };
}

export function isPushTapInProgress(): boolean {
  return tapHolds > 0;
}

/** Seus Hubs' auto-skip stands down: a tap is being routed, or one already navigated this run. */
export function pushTapBlocksAutoSkip(): boolean {
  return tapHolds > 0 || tapNavigated;
}

export function subscribePushTap(fn: () => void): () => void {
  tapListeners.add(fn);
  return () => {
    tapListeners.delete(fn);
  };
}

export function resetPushTapForTests(): void {
  tapHolds = 0;
  tapNavigated = false;
  emitTapHold();
}
