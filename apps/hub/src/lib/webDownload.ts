import { sanitizeExternalUrl } from './security';

/**
 * The browser's file download: a temporary `<a download target=_blank>` clicked once, the same
 * anchor MarcaPage and the PDF links render. `download` only names a same-origin file; a
 * cross-origin URL opens in a new tab instead, as those links do today. React-free (the app's
 * `saveFiles` reaches it from the entry chunk). A URL that is neither http(s) nor `blob:` is
 * refused.
 */
export function downloadViaAnchor(url: string, filename: string): void {
  const href = url.trim().toLowerCase().startsWith('blob:') ? url.trim() : sanitizeExternalUrl(url);
  if (href === '#') return;
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
  }
}
