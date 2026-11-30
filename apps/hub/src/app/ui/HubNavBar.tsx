import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Bar of a pushed screen: back to the parent screen, centred title, optional actions. */
export function HubNavBar({
  title,
  backTo,
  trailing,
}: {
  title: string;
  backTo: string;
  trailing?: ReactNode;
}) {
  const { t } = useTranslation('hubApp');
  return (
    <header className="hub-app-navbar">
      <Link to={backTo} className="hub-app-navbar__back" aria-label={t('nav.back')}>
        <ChevronLeft aria-hidden="true" />
      </Link>
      <h1 className="hub-app-navbar__title">{title}</h1>
      <div className="hub-app-navbar__trailing">{trailing}</div>
    </header>
  );
}
