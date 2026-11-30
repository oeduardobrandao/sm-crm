import { useEffect, useState } from 'react';
import { clampAccentForLight, readableOnDark, readablePrimary } from '../../theme';
import { isAppDark } from '../appAppearance';

// Same query as appAppearance.ts; that module owns the <html> attributes, this one only reads.
const DARK_QUERY = '(prefers-color-scheme: dark)';

/** Tracks the system dark mode. Writes nothing on the document. */
export function useAppDark(): boolean {
  const [dark, setDark] = useState(isAppDark);
  useEffect(() => {
    let mql: MediaQueryList | null = null;
    try {
      mql = typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null;
    } catch {
      mql = null;
    }
    if (!mql) return;
    const onChange = (e: { matches: boolean }) => setDark(e.matches);
    setDark(mql.matches);
    mql.addEventListener?.('change', onChange);
    return () => mql?.removeEventListener?.('change', onChange);
  }, []);
  return dark;
}

/** Sets (or removes, for a null brand color) the per-Hub tint on <html>. */
export function applyAppTint(brandColor: string | null, dark: boolean): void {
  const style = document.documentElement.style;
  if (!brandColor) {
    style.removeProperty('--hub-app-tint');
    style.removeProperty('--hub-app-on-tint');
    return;
  }
  const { primary, fg } = dark
    ? readableOnDark(brandColor)
    : readablePrimary(clampAccentForLight(brandColor));
  style.setProperty('--hub-app-tint', primary);
  style.setProperty('--hub-app-on-tint', fg);
}
