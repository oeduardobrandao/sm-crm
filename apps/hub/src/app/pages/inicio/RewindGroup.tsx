import { useTranslation } from 'react-i18next';
import { Sparkles } from 'lucide-react';
import { Cell, GroupedList } from '@mesaas/ios-kit';
import { useHubRewind } from '../../../hooks/useHubRewind';

/** One row while the agency has published the client's rewind; nothing otherwise. */
export function RewindGroup({ base }: { base: string }) {
  const { t } = useTranslation('hubApp');
  const { query } = useHubRewind();
  const rewind = query.data;
  if (!rewind) return null;
  const title = t('home.rewind.title', { year: rewind.year });
  return (
    <GroupedList aria-label={title}>
      <Cell
        label={title}
        subtitle={t('home.rewind.subtitle')}
        icon={<Sparkles size={18} />}
        to={`${base}/rewind`}
      />
    </GroupedList>
  );
}
