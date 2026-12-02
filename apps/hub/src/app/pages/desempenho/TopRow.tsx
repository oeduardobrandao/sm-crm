import { useState, type ReactNode } from 'react';
import { Music2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DashboardPlatform, DashboardTopPost, DashboardTopVideo } from '../../../types';
import { formatCompact, formatDuration } from '../../../lib/dashboardFormat';
import { sanitizeExternalUrl } from '../../../lib/security';
import { openInNewTab } from '../../ui/openExternal';

const TIPO_LABELS_PT: Record<string, string> = {
  CAROUSEL_ALBUM: 'Carrossel',
  VIDEO: 'Reels',
  IMAGE: 'Imagem',
};

/** The url when it sanitizes to http(s), else null (the item is then not a link). */
function openable(url: string | null | undefined): string | null {
  if (!url) return null;
  const href = sanitizeExternalUrl(url);
  return href && href !== '#' && href !== 'about:blank' ? url : null;
}

interface ItemProps {
  href: string | null;
  cover: string | null;
  badge: string | null;
  stats: { label: string; value: string }[];
  placeholder?: ReactNode;
}

function Item({ href, cover, badge, stats, placeholder }: ItemProps) {
  const [failed, setFailed] = useState(false);
  const body = (
    <>
      <span className="hub-app-desempenho__topcover">
        {cover && !failed ? (
          <img src={cover} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
        ) : (
          <span className="hub-app-desempenho__topph" aria-hidden="true">
            {placeholder}
          </span>
        )}
        {badge && <span className="hub-app-desempenho__topbadge">{badge}</span>}
      </span>
      <span className="hub-app-desempenho__topstats">
        {stats.map((s) => (
          <span key={s.label} className="hub-app-desempenho__topstat">
            <span>{s.label}</span>
            <strong>{s.value}</strong>
          </span>
        ))}
      </span>
    </>
  );
  return (
    <li className="hub-app-desempenho__topitem">
      {href ? (
        <button type="button" onClick={() => openInNewTab(href)}>
          {body}
        </button>
      ) : (
        <div>{body}</div>
      )}
    </li>
  );
}

/** The best posts (Instagram) or videos (TikTok) of the period, as a horizontal row. */
export function TopRow({
  platform,
  posts,
  videos,
}: {
  platform: DashboardPlatform;
  posts?: DashboardTopPost[];
  videos?: DashboardTopVideo[];
}) {
  const { t, i18n } = useTranslation('hubHome');
  const locale = i18n.language === 'en' ? 'en-US' : 'pt-BR';
  const rate = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });

  if (platform === 'tiktok') {
    const list = videos ?? [];
    if (list.length === 0) {
      return (
        <p className="hub-app-desempenho__topempty">
          {t('topVideos.noVideos', 'Nenhum vídeo no período selecionado.')}
        </p>
      );
    }
    return (
      <ul className="hub-app-desempenho__top">
        {list.map((v) => (
          <Item
            key={v.id}
            href={openable(v.shareUrl)}
            cover={v.coverUrl}
            badge={formatDuration(v.durationSeconds)}
            placeholder={<Music2 size={24} />}
            stats={[
              {
                label: t('topPosts.stats.views', 'Visualizações'),
                value: formatCompact(v.views, locale),
              },
              {
                label: t('topPosts.stats.engagement', 'Engajamento'),
                value: v.engagementRate == null ? '-' : `${rate.format(v.engagementRate)}%`,
              },
              {
                label: t('topVideos.stats.shares', 'Compartilhamentos'),
                value: formatCompact(v.shares, locale),
              },
            ]}
          />
        ))}
      </ul>
    );
  }

  const list = posts ?? [];
  if (list.length === 0) {
    return (
      <p className="hub-app-desempenho__topempty">
        {t('topPosts.noPosts', 'Nenhum post no período selecionado.')}
      </p>
    );
  }
  return (
    <ul className="hub-app-desempenho__top">
      {list.map((p) => (
        <Item
          key={p.id}
          href={openable(p.permalink)}
          cover={p.thumbnailUrl}
          badge={t(`topPosts.tipoLabel.${p.mediaType}`, TIPO_LABELS_PT[p.mediaType] ?? p.mediaType)}
          stats={[
            {
              label: t('topPosts.stats.views', 'Visualizações'),
              value: formatCompact(p.impressions, locale),
            },
            {
              label: t('topPosts.stats.engagement', 'Engajamento'),
              value: `${rate.format(p.engagementRate)}%`,
            },
            { label: t('topPosts.stats.saved', 'Salvos'), value: formatCompact(p.saved, locale) },
          ]}
        />
      ))}
    </ul>
  );
}
