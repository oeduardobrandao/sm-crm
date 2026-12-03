import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Bar of a pushed screen: back to the parent screen, centred title, optional actions. */
export function HubNavBar({
  title,
  backTo,
  onBack,
  trailing,
}: {
  title: string;
  backTo: string;
  /** Replaces the link with a button (the page asks before leaving). */
  onBack?: (backTo: string) => void;
  trailing?: ReactNode;
}) {
  const { t } = useTranslation('hubApp');
  return (
    <header className="hub-app-navbar">
      {onBack ? (
        <button
          type="button"
          className="hub-app-navbar__back"
          aria-label={t('nav.back')}
          onClick={() => onBack(backTo)}
        >
          <ChevronLeft aria-hidden="true" />
        </button>
      ) : (
        <Link to={backTo} className="hub-app-navbar__back" aria-label={t('nav.back')}>
          <ChevronLeft aria-hidden="true" />
        </Link>
      )}
      <h1 className="hub-app-navbar__title">{title}</h1>
      <div className="hub-app-navbar__trailing">{trailing}</div>
    </header>
  );
}
