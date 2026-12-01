import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { sanitizeExternalUrl } from '../../lib/security';

interface Props {
  src: string;
  alt: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const MARK = 'hubImageViewer';

/**
 * One image, full screen. Opening pushes a history entry so the browser Back closes it;
 * closing by the button or Escape pops that entry. Pinch uses the browser's own zoom.
 */
export function HubImageViewer({ src, alt, open, onOpenChange }: Props) {
  const { t } = useTranslation('hubApp');
  const pushed = useRef(false);
  const onChange = useRef(onOpenChange);
  onChange.current = onOpenChange;

  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // The push is deferred to a microtask and cancelled by cleanup: under StrictMode the effect
    // runs, cleans up and runs again, and a push + async back() pair would let the queued
    // popstate close the viewer right after it opened.
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      window.history.pushState({ ...(window.history.state ?? {}), [MARK]: true }, '');
      pushed.current = true;
    });
    const onPop = () => {
      pushed.current = false;
      onChange.current(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onChange.current(false);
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
        if (window.history.state?.[MARK]) window.history.back();
      }
      previous?.focus?.();
    };
  }, [open]);

  const href = sanitizeExternalUrl(src);
  if (!open || href === '#') return null;
  return createPortal(
    <div className="hub-app-viewer phone-kit" role="dialog" aria-modal="true" aria-label={alt}>
      <img className="hub-app-viewer__img" src={href} alt={alt} />
      <button
        ref={closeRef}
        type="button"
        className="hub-app-viewer__close"
        aria-label={t('viewer.close')}
        onClick={() => onOpenChange(false)}
      >
        <X size={22} aria-hidden="true" />
      </button>
    </div>,
    document.body,
  );
}
