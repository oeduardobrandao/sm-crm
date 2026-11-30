import { supabase } from '@/lib/supabase';

/**
 * "Ver como cliente": a team member opens the client's Hub in a read-only team session.
 *
 * The key and the record shape duplicate the Hub's (`apps/hub/src/lib/hubSession.ts`,
 * `HUB_ACCOUNT_SESSION_KEY` / `HubAccountSession`). Both sides pin the literal in a test;
 * change them together.
 *
 * The session token never goes into a query string, a log, an analytics event, an error
 * message or a toast. Same origin (production): only `localStorage`. Other origin: only in a dev
 * build, through the URL fragment, which the Hub strips on load; a production build refuses it.
 */
export const HUB_ACCOUNT_SESSION_KEY = 'mesaas:hub-account-session';

/**
 * Mirror of the Hub's `HUB_APP_FLAG_KEY` (`apps/hub/src/app/mode.ts`), pinned by a test on both
 * sides. A tab opened with `window.open` from a tab that visited `/hub/app` clones its
 * sessionStorage, so the flag is removed from the new tab: it must open as the web Hub.
 */
export const HUB_APP_MODE_FLAG_KEY = 'mesaas:hub-app-mode';

type HubAccountRecord = { token: string; source: 'crm' | 'login'; crmUserId?: string };

/**
 * Dev only: the CRM (:5173) does not serve the Hub (:5175), so the Hub link is rewritten to the
 * Hub dev origin, which also makes the handoff cross-origin (fragment instead of storage). A
 * production build returns the URL untouched (same origin, localStorage).
 */
export function resolveHubOpenUrl(hubUrl: string): string {
  if (!import.meta.env.DEV) return hubUrl;
  try {
    const url = new URL(hubUrl);
    const override = import.meta.env.VITE_HUB_DEV_ORIGIN as string | undefined;
    const target = override ? new URL(override) : new URL(`${url.protocol}//${url.hostname}:5175`);
    url.protocol = target.protocol;
    url.host = target.host;
    return url.toString();
  } catch {
    return hubUrl;
  }
}

/** The browser blocked the blank tab (popup blocker). The caller shows a toast. */
export class PopupBlockedError extends Error {
  constructor() {
    super('popup_blocked');
    this.name = 'PopupBlockedError';
  }
}

export function newStaffToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256Hex(s: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Call this directly inside the click handler: the blank tab has to open synchronously, or a
 * popup blocker (Safari especially) drops it after the await.
 */
export async function openHubAsStaff(hubUrl: string, crmUserId: string): Promise<void> {
  const tab = window.open('', '_blank');
  if (!tab) throw new PopupBlockedError();
  try {
    tab.sessionStorage.removeItem(HUB_APP_MODE_FLAG_KEY);
  } catch {
    // Storage blocked or the tab is cross-origin: nothing was cloned that this could remove.
  }

  try {
    let url = resolveHubOpenUrl(hubUrl);
    const sameOrigin = new URL(url).origin === window.location.origin;
    // Decided before the session is created: a production build never puts a session token in a
    // URL, and a refused open must not leave an unused session counting against the cap.
    if (!sameOrigin && !import.meta.env.DEV) throw new Error('hub_cross_origin');

    const token = newStaffToken();
    const { error } = await supabase.rpc('hub_staff_session_start', {
      p_session_hash: await sha256Hex(token),
    });
    if (error) throw error;

    if (sameOrigin) {
      const record: HubAccountRecord = { token, source: 'crm', crmUserId };
      window.localStorage.setItem(HUB_ACCOUNT_SESSION_KEY, JSON.stringify(record));
    } else if (import.meta.env.DEV) {
      // Dev only, gated here too so a production build drops it (the guard above already threw).
      url = `${url.split('#')[0]}#staff=${token}`;
    }
    // `noopener` cannot be passed to the blank window.open (it would return null).
    tab.opener = null;
    tab.location.replace(url);
  } catch (err) {
    tab.close();
    throw err;
  }
}

/**
 * Removes the record this CRM wrote when it belongs to another user (or to nobody). A client's
 * own login record (`source: 'login'`) is never touched.
 */
export function clearStaffSessionRecord(exceptUserId?: string): void {
  try {
    const raw = window.localStorage.getItem(HUB_ACCOUNT_SESSION_KEY);
    if (raw === null) return;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;
    const { source, crmUserId } = parsed as Record<string, unknown>;
    if (source !== 'crm') return;
    if (exceptUserId !== undefined && crmUserId === exceptUserId) return;
    window.localStorage.removeItem(HUB_ACCOUNT_SESSION_KEY);
  } catch {
    // Storage blocked or unparseable: nothing this CRM could have written.
  }
}
