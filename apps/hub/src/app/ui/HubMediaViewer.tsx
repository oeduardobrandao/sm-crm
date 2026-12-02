import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatMoment } from '@mesaas/ui/mediaPins/geometry';
import { useReadOnly } from '../../shell/useReadOnly';
import type { useMediaNotes } from '../../hooks/useMediaNotes';
import type { HubMediaNote } from '../../types';
import { HubViewerFrame } from './HubViewerFrame';
import { MediaStage } from './viewer/MediaStage';
import type { ViewerItem } from './viewer/viewerItems';
import { NoteComposerSheet } from '../pages/post/NoteComposerSheet';
import { NotesListSheet } from '../pages/post/NotesListSheet';

type Notes = ReturnType<typeof useMediaNotes>;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: ViewerItem[];
  initialIndex: number;
  /** The post's notes and their write paths. Without it the viewer shows no note UI. */
  notes?: { list: HubMediaNote[]; writable: boolean; write: Notes['write']; reply: Notes['reply'] };
  onStaleUrl?: () => void;
}

/** What the open composer is about. `linkId` is pinned at start: a swipe cannot retarget it. */
interface ComposerTarget {
  linkId: number;
  slide: number;
  /** Video moment, rounded to 0.01 s. */
  t: number | null;
  point: { x: number; y: number } | null;
}

/**
 * Post media (or reference files) full screen, with the media notes of the post.
 *
 * - Image: a tap on the picture places a spot and opens the note sheet; "Comentar o slide
 *   inteiro" opens it with no spot.
 * - Video: a tap belongs to the player. "Comentar em m:ss" pauses and opens the sheet at
 *   that moment; "Marcar um ponto" pauses and turns on placing, and the next tap places a
 *   spot at the current moment. The mode resets when the item changes.
 * - "Comentários (n)" lists every note; a jump changes the slide or seeks the video.
 *
 * The sheets sit above the frame. Back with one open closes the sheet only (the frame
 * ignores the pop that lands on its own entry), and Escape or the close button while one
 * is open is refused.
 */
