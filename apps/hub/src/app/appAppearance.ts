/**
 * App mode appearance, set once at boot on <html>: `data-hub-app`, and `data-theme="dark"`
 * while the system is dark. The app follows the system only, so it never reads or writes the
 * web Hub's stored theme choice. The caller gates this on app mode.
 */

const DARK_QUERY = '(prefers-color-scheme: dark)';

function darkQuery(): MediaQueryList | null {
  try {
    return typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null;
  } catch {
    return null;
  }
}

export function isAppDark(): boolean {
  return darkQuery()?.matches === true;
}

/** Calls `cb` on every system dark mode change; returns the unsubscribe. Writes nothing. */
export function subscribeAppDark(cb: (dark: boolean) => void): () => void {
  const mql = darkQuery();
  const onChange = (e: { matches: boolean }) => cb(e.matches);
  mql?.addEventListener?.('change', onChange);
  return () => mql?.removeEventListener?.('change', onChange);
}

export function installAppAppearance(): () => void {
  const html = document.documentElement;
  const apply = (dark: boolean) => {
    if (dark) html.setAttribute('data-theme', 'dark');
    else html.removeAttribute('data-theme');
  };
  html.setAttribute('data-hub-app', '');
  const mql = darkQuery();
  apply(mql?.matches === true);
  const onChange = (e: { matches: boolean }) => apply(e.matches);
  mql?.addEventListener?.('change', onChange);
  return () => {
    mql?.removeEventListener?.('change', onChange);
    html.removeAttribute('data-hub-app');
    html.removeAttribute('data-theme');
  };
}
