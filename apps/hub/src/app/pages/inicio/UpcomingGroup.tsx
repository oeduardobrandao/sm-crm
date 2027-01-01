import { useTranslation } from 'react-i18next';
import { Cell, GroupedList } from '@mesaas/ios-kit';
import type { HubPost } from '../../../types';
import { getClientStatusLabel, getTipoLabel } from '../../../lib/postView';

function Thumb({ post }: { post: HubPost }) {
  const src = post.cover_media?.thumbnail_url ?? post.cover_media?.url ?? null;
  if (!src) return <span className="hub-app-thumb" aria-hidden="true" />;
  return <img className="hub-app-thumb" src={src} alt="" loading="lazy" />;
}

export function UpcomingGroup({ base, posts }: { base: string; posts: HubPost[] }) {
  const { t, i18n } = useTranslation('hubApp');
  if (posts.length === 0) return null;
  const fmt = new Intl.DateTimeFormat(i18n.language, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  return (
    <GroupedList header={t('home.upcoming')} aria-label={t('home.upcoming')}>
      {posts.map((p) => (
        <Cell
          key={p.id}
          label={p.titulo}
          subtitle={[
            getTipoLabel(t, p.tipo, p.video_orientacao),
            p.scheduled_at && fmt.format(new Date(p.scheduled_at)),
          ]
            .filter(Boolean)
            .join(' · ')}
          value={getClientStatusLabel(t, p.status)}
          icon={<Thumb post={p} />}
          to={`${base}/postagens/${p.id}`}
        />
      ))}
    </GroupedList>
  );
}
