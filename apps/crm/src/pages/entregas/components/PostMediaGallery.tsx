import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import JSZip from 'jszip';
import {
  Upload,
  Crop,
  Trash2,
  AlertTriangle,
  Download,
  ExternalLink,
  FolderOpen,
  Image as ImageIcon,
  ImageOff,
  Plus,
  Star,
  Move,
  MessageSquare,
  Minimize2,
  Video,
} from 'lucide-react';
import { sanitizeUrl } from '@/utils/security';
import { fetchWithRetry } from '@/utils/fetchWithRetry';
import {
  downloadMedia,
  saveBlob,
  shareInApp,
  shareNatively,
  toShareableFile,
  type DownloadOutcome,
} from '@/utils/downloadMedia';
import { UploadHint } from '@/components/help/UploadHint';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  rectSortingStrategy,
  horizontalListSortingStrategy,
  arrayMove,
} from '@dnd-kit/sortable';
import { ContextMenu, type ContextMenuAction } from '@/components/mobile';
import { CSS } from '@dnd-kit/utilities';
import {
  listPostMedia,
  uploadPostMedia,
  deletePostMedia,
  reorderPostMedia,
  detectKind,
  uploadMany,
  updateVideoThumbnail,
} from '../../../services/postMedia';
import { trackUnsavedWork } from '@mesaas/app-lifecycle';
import { extractVideoFrameWithTime } from '@mesaas/ui/video/frame';
import { encodeImageAsJpeg } from '../../../utils/imageJpeg';
import { mediaOrientacao, type DisplayFormat } from '@mesaas/platforms';
import { MediaAdjustmentDialog } from './MediaAdjustmentDialog';
import { DownscaleMediaDialog } from './DownscaleMediaDialog';
import { useDownscaleOffer, type UploadItem, type UploadOutcome } from './useDownscaleOffer';
import { oversizeOnly } from '../media-editor/oversize';
import { IMAGE_AR_MIN, validateMedia } from '../instagramLimits';
import { ThumbnailPickerDialog } from './ThumbnailPickerDialog';
import { VideoFormatSuggestion } from './VideoFormatSuggestion';
import {
  dismissSuggestion,
  isSuggestionDismissed,
  suggestedVideoFormat,
  suggestionText,
  type VideoFormat,
} from '../videoFormatSuggestion';
import {
  isCustomVideoCover,
  mediaPreviewAspect,
  videoCoverChipLabel,
  videoCoverChipShortLabel,
  videoCoverDescription,
  videoCoverState,
} from '../videoCover';
import { useTranslation } from 'react-i18next';
import { getIntlLocale, i18n } from '@mesaas/i18n';
import type { PostMedia } from '../../../store';
import { OptimizedImage } from '../../../components/OptimizedImage';
import { MediaUnavailable } from '../../../components/MediaUnavailable';
import { PostMediaLightbox, type InternalNoteInput } from './PostMediaLightbox';
// By path, not through the store barrel: the drawer test harnesses mock '@/store'.
import {
  createInternalMediaNote,
  openNotesOnLink,
  setMediaNoteStatus,
  type MediaNote,
} from '@/store/mediaNotes';
import { ResolveNotesPrompt } from './mediaNotes/ResolveNotesPrompt';
import type { MediaNoteAuthors } from './mediaNotes/MediaNoteCard';
import { FilePickerModal } from '../../arquivos/components/FilePickerModal';
import { linkFileToPost, unlinkFileFromPost } from '../../../services/fileService';

interface PostMediaGalleryProps {
  postId: number;
  forStories?: boolean;
  adjustmentDisabled?: boolean;
  targetsInstagram?: boolean;
  /** The post's display format. With `onChange` (resolves false when it was not saved) the
   *  gallery suggests the video format that matches the file; without it, it only adapts
   *  its notices and the initial ratio of the adjustment. `reelsNote: false` hides the
   *  "publishes as Reels" line, for a caller that knows Instagram is not a destination. */
  videoFormat?: {
    formato: DisplayFormat;
    onChange?: (f: VideoFormat) => Promise<boolean>;
    reelsNote?: boolean;
  };
  disabled?: boolean;
  maxFiles?: number;
  onChange?: (media: PostMedia[]) => void;
  /** workflow_posts.media_autocleaned_at: when set and the gallery is empty,
   * the media was deleted by the storage auto-clean — render the removal
   * placeholder instead of the upload dropzone. */
  mediaAutocleanedAt?: string | null;
  /** Publication link for the placeholder CTA. Platform-agnostic: Instagram
   * wins when both exist; a TikTok-only post has no permalink. */
  instagramPermalink?: string | null;
  tiktokPostUrl?: string | null;
  /** `phone`: the horizontal strip of the phone editor ("N de 10", Capa, Adicionar),
   *  long-press menu per item and an explicit Reordenar mode (D20). Default: the grid. */
  variant?: 'grid' | 'phone';
  /** Client and internal notes pinned to this post's media (feedback em mídia). Omitted
   *  where there is no client approval step (express posts): no pins, no resolve prompt. */
  notes?: MediaNote[];
  /** Called after this gallery changed notes (resolved them, added an internal one). */
  onNotesChanged?: () => void | Promise<void>;
  /** A conversation anchor chip asked to see this media item. Open the lightbox on it;
   *  `nonce` makes a repeated request for the same item open it again. */
  openLinkRequest?: { linkId: number; nonce: number } | null;
  /** Names for the author line in a pin's details. */
  noteAuthors?: MediaNoteAuthors;
}

// Mirror of CAROUSEL_MAX_ITEMS in
// supabase/functions/_shared/instagram-publish-utils.ts — keep in sync.
// Instagram's Content Publishing API caps carousels at 10 (the native app allows 20).
const CAROUSEL_MAX_ITEMS = 10;

/** Exactly one video plus one image taller than the feed allows (3:4): the
 *  shape a Reel cover takes when it's added as a gallery file instead of as
 *  the video's thumbnail. A feed-ratio image beside a video is a legit
 *  carousel slide and is left alone. */
function findMisplacedReelCover(media: PostMedia[]): { video: PostMedia; image: PostMedia } | null {
  if (media.length !== 2) return null;
  const video = media.find((m) => m.kind === 'video');
  const image = media.find((m) => m.kind === 'image');
  if (!video || !image || video.media_lost_at || image.media_lost_at || !image.url) return null;
  if (!image.width || !image.height || image.width / image.height >= IMAGE_AR_MIN) return null;
  return { video, image };
}

