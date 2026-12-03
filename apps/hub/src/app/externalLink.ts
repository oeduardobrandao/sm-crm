import { sanitizeExternalUrl } from '../lib/security';
import { getHubNative } from './hubNative';
import { isHubAppNative } from './mode';

/**
 * The only way out of the app to another site, and the only file under src/app/ allowed
 * `'_blank'` and `window.open` (noWebFileTricks.test.ts). In the Mesaas Hub shell a `_blank`
 * click has no defined behaviour (Safari, the web view itself, or nothing), so links go through
 * the plugin's `openUrl` (Safari), https only. React-free; never throws.
 */
export function openExternal(url: string): void {
  const href = sanitizeExternalUrl(url);
  if (href === '#') return;
  if (isHubAppNative()) {
    if (!/^https:\/\//i.test(href)) return;
    try {
      const plugin = getHubNative();
      // Called on the proxy, never returned or awaited as an object (it answers `then`).
      plugin?.openUrl({ url: href }).catch(() => {});
    } catch {
      // A broken bridge never breaks the page.
    }
    return;
  }
  window.open(href, '_blank', 'noopener,noreferrer');
}

/**
 * Props for an outside link (`<a {...externalLinkProps(url)}>`): a sanitized `href`, the
 * browser's new tab (`target`/`rel`), and in the shell a click that opens through `openExternal`
 * instead of following the anchor.
 */
export function externalLinkProps(url: string): {
  href: string;
  target: '_blank';
  rel: 'noopener noreferrer';
  onClick: (e: { preventDefault(): void }) => void;
} {
  return {
    href: sanitizeExternalUrl(url),
    target: '_blank',
    rel: 'noopener noreferrer',
    onClick: (e) => {
      if (!isHubAppNative()) return;
      e.preventDefault();
      openExternal(url);
    },
  };
}
