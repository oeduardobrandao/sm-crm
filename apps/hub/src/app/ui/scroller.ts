// The one place that touches the app page's scroll. In app mode the scroller is
// document.body, not the window: the Hub inherits the CRM globals (apps/crm/style.css
// sets `html, body { height: 100dvh }` and `overflow-x: hidden` on html, body and #root),
// so the window never scrolls and body does. Body stays the scroller on purpose: the
// body overflow locks of sheets and the lightbox rely on it. If a device shows
// otherwise, fix it here and nowhere else.
function scroller(): HTMLElement {
  return document.body;
}

export function getScrollY(): number {
  return scroller().scrollTop || 0;
}

export function scrollToY(y: number): void {
  scroller().scrollTop = y;
}

export function scrollHeight(): number {
  return scroller().scrollHeight;
}

export function scrollToBottom(): void {
  scrollToY(scrollHeight());
}

export function viewportHeight(): number {
  return scroller().clientHeight;
}

/** Passive scroll listener on the scroller; returns the unsubscribe. */
export function onScroll(cb: () => void): () => void {
  const el = scroller();
  el.addEventListener('scroll', cb, { passive: true });
  return () => el.removeEventListener('scroll', cb);
}
