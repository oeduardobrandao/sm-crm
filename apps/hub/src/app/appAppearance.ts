/**
 * App mode appearance, set once at boot on <html>: `data-hub-app`, and `data-theme="dark"`
 * while the system is dark. The app follows the system only, so it never reads or writes the
 * web Hub's stored theme choice. It also appends `viewport-fit=cover` to the viewport meta, so
 * `env(safe-area-inset-*)` is not 0 in the shell (`contentInset: 'never'`); the web Hub's meta is
 * untouched. The caller gates this on app mode.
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

const VIEWPORT_FIT = 'viewport-fit=cover';

// Installs are counted so a repeated install never captures the already-changed content as the
// original, and only the last cleanup restores it.
let viewportInstalls = 0;
let viewportOriginal: string | null = null;

function viewportMeta(): HTMLMetaElement | null {
  return document.head?.querySelector<HTMLMetaElement>('meta[name="viewport"]') ?? null;
}

function installViewportFit(): () => void {
  viewportInstalls += 1;
  if (viewportInstalls === 1) {
    const meta = viewportMeta();
    viewportOriginal = meta ? meta.getAttribute('content') : null;
    if (meta && viewportOriginal !== null) {
      const parts = viewportOriginal
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      if (!parts.some((p) => p.replace(/\s+/g, '') === VIEWPORT_FIT)) {
        meta.setAttribute('content', [...parts, VIEWPORT_FIT].join(', '));
      }
    }
  }
  let done = false;
  return () => {
    if (done) return;
    done = true;
    viewportInstalls -= 1;
    if (viewportInstalls > 0) return;
    const meta = viewportMeta();
    if (meta && viewportOriginal !== null) meta.setAttribute('content', viewportOriginal);
    viewportOriginal = null;
  };
}

export function installAppAppearance(): () => void {
  const html = document.documentElement;
  const uninstallViewport = installViewportFit();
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
    uninstallViewport();
  };
}
