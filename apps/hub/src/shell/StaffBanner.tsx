import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

/** Height of the one-line strip, used until the real height is measured (and without a ResizeObserver). */
export const STAFF_BANNER_MIN_HEIGHT = 40;

/**
 * Team mode strip, always visible: `fixed` at the top, full width on a phone and after the 240px
 * sidebar on desktop (the sidebar and the phone header are fixed siblings, so nothing traps it).
 * Below the sidebar (z-30) and dialogs, above the content. The text wraps to two lines on a
 * phone, so the real height is measured with a ResizeObserver and reported through `onHeight`;
 * the shell reserves it with `--hub-staff-h`.
 */
export function StaffBanner({ nome, onHeight }: { nome: string; onHeight?: (px: number) => void }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !onHeight || typeof ResizeObserver === 'undefined') return;
    const report = () => onHeight(Math.ceil(el.getBoundingClientRect().height));
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onHeight]);
  return (
    <div
      ref={ref}
      role="status"
      style={{ minHeight: STAFF_BANNER_MIN_HEIGHT }}
      className="hub-staff-banner fixed top-0 left-0 right-0 md:left-[240px] z-20 flex flex-wrap items-center gap-x-3 gap-y-0.5 px-5 sm:px-8 py-2.5 text-[13px]"
    >
      <span className="font-semibold">{t('hub.staff.banner')}</span>
      {nome && <span className="opacity-75">{t('hub.staff.bannerName', { name: nome })}</span>}
    </div>
  );
}