export function HubMediaViewer({
  open,
  onOpenChange,
  items,
  initialIndex,
  notes,
  onStaleUrl,
}: Props) {
  const { t } = useTranslation('hubApp');
  const { t: tp } = useTranslation('hubPosts');
  const readOnly = useReadOnly();
  const [index, setIndex] = useState(initialIndex);
  const [composer, setComposer] = useState<ComposerTarget | null>(null);
  const [pending, setPending] = useState<{ x: number; y: number } | null>(null);
  const [markingSpot, setMarkingSpot] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  /** A seek waiting for its video (a list jump onto another slide). */
  const seekRef = useRef<{ id: number; t: number } | null>(null);

  const onVideoElement = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    setVideoEl(el);
  }, []);

  // Each opening starts on the slide asked for. Set during render on the open transition
  // only: `initialIndex` changing while open (a derived "first open note" after a send) must
  // not move the slide, and a reopen must not render the previous slide for a commit.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setIndex(Math.max(0, Math.min(items.length - 1, initialIndex)));
  }
  // A refetch that drops media while open would leave the slide past the end (a blank stage):
  // keep it on the last item that still exists.
  if (items.length > 0 && index > items.length - 1) setIndex(items.length - 1);
  // A closed viewer keeps nothing half done.
  useEffect(() => {
    if (open) return;
    setComposer(null);
    setPending(null);
    setListOpen(false);
    setMarkingSpot(false);
    seekRef.current = null;
  }, [open]);

  const current = items[index] as ViewerItem | undefined;
  const showNotes = notes !== undefined;
  const canWrite = !!notes && notes.writable && !readOnly && !!current && !current.lost;

  // The mode belongs to the item it was turned on for.
  useEffect(() => {
    setMarkingSpot(false);
  }, [current?.id]);

  // Only notes mode reads the clock: a plain viewer must not re-render on every timeupdate.
  useEffect(() => {
    if (!videoEl || !showNotes) {
      setTime(0);
      setDuration(0);
      return;
    }
    const sync = () => {
      setTime(videoEl.currentTime || 0);
      setDuration(Number.isFinite(videoEl.duration) ? videoEl.duration : 0);
    };
    sync();
    const events = ['timeupdate', 'loadedmetadata', 'durationchange', 'seeked'];
    for (const e of events) videoEl.addEventListener(e, sync);
    return () => {
      for (const e of events) videoEl.removeEventListener(e, sync);
    };
  }, [videoEl, showNotes]);

  // A pending seek runs once its video has metadata.
  useEffect(() => {
    const seek = seekRef.current;
    const el = videoRef.current;
    if (!seek) return;
    if (current?.id !== seek.id) return;
    if (!videoEl || !el) return;
    const apply = () => {
      if (seekRef.current !== seek) return;
      seekRef.current = null;
      el.currentTime = seek.t;
      setTime(el.currentTime || 0);
    };
    if (el.readyState >= 1) apply();
    else el.addEventListener('loadedmetadata', apply, { once: true });
    return () => el.removeEventListener('loadedmetadata', apply);
  }, [videoEl, current?.id]);

  function seekNow(tSeconds: number) {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = tSeconds;
    setTime(el.currentTime || 0);
  }

  function startMoment(point: { x: number; y: number } | null) {
    if (!current) return;
    videoRef.current?.pause();
    // The live clock (the label is throttled to timeupdate): the stored moment and the
    // sheet's title come from this one read.
    const live = videoRef.current?.currentTime ?? time;
    setMarkingSpot(false);
    setPending(point);
    setComposer({ linkId: current.id, slide: index, t: Math.round(live * 100) / 100, point });
  }

  function startImage(point: { x: number; y: number } | null) {
    if (!current) return;
    setPending(point);
    setComposer({ linkId: current.id, slide: index, t: null, point });
  }

  function closeComposer() {
    setComposer(null);
    setPending(null);
  }

  async function submitNote(body: string) {
    if (!composer || !notes) return;
    await notes.write({
      link_id: composer.linkId,
      ...(composer.t !== null ? { t_seconds: composer.t } : {}),
      ...(composer.point ? { x: composer.point.x, y: composer.point.y } : {}),
      body,
    });
    closeComposer();
  }

  function jump(note: HubMediaNote) {
    const target = items.findIndex((it) => it.id === note.link_id);
    setListOpen(false);
    if (target < 0) return;
    const item = items[target];
    if (item.kind === 'video' && note.t_seconds !== null) {
      if (target === index && videoRef.current) seekNow(note.t_seconds);
      else seekRef.current = { id: item.id, t: note.t_seconds };
    }
    setIndex(target);
  }

  function requestClose(): boolean | void {
    // A sheet above owns Back and Escape; the frame only gets here when it slipped past.
    if (composer !== null || listOpen) return false;
    onOpenChange(false);
  }

  let toolbar = null;
  if (showNotes && current) {
    const buttons = [];
    if (canWrite && current.kind === 'image') {
      buttons.push(
        <button
          key="slide"
          type="button"
          className="hub-app-viewer__btn"
          onClick={() => startImage(null)}
        >
          {tp('mediaNotes.commentWholeSlide')}
        </button>,
      );
    }
    if (canWrite && current.kind === 'video') {
      buttons.push(
        <button
          key="spot"
          type="button"
          className="hub-app-viewer__btn"
          aria-pressed={markingSpot}
          onClick={() => {
            if (!markingSpot) videoRef.current?.pause();
            setMarkingSpot(!markingSpot);
          }}
        >
          {tp('mediaNotes.markSpot')}
        </button>,
        <button
          key="moment"
          type="button"
          className="hub-app-viewer__btn"
          onClick={() => startMoment(null)}
        >
          {tp('mediaNotes.commentAtMoment', { time: formatMoment(time) })}
        </button>,
      );
    }
    if (notes.list.length > 0) {
      buttons.push(
        <button
          key="list"
          type="button"
          className="hub-app-viewer__btn"
          onClick={() => {
            videoRef.current?.pause();
            setListOpen(true);
          }}
        >
          {t('viewer.notes', 'Comentários ({{count}})', { count: notes.list.length })}
        </button>,
      );
    }
    if (buttons.length > 0) toolbar = <>{buttons}</>;
  }

  const placing =
    canWrite &&
    composer === null &&
    (current?.kind === 'image' || (current?.kind === 'video' && markingSpot));

  const composerTitle = !composer
    ? ''
    : composer.t !== null
      ? composer.point
        ? tp('mediaNotes.composerMomentPoint', { time: formatMoment(composer.t) })
        : tp('mediaNotes.composerMoment', { time: formatMoment(composer.t) })
      : composer.point
        ? tp('mediaNotes.composerPoint', { n: composer.slide + 1 })
        : tp('mediaNotes.composerSlide', { n: composer.slide + 1 });

  return (
    <>
      <HubViewerFrame
        open={open && items.length > 0}
        label={current?.alt || tp('mediaNotes.title')}
        onRequestClose={requestClose}
        toolbar={toolbar}
      >
        <MediaStage
          items={items}
          index={index}
          onIndexChange={setIndex}
          notes={notes ? notes.list : null}
          placing={placing}
          pending={pending}
          onPlace={(p) => (current?.kind === 'video' ? startMoment(p) : startImage(p))}
          currentTime={time}
          duration={duration}
          onVideoElement={onVideoElement}
          onSeek={seekNow}
          onStaleUrl={onStaleUrl}
        />
      </HubViewerFrame>
      {notes && notes.writable && !readOnly && (
        <NoteComposerSheet
          open={open && composer !== null}
          title={composerTitle}
          onOpenChange={(o) => {
            if (!o) closeComposer();
          }}
          onSubmit={submitNote}
        />
      )}
      {notes && (
        <NotesListSheet
          open={open && listOpen}
          onOpenChange={setListOpen}
          notes={notes.list}
          canReply={notes.writable && !readOnly}
          onJump={jump}
          onReply={notes.reply}
        />
      )}
    </>
  );
}
