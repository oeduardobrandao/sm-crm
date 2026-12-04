// Top of the app's Início, above "Precisa de você", while the agency has published the
// client's rewind (approved mockup): the dark Rewind card. Nothing otherwise or on any failure.
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { promoTheme } from '@mesaas/rewind/data';
import { RewindPromoCard } from '@mesaas/rewind/card';
import { useHub } from '../../../HubContext';
import { useHubRewind } from '../../../hooks/useHubRewind';

export function RewindGroup({ base }: { base: string }) {
  const { t } = useTranslation('hubApp');
  const { bootstrap } = useHub();
  const { query } = useHubRewind();
  const rewind = query.data;
  if (!rewind) return null;
  const subject = rewind.snapshot.subject;
  const theme = promoTheme('cliente', subject.brand_color);
  const agency = subject.agency_name || bootstrap.workspace.name;
  return (
    <div style={{ margin: '0 0 20px' }}>
      <RewindPromoCard
        theme={theme}
        titleId="hub-app-rewind-card-title"
        eyebrow={t('home.rewind.eyebrow', { year: rewind.year })}
        title={t('home.rewind.title')}
        body={agency ? t('home.rewind.body', { agency }) : undefined}
        actions={
          <Link
            to={`${base}/rewind`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              height: 44,
              padding: '0 20px',
              borderRadius: 999,
              fontSize: 15,
              fontWeight: 600,
              textDecoration: 'none',
              background: theme.fg,
              color: theme.bg,
            }}
          >
            {t('home.rewind.cta')}
          </Link>
        }
      />
    </div>
  );
}
