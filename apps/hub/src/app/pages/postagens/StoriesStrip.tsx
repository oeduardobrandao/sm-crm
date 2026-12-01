import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { HubPost } from '../../../types';
import { getPostPublishState } from '../../../lib/postView';
import { coverSrc, statusDotColor, useOpenLabel } from './PostGridTile';

function StoryItem({ post, href }: { post: HubPost; href: string }) {
  const label = useOpenLabel(post);
  const src = coverSrc(post);
  return (
    <li>
      <Link to={href} aria-label={label} className="hub-app-stories__item">
        <span className="hub-app-stories__ring" aria-hidden="true">
          {src && <img src={src} alt="" loading="lazy" decoding="async" draggable={false} />}
        </span>
        <span
          className="hub-app-stories__dot"
          style={{ background: statusDotColor(getPostPublishState(post)) }}
          aria-hidden="true"
        />
        <span className="hub-app-stories__label" aria-hidden="true">
          {post.titulo}
        </span>
      </Link>
    </li>
  );
}

/** The stories of the current filter, as a horizontal strip of round links above the grid. */
export function StoriesStrip({ posts, base }: { posts: HubPost[]; base: string }) {
  const { t } = useTranslation('hubApp');
  if (posts.length === 0) return null;
  return (
    <ul className="hub-app-stories" aria-label={t('posts.stories')}>
      {posts.map((p) => (
        <StoryItem key={p.id} post={p} href={`${base}/${p.id}`} />
      ))}
    </ul>
  );
}
