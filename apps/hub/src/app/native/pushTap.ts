import { hubPathOf } from '../../lib/accountHubs';
import type { HubAccountHubs } from '../../types';
import { HUB_APP_ENTRY_PATH, holdPushTap } from '../mode';

// A tap on a Mesaas Hub push (hub-push-cron payload `{ cliente_id, path, event_id }`). The tap
// is parked in sessionStorage before routing: with a deploy pending, the silent update turns the
// navigation into a full `location.assign`, and a tap caught right before a reload must still be
// routed (once) by the next boot. The park is cleared synchronously right after the navigate is
// issued, never after awaiting it.

export const PUSH_TAP_KEY = 'mesaas:hub-app-push-tap';
export const PUSH_TAP_TTL_MS = 600_000;

export interface PushTap {
  clienteId: number;
  path: string;
  at: number;
}

// Relative Hub path: segments of [A-Za-z0-9_-], an optional plain query. No dot, slash prefix,
// scheme, escape, backslash, space or fragment can pass.
const TAP_PATH = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*(\?[A-Za-z0-9_=&-]*)?$/;

const isSafePath = (path: string) => path === '' || TAP_PATH.test(path);

function clienteIdOf(value: unknown): number | null {
  let n: number;
  if (typeof value === 'number') n = value;
  else if (typeof value === 'string' && /^\d+$/.test(value)) n = Number(value);
  else return null;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function parsePushTap(data: unknown, now: number): PushTap | null {
  if (data === null || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  const clienteId = clienteIdOf(record.cliente_id);
  const path = record.path === undefined || record.path === null ? '' : record.path;
  if (clienteId === null || typeof path !== 'string' || !isSafePath(path)) return null;
  return { clienteId, path, at: now };
}

/** `<hubBase>/<path>`, or null when the path is unsafe or would leave the Hub base. */
export function hubTapTarget(hubBase: string, path: string): string | null {
  if (!isSafePath(path)) return null;
  if (path === '') return hubBase;
  const target = `${hubBase}/${path}`;
  try {
    const resolved = new URL(target, 'https://hub.invalid');
    if (resolved.origin !== 'https://hub.invalid') return null;
    if (!resolved.pathname.startsWith(`${hubBase}/`)) return null;
  } catch {
    return null;
  }
  return target;
}

export function parkPushTap(t: PushTap): void {
  try {
    window.sessionStorage.setItem(PUSH_TAP_KEY, JSON.stringify(t));
  } catch {
    // Storage blocked: the tap is still routed now, only a reload would lose it.
  }
}

export function clearParkedTap(): void {
  try {
    window.sessionStorage.removeItem(PUSH_TAP_KEY);
  } catch {
    // Nothing stored.
  }
}

/** The parked tap when it is valid and younger than the TTL; anything else is cleared. */
export function readParkedTap(now: number): PushTap | null {
  let raw: string | null;
  try {
    raw = window.sessionStorage.getItem(PUSH_TAP_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    clearParkedTap();
    return null;
  }
  const record = (parsed ?? {}) as Record<string, unknown>;
  const at = record.at;
  const tap =
    typeof at === 'number' && Number.isFinite(at)
      ? parsePushTap({ cliente_id: record.clienteId, path: record.path }, at)
      : null;
  if (!tap || now - tap.at > PUSH_TAP_TTL_MS || tap.at - now > PUSH_TAP_TTL_MS) {
    clearParkedTap();
    return null;
  }
  return tap;
}

export interface PushTapDeps {
  getSession(): string | null;
  /** `false`: the cached answer (may reject when there is none); `true`: one fresh fetch. */
  hubs(fresh: boolean): Promise<HubAccountHubs>;
  navigate(to: string, state?: unknown): void;
}

async function findHubBase(t: PushTap, deps: PushTapDeps, fresh: boolean): Promise<string | null> {
  try {
    const answer = await deps.hubs(fresh);
    for (const hub of answer?.hubs ?? []) {
      if (hub.cliente_id !== t.clienteId) continue;
      const base = hubPathOf(hub);
      if (base) return base;
    }
  } catch {
    // Not cached, or offline: counts as missing.
  }
  return null;
}

/**
 * Routes a tap as a PUSH: the Hub of `cliente_id` from the cached Hubs list, else one fresh
 * fetch; a Hub that is missing, paused or unavailable lands on Seus Hubs (`fromHub`, no
 * auto-skip). Without a session the tap is dropped. Never rejects; the park is always cleared.
 */
export async function routePushTap(t: PushTap, deps: PushTapDeps): Promise<void> {
  try {
    if (!deps.getSession()) return;
    const base = (await findHubBase(t, deps, false)) ?? (await findHubBase(t, deps, true));
    // The session may have ended while the list loaded.
    if (!deps.getSession()) return;
    const target = base ? (hubTapTarget(base, t.path) ?? base) : null;
    try {
      if (target) deps.navigate(target);
      else deps.navigate(HUB_APP_ENTRY_PATH, { fromHub: true });
    } catch {
      // A router failure must not keep the tap parked (it would route again next boot).
    }
  } catch {
    // Never reaches a page.
  } finally {
    clearParkedTapIf(t);
  }
}

/** Clears the park only while it still holds `t`: a tap parked meanwhile is the next to route. */
function clearParkedTapIf(t: PushTap): void {
  try {
    const raw = window.sessionStorage.getItem(PUSH_TAP_KEY);
    if (raw === null) return;
    const parked = JSON.parse(raw) as Partial<PushTap> | null;
    if (
      parked &&
      (parked.at !== t.at || parked.clienteId !== t.clienteId || parked.path !== t.path)
    ) {
      return;
    }
  } catch {
    // Unreadable entry: clearing it is the safe side.
  }
  clearParkedTap();
}

export interface TapRouterDeps extends Omit<PushTapDeps, 'navigate'> {
  /** May return the router's navigation promise: the tap is held until it settles. */
  navigate(to: string, state?: unknown): unknown;
}

/**
 * Routes taps as they come (received or parked). Each tap holds the push-tap signal from the
 * moment it is handed over (synchronously, before any await) until its navigation settles, or
 * PUSH_TAP_HOLD_MS after it was handed over (restarted when the navigate is issued), so Seus Hubs
 * never auto-skips over it and an offline lookup never holds forever. A newer
 * tap supersedes an older one still looking up its Hub: the older one skips its navigate (a
 * detached parked tap that resolves late, back online, never pulls the person away).
 */
export function createTapRouter(deps: TapRouterDeps): (t: PushTap) => Promise<void> {
  let latest = 0;
  return (t) => {
    const hold = holdPushTap();
    const id = (latest += 1);
    let settled: unknown;
    const routed = routePushTap(t, {
      getSession: deps.getSession,
      hubs: deps.hubs,
      navigate(to, state) {
        if (id !== latest) return;
        hold.issued();
        settled = state === undefined ? deps.navigate(to) : deps.navigate(to, state);
      },
    });
    return routed.then(() => Promise.resolve(settled)).then(hold.release, hold.release);
  };
}
