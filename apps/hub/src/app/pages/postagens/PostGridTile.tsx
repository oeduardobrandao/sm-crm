import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Circle, ImageOff, Images, Play } from 'lucide-react';
import type { HubPost } from '../../../types';
import {
  getClientStatusLabel,
  getPostCover,
  getPostPublishState,
  postGlyph,
  STATUS_COLORS,
} from '../../../lib/postView';

/** The status dot colour. Published reads in the secondary label colour, legible in both themes. */
export function statusDotColor(state: string): string {
  if (state === 'postado') return 'var(--phone-label-secondary)';
  return STATUS_COLORS[state] ?? 'var(--phone-label-secondary)';
}

/** The image a tile or story shows, or null when the media is gone or has no preview. */
export function coverSrc(post: HubPost): string | null {
  const cover = getPostCover(post);
  if (!cover || cover.media_lost_at) return null;
  return cover.kind === 'image' ? (cover.url ?? cover.thumbnail_url) : cover.thumbnail_url;
}

/** "Abrir {{title}}, {{status}}": the status lives in the accessible name (ruling 6). */
export function useOpenLabel(post: HubPost): string {
  const { t } = useTranslation('hubApp');
  const { t: tCard } = useTranslation('hubPostCard');
  return t('posts.openTile', {
    title: post.titulo,
    status: getClientStatusLabel(tCard, getPostPublishState(post)),
  });
}

function Glyph({ post }: { post: HubPost }) {
  const kind = postGlyph(post);
  const Icon =
    kind === 'carousel' ? Images : kind === 'video' ? Play : kind === 'story' ? Circle : null;
  return Icon ? <Icon className="hub-app-gridtile__glyph" aria-hidden="true" /> : null;
}

/**
 * One 4:5 cell of the Postagens grid (ruling 6): the cover with a status dot and the type
 * glyph; without media the title on the cell colour; swept media shows "Mídia removida".
 */
export function PostGridTile({ post, href }: { post: HubPost; href: string }) {
  const { t } = useTranslation('hubApp');
  const label = useOpenLabel(post);
  const src = coverSrc(post);
  const removed = !src && Boolean(post.media_autocleaned_at);
  const dot = (
    <span
      className="hub-app-gridtile__dot"
      style={{ background: statusDotColor(getPostPublishState(post)) }}
      aria-hidden="true"
    />
  );

  return (
    <Link
      to={href}
      aria-label={label}
      className={`hub-app-gridtile${removed ? ' hub-app-gridtile--removed' : ''}`}
    >
      {src ? (
        <img
          className="hub-app-gridtile__img"
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
        />
      ) : removed ? (
        <>
          <ImageOff size={20} aria-hidden="true" />
          <span className="hub-app-gridtile__note">{t('posts.mediaRemoved')}</span>
          <span className="hub-app-gridtile__text">{post.titulo}</span>
        </>
      ) : (
        <span className="hub-app-gridtile__text">{post.titulo}</span>
      )}
      {dot}
      <Glyph post={post} />
    </Link>
  );
}
