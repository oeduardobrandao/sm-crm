import { useEffect, useRef, useState, type CSSProperties, type UIEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Play, Volume2, VolumeX } from 'lucide-react';
import { VideoPlayer } from '@mesaas/ui/VideoPlayer';
import type { HubPost } from '../../../types';
import { OptimizedImage } from '../../../components/OptimizedImage';
import { MediaUnavailable } from '../../../components/MediaUnavailable';

/**
 * The Post screen's media: a CSS scroll-snap pager with page dots. The item rendering (lost
 * file, image, video poster with a play glyph) mirrors PostMediaPane's inline selection,
 * copied here because that component carries the web dialog's gestures and pins.
 *
 * The video on the slide in view plays by itself, muted and looping (the only autoplay iOS
 * allows), with a sound toggle; a tap still opens the viewer, which has the controls. Only
 * that one slide mounts a player, and none while `paused` (the viewer is open) or while the
 * pager is scrolled off screen.
 */
export function PostMediaPager({
  post,
  onOpen,
  paused = false,
}: {
  post: HubPost;
  onOpen: (index: number) => void;
  paused?: boolean;
}) {
  const { t } = useTranslation('hubPosts');
  const { t: ta } = useTranslation('hubApp');
  const media = post.media ?? [];
  const [active, setActive] = useState(0);
  const [muted, setMuted] = useState(true);
  const [inView, setInView] = useState(true);
  // A video that failed inline falls back to its poster; the viewer still gets to try it.
  const [failed, setFailed] = useState<ReadonlySet<number>>(() => new Set());
  const scroller = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), {
      threshold: 0.25,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [media.length]);

  if (media.length === 0) return null;

  function onScroll(e: UIEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    // jsdom (and a not-yet-laid-out scroller) reports 0 width.
    if (!el.clientWidth) return;
    const index = Math.round(el.scrollLeft / el.clientWidth);
    setActive(Math.max(0, Math.min(media.length - 1, index)));
  }

  const first = media[0];
  // Width over height. The scroller's width is capped by it in CSS, so a tall item never gets
  // taller than 70vh and never loses its proportion.
  const ratio =
    post.tipo === 'stories'
      ? 9 / 16
      : first.width && first.height
        ? first.width / first.height
        : 4 / 5;

  return (
    <div className="hub-app-pager">
      <div
        className="hub-app-pager__scroller"
        ref={scroller}
        data-testid="pager-scroller"
        style={{ aspectRatio: String(ratio), '--hub-app-pager-ratio': ratio } as CSSProperties}
        onScroll={onScroll}
      >
        {media.map((m, i) => {
          const playing =
            m.kind === 'video' &&
            i === active &&
            !paused &&
            inView &&
            !m.media_lost_at &&
            !!m.url &&
            !failed.has(m.id);
          return (
            <div key={m.id} className="hub-app-pager__item">
              <button
                type="button"
                className="hub-app-pager__open"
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
                ) : playing ? (
                  <VideoPlayer
                    hlsSrc={m.playback?.hls ?? null}
                    src={m.url ?? ''}
                    poster={m.thumbnail_url ?? undefined}
                    autoPlay
                    loop
                    muted={muted}
                    playsInline
                    preload="auto"
                    disablePictureInPicture
                    className="hub-app-pager__video"
                    data-testid="pager-video"
                    onFatalError={() => setFailed((prev) => new Set(prev).add(m.id))}
                  />
                ) : (
                  <>
                    {m.thumbnail_url && (
                      <img
                        src={m.thumbnail_url}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        className="h-full w-full object-contain"
                      />
                    )}
                    <span className="hub-app-pager__play" aria-hidden="true">
                      <Play size={22} fill="currentColor" />
                    </span>
                  </>
                )}
              </button>
              {playing && (
                <button
                  type="button"
                  className="hub-app-pager__sound"
                  aria-label={ta(muted ? 'post.soundOn' : 'post.soundOff')}
                  aria-pressed={!muted}
                  onClick={() => setMuted((v) => !v)}
                >
                  {muted ? (
                    <VolumeX size={16} aria-hidden="true" />
                  ) : (
                    <Volume2 size={16} aria-hidden="true" />
                  )}
                </button>
              )}
            </div>
          );
        })}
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
