import { useRef, useState, type TouchEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { VideoPlayer } from '@mesaas/ui/VideoPlayer';
import { formatMoment } from '@mesaas/ui/mediaPins/geometry';
import { MediaPinLayer } from '../../../components/posts/mediaNotes/MediaPinLayer';
import { MediaUnavailable } from '../../../components/MediaUnavailable';
import type { HubMediaNote } from '../../../types';
import type { ViewerItem } from './viewerItems';

/** Px at the bottom of a video that the native controls keep for themselves. */
export const CONTROLS_INSET_PX = 56;
/** Horizontal travel (px) that turns a touch into a swipe to the next or previous item. */
const SWIPE_PX = 50;

interface Props {
  items: ViewerItem[];
  index: number;
  onIndexChange: (index: number) => void;
  /** The post's notes (all of them, so pin numbers match the list); null shows no pins. */
  notes: HubMediaNote[] | null;
  /** The next tap on the media places a spot. */
  placing: boolean;
  pending: { x: number; y: number } | null;
  onPlace: (p: { x: number; y: number }) => void;
  /** Video clock, read only while notes are shown. */
  currentTime: number;
  duration: number;
  onVideoElement: (el: HTMLVideoElement | null) => void;
  onSeek: (t: number) => void;
  onStaleUrl?: () => void;
}

/**
 * The viewer's media: one item at a time, swiped sideways (or the arrow buttons), with the
 * pins of its notes. An image's pin layer hugs the picture, so the letterbox never takes a
 * tap; a video's layer keeps the native controls free, and its notes show as markers on a
 * row under the player that seek on tap.
 */
export function MediaStage({
  items,
  index,
  onIndexChange,
  notes,
  placing,
  pending,
  onPlace,
  currentTime,
  duration,
  onVideoElement,
  onSeek,
  onStaleUrl,
}: Props) {
  const { t } = useTranslation('hubApp');
  const { t: tp } = useTranslation('hubPosts');
  const current = items[index];
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const count = items.length;
  // A failed load asks for fresh URLs once per item; a second failure of the same item shows
  // it as unavailable, so a file that is really broken never refetches in a loop.
  const staleAsked = useRef(new Set<number>());
  const [failed, setFailed] = useState<ReadonlySet<number>>(() => new Set());
  const onMediaError = (id: number) => {
    if (staleAsked.current.has(id)) {
      setFailed((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
      return;
    }
    staleAsked.current.add(id);
    onStaleUrl?.();
  };

  const go = (next: number) => {
    if (next < 0 || next >= count || next === index) return;
    onIndexChange(next);
  };

  // A horizontal-dominant swipe past the threshold moves; vertical drags and pinches stay
  // the browser's. Taps never get here as swipes, and MediaPinLayer's own drag threshold
  // keeps a swipe from placing a pin.
  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length !== 1) {
      touchStart.current = null;
      return;
    }
    const p = e.touches[0];
    touchStart.current = { x: p.clientX, y: p.clientY };
  };
  const onTouchEnd = (e: TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - start.x;
    const dy = p.clientY - start.y;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy)) return;
    go(dx < 0 ? index + 1 : index - 1);
  };

  if (!current) return null;

  const markers =
    notes && current.kind === 'video' && !current.lost && duration > 0
      ? notes.filter(
          (n) => n.link_id === current.id && !n.is_previous_version && n.t_seconds !== null,
        )
      : [];

  let media;
  if (current.lost || !current.url || failed.has(current.id)) {
    media = (
      <div className="hub-app-viewer__item" data-testid="viewer-item">
        <MediaUnavailable size="full" />
      </div>
    );
  } else if (current.kind === 'image') {
    // The wrapper hugs the rendered picture, so the pin layer's box IS the image.
    media = (
      <div className="hub-app-viewer__item" data-kind="image" data-testid="viewer-item">
        <img
          className="hub-app-viewer__img"
          src={current.url}
          alt={current.alt}
          draggable={false}
          onError={() => onMediaError(current.id)}
        />
        {notes && (
          <MediaPinLayer
            notes={notes}
            linkId={current.id}
            naturalWidth={null}
            naturalHeight={null}
            placing={placing}
            pending={pending}
            onPlace={onPlace}
          />
        )}
      </div>
    );
  } else {
    const ratio =
      current.width && current.height ? `${current.width} / ${current.height}` : undefined;
    media = (
      <div
        className="hub-app-viewer__item"
        data-kind="video"
        data-testid="viewer-item"
        style={ratio ? { aspectRatio: ratio } : undefined}
      >
        <VideoPlayer
          key={current.id}
          hlsSrc={current.hls}
          src={current.url}
          poster={current.poster ?? undefined}
          controls
          playsInline
          preload="auto"
          aria-label={current.alt}
          onFatalError={() => onMediaError(current.id)}
          onVideoElement={onVideoElement}
        />
        {notes && (
          <MediaPinLayer
            notes={notes}
            linkId={current.id}
            currentTime={currentTime}
            naturalWidth={current.width}
            naturalHeight={current.height}
            placing={placing}
            pending={pending}
            controlsInset={CONTROLS_INSET_PX}
            onPlace={onPlace}
          />
        )}
      </div>
    );
  }

  return (
    <div className="hub-app-viewer__stage" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      {media}
      {markers.length > 0 && (
        <div className="hub-app-viewer__markers">
          {markers.map((n) => (
            <button
              key={n.id}
              type="button"
              className="hub-app-viewer__marker"
              data-open={n.status === 'open' || undefined}
              aria-label={tp('mediaNotes.marker', { time: formatMoment(n.t_seconds ?? 0) })}
              style={{
                left: `${Math.min(100, Math.max(0, ((n.t_seconds ?? 0) / duration) * 100))}%`,
              }}
              onClick={() => onSeek(n.t_seconds ?? 0)}
            />
          ))}
        </div>
      )}
      {count > 1 && (
        <>
          <button
            type="button"
            className="hub-app-viewer__btn"
            data-dir="prev"
            aria-label={t('viewer.prev', 'Anterior')}
            disabled={index === 0}
            onClick={() => go(index - 1)}
          >
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="hub-app-viewer__btn"
            data-dir="next"
            aria-label={t('viewer.next', 'Próxima')}
            disabled={index === count - 1}
            onClick={() => go(index + 1)}
          >
            <ChevronRight size={22} aria-hidden="true" />
          </button>
          <span className="hub-app-viewer__count" aria-live="polite">
            {index + 1} / {count}
          </span>
        </>
      )}
    </div>
  );
}
