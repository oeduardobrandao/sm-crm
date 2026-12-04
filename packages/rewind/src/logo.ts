// The subject's logo (the workspace logo on the agency rewind, the client's photo on a client
// rewind: `subject.logo_url`). Only https URLs are used. Both the player and the share card load
// it in CORS mode (crossOrigin "anonymous"), so the browser never caches a non-CORS copy that
// would later taint the share canvas; a logo that does not load falls back to the initials.

/** The logo URL if it is a plain https URL, else null. */
export function safeLogoUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

/** Loads the logo for the canvas, CORS-safe; null when it fails or takes longer than `timeoutMs`. */
export function loadLogoImage(url: string, timeoutMs = 4000): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') return resolve(null);
    const img = new Image();
    let done = false;
    const finish = (value: HTMLImageElement | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => finish(img.naturalWidth > 0 ? img : null);
    img.onerror = () => finish(null);
    img.src = url;
  });
}
