import { sanitizeExternalUrl } from '../../lib/security';

/** Downloads through a temporary anchor. A URL that does not sanitize to http(s) does nothing. */
export function downloadFile(url: string): void {
  const href = sanitizeExternalUrl(url);
  if (href === '#') return;
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  a.download = '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function openInNewTab(url: string): void {
  const href = sanitizeExternalUrl(url);
  if (href === '#') return;
  window.open(href, '_blank', 'noopener');
}
