import { downloadViaAnchor } from '../lib/webDownload';
import { getHubNative, hasHubNativeMethod } from './hubNative';
import { isHubAppNative } from './mode';

/**
 * - `shared`: the app's share sheet finished (Save Image, Save Video, Save to Files...).
 * - `cancelled`: the person closed the sheet. Never an error, so never a toast.
 * - `saved`: the browser got its download (or there was nothing to save).
 */
export type SaveOutcome = 'shared' | 'cancelled' | 'saved';

/**
 * Saves files the one way each place can. In the Mesaas Hub shell the Swift side downloads the
 * https URLs itself and opens the share sheet with them, under these names (no bytes cross the
 * bridge; the one exception is an image the page drew itself, passed as a `data:image/png` or
 * `data:image/jpeg` base64 URL, which binaries built before the Rewind PR refuse, and there is no byte progress: it resolves when the sheet closes, so app buttons show
 * an indeterminate "Preparando..." meanwhile). In a browser it runs `opts.web` when given (a
 * download that needs its own fetch, like the post zip), else one anchor download per item.
 *
 * Rejects on failure (the native download refused, a broken bridge, `opts.web` failing): the
 * caller toasts. It is the one native helper allowed to reject into a page. React-free.
 */
export async function saveFiles(
  items: { url: string; filename: string }[],
  opts?: { web?: () => Promise<unknown> },
): Promise<SaveOutcome> {
  if (items.length === 0) return 'saved';
  // A shell binary without shareFiles takes the browser path, like calendar.ts.
  if (isHubAppNative() && hasHubNativeMethod('shareFiles')) {
    const plugin = getHubNative();
    if (!plugin) throw new Error('Mesaas Hub bridge unavailable');
    // Called on the proxy, never returned or awaited as an object (it answers `then`).
    const result = await plugin.shareFiles({
      files: items.map(({ url, filename }) => ({ url, filename })),
    });
    return result?.completed ? 'shared' : 'cancelled';
  }
  if (opts?.web) {
    await opts.web();
    return 'saved';
  }
  for (const { url, filename } of items) downloadViaAnchor(url, filename);
  return 'saved';
}

const HAS_EXTENSION = /\.[A-Za-z0-9]{1,8}$/;

/**
 * A file name for the share sheet or the download: `/`, `\` and `:` stripped, and the URL's own
 * extension added when the name has none ("Manual da marca" from ".../abc.pdf" becomes
 * "Manual da marca.pdf"), since iOS picks what it offers (Save Image, Save Video) by it.
 */
export function fileNameFor(name: string, url: string): string {
  const clean = name.replace(/[/\\:]/g, '').trim();
  if (HAS_EXTENSION.test(clean)) return clean;
  let ext = '';
  try {
    const last = new URL(url).pathname.split('/').pop() ?? '';
    ext = /\.([A-Za-z0-9]{1,8})$/.exec(last)?.[1] ?? '';
  } catch {
    ext = '';
  }
  return ext ? `${clean}.${ext}` : clean;
}
