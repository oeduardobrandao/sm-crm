import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';

interface Props {
  open: boolean;
  /** Accessible name of the dialog. */
  label: string;
  /**
   * Back, Escape or the close button asked to close. Return `false` to refuse: after a
   * Back the frame then pushes its entry again, so the next Back still targets it.
   */
  onRequestClose: () => boolean | void;
  /** Row of controls under the media (the notes buttons). */
  toolbar?: ReactNode;
  children: ReactNode;
}

const MARK = 'hubViewerFrame';
let nextToken = 1;

/**
 * The full-screen black frame the app's viewers share. Opening focuses the close button,
 * locks the body scroll and pushes a history entry so the browser Back closes it; closing
 * from inside (button, Escape, the parent) pops that entry, only while it is still the
 * current one.
 *
 * Kit sheets opened above the frame push their own entries through the router. A pop that
 * lands back on the frame's entry, or on another entry above it (a confirm closing onto the
 * sheet under it), is one of those sheets closing, not the frame: it is ignored.
 */
export function HubViewerFrame({ open, label, onRequestClose, toolbar, children }: Props) {
  const { t } = useTranslation('hubApp');
  const pushed = useRef(false);
  const request = useRef(onRequestClose);
  request.current = onRequestClose;
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const token = nextToken++;
    /** Router slot index of the entry under the frame's (the frame's entry copies it). */
    let baseIdx: number | null = null;
    let cancelled = false;
    const push = () => {
      const state = (window.history.state ?? {}) as Record<string, unknown>;
      baseIdx = typeof state.idx === 'number' ? state.idx : null;
      window.history.pushState({ ...state, [MARK]: token }, '');
      pushed.current = true;
    };
    // The push is deferred to a microtask and cancelled by cleanup: under StrictMode the effect
    // runs, cleans up and runs again, and a push + async back() pair would let the queued
    // popstate close the viewer right after it opened.
    queueMicrotask(() => {
      if (!cancelled) push();
    });
    const onPop = (e: PopStateEvent) => {
      // The landed entry comes from the event, not from history.state: a sheet above the
      // frame closing lands on the frame's own entry (marked) or on another sheet's entry
      // (a higher router index than the one the frame sits on).
      const state = e.state as Record<string, unknown> | null;
      if (state && state[MARK] === token) return;
      if (baseIdx !== null && typeof state?.idx === 'number' && state.idx > baseIdx) return;
      pushed.current = false;
      if (request.current() === false && !cancelled) push();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // A sheet above the frame (Radix) took this Escape for itself.
      if (e.defaultPrevented) return;
      request.current();
    };
    window.addEventListener('popstate', onPop);
    document.addEventListener('keydown', onKey);
    return () => {
      cancelled = true;
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('popstate', onPop);
      document.removeEventListener('keydown', onKey);
      // Closed from inside (button, Escape, parent): drop the entry we pushed. Only when the
      // current entry is still ours: after a route navigation the state is the new page's, and
      // back() would undo that navigation.
      if (pushed.current) {
        pushed.current = false;
        const state = window.history.state as Record<string, unknown> | null;
        if (state?.[MARK]) window.history.back();
      }
      previous?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div className="hub-app-viewer phone-kit" role="dialog" aria-modal="true" aria-label={label}>
      {children}
      {toolbar && <div className="hub-app-viewer__toolbar">{toolbar}</div>}
      <button
        ref={closeRef}
        type="button"
        className="hub-app-viewer__close"
        aria-label={t('viewer.close')}
        onClick={() => request.current()}
      >
        <X size={22} aria-hidden="true" />
      </button>
    </div>,
    document.body,
  );
}