export function PostMediaGallery({
  postId,
  forStories = false,
  adjustmentDisabled = false,
  targetsInstagram = true,
  videoFormat,
  disabled,
  maxFiles,
  onChange,
  mediaAutocleanedAt,
  instagramPermalink,
  tiktokPostUrl,
  variant = 'grid',
  notes,
  onNotesChanged,
  openLinkRequest,
  noteAuthors,
}: PostMediaGalleryProps) {
  const phone = variant === 'phone';
  const rootRef = useRef<HTMLDivElement>(null);
  const suggestionRef = useRef<HTMLDivElement>(null);
  const { t } = useTranslation('posts');
  const { t: tc } = useTranslation();
  const qc = useQueryClient();

  const effectiveDisabled = disabled;
  const { data: serverMedia, isLoading: mediaLoading } = useQuery({
    queryKey: ['post-media', postId],
    queryFn: () => listPostMedia(postId),
    staleTime: 5 * 60 * 1000,
  });

  // Local ordered copy so drag-reorder feels instant and doesn't flash back
  // while the PATCH round-trips and the query refetches. Sync only when the
  // query produces a new defined value — destructuring with a `[]` default
  // would create a fresh reference each render and loop the effect.
  const [media, setMedia] = useState<PostMedia[]>([]);
  useEffect(() => {
    if (serverMedia) setMedia(serverMedia);
  }, [serverMedia]);

  // Stash onChange in a ref so an unmemoized parent callback can't loop us.
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });
  useEffect(() => {
    onChangeRef.current?.(media);
  }, [media]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  // Phone strip, Reordenar mode only (D20): outside it a hold opens the item's menu, so
  // the touch sensor exists only while the mode is on. Same values as
  // WorkflowCalendarView / PostsKanbanView.
  const [reorderMode, setReorderMode] = useState(false);
  const phoneSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  async function handleDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const oldIndex = media.findIndex((m) => m.id === active.id);
    const newIndex = media.findIndex((m) => m.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    await applyOrder(arrayMove(media, oldIndex, newIndex));
  }

  /** "Definir como capa": the post's cover is its first item. */
  async function moveToFront(id: number) {
    const index = media.findIndex((m) => m.id === id);
    if (index <= 0) return;
    await applyOrder(arrayMove(media, index, 0));
  }

  async function applyOrder(next: PostMedia[]) {
    setMedia(next);
    try {
      await Promise.all(next.map((m, i) => reorderPostMedia(m.id, i)));
      refresh();
    } catch (err) {
      toast.error((err as Error).message);
      // Re-sync from server instead of reverting to a captured snapshot,
      // which could be stale if a background refetch landed mid-drag.
      refresh();
    }
  }

  const [uploading, setUploading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [pendingVideos, setPendingVideos] = useState<{ file: File; sortOrder: number }[]>([]);
  const [adjustingMedia, setAdjustingMedia] = useState<PostMedia | null>(null);
  const [adjustingRatio, setAdjustingRatio] = useState<'9:16' | '16:9' | undefined>();
  const [downscalingMedia, setDownscalingMedia] = useState<PostMedia | null>(null);
  const [editingMedia, setEditingMedia] = useState<PostMedia | null>(null);
  const [showFilePicker, setShowFilePicker] = useState(false);
  const [uploadQueue, setUploadQueue] = useState<
    Map<
      string,
      { name: string; pct: number; status: 'converting' | 'uploading' | 'done' | 'error' }
    >
  >(new Map());
  const [dragOver, setDragOver] = useState(false);
  // "Manter assim" lives outside React (storage + module memory): this re-renders after it.
  const [, bumpDismissed] = useReducer((n: number) => n + 1, 0);
  // Media whose format change was saved while `videoFormat.formato` still has the old value.
  const [acceptedFormatFor, setAcceptedFormatFor] = useState<number | null>(null);
  const currentFormat = videoFormat?.formato;
  useEffect(() => setAcceptedFormatFor(null), [currentFormat]);

  // Limpa da fila os uploads concluídos 2s depois. Os timers morrem com o componente:
  // um setState depois do unmount (drawer fechado no meio) não tem para onde ir.
  const queueSweepTimers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const timers = queueSweepTimers.current;
    return () => {
      for (const id of timers) clearTimeout(id);
      timers.clear();
    };
  }, []);
  function scheduleQueueSweep() {
    const id = setTimeout(() => {
      queueSweepTimers.current.delete(id);
      setUploadQueue((prev) => {
        const next = new Map(prev);
        for (const [k, v] of next) {
          if (v.status === 'done' || v.status === 'error') next.delete(k);
        }
        return next;
      });
    }, 2000);
    queueSweepTimers.current.add(id);
  }
  const [movingCover, setMovingCover] = useState(false);

  // ── Feedback em mídia ──────────────────────────────────────────────────────────
  // Open notes (client + internal, current file only) per media item, for the tile badges.
  const openNoteCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const n of notes ?? []) {
      if (n.status !== 'open' || n.is_previous_version || n.current_link_id == null) continue;
      counts.set(n.current_link_id, (counts.get(n.current_link_id) ?? 0) + 1);
    }
    return counts;
  }, [notes]);

  // After a slide is replaced or removed, offer to close the open notes on it.
  const [resolvePrompt, setResolvePrompt] = useState<{
    ids: number[];
    kind: 'image' | 'video';
  } | null>(null);
  const adjustNotes = useRef<{ ids: number[]; kind: 'image' | 'video' }>({
    ids: [],
    kind: 'image',
  });
  // Every open note on the file, the client's and the team's internal ones: it matches
  // the tile badge, and none of them points at what was replaced.
  const openIdsOn = (linkId: number) => openNotesOnLink(notes ?? [], linkId).map((n) => n.id);
  const offerResolve = (ids: number[], kind: 'image' | 'video') => {
    if (ids.length > 0) setResolvePrompt({ ids, kind });
  };
  async function confirmResolve() {
    const ids = resolvePrompt?.ids;
    setResolvePrompt(null);
    if (!ids || ids.length === 0) return;
    await changeNoteStatus(ids, 'resolved');
  }
  /** Resolve / reopen, then refresh. Returns false when the change itself failed (after a
   *  pt-BR toast, never raw RPC text). A refresh failure after a saved change is not the
   *  user's problem: it is logged, not toasted. */
  async function changeNoteStatus(ids: number[], status: 'open' | 'resolved'): Promise<boolean> {
    try {
      await setMediaNoteStatus(ids, status);
    } catch {
      toast.error(t('mediaGallery.noteUpdateFailed'));
      return false;
    }
    try {
      await onNotesChanged?.();
    } catch (e) {
      console.warn('media notes refresh failed', e);
    }
    return true;
  }
  /** The ratio of the post's format; in Imagem, the one closest to the file. */
  function initialRatioFor(m: PostMedia): '9:16' | '16:9' | undefined {
    if (!videoFormat || m.kind !== 'video') return undefined;
    const horizontal =
      videoFormat.formato === 'feed'
        ? mediaOrientacao(m.width, m.height) === 'horizontal'
        : videoFormat.formato === 'video_horizontal';
    return horizontal ? '16:9' : '9:16';
  }
  /** Opens the replace/adjust editor, remembering which open notes were on that file. */
  function startAdjust(m: PostMedia, ratio = initialRatioFor(m)) {
    adjustNotes.current = { ids: openIdsOn(m.id), kind: m.kind };
    setAdjustingRatio(ratio);
    setAdjustingMedia(m);
  }
  async function handleCreateInternalNote(input: InternalNoteInput) {
    await createInternalMediaNote({ postId, ...input });
    await onNotesChanged?.();
  }

  // A conversation chip asks for a media item: open the lightbox on it.
  const handledFocusNonce = useRef<number | null>(null);
  useEffect(() => {
    if (!openLinkRequest || handledFocusNonce.current === openLinkRequest.nonce) return;
    const i = media.findIndex((m) => m.id === openLinkRequest.linkId);
    if (i < 0) return;
    handledFocusNonce.current = openLinkRequest.nonce;
    setLightboxIndex(i);
  }, [openLinkRequest, media]);

  // Preload images into browser cache so lightbox opens instantly.
  const preloadCache = useRef<HTMLImageElement[]>([]);
  useEffect(() => {
    preloadCache.current = media
      .filter((m) => m.kind === 'image' && m.url)
      .map((m) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = m.url!;
        return img;
      });
  }, [media]);

  const refresh = () => qc.invalidateQueries({ queryKey: ['post-media', postId] });
  const refreshWithCovers = () => {
    refresh();
    qc.invalidateQueries({ queryKey: ['workflow-covers'] });
  };
  const canAdjust = !effectiveDisabled && !adjustmentDisabled;
  // A video sharing a feed post with other media is a carousel item, not a
  // Reel — it should follow the same feed ratios as an image there instead
  // of being pushed toward the ratios of a video alone in the post.
  const isCarousel = !forStories && media.length > 1;
  // A Reel's cover is the video's thumbnail. Uploaded as a second file, a
  // portrait cover turns the post into a 2-slide carousel and fails the feed
  // ratio check. Point the user at the thumbnail instead of "ajustar proporção",
  // and judge the video by Reel rules since that's what it becomes once moved.
  const reelCover = targetsInstagram && !forStories ? findMisplacedReelCover(media) : null;
  // "Adicionar"/"Escolher" take the first item's shape, so the grid row reads as one strip.
  const addTileAspect = media[0] ? mediaPreviewAspect(media[0]) : 1;
  const validationOpts = { forStories, isCarousel: isCarousel && !reelCover };
  const invalidMedia = targetsInstagram
    ? media.filter(
        (m) =>
          m !== reelCover?.image &&
          !m.media_lost_at &&
          validateMedia([m], validationOpts).length > 0,
      )
    : [];
  // ── Video format vs file ──────────────────────────────────────────────────────
  const formato = videoFormat?.formato;
  const changeVideoFormat = videoFormat?.onChange;
  const matchingFormat = formato && changeVideoFormat ? suggestedVideoFormat(formato, media) : null;
  const showFormatSuggestion =
    canAdjust &&
    !!matchingFormat &&
    acceptedFormatFor !== media[0].id &&
    !isSuggestionDismissed(postId, media[0].id, formato!);
  // In the horizontal format 9:16 is not the goal, and a mismatch already has its own
  // suggestion, which "Manter assim" silences together with this notice.
  const recommendPortrait =
    targetsInstagram && formato !== 'video_horizontal' && matchingFormat === null;
  const publishesToInstagram = targetsInstagram && videoFormat?.reelsNote !== false;
  const publishesAsReel =
    publishesToInstagram &&
    formato === 'video_horizontal' &&
    media.length === 1 &&
    media[0].kind === 'video' &&
    !media[0].media_lost_at &&
    mediaOrientacao(media[0].width, media[0].height) === 'horizontal';

  const announced = showFormatSuggestion
    ? suggestionText(t, media[0], formato!, matchingFormat!)
    : null;

  /** The suggestion is about to go away (or just did) with the focused button inside it. Never
   *  takes the focus from anywhere else: a field, a dialog, an error. */
  function focusGalleryAfterSuggestion() {
    const active = document.activeElement;
    const free = !active || active === document.body || suggestionRef.current?.contains(active);
    if (free) rootRef.current?.focus({ preventScroll: true });
  }

  async function acceptFormat(target: VideoFormat): Promise<boolean> {
    const saved = await changeVideoFormat!(target).catch(() => false);
    // The new format only arrives with the post's refetch: keep the suggestion away until then.
    if (saved) {
      setAcceptedFormatFor(media[0].id);
      focusGalleryAfterSuggestion();
    }
    return saved;
  }

  const portraitSuggestions = recommendPortrait
    ? media.filter(
        (m) =>
          !m.media_lost_at &&
          ((m.kind === 'video' && !isCarousel) || forStories) &&
          m.width &&
          m.height &&
          Math.abs(m.width / m.height - 9 / 16) > 0.005 &&
          !invalidMedia.includes(m),
      )
    : [];
  const atLimit = maxFiles != null && media.length >= maxFiles;

  function setQueueRow(uid: string, row: Parameters<typeof uploadQueue.set>[1] | null) {
    setUploadQueue((prev) => {
      const next = new Map(prev);
      if (row) next.set(uid, row);
      else next.delete(uid);
      return next;
    });
  }

  /** One picked file: thumbnail (or the manual-thumbnail queue), then the upload. */
  async function uploadOne({ file, uid, sortOrder }: UploadItem): Promise<UploadOutcome> {
    try {
      let thumbnail: File | undefined;
      let thumbnailFrameMs: number | undefined;
      if (detectKind(file) === 'video') {
        try {
          const frame = await extractVideoFrameWithTime(file);
          thumbnail = frame.file;
          thumbnailFrameMs = Math.round(frame.timeSeconds * 1000);
        } catch (err) {
          // Browser can't decode this video — fall back to asking for a
          // manual thumbnail (finalize rejects videos without one).
          console.warn(`[thumbnail] auto-extraction failed for ${file.name}:`, err);
          setPendingVideos((prev) => [...prev, { file, sortOrder }]);
          setQueueRow(uid, null);
          return 'deferred';
        }
      }
      setQueueRow(uid, { name: file.name, pct: 0, status: 'uploading' });
      const uploaded = await uploadPostMedia({
        postId,
        file,
        thumbnail,
        thumbnailFrameMs,
        thumbnailSource: thumbnail ? 'auto' : undefined,
        sortOrder,
        onProgress: (p) =>
          setQueueRow(uid, {
            name: file.name,
            pct: Math.round((p.loaded / p.total) * 100),
            status: 'uploading',
          }),
      });
      setQueueRow(uid, { name: file.name, pct: 100, status: 'done' });
      if (uploaded.kind === 'video') {
        toast.success(t('mediaGallery.videoUploaded'), {
          action: {
            label: t('mediaGallery.adjustThumbnail'),
            onClick: () => setEditingMedia(uploaded),
          },
        });
      }
      return 'ok';
    } catch (e) {
      toast.error(`${file.name}: ${(e as Error).message}`);
      setQueueRow(uid, { name: file.name, pct: 0, status: 'error' });
      return 'error';
    }
  }

  const downscaleOffer = useDownscaleOffer({
    forStories,
    upload: uploadOne,
    setConverting: ({ file, uid }, pct) =>
      setQueueRow(uid, pct === null ? null : { name: file.name, pct, status: 'converting' }),
  });

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const fileArr = Array.from(files);

    setUploading(true);
    const stamp = Date.now();
    // Append after existing media and assign each file a sort_order from its
    // position in the selection. Without this, concurrent uploads land in
    // finalize-completion order (effectively random) instead of picked order.
    const base = media.length;
    const all = fileArr.map((file, i) => ({
      file,
      uid: `upload-${stamp}-${i}`,
      sortOrder: base + i,
    }));
    // Oversize-only videos wait for the downscale offer; everything else uploads now.
    const { immediate: items, held } = targetsInstagram
      ? // Probing takes up to 10 s before any upload row exists; track it so a
        // silent deploy swap can't drop the pick in that window.
        await trackUnsavedWork(downscaleOffer.split(all, base - (reelCover ? 1 : 0)))
      : { immediate: all, held: [] };
    setUploadQueue((prev) => {
      const next = new Map(prev);
      items.forEach(({ file, uid }) =>
        next.set(uid, { name: file.name, pct: 0, status: 'uploading' }),
      );
      return next;
    });

    let hasError = false;
    let deferredCount = 0;
    const [, heldStats] = await Promise.all([
      uploadMany(items, async (item) => {
        const outcome = await uploadOne(item);
        if (outcome === 'deferred') deferredCount++;
        if (outcome === 'error') hasError = true;
      }),
      downscaleOffer.resolveHeld(held),
    ]);
    const attempted = items.length + heldStats.attempted;
    deferredCount += heldStats.deferred;
    hasError ||= heldStats.hasError;

    refreshWithCovers();
    if (!hasError && deferredCount < attempted) toast.success(t('mediaGallery.uploadDone'));
    setUploading(false);
    scheduleQueueSweep();
  }

  async function handleVideoThumbnail(rawThumbnail: File) {
    const pending = pendingVideos[0];
    if (!pending) return;
    const video = pending.file;
    let thumbnail: File;
    try {
      thumbnail = await encodeImageAsJpeg(rawThumbnail);
    } catch {
      toast.error(t('thumbnailEditor.imageError'));
      return; // keep the video queued so the user can retry
    }
    setPendingVideos((prev) => prev.slice(1));
    setUploading(true);
    const uid = `upload-video-${Date.now()}`;
    setUploadQueue((prev) => {
      const next = new Map(prev);
      next.set(uid, { name: video.name, pct: 0, status: 'uploading' });
      return next;
    });
    try {
      await uploadPostMedia({
        postId,
        file: video,
        thumbnail,
        // The browser couldn't read the video, so the person picked an image as its cover.
        thumbnailSource: 'image',
        sortOrder: pending.sortOrder,
        onProgress: (p) =>
          setUploadQueue((prev) => {
            const next = new Map(prev);
            next.set(uid, {
              name: video.name,
              pct: Math.round((p.loaded / p.total) * 100),
              status: 'uploading',
            });
            return next;
          }),
      });
      setUploadQueue((prev) => {
        const next = new Map(prev);
        next.set(uid, { name: video.name, pct: 100, status: 'done' });
        return next;
      });
      refreshWithCovers();
      toast.success(t('mediaGallery.videoUploaded'));
    } catch (e) {
      toast.error((e as Error).message);
      setUploadQueue((prev) => {
        const next = new Map(prev);
        next.set(uid, { name: video.name, pct: 0, status: 'error' });
        return next;
      });
    } finally {
      setUploading(false);
      scheduleQueueSweep();
    }
  }

  async function handleDownloadAll() {
    if (media.length === 0) return;
    setDownloading(true);
    try {
      // A one-file zip is just friction — hand the file over directly.
      if (media.length === 1) {
        toastDownloadOutcome(await downloadMedia(media[0]));
        return;
      }

      const downloadable = media.filter((m) => m.url);
      const fetchEntries = () =>
        Promise.all(
          downloadable.map(async (m) => {
            try {
              const res = await fetchWithRetry(m.url!, { cache: 'no-store' });
              const blob = await res.blob();
              return { filename: m.original_filename, blob };
            } catch (err) {
              throw new Error(
                t('mediaGallery.downloadFileFailed', {
                  name: m.original_filename,
                  error: (err as Error).message,
                }),
              );
            }
          }),
        );

      // In the iOS app a zip can't be saved (no download UI) and couldn't reach Photos
      // anyway: one share sheet with every file offers "Save N Images" instead.
      const native = await shareNatively(
        downloadable.map((m) => ({ url: m.url!, filename: m.original_filename })),
      );
      if (native) {
        toastDownloadOutcome(native);
        return;
      }
      const shared = await shareInApp(downloadable.map((m) => m.url).join('\n'), async () =>
        Promise.all((await fetchEntries()).map((e) => toShareableFile(e.blob, e.filename))),
      );
      if (shared) {
        toastDownloadOutcome(shared);
        return;
      }

      const entries = await fetchEntries();

      const zip = new JSZip();
      const seen = new Map<string, number>();
      for (const { filename: rawName, blob } of entries) {
        let filename = rawName;
        const count = seen.get(rawName) ?? 0;
        if (count > 0) {
          const dotIdx = filename.lastIndexOf('.');
          filename =
            dotIdx > 0
              ? `${filename.slice(0, dotIdx)} (${count})${filename.slice(dotIdx)}`
              : `${filename} (${count})`;
        }
        seen.set(rawName, count + 1);
        zip.file(filename, blob);
      }

      const zipBlob = await zip.generateAsync({ type: 'blob' });
      saveBlob(zipBlob, `media-${postId}.zip`);
      toast.success(t('mediaGallery.downloadDone'));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDownloading(false);
    }
  }

  async function handleUseAsReelCover() {
    if (!reelCover || movingCover) return;
    const { video, image } = reelCover;
    const openIds = openIdsOn(image.id);
    setMovingCover(true);
    try {
      await trackUnsavedWork(
        (async () => {
          const res = await fetchWithRetry(image.url!, { cache: 'no-store' });
          if (!res.ok) throw new Error(t('mediaGallery.reelCoverFetchError'));
          const blob = await res.blob();
          const raw = new File([blob], image.original_filename, {
            type: blob.type || image.mime_type,
          });
          await updateVideoThumbnail(video.id, await encodeImageAsJpeg(raw));
          // Only drop the slide once the cover is safely on the video.
          await deletePostMedia(image.id);
        })(),
      );
      toast.success(t('mediaGallery.reelCoverMoved'));
      offerResolve(openIds, 'image');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMovingCover(false);
      refreshWithCovers();
      // Dropping the slide can change which file the grid tile shows.
      qc.invalidateQueries({ queryKey: ['workflow-grid'] });
    }
  }

  /** Claims success only when a file was saved or the share sheet finished. */
  function toastDownloadOutcome(outcome: DownloadOutcome) {
    if (outcome === 'saved' || outcome === 'shared') toast.success(t('mediaGallery.downloadDone'));
  }

  async function downloadSingle(m: PostMedia) {
    try {
      toastDownloadOutcome(await downloadMedia(m));
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleDelete(id: number) {
    const openIds = openIdsOn(id);
    const kind = media.find((m) => m.id === id)?.kind ?? 'image';
    try {
      await deletePostMedia(id);
      refresh();
      offerResolve(openIds, kind);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handlePickFiles(fileIds: number[]) {
    const base = media.length;
    try {
      await Promise.all(fileIds.map((fileId, i) => linkFileToPost(fileId, postId, base + i)));
      refresh();
      toast.success(t('mediaGallery.filesLinked', { n: fileIds.length }));
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  if (mediaLoading) {
    return (
      <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
        {[1, 0.5, 0.2].map((opacity, i) => (
          <div
            key={i}
            className="aspect-square rounded-xl bg-stone-100 dark:bg-stone-800 animate-pulse"
            style={{ opacity }}
          />
        ))}
      </div>
    );
  }

  // Auto-clean placeholder: the media was deliberately deleted after
  // publication, so an empty grid here means "removed", not "add some".
  if (media.length === 0 && mediaAutocleanedAt) {
    const publication = instagramPermalink
      ? { href: instagramPermalink, label: t('mediaGallery.autocleanedViewInstagram') }
      : tiktokPostUrl
        ? { href: tiktokPostUrl, label: t('mediaGallery.autocleanedViewTiktok') }
        : null;
    return (
      <div className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-stone-300 bg-stone-50 px-4 py-8 text-center dark:border-stone-600 dark:bg-stone-800">
        <ImageOff className="h-5 w-5 text-stone-400 dark:text-stone-500" aria-hidden="true" />
        <span className="text-[13px] font-semibold text-stone-700 dark:text-stone-200">
          {t('mediaGallery.autocleanedTitle')}
        </span>
        <span className="text-[12px] text-stone-500 dark:text-stone-400">
          {t('mediaGallery.autocleanedDesc', {
            date: new Date(mediaAutocleanedAt).toLocaleDateString(getIntlLocale()),
          })}
        </span>
        {publication && (
          <a
            href={sanitizeUrl(publication.href)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-[12px] font-medium text-stone-700 transition-colors hover:bg-stone-100 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-700"
          >
            {publication.label}
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        )}
      </div>
    );
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (effectiveDisabled || atLimit) return;
    const files = e.dataTransfer.files;
    if (files.length > 0) handleFiles(files);
  };

  const handleDragOverEvent = (e: React.DragEvent) => {
    e.preventDefault();
    if (!effectiveDisabled && !atLimit) setDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setDragOver(false);
  };

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label={t('labels.media')}
      tabIndex={-1}
      className="relative space-y-3 outline-none"
    >
      {reelCover && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-3 text-amber-950 ring-1 ring-amber-200 dark:bg-amber-950/30 dark:text-amber-100">
          <div className="min-w-[14rem] flex-1 space-y-1 text-xs">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <AlertTriangle size={16} className="shrink-0" />
              {t('mediaGallery.reelCoverTitle')}
            </p>
            <p className="break-all font-semibold">{reelCover.image.original_filename}</p>
            <p>{t('mediaGallery.reelCoverDesc')}</p>
          </div>
          {canAdjust && (
            <button
              type="button"
              disabled={movingCover}
              onClick={handleUseAsReelCover}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#12151a] px-3 py-2 text-xs font-semibold text-white hover:bg-black disabled:opacity-60"
            >
              <ImageIcon size={14} />
              {movingCover ? t('mediaGallery.reelCoverMoving') : t('mediaGallery.reelCoverAction')}
            </button>
          )}
        </div>
      )}
      {invalidMedia.length > 0 && (
        <div className="space-y-3 rounded-xl bg-amber-50 px-3 py-3 text-amber-950 ring-1 ring-amber-200 dark:bg-amber-950/30 dark:text-amber-100">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle size={16} />
            {t('mediaGallery.filesNeedAdjustment', { count: invalidMedia.length })}
          </p>
          {invalidMedia.map((m) => {
            const oversize = oversizeOnly(m, validationOpts);
            return (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0 flex-1">
                  <p className="break-all font-semibold">{m.original_filename}</p>
                  {oversize.eligible
                    ? oversize.reasons.map((reason) => (
                        <p key={reason}>
                          {t(
                            reason === 'width'
                              ? 'mediaGallery.downscale.reasonWidth'
                              : 'mediaGallery.downscale.reasonSize',
                          )}
                        </p>
                      ))
                    : validateMedia([m], validationOpts).map((issue) => (
                        <p key={issue.message}>{issue.message}</p>
                      ))}
                </div>
                {canAdjust && oversize.eligible && (
                  <button
                    type="button"
                    aria-label={t('mediaGallery.downscale.actionOf', { name: m.original_filename })}
                    onClick={() => setDownscalingMedia(m)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#12151a] px-3 py-2 text-xs font-semibold text-white hover:bg-black"
                  >
                    <Minimize2 size={14} />
                    {t('mediaGallery.downscale.action')}
                  </button>
                )}
                {canAdjust && !oversize.eligible && (
                  <button
                    type="button"
                    aria-label={t('mediaGallery.adjustRatioOf', { name: m.original_filename })}
                    onClick={() => startAdjust(m)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#12151a] px-3 py-2 text-xs font-semibold text-white hover:bg-black"
                  >
                    <Crop size={14} />
                    {t('mediaGallery.adjustRatio')}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      {showFormatSuggestion && (
        <div ref={suggestionRef}>
          <VideoFormatSuggestion
            key={`${media[0].id}:${formato}`}
            media={media[0]}
            formato={formato!}
            suggested={matchingFormat!}
            phone={phone}
            onAccept={() => acceptFormat(matchingFormat!)}
            onAdjust={formato === 'feed' ? undefined : () => startAdjust(media[0])}
            onDismiss={() => {
              dismissSuggestion(postId, media[0].id, formato!);
              bumpDismissed();
              focusGalleryAfterSuggestion();
            }}
          />
        </div>
      )}
      {publishesAsReel && (
        <p className="text-xs text-muted-foreground">
          {t('mediaGallery.videoFormat.publishesAsReel')}
        </p>
      )}
      {canAdjust && portraitSuggestions.length > 0 && (
        <div className="rounded-xl border p-3 text-xs text-muted-foreground">
          <p className="mb-2">{t('mediaGallery.portraitRecommended')}</p>
          {portraitSuggestions.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => startAdjust(m, '9:16')}
              className="mr-2 mt-1 rounded-lg border px-2 py-1 text-foreground hover:bg-muted"
            >
              {t('mediaGallery.adjustToPortrait', { name: m.original_filename })}
            </button>
          ))}
        </div>
      )}
      {!forStories && media.length > CAROUSEL_MAX_ITEMS && (
        <div className="flex items-start gap-2 rounded-xl bg-amber-50 ring-1 ring-amber-200/60 px-3 py-2.5 text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500 mt-0.5" />
          <div className="flex flex-col gap-0.5">
            <span className="text-[12.5px] font-semibold">{t('mediaGallery.carouselLimit')}</span>
            <span className="text-[12px] text-stone-600">
              {t('mediaGallery.carouselLimitDesc', {
                max: CAROUSEL_MAX_ITEMS,
                count: media.length,
              })}
            </span>
          </div>
        </div>
      )}
      {phone && (
        <PhoneMediaStrip
          media={media}
          max={forStories ? null : CAROUSEL_MAX_ITEMS}
          disabled={!!effectiveDisabled}
          atLimit={atLimit}
          uploading={uploading}
          downloading={downloading}
          reorderMode={reorderMode}
          onReorderModeChange={setReorderMode}
          sensors={phoneSensors}
          onDragEnd={handleDragEnd}
          invalidMedia={invalidMedia}
          reelCoverImageId={canAdjust ? (reelCover?.image.id ?? null) : null}
          labels={{
            add: t('mediaGallery.add'),
            uploading: t('mediaGallery.uploading'),
            choose: t('mediaGallery.choose'),
            downloadAll: t('mediaGallery.downloadAll'),
            downloading: t('mediaGallery.downloading'),
            reelCover: t('mediaGallery.reelCoverAction'),
          }}
          onFiles={handleFiles}
          onChooseFromLibrary={() => setShowFilePicker(true)}
          onDownloadAll={handleDownloadAll}
          onOpen={(i) => setLightboxIndex(i)}
          openNoteCounts={openNoteCounts}
          actionsFor={(m, i) => {
            const edit: ContextMenuAction[] = [];
            if (!effectiveDisabled) {
              if (i > 0)
                edit.push({
                  label: t('mediaGallery.setAsCover'),
                  onSelect: () => void moveToFront(m.id),
                  icon: <Star />,
                });
              if (m.kind === 'video' && !m.media_lost_at)
                edit.push({
                  label: t('mediaGallery.chooseThumbnailAction'),
                  onSelect: () => setEditingMedia(m),
                  icon: <ImageIcon />,
                });
              if (
                canAdjust &&
                !m.media_lost_at &&
                targetsInstagram &&
                oversizeOnly(m, validationOpts).eligible
              )
                edit.push({
                  label: t('mediaGallery.downscale.action'),
                  onSelect: () => setDownscalingMedia(m),
                  icon: <Minimize2 />,
                });
              if (canAdjust && !m.media_lost_at)
                edit.push({
                  label: t('mediaGallery.adjustRatio'),
                  onSelect: () => startAdjust(m),
                  icon: <Crop />,
                });
              if (canAdjust && reelCover && m.id === reelCover.image.id)
                edit.push({
                  label: t('mediaGallery.reelCoverAction'),
                  onSelect: () => void handleUseAsReelCover(),
                  disabled: movingCover,
                  icon: <ImageIcon />,
                });
              if (media.length > 1)
                edit.push({
                  label: t('mediaGallery.reorder'),
                  onSelect: () => setReorderMode(true),
                  icon: <Move />,
                });
            }
            const sections: ContextMenuAction[][] = [];
            if (edit.length) sections.push(edit);
            if (m.url && !m.media_lost_at)
              sections.push([
                {
                  label: t('mediaGallery.download'),
                  onSelect: () => void downloadSingle(m),
                  icon: <Download />,
                },
              ]);
            if (!effectiveDisabled)
              sections.push([
                {
                  label: t('mediaGallery.remove'),
                  destructive: true,
                  onSelect: () => void handleDelete(m.id),
                  icon: <Trash2 />,
                },
              ]);
            return sections;
          }}
        />
      )}
      {!phone && (
        <>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={media.map((m) => m.id)} strategy={rectSortingStrategy}>
              <div className="grid grid-cols-4 sm:grid-cols-6 items-start gap-2">
                {media.map((m, i) => (
                  <SortableMediaTile
                    key={m.id}
                    media={m}
                    disabled={effectiveDisabled}
                    onOpen={() => setLightboxIndex(i)}
                    openNotes={openNoteCounts.get(m.id) ?? 0}
                    onAdjust={canAdjust && !m.media_lost_at ? () => startAdjust(m) : undefined}
                    onDownscale={
                      canAdjust &&
                      !m.media_lost_at &&
                      targetsInstagram &&
                      oversizeOnly(m, validationOpts).eligible
                        ? () => setDownscalingMedia(m)
                        : undefined
                    }
                    downscaleLabel={t('mediaGallery.downscale.action')}
                    needsAdjustment={invalidMedia.includes(m)}
                    onDelete={() => handleDelete(m.id)}
                    onEditThumbnail={
                      m.kind === 'video' && !m.media_lost_at ? () => setEditingMedia(m) : undefined
                    }
                  />
                ))}
                {!effectiveDisabled && !atLimit && (
                  <label
                    onDrop={handleDrop}
                    onDragOver={handleDragOverEvent}
                    onDragLeave={handleDragLeave}
                    style={{ aspectRatio: String(addTileAspect) }}
                    className={`flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed cursor-pointer transition-colors ${dragOver ? 'ring-2 ring-[#eab308] border-[#eab308] bg-[#eab308]/10 text-[#eab308]' : 'border-stone-300 bg-stone-50 text-stone-500 hover:border-stone-400 hover:bg-stone-100 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-400 dark:hover:border-stone-500 dark:hover:bg-stone-700'}`}
                  >
                    <Upload className="h-4 w-4" />
                    <span className="text-[11px]">
                      {dragOver
                        ? t('mediaGallery.dropHere')
                        : uploading
                          ? t('mediaGallery.uploading')
                          : t('mediaGallery.add')}
                    </span>
                    <input
                      type="file"
                      multiple
                      accept="image/*,video/*"
                      hidden
                      onChange={(e) => {
                        handleFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                )}
                {!effectiveDisabled && !atLimit && (
                  <button
                    type="button"
                    onClick={() => setShowFilePicker(true)}
                    style={{ aspectRatio: String(addTileAspect) }}
                    className="flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-stone-300 bg-stone-50 text-stone-500 hover:border-stone-400 hover:bg-stone-100 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-400 dark:hover:border-stone-500 dark:hover:bg-stone-700 cursor-pointer transition-colors"
                  >
                    <FolderOpen className="h-4 w-4" />
                    <span className="text-[11px]">{t('mediaGallery.choose')}</span>
                  </button>
                )}
              </div>
            </SortableContext>
          </DndContext>

          {media.length > 0 && (
            <button
              type="button"
              onClick={handleDownloadAll}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11.5px] font-medium text-stone-600 bg-stone-100 hover:bg-stone-200 dark:text-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700 transition-colors disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {downloading
                ? t('mediaGallery.downloading')
                : t(media.length === 1 ? 'mediaGallery.downloadOne' : 'mediaGallery.downloadAll')}
            </button>
          )}

          {!effectiveDisabled && !atLimit && (
            <UploadHint icon="🎬" text={t('mediaGallery.thumbnailHint')} />
          )}
        </>
      )}

      {uploadQueue.size > 0 && (
        <div className="space-y-1.5">
          {[...uploadQueue.entries()].map(([uid, item]) => (
            <div
              key={uid}
              className="rounded-xl bg-stone-50 ring-1 ring-stone-200/80 dark:bg-[var(--surface-2)] dark:ring-[color:var(--border-color)] px-3 py-2"
            >
              <div className="flex items-center justify-between text-[11.5px] text-stone-600 dark:text-[color:var(--text-muted)] mb-1">
                <span className="truncate pr-2">{item.name}</span>
                <span className="tabular-nums font-medium text-stone-900 dark:text-[color:var(--text-main)]">
                  {item.status === 'done'
                    ? '✓'
                    : item.status === 'error'
                      ? t('mediaGallery.error')
                      : item.status === 'converting'
                        ? t('mediaGallery.downscale.converting', { pct: item.pct })
                        : `${item.pct}%`}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-stone-200 dark:bg-[var(--surface-3)] overflow-hidden">
                <div
                  className={`h-full transition-all ${item.status === 'error' ? 'bg-red-500' : item.status === 'done' ? 'bg-emerald-500' : 'bg-stone-900 dark:bg-[var(--cta-bg)]'}`}
                  style={{ width: `${item.status === 'error' ? 100 : item.pct}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {pendingVideos.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl bg-amber-50 ring-1 ring-amber-200/60 px-3 py-2.5 text-amber-900">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
            <span className="text-[12.5px] font-semibold">{t('mediaGallery.videoThumbnail')}</span>
          </div>
          <span className="text-[12px] text-stone-600">
            {t('mediaGallery.thumbnailFallback')} <strong>{pendingVideos[0].file.name}</strong>
          </span>
          {pendingVideos.length > 1 && (
            <span className="text-[11px] text-stone-500">
              {t('mediaGallery.remainingVideos', { count: pendingVideos.length - 1 })}
            </span>
          )}
          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-stone-900 text-white text-[11px] font-semibold cursor-pointer hover:bg-stone-700">
              {t('mediaGallery.chooseThumbnail')}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleVideoThumbnail(f);
                  e.target.value = '';
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => setPendingVideos((prev) => prev.slice(1))}
              className="text-[11px] text-stone-500 hover:text-stone-700"
            >
              {tc('actions.cancel')}
            </button>
          </div>
        </div>
      )}

      <PostMediaLightbox
        media={media}
        initialIndex={lightboxIndex ?? 0}
        open={lightboxIndex !== null}
        onOpenChange={(o) => {
          if (!o) setLightboxIndex(null);
        }}
        notes={notes}
        onCreateInternalNote={notes !== undefined ? handleCreateInternalNote : undefined}
        onNoteStatus={notes !== undefined ? changeNoteStatus : undefined}
        authors={noteAuthors}
      />

      <ResolveNotesPrompt
        open={resolvePrompt !== null}
        count={resolvePrompt?.ids.length ?? 0}
        kind={resolvePrompt?.kind}
        onConfirm={() => void confirmResolve()}
        onCancel={() => setResolvePrompt(null)}
      />

      {adjustingMedia && (
        <MediaAdjustmentDialog
          key={adjustingMedia.id}
          media={adjustingMedia}
          forStories={forStories}
          isCarousel={isCarousel}
          initialRatio={adjustingRatio}
          targetsInstagram={publishesToInstagram}
          layout={phone ? 'phone' : 'default'}
          onClose={() => setAdjustingMedia(null)}
          onReplaced={() => {
            // Success only: onUpdated also fires after a failed or aborted save.
            offerResolve(adjustNotes.current.ids, adjustNotes.current.kind);
            adjustNotes.current = { ids: [], kind: 'image' };
          }}
          onUpdated={() => {
            refreshWithCovers();
            qc.invalidateQueries({ queryKey: ['workflow-grid'] });
            qc.invalidateQueries({ queryKey: ['automation-production-covers'] });
            qc.invalidateQueries({ queryKey: ['folder-contents'] });
          }}
        />
      )}

      <DownscaleMediaDialog
        media={downscalingMedia}
        forStories={forStories}
        onOpenChange={(open) => {
          if (!open) setDownscalingMedia(null);
        }}
        onDone={refreshWithCovers}
      />

      {downscaleOffer.dialog}

      <ThumbnailPickerDialog
        media={editingMedia ? (media.find((m) => m.id === editingMedia.id) ?? editingMedia) : null}
        onClose={() => setEditingMedia(null)}
        onUpdated={refreshWithCovers}
        layout={phone ? 'phone' : 'default'}
      />

      <FilePickerModal
        open={showFilePicker}
        onClose={() => setShowFilePicker(false)}
        onSelect={handlePickFiles}
        filterKind={['image', 'video']}
      />

      {/* Always mounted, and last so it adds no gap: a live region only speaks on changes. */}
      <p role="status" className="sr-only">
        {announced && `${announced.title}. ${announced.body}`}
      </p>
    </div>
  );
}

interface PhoneMediaStripProps {
  media: PostMedia[];
  /** Carousel cap ("N de 10"); null for Stories. */
  max: number | null;
  disabled: boolean;
  atLimit: boolean;
  uploading: boolean;
  downloading: boolean;
  reorderMode: boolean;
  onReorderModeChange: (on: boolean) => void;
  sensors: ReturnType<typeof useSensors>;
  onDragEnd: (e: DragEndEvent) => void;
  invalidMedia: PostMedia[];
  reelCoverImageId: number | null;
  labels: {
    add: string;
    uploading: string;
    choose: string;
    downloadAll: string;
    downloading: string;
    reelCover: string;
  };
  onFiles: (files: FileList | null) => void;
  onChooseFromLibrary: () => void;
  onDownloadAll: () => void;
  onOpen: (index: number) => void;
  openNoteCounts: Map<number, number>;
  actionsFor: (m: PostMedia, index: number) => ContextMenuAction[][];
}

/**
 * The phone editor's media strip (EditorConteudo / C0bMidiaMenu mockups). A tap opens
 * the lightbox, a hold opens the item's menu (Definir como capa, Escolher miniatura,
 * Ajustar proporção, Reordenar, Baixar, Remover). Dragging exists only in Reordenar
 * mode, where the touch sensor (250 ms) is the hold's owner instead of the menu.
 */
function PhoneMediaStrip({
  media,
  max,
  disabled,
  atLimit,
  uploading,
  downloading,
  reorderMode,
  onReorderModeChange,
  sensors,
  onDragEnd,
  invalidMedia,
  reelCoverImageId,
  labels,
  onFiles,
  onChooseFromLibrary,
  onDownloadAll,
  onOpen,
  openNoteCounts,
  actionsFor,
}: PhoneMediaStripProps) {
  const { t } = useTranslation('posts');
  const canReorder = reorderMode && !disabled && media.length > 1;
  return (
    <section className="phone-media" aria-label={t('labels.media')}>
      <div className="phone-media__head">
        <span className="phone-media__title">{t('labels.media')}</span>
        <span className="phone-media__count">
          {max != null
            ? t('mediaGallery.countOfMax', { count: media.length, max })
            : `${media.length}`}
        </span>
        <span className="phone-media__actions">
          {reorderMode ? (
            <button
              type="button"
              className="phone-media__link"
              onClick={() => onReorderModeChange(false)}
            >
              {t('mediaGallery.done')}
            </button>
          ) : (
            media.length > 0 && (
              <button
                type="button"
                className="phone-media__link"
                onClick={onDownloadAll}
                disabled={downloading}
              >
                {downloading ? labels.downloading : labels.downloadAll}
              </button>
            )
          )}
        </span>
      </div>
      {reorderMode && (
        <p className="phone-media__hint" role="status">
          {t('mediaGallery.reorderHint')}
        </p>
      )}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={canReorder ? onDragEnd : undefined}
      >
        <SortableContext items={media.map((m) => m.id)} strategy={horizontalListSortingStrategy}>
          <div className="phone-media__strip" data-reordering={canReorder || undefined}>
            {media.map((m, i) =>
              canReorder ? (
                <PhoneSortableTile key={m.id} media={m} index={i} />
              ) : (
                <ContextMenu
                  key={m.id}
                  label={t('mediaGallery.actionsOf', { name: m.original_filename })}
                  sections={actionsFor(m, i)}
                  className="phone-media__hold"
                  preview={<PhoneTileVisual media={m} large />}
                >
                  <button
                    type="button"
                    className="phone-media__tile"
                    style={phoneTileStyle(m)}
                    aria-label={t('mediaGallery.phoneTileLabel', {
                      name: m.original_filename,
                      cover: i === 0 ? t('mediaGallery.coverSuffix') : '',
                      videoCover:
                        m.kind === 'video' && !m.media_lost_at
                          ? `, ${videoCoverChipLabel(videoCoverState(m))}`
                          : '',
                      notes: openNoteLabel(openNoteCounts.get(m.id) ?? 0),
                    })}
                    onClick={() => onOpen(i)}
                  >
                    <PhoneTileVisual media={m} />
                    {i === 0 && (
                      <span className="phone-media__badge">{t('mediaGallery.cover')}</span>
                    )}
                    <OpenNotesCount
                      count={openNoteCounts.get(m.id) ?? 0}
                      className="phone-media__notes"
                    />
                    {(invalidMedia.includes(m) || m.id === reelCoverImageId) && (
                      <span className="phone-media__warn" title={t('mediaGallery.needsAdjustment')}>
                        <AlertTriangle size={12} aria-hidden="true" />
                      </span>
                    )}
                  </button>
                </ContextMenu>
              ),
            )}
            {!disabled && !atLimit && !reorderMode && (
              <>
                {/* A real label around the input: the native picker (photos, camera,
                    files) needs the tap itself, not a menu that closes first. */}
                <label className="phone-media__add">
                  <Plus aria-hidden="true" />
                  <span>{uploading ? labels.uploading : labels.add}</span>
                  <input
                    type="file"
                    multiple
                    accept="image/*,video/*"
                    hidden
                    onChange={(e) => {
                      onFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
                <button type="button" className="phone-media__add" onClick={onChooseFromLibrary}>
                  <FolderOpen aria-hidden="true" />
                  <span>{labels.choose}</span>
                </button>
              </>
            )}
          </div>
        </SortableContext>
      </DndContext>
    </section>
  );
}

/** Phone strip tiles keep the strip's height and take the media's width (see mediaPreviewAspect). */
const PHONE_TILE_HEIGHT = 92;

function phoneTileStyle(m: PostMedia): React.CSSProperties {
  return { width: Math.round(PHONE_TILE_HEIGHT * mediaPreviewAspect(m)) };
}

function PhoneTileVisual({ media: m, large = false }: { media: PostMedia; large?: boolean }) {
  const { t } = useTranslation('posts');
  if (m.media_lost_at) return <MediaUnavailable size="full" />;
  const src = m.kind === 'image' ? m.url : (m.thumbnail_url ?? null);
  const aspect = mediaPreviewAspect(m);
  // The long-press preview fits a min(72vw, 300px) box on its longer side.
  const largeStyle: React.CSSProperties | undefined = large
    ? aspect >= 1
      ? { width: 'min(72vw, 300px)', height: 'auto', aspectRatio: String(aspect) }
      : { height: 'min(72vw, 300px)', width: 'auto', aspectRatio: String(aspect) }
    : undefined;
  const cover = m.kind === 'video' ? videoCoverState(m) : null;
  return (
    <span
      className={large ? 'phone-media__visual phone-media__visual--large' : 'phone-media__visual'}
      style={largeStyle}
    >
      {src ? (
        <img src={src} alt="" crossOrigin="anonymous" draggable={false} />
      ) : (
        <ImageIcon aria-hidden="true" />
      )}
      {cover && (
        <span
          className="phone-media__video"
          data-custom-cover={isCustomVideoCover(cover) || undefined}
          title={videoCoverDescription(cover)}
        >
          <Video aria-hidden="true" />
          <span className="sr-only">{t('shared.video')}, </span>
          {large ? videoCoverChipLabel(cover) : videoCoverChipShortLabel(cover)}
        </span>
      )}
    </span>
  );
}

function PhoneSortableTile({ media: m, index }: { media: PostMedia; index: number }) {
  const { t } = useTranslation('posts');
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: m.id,
  });
  return (
    <div
      ref={setNodeRef}
      style={{
        ...phoneTileStyle(m),
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.6 : 1,
      }}
      {...attributes}
      {...listeners}
      className="phone-media__tile phone-media__tile--sortable"
      aria-label={t('mediaGallery.positionLabel', { name: m.original_filename, n: index + 1 })}
    >
      <PhoneTileVisual media={m} />
      {index === 0 && <span className="phone-media__badge">{t('mediaGallery.cover')}</span>}
    </div>
  );
}

interface SortableMediaTileProps {
  media: PostMedia;
  disabled?: boolean;
  onOpen: () => void;
  /** Open notes (client + internal) on this item. */
  openNotes?: number;
  onDelete: () => void;
  onEditThumbnail?: () => void;
  onAdjust?: () => void;
  /** Oversize-only video: "Reduzir resolução" beside "Ajustar proporção". */
  onDownscale?: () => void;
  downscaleLabel?: string;
  needsAdjustment?: boolean;
}

function SortableMediaTile({
  media: m,
  disabled,
  onOpen,
  openNotes = 0,
  onDelete,
  onEditThumbnail,
  onAdjust,
  onDownscale,
  downscaleLabel,
  needsAdjustment,
}: SortableMediaTileProps) {
  const { t } = useTranslation('posts');
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: m.id,
    disabled,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={onOpen}
      className="group flex min-w-0 cursor-grab touch-none flex-col gap-1 active:cursor-grabbing"
    >
      <div
        className="relative overflow-hidden rounded-xl bg-stone-100 ring-1 ring-stone-200/80"
        style={{ aspectRatio: String(mediaPreviewAspect(m)) }}
      >
        {m.media_lost_at ? (
          <MediaUnavailable size="full" />
        ) : m.kind === 'image' ? (
          <OptimizedImage
            src={m.url ?? ''}
            alt={m.original_filename}
            width={m.width ?? undefined}
            height={m.height ?? undefined}
            blurDataURL={m.blur_data_url ?? undefined}
            // Every other reader of this same url is cors-mode (preloader, lightbox,
            // zip download). Requesting it no-cors here would fetch each image twice
            // and keep two browser-cache entries for one object.
            crossOrigin="anonymous"
            className="w-full h-full object-cover pointer-events-none"
          />
        ) : (
          <video
            src={m.url ?? undefined}
            poster={m.thumbnail_url ?? undefined}
            crossOrigin="anonymous"
            muted
            className="w-full h-full object-cover pointer-events-none"
          />
        )}
        <OpenNotesCount
          count={openNotes}
          className="absolute left-1.5 top-1.5 flex items-center gap-0.5 rounded-full bg-[#12151a] px-1.5 py-0.5 text-[10px] font-bold text-white"
        />
        {needsAdjustment && (
          <span
            className={`absolute bottom-1.5 ${m.kind === 'video' ? 'right-1.5' : 'left-1.5'} rounded-md bg-amber-100 p-1 text-amber-800`}
            title={t('mediaGallery.needsAdjustment')}
          >
            <AlertTriangle size={14} />
          </span>
        )}
        {m.kind === 'video' && !m.media_lost_at && (
          <VideoCoverChip media={m} onEdit={disabled ? undefined : onEditThumbnail} />
        )}
        {!disabled && (
          <div
            className="absolute top-1.5 right-1.5 flex gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {onDownscale && (
              <button
                type="button"
                onClick={onDownscale}
                title={downscaleLabel}
                aria-label={downscaleLabel}
                className="flex h-6 w-6 items-center justify-center rounded-full bg-[#12151a] text-white hover:bg-black"
              >
                <Minimize2 className="h-3 w-3" />
              </button>
            )}
            {onAdjust && (
              <button
                type="button"
                onClick={onAdjust}
                title={t('mediaGallery.adjustRatio')}
                aria-label={t('mediaGallery.adjustRatio')}
                className="flex h-6 w-6 items-center justify-center rounded-full bg-[#12151a] text-white hover:bg-black"
              >
                <Crop className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={onDelete}
              title={t('mediaGallery.remove')}
              className="flex items-center justify-center w-6 h-6 rounded-full bg-stone-900/85 text-white hover:bg-rose-600"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>
      <MediaFilename name={m.original_filename} />
    </div>
  );
}

/** Always-visible cover state on a video tile ("Capa padrão", "Capa 0:12.3", "Capa: imagem"),
 *  so people see whether the video still has its default cover and that they can change it.
 *  With `onEdit` it is the button that opens the thumbnail editor. */
function VideoCoverChip({ media, onEdit }: { media: PostMedia; onEdit?: () => void }) {
  const { t } = useTranslation('posts');
  const state = videoCoverState(media);
  const label = videoCoverChipLabel(state);
  const description = videoCoverDescription(state);
  const className = `absolute bottom-1.5 left-1.5 flex max-w-[calc(100%-0.75rem)] items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-tight ${
    isCustomVideoCover(state) ? 'bg-[#eab308] text-stone-900' : 'bg-[#12151a]/80 text-white'
  }`;
  const content = (
    <>
      <ImageIcon className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{label}</span>
    </>
  );
  if (!onEdit) {
    return (
      <span className={className} title={description} data-testid="video-cover-chip">
        {content}
      </span>
    );
  }
  return (
    <button
      type="button"
      data-testid="video-cover-chip"
      className={`${className} hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#eab308]`}
      title={`${description} ${t('videoCover.change')}`}
      aria-label={`${label}. ${t('videoCover.change')}`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onEdit();
      }}
    >
      {content}
    </button>
  );
}

/** File name under a tile, so the uploader can check the order without opening each one.
 *  Long names lose the middle, not the end: the trailing number and extension are what
 *  tell "slide-9.png" from "slide-10.png". */
function MediaFilename({ name }: { name: string }) {
  const tail = name.length > 14 ? name.slice(-8) : '';
  const head = tail ? name.slice(0, -8) : name;
  return (
    <span
      title={name}
      className="flex min-w-0 px-0.5 text-[11px] leading-tight text-stone-500 dark:text-stone-400"
    >
      <span className="truncate">{head}</span>
      {tail && <span className="shrink-0 whitespace-pre">{tail}</span>}
    </span>
  );
}

/** Count of open notes on a media tile. The number is text and the label says what it is. */
function OpenNotesCount({ count, className }: { count: number; className: string }) {
  if (count <= 0) return null;
  return (
    <span className={className}>
      <MessageSquare className="h-2.5 w-2.5" aria-hidden="true" />
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{i18n.t('posts:mediaGallery.openComments', { count })}</span>
    </span>
  );
}

/** ", 2 comentários em aberto" for a tile button's accessible name; empty for none. */
function openNoteLabel(count: number): string {
  if (count <= 0) return '';
  return i18n.t('posts:mediaGallery.openCommentsSuffix', { count });
}

// Exported helper so WorkflowDrawer can gate the "send to client" button.
export function hasVideoMissingThumbnail(media: PostMedia[]): boolean {
  return media.some((m) => m.kind === 'video' && !m.thumbnail_r2_key);
}
