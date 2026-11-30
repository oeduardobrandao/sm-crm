import { useState, type UIEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Play } from 'lucide-react';
import type { HubPost } from '../../../types';
import { OptimizedImage } from '../../../components/OptimizedImage';
import { MediaUnavailable } from '../../../components/MediaUnavailable';

/**
 * The Post screen's media: a CSS scroll-snap pager with page dots. The item rendering (lost
 * file, image, video poster with a play glyph) mirrors PostMediaPane's inline selection,
 * copied here because that component carries the web dialog's gestures and pins.
 */
export function PostMediaPager({
  post,
  onOpen,
}: {
  post: HubPost;
  onOpen: (index: number) => void;
}) {
  const { t } = useTranslation('hubPosts');
  const media = post.media ?? [];
  const [active, setActive] = useState(0);

  if (media.length === 0) return null;

  function onScroll(e: UIEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    // jsdom (and a not-yet-laid-out scroller) reports 0 width.
    if (!el.clientWidth) return;
    const index = Math.round(el.scrollLeft / el.clientWidth);
    setActive(Math.max(0, Math.min(media.length - 1, index)));
  }

  const first = media[0];
  const ratio =
    post.tipo === 'stories'
      ? '9 / 16'
      : first.width && first.height
        ? `${first.width} / ${first.height}`
        : '4 / 5';

  return (
    <div className="hub-app-pager">
      <div
        className="hub-app-pager__scroller"
        data-testid="pager-scroller"
        style={{ aspectRatio: ratio }}
        onScroll={onScroll}
      >
        {media.map((m, i) => (
          <button
            key={m.id}
            type="button"
            className="hub-app-pager__item"
            aria-label={t('instagramCard.openMediaAriaLabel', 'Abrir mídia {{index}}', {
              index: i + 1,
            })}
            // A file that failed to load has nothing to show in the lightbox.
            onClick={() => {
              if (!m.media_lost_at) onOpen(i);
            }}
          >
            {m.media_lost_at ? (
              <MediaUnavailable size="full" />
            ) : m.kind === 'image' ? (
              <OptimizedImage
                src={m.url ?? ''}
                alt=""
                width={m.width ?? undefined}
                height={m.height ?? undefined}
                blurDataURL={m.blur_data_url ?? undefined}
                sizes="100vw"
                priority={i === 0}
                className="h-full w-full object-contain"
              />
            ) : (
              <>
                <img
                  src={m.thumbnail_url ?? ''}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  draggable={false}
                  className="h-full w-full object-contain"
                />
                <span className="hub-app-pager__play" aria-hidden="true">
                  <Play size={22} fill="currentColor" />
                </span>
              </>
            )}
          </button>
        ))}
      </div>
      {media.length > 1 && (
        <div className="hub-app-pager__dots" aria-hidden="true">
          {media.map((m, i) => (
            <span
              key={m.id}
              data-testid="pager-dot"
              data-active={i === active ? 'true' : 'false'}
              className={`hub-app-pager__dot${i === active ? ' hub-app-pager__dot--active' : ''}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
