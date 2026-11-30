/**
 * The app's one session (not per Hub link, not the account session). Reads are sync over an
 * in-memory copy filled by `loadAppSession()` at boot, so the backing store can later become
 * the iOS Keychain (async) without touching any reader.
 */

export const HUB_APP_SESSION_KEY = 'mesaas:hub-app-session';

let current: string | null = null;

export async function loadAppSession(): Promise<void> {
  try {
    const stored = window.localStorage.getItem(HUB_APP_SESSION_KEY);
    current = stored && stored !== '' ? stored : null;
  } catch {
    current = null;
  }
}

export function getAppSession(): string | null {
  return current;
}

export function setAppSession(token: string): void {
  current = token;
  try {
    window.localStorage.setItem(HUB_APP_SESSION_KEY, token);
  } catch {
    // Storage unavailable: the session lives only until the next reload.
  }
}

export function clearAppSession(): void {
  const mine = current;
  current = null;
  try {
    // Another tab may have signed in again: only remove what this tab held.
    if (mine !== null && window.localStorage.getItem(HUB_APP_SESSION_KEY) === mine) {
      window.localStorage.removeItem(HUB_APP_SESSION_KEY);
    }
  } catch {
    // Nothing stored, nothing to clear.
  }
}

export function resetAppSessionForTests(): void {
  current = null;
}
