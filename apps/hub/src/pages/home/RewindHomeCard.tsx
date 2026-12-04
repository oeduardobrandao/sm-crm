// Top of the Hub Início while the agency has published the client's rewind (approved mockup):
// the dark Rewind card with "Ver meu ano". Nothing otherwise, and nothing on any failure.
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { promoTheme } from '@mesaas/rewind/data';
import { RewindPromoCard } from '@mesaas/rewind/card';
import { useHub } from '../../HubContext';
import { useHubRewind } from '../../hooks/useHubRewind';

export function RewindHomeCard({ base }: { base: string }) {
  const { t } = useTranslation('hubHome');
  const { bootstrap } = useHub();
  const { query } = useHubRewind();
  const rewind = query.data;
  if (!rewind) return null;
  const subject = rewind.snapshot.subject;
  const theme = promoTheme('cliente', subject.brand_color);
  const agency = subject.agency_name || bootstrap.workspace.name;
  return (
    <RewindPromoCard
      theme={theme}
      titleId="hub-rewind-card-title"
      eyebrow={t('home.rewind.eyebrow', { year: rewind.year })}
      title={t('home.rewind.title')}
      body={agency ? t('home.rewind.body', { agency }) : undefined}
      actions={
        <Link
          to={`${base}/rewind`}
          className="inline-flex h-11 items-center rounded-full px-5 text-[15px] font-semibold transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
          style={{ background: theme.fg, color: theme.bg, outlineColor: theme.fg }}
        >
          {t('home.rewind.cta')}
        </Link>
      }
    />
  );
}
