import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  ImageOff,
  FolderUp,
  Lock,
  PencilLine,
  Users,
  X,
} from 'lucide-react';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import type {
  CorrectionReason,
  HubMediaNote,
  HubPost,
  InstagramProfile,
  PostApproval,
} from '../../types';
import { submitApproval } from '../../api';
import { isNoLongerPendingError } from '../../lib/approvalErrors';
import { createMediaNote, replyMediaNote } from '../../services/mediaNotes';
import { canWriteNotes, notesForPost, openNoteCount } from '../../lib/mediaNotes';
import { useEditSuggestion } from '../../hooks/useEditSuggestion';
import { useReadOnly } from '../../shell/useReadOnly';
import { computePostNavigation, usePostNavigation } from '../../hooks/usePostNavigation';
import { usePostAdvance, type ConfirmFlash, type SlideDir } from '../../hooks/usePostAdvance';
import { usePostReferences } from '../../hooks/usePostReferences';
import {
  useOpenMaterialRequest,
  useStickyMaterialRequest,
} from '../../hooks/useOpenMaterialRequest';
import { MaterialRequestDialog } from '../material/MaterialRequestDialog';
import type { ReferenceItem } from '../../types/postReferences';
import {
  autoPublishDestinations,
  deriveCaption,
  destinationCaptions,
  getPostPublishState,
  groupCaptions,
  getTipoLabel,
  hasDistinctPostText,
  isInProduction,
  pickPostCardKind,
  resolvePostTargets,
  suggestionAwareCaption,
  suggestionAwareRawCaptions,
} from '../../lib/postView';
import { canDownloadGeral } from '../../lib/geralDownload';
import { GeralDownload } from './GeralDownload';
import { PostDownloadButton } from './PostDownloadButton';
import { sanitizeExternalUrl } from '../../lib/security';
import { HubDialog } from '../ui/HubDialog';
import { HubConfirmDialog } from '../ui/HubConfirmDialog';
import { formatDate, getPlatformLabel } from '../PostCard';
import { PostHistoryPanel } from '../PostHistoryPanel';
import { PostMediaLightbox } from '../PostMediaLightbox';
import { preloadRichText, RichTextContent } from '../RichTextContent';
import { SharePostButton } from '../SharePostButton';
import { StatusTag } from './StatusTag';
import { PostMediaPane } from './PostMediaPane';
import { PlatformCaptions, usePlatformNames } from './PlatformCaptions';
import { MediaNoteComposer } from './mediaNotes/MediaNoteComposer';
import { MediaNotesList } from './mediaNotes/MediaNotesList';
import { InProductionNotice } from './InProductionNotice';
import { SuggestionDiff } from './SuggestionDiff';
import { PostReferencesPanel } from './references/PostReferencesPanel';
import { ReferenceViewer } from './references/ReferenceViewer';
import {
  CorrectionPanel,
  RejectedSuggestionNotice,
  SuggestionPendingNotice,
  type SuggestionView,
} from './CorrectionPanel';

type PostTab = 'content' | 'postText' | 'references' | 'history';

interface PostDetailDialogProps {
  posts: HubPost[];
  currentId: number | null;
  token: string;
  approvals: PostApproval[];
  /** Client-visible media notes for every post in `posts` (merged across history pages). */
  mediaNotes: HubMediaNote[];
  instagramProfile: InstagramProfile | null;
  workspaceName?: string;
  isAutoPublish: (post: HubPost) => boolean;
  onNavigate: (postId: number | null) => void;
  /** Accessible name of the "not available" fallback; defaults to the Postagens title. */
  fallbackTitle?: string;
  onApprovalSubmitted: () => void;
  /** Opened from outside the list (deep link to an older post): no "X de Y" counter. */
  standalone?: boolean;
}

/**
 * The dialog chrome (scrim, focus trap, title) is mounted once per open and survives every
 * post-to-post move; only the cards inside are keyed by post id. During a move the outgoing
 * card stays mounted as an inert ghost (same key, same slot element, so React keeps its
 * instance: tabs, panel and badge stay exactly as they were) while the incoming card
 * mounts beside it. See usePostAdvance for the phases and timings.
 */
export function PostDetailDialog(props: PostDetailDialogProps) {
  const { posts, currentId, onNavigate, onApprovalSubmitted } = props;
  const { t } = useTranslation('hubPosts');
  const nav = usePostNavigation(posts, currentId);
  const { phase, confirm, advance, cancelHold } = usePostAdvance({
    posts,
    currentId,
    onNavigate,
    onApprovalSubmitted,
  });
  // The current card's close handler (guard + lightbox check), reached from the chrome.
  const closeRef = useRef<() => void>(() => onNavigate(null));

  // The dialog stays mounted while closed, so this fetches the TipTap chunk right after
  // the page renders: off the page's critical path, usually ready before a post opens.
  useEffect(() => {
    preloadRichText();
  }, []);

  // The held card renders from the snapshot taken when the action was sent, so a list
  // refetch mid-hold (on Aprovações the post leaves the list) cannot pull it away.
  const held = phase.name === 'confirming' && phase.post.id === currentId ? phase : null;
  // The router commits navigate() in a transition lane: for one frame the phase can already
  // be 'advancing' while currentId still points at the outgoing post. Keep that card badged
  // and on its snapshot through the frame instead of flashing the idle state.
  const stillFrom = phase.name === 'advancing' && phase.from.id === currentId ? phase : null;
  const ghost = phase.name === 'advancing' && phase.to === currentId ? phase : null;

  const shownPosts = held ? held.posts : stillFrom ? stillFrom.fromPosts : posts;
  const shownNav = useMemo(
    () => (held || stillFrom ? computePostNavigation(shownPosts, currentId) : nav),
    [held, stillFrom, shownPosts, currentId, nav],
  );
  const shown = held?.post ?? stillFrom?.from ?? nav.current;
  const ghostNav = useMemo(
    () => (ghost ? computePostNavigation(ghost.fromPosts, ghost.from.id) : null),
    [ghost],
  );

  if (currentId === null) return null;

  if (!shown) {
    return (
      // Accessible title deliberately differs from the visible message below: HubDialog
      // renders `title` twice more (sr-only Dialog.Title + Dialog.Description), and jsdom
      // doesn't apply the `.sr-only` CSS that would hide those from a getByText query, so
      // reusing the exact same string for both would make it ambiguous.
      <HubDialog
        open
        onRequestClose={() => onNavigate(null)}
        title={props.fallbackTitle ?? t('postagens.title', 'Postagens')}
      >
        <div className="hub-bg-card rounded-[4px] w-[min(420px,calc(100vw-2rem))] p-6 text-center space-y-4">
          <p className="text-[14px] hub-tx2">
            {t('posts.notAvailable', 'Esta postagem não está disponível.')}
          </p>
          <button
            type="button"
            onClick={() => onNavigate(null)}
            className="hub-btn-secondary rounded-[4px] px-4 py-2 text-[13px] font-semibold"
          >
            {t('shared.fechar', 'Fechar')}
          </button>
        </div>
      </HubDialog>
    );
  }

  return (
    <HubDialog open onRequestClose={() => closeRef.current()} title={shown.titulo}>
      {/* The stage clips the slide on phones (full-screen cards, no horizontal scroll) and
          stays open on md+ where the prev/next buttons sit outside the card. */}
      <div
        data-testid="hub-post-stage"
        className="relative w-full h-full md:h-auto md:w-auto flex items-center justify-center overflow-hidden md:overflow-visible"
      >
        {ghost && ghostNav && (
          <CardSlot key={ghost.from.id} ghost>
            <PostDetailContent
              {...props}
              post={ghost.from}
              posts={ghost.fromPosts}
              nav={ghostNav}
              flash={ghost.flash}
              locked
              ghost
              exit={ghost.dir}
              enter={null}
              closeRef={closeRef}
              onAdvance={advance}
              onConfirmed={confirm}
              onCancelHold={cancelHold}
            />
          </CardSlot>
        )}
        <CardSlot key={shown.id}>
          <PostDetailContent
            {...props}
            post={shown}
            posts={shownPosts}
            nav={shownNav}
            flash={held?.flash ?? stillFrom?.flash ?? null}
            locked={held !== null}
            ghost={false}
            exit={null}
            enter={ghost ? ghost.dir : null}
            closeRef={closeRef}
            onAdvance={advance}
            onConfirmed={confirm}
            onCancelHold={cancelHold}
          />
        </CardSlot>
      </div>
    </HubDialog>
  );
}

/**
 * One element type for both the live and the outgoing card, so a card that turns into the
 * ghost keeps its React instance (same key, same parent, same tag). The ghost sits under
 * the live card in DOM order, so the live one paints on top, and is inert + hidden from
 * assistive tech: nothing in it is focusable, clickable or announced.
 */
function CardSlot({ ghost = false, children }: { ghost?: boolean; children: ReactNode }) {
  return (
    <div
      data-testid={ghost ? 'hub-post-card-ghost' : 'hub-post-card-slot'}
      aria-hidden={ghost || undefined}
      inert={ghost || undefined}
      className={
        ghost
          ? 'absolute inset-0 flex items-center justify-center pointer-events-none'
          : 'relative w-full h-full md:h-auto md:w-auto flex items-center justify-center'
      }
    >
      {children}
    </div>
  );
}

type ContentProps = PostDetailDialogProps & {
  post: HubPost;
  nav: ReturnType<typeof usePostNavigation>;
  /** Confirmation badge for THIS post (it belongs to the post that was acted on). */
  flash: ConfirmFlash | null;
  /** Confirmation hold in progress: actions and navigation are frozen, closing is not. */
  locked: boolean;
  /** Outgoing card: rendered for the exit animation only. No chrome, no listeners. */
  ghost: boolean;
  /** Direction this card enters from (captured while it is the target) / leaves toward. */
  enter: SlideDir | null;
  exit: SlideDir | null;
  closeRef: RefObject<() => void>;
  onAdvance: (from: HubPost, to: number, dir: SlideDir) => void;
  onConfirmed: (post: HubPost, flash: ConfirmFlash, next: HubPost | null) => void;
  onCancelHold: () => void;
};

function PostDetailContent({
  posts,
  standalone,
  post,
  nav,
  token,
  approvals,
  mediaNotes,
  isAutoPublish,
  onNavigate,
  onApprovalSubmitted,
  flash,
  locked,
  ghost,
  enter,
  exit,
  closeRef,
  onAdvance,
  onConfirmed,
  onCancelHold,
}: ContentProps) {
  const { t, i18n } = useTranslation('hubPosts');
  const { t: tCard } = useTranslation('hubPostCard');
  const { t: tMaterial } = useTranslation('hubMaterial');
  const platformNames = usePlatformNames();
  const dateLang = i18n.language === 'en' ? 'en-US' : 'pt-BR';
  const kind = pickPostCardKind(post);
  const isPending = post.status === 'enviado_cliente';
  // Team member viewing the Hub: no approve, correct, comment or note controls.
  const readOnly = useReadOnly();
  const inProduction = isInProduction(post);
  const [tab, setTab] = useState<PostTab>('content');
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelDirty, setPanelDirty] = useState(false);
  const [contentDirty, setContentDirty] = useState(false);
  // Footer element the panel portals Salvar edição into, in place of Aprovar.
  const [saveSlot, setSaveSlot] = useState<HTMLDivElement | null>(null);
  const [historyDirty, setHistoryDirty] = useState(false);
  // Lazy first visit, then kept mounted (hidden) so a typed comment, the loaded data and
  // open diffs survive a tab flip, and flipping does not refetch hub-post-history.
  const [historyVisited, setHistoryVisited] = useState(false);
  // Same for Referências: an unsaved note survives a tab flip.
  const [referencesVisited, setReferencesVisited] = useState(false);
  const [referencesDirty, setReferencesDirty] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  const edit = useEditSuggestion({ token, post, onSaved: onApprovalSubmitted });
  const {
    dirty,
    saveFailed,
    discardFailedSave,
    approvalBlocked,
    saveState,
    draftConteudo,
    draftIgCaption,
  } = edit;
  // One references query per post card. The outgoing ghost card reads the same cache entry.
  const refs = usePostReferences(token, post.id);
  const [viewerItem, setViewerItem] = useState<ReferenceItem | null>(null);
  // The add sheet and the link form are nested dialogs: while one is up, this card's arrow
  // keys and close path stand down (Radix already gives Escape to the top layer only).
  const [overlayDepth, setOverlayDepth] = useState(0);
  const handleOverlayChange = useCallback(
    (open: boolean) => setOverlayDepth((d) => Math.max(0, d + (open ? 1 : -1))),
    [],
  );
  // The post's open material request (shared requests list, not the per-post references).
  const materialRequest = useOpenMaterialRequest(token, post.id);
  const [materialOpen, setMaterialOpen] = useState(false);
  // While the items dialog is up it keeps the request even after a refetch drops it (closed).
  const materialDialog = useStickyMaterialRequest(materialRequest, post.id, materialOpen);
  const materialDialogOpen = materialOpen && materialDialog.entry !== null;
  const materialItemLabels = useMemo(
    () =>
      materialRequest
        ? Object.fromEntries(materialRequest.request.items.map((i) => [i.id, i.label]))
        : undefined,
    [materialRequest],
  );
  const overlayOpen = viewerItem !== null || overlayDepth > 0 || materialDialogOpen;

  // Media notes: pin placement is an explicit mode so a plain tap still opens the lightbox.
  const postNotes = useMemo(() => notesForPost(mediaNotes, post.id), [mediaNotes, post.id]);
  const noteCount = openNoteCount(postNotes);
  const [placing, setPlacing] = useState(false);
  const [pending, setPending] = useState<{ x: number; y: number } | null>(null);
  const [composer, setComposer] = useState<{
    linkId: number;
    point: { x: number; y: number } | null;
  } | null>(null);
  const [slideIdx, setSlideIdx] = useState(0);
  const [jumpTo, setJumpTo] = useState<{ linkId: number; seq: number } | null>(null);
  const [confirmApprove, setConfirmApprove] = useState(false);
  // Where the lightbox seeks on open (a video note's moment); a plain open never seeks.
  const [lightboxSeek, setLightboxSeek] = useState<number | undefined>(undefined);
  const openLightbox = useCallback((i: number) => {
    setLightboxSeek(undefined);
    setLightboxIdx(i);
  }, []);
  const slideMedia = post.media[slideIdx];
  const notesWritable = !readOnly && canWriteNotes(post);
  const slideWritable = notesWritable && !!slideMedia && !slideMedia.media_lost_at;
  // Image: pin a spot or the whole slide here. Video: the moment is picked in the lightbox,
  // so Comentar only opens it on this slide.
  const canComment = slideWritable && slideMedia.kind === 'image';
  const canCommentVideo = slideWritable && slideMedia.kind === 'video';
  const placingNow = placing && canComment;
  useEffect(() => {
    if (!confirmApprove) return;
    handleOverlayChange(true);
    return () => handleOverlayChange(false);
  }, [confirmApprove, handleOverlayChange]);

  // One write path for both composers (slide/spot here, moment/spot in the lightbox).
  async function writeNote(input: {
    link_id: number;
    t_seconds?: number;
    x?: number;
    y?: number;
    body: string;
  }) {
    await createMediaNote(token, { post_id: post.id, ...input });
    onApprovalSubmitted();
  }
  async function sendNote(body: string) {
    if (!composer) return;
    await writeNote({
      link_id: composer.linkId,
      ...(composer.point ? { x: composer.point.x, y: composer.point.y } : {}),
      body,
    });
    setComposer(null);
    setPending(null);
    setPlacing(false);
  }
  async function sendReply(noteId: number, body: string) {
    await replyMediaNote(token, noteId, body);
    onApprovalSubmitted();
  }
  function jumpToNote(note: HubMediaNote) {
    const index = post.media.findIndex((mm) => mm.id === note.link_id);
    if (index < 0) return;
    if (post.media[index].kind === 'video') {
      setLightboxSeek(note.t_seconds ?? undefined);
      setLightboxIdx(index);
    } else setJumpTo({ linkId: post.media[index].id, seq: Date.now() });
  }
  const composerTitle = composer
    ? composer.point
      ? t('mediaNotes.composerPoint', { n: slideIdx + 1 })
      : t('mediaNotes.composerSlide', { n: slideIdx + 1 })
    : '';
  const waitHintId = useId();
  // Unsent-edit lock for navigation controls: while a save is queued/in flight, through the
  // confirmation hold after an action, and while a reference upload runs (moving would
  // unmount the card, which aborts it).
  const navLocked = submitting || locked || (dirty && !saveFailed) || refs.uploadsInFlight;
  // A pending suggestion is never written to the post itself (it lives in
  // post_edit_suggestions until the team accepts it), so `post.*` stays the original and
  // the reading view can switch between the two. The hook's effective suggestion (not
  // `post.pending_suggestion` directly) includes a just-saved snapshot until the refetch
  // lands, so a clean save shows immediately instead of a stale/missing suggestion.
  const suggestion = isPending ? edit.suggestion : null;
  const [suggestionView, setSuggestionView] = useState<SuggestionView>('diff');
  const showOriginal = suggestion !== null && suggestionView === 'original';
  const caption =
    showOriginal || !edit.showsSuggestion
      ? deriveCaption(post, post.ig_caption)
      : suggestionAwareCaption(post, suggestion);
  const bodyConteudo = showOriginal ? post.conteudo : draftConteudo;
  const bodyPlain = showOriginal
    ? post.conteudo_plain
    : (suggestion?.suggested_conteudo_plain ?? post.conteudo_plain);
  const textCaption = showOriginal ? post.ig_caption : (draftIgCaption ?? post.ig_caption);
  // Each destination's caption. Null = keep the single Instagram-style block (Instagram-only
  // post, or a payload too old to carry the other captions). The raw Instagram caption feeds
  // TikTok when it has none of its own, and follows the pending suggestion like the IG block.
  const captionTargets = resolvePostTargets(post);
  const multiCaption =
    captionTargets !== null && !(captionTargets.length === 1 && captionTargets[0] === 'instagram');
  const igRawShown =
    !showOriginal &&
    edit.showsSuggestion &&
    suggestion?.suggested_ig_caption != null &&
    suggestion.changed_fields?.includes('ig_caption')
      ? suggestion.suggested_ig_caption
      : post.ig_caption;
  // TikTok and Geral follow the pending suggestion the same way (only the columns it changed).
  const captionPost =
    !showOriginal && edit.showsSuggestion
      ? { ...post, ...suggestionAwareRawCaptions(post, suggestion) }
      : post;
  const mediaCaptionGroups = multiCaption
    ? groupCaptions(destinationCaptions(captionPost, captionTargets, caption, igRawShown))
    : null;
  const textCaptionGroups = multiCaption
    ? groupCaptions(
        destinationCaptions(captionPost, captionTargets, textCaption ?? '', textCaption),
      )
    : null;
  const hasTextCaptions = textCaptionGroups
    ? textCaptionGroups.some((g) => g.text !== '')
    : Boolean(textCaption);
  // Media layouts show only the caption; the full text gets its own read-only tab. Computed
  // from the DISPLAYED version (bodyPlain/textCaption), not the original post: a pending
  // suggestion can add body text beyond its caption (no tab on the original post would give
  // it none) or remove the distinction (a tab from the original post would linger, stale).
  const showPostTextTab =
    kind !== 'text' &&
    hasDistinctPostText({
      ...post,
      conteudo_plain: bodyPlain ?? '',
      ig_caption: textCaption ?? null,
    });
  // Referências shows while the client can still add (enviado_cliente, under the cap) or once
  // anything was added. A published post with none shows no tab.
  const showReferencesTab = refs.canAdd || refs.items.length > 0;
  const tabKeys: PostTab[] = [
    'content',
    ...(showPostTextTab ? (['postText'] as const) : []),
    ...(showReferencesTab ? (['references'] as const) : []),
    'history',
  ];
  // A refetch (or a suggestion-view toggle) can hide the selected postText or references tab:
  // fall back to content so the dialog never renders with no tab selected and no panel shown.
  const activeTab: PostTab =
    (tab === 'postText' && !showPostTextTab) || (tab === 'references' && !showReferencesTab)
      ? 'content'
      : tab;
  const showPanel = panelOpen && isPending && !readOnly;
  // Once the client edits the text/caption (or a save is queued, in flight or failed), the
  // footer's primary action becomes Salvar edição: Aprovar is blocked until the edit is
  // saved anyway, and the in-panel button sat at the bottom of a long scroll. This slot must
  // also mount while editing an already-pending suggestion (hasPendingSuggestion true), or
  // Salvar edição has nowhere to render there.
  const showSaveInFooter = showPanel && (contentDirty || dirty);

  useUnsavedWork(panelDirty || historyDirty || referencesDirty || submitting);

  const handleDirtyChange = useCallback((d: boolean) => setPanelDirty(d), []);
  const handleContentDirtyChange = useCallback((d: boolean) => setContentDirty(d), []);
  const handleHistoryDirtyChange = useCallback((d: boolean) => setHistoryDirty(d), []);
  const handleReferencesDirtyChange = useCallback((d: boolean) => setReferencesDirty(d), []);

  // Navigation/close guard. Blocked while a save is queued or in flight (`dirty` without
  // `saveFailed`): leaving would drop it. A SETTLED failure must not lock the client in,
  // so it (like any other unsent input) only asks for confirmation, and confirming forgets
  // the failure. One confirm total, even when both a failure and unsent input exist.
  const guard = useCallback((): boolean => {
    if (submitting) return false;
    if (dirty && !saveFailed) return false;
    const uploading = refs.uploadsInFlight;
    if (!saveFailed && !panelDirty && !historyDirty && !referencesDirty && !uploading) return true;
    // Still one confirm total. Leaving unmounts the card; usePostReferences aborts on unmount.
    const message = uploading
      ? t(
          'references.leaveWhileUploading',
          'Um envio ainda está em andamento. Sair e cancelar o envio?',
        )
      : t('shared.discardCorrectionConfirm', 'Descartar as alterações não enviadas?');
    if (!window.confirm(message)) return false;
    if (saveFailed) discardFailedSave();
    return true;
  }, [
    dirty,
    saveFailed,
    discardFailedSave,
    submitting,
    panelDirty,
    historyDirty,
    referencesDirty,
    refs.uploadsInFlight,
    t,
  ]);

  const go = useCallback(
    (target: HubPost | null) => {
      if (!target || locked || !guard()) return;
      onAdvance(post, target.id, posts.indexOf(target) < nav.index ? 'prev' : 'next');
      onNavigate(target.id);
    },
    [guard, locked, onAdvance, onNavigate, post, posts, nav.index],
  );
  // Closing is allowed during the confirmation hold: the client explicitly wants out, so
  // the pending advance is dropped and the list refresh it owed happens right away.
  const close = useCallback(() => {
    // Radix reports Esc / scrim clicks even when the lightbox (portalled to body,
    // above us) is what the user is dismissing: let the lightbox handle those.
    if (lightboxIdx !== null || overlayOpen) return;
    if (!guard()) return;
    onCancelHold();
    onNavigate(null);
  }, [guard, onCancelHold, onNavigate, lightboxIdx, overlayOpen]);

  useEffect(() => {
    if (ghost) return;
    closeRef.current = close;
  }, [close, closeRef, ghost]);

  useEffect(() => {
    if (ghost) return;
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.isContentEditable))
        return;
      if (lightboxIdx !== null || overlayOpen) return;
      if (e.key === 'ArrowLeft') go(nav.prev);
      if (e.key === 'ArrowRight') go(nav.next);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, nav.prev, nav.next, lightboxIdx, overlayOpen, ghost]);

  // The slide-in direction is captured when the card enters and its class kept for the
  // card's lifetime: removing it exactly when the phase ends could cut the last frames of
  // the animation. Updated (not reset) so a ghost that becomes live again mid-slide (prev
  // right after next) enters from the new side instead of popping back in place.
  const [enteredFrom, setEnteredFrom] = useState(enter);
  if (enter && enter !== enteredFrom) setEnteredFrom(enter);
  const cardRef = useRef<HTMLDivElement>(null);
  // A card that slid in takes focus (the outgoing one just went inert), so keyboard users
  // land on the new post. The first open is left to the dialog's own initial focus.
  useEffect(() => {
    if (!ghost && enteredFrom) cardRef.current?.focus({ preventScroll: true });
  }, [ghost, enteredFrom]);

  async function submit(
    action: 'aprovado' | 'correcao',
    comentario = '',
    motivo: CorrectionReason | null = null,
    referenceIds: number[] = [],
  ) {
    if (submitting || locked) return;
    // The card is about to leave: an unsent comment typed in the Histórico tab, or an unsaved
    // reference note, would go with it.
    if (
      (historyDirty || referencesDirty) &&
      !window.confirm(t('shared.discardCorrectionConfirm', 'Descartar as alterações não enviadas?'))
    )
      return;
    setSubmitting(true);
    setError(null);
    try {
      let res: { scheduled?: boolean } | undefined;
      // reference_ids only when something is staged, so the call keeps its old shape otherwise.
      if (action === 'correcao')
        res =
          referenceIds.length > 0
            ? await submitApproval(
                token,
                post.id,
                'correcao',
                comentario,
                motivo ?? undefined,
                referenceIds,
              )
            : await submitApproval(token, post.id, 'correcao', comentario, motivo ?? undefined);
      else res = await submitApproval(token, post.id, 'aprovado', undefined);
      setPanelDirty(false);
      // The post just left enviado_cliente: can_add, can_remove and approval links changed.
      refs.refresh();
      // From here the hold, the move and the list refresh belong to usePostAdvance. The
      // target is chosen now, before any refetch shifts the list, and re-checked at hold end.
      onConfirmed(
        post,
        action === 'correcao'
          ? 'correctionSent'
          : res?.scheduled
            ? 'approvedScheduled'
            : 'approved',
        nav.nextPending,
      );
    } catch (err) {
      if (isNoLongerPendingError(err)) {
        // The team (or another tab) already moved the post on: say so and refetch so the
        // footer stops offering Aprovar.
        setError(err.message);
        onApprovalSubmitted();
      } else {
        setError(t('posts.submitError', 'Não foi possível enviar. Tente novamente.'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  // Closing the composer keeps the card (and any running upload, which lands in the
  // Referências tab), so it never uses guard()'s cancel-upload copy: only unsent composer
  // input (text, motivo, staged references) or a failed save asks to discard.
  function closePanel() {
    if (submitting || (dirty && !saveFailed)) return;
    if (
      (saveFailed || panelDirty) &&
      !window.confirm(t('shared.discardCorrectionConfirm', 'Descartar as alterações não enviadas?'))
    )
      return;
    if (saveFailed) discardFailedSave();
    setPanelOpen(false);
    setPanelDirty(false);
  }

  // Fires only after a clean save (no comentário/motivo left unsent): closes the panel back
  // to the reading view, which already shows the saved suggestion via `edit.suggestion`. This
  // bypasses `guard()` on purpose -- the panel only calls it once nothing is unsent, and a
  // stale `panelDirty` from just before the save resolved would otherwise prompt to discard.
  const handleSavedClean = useCallback(() => {
    setPanelOpen(false);
    setPanelDirty(false);
    setContentDirty(false);
    setSuggestionView('diff');
  }, []);

  // One status tag, then the post's facts as plain text. Five same-weight pills (status,
  // type, platform, date, workflow) wrapped into a ragged block that read as noise; only the
  // status is a state the client acts on, so only it keeps a tag.
  const typeLabel =
    kind === 'story'
      ? t('posts.storyFrames', 'Story · {{count}}', { count: post.media.length })
      : kind === 'text'
        ? `${getTipoLabel(t, post.tipo)} · ${t('posts.noMedia', 'Sem mídia')}`
        : post.media.length > 1
          ? `${getTipoLabel(t, post.tipo)} · ${t('posts.slides', '{{count}} slides', { count: post.media.length })}`
          : getTipoLabel(t, post.tipo);
  // Collab post: a stale cached payload may lack the field, so null/undefined reads as [].
  const collaborators = post.ig_collaborators ?? [];
  const collaboratorNames = formatCollaboratorNames(collaborators, i18n.language);
  const dot = (
    <span aria-hidden="true" className="mx-1.5 hub-tx3">
      ·
    </span>
  );
  const chips = (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1.5 pb-1">
        <StatusTag status={getPostPublishState(post)} size="md" />
        {post.ig_trial_strategy && (
          <span
            className="inline-flex items-center rounded-[4px] border text-[12px] font-semibold px-2 py-0.5"
            style={{ color: 'var(--hub-acc)', borderColor: 'var(--hub-acc)' }}
          >
            {t('shared.reelDeTeste', 'Reel de teste')}
          </span>
        )}
      </div>
      <p className="text-[13px] leading-snug hub-tx2">
        {typeLabel}
        {dot}
        {captionTargets
          ? platformNames(captionTargets)
          : getPlatformLabel(tCard, post.platform ?? 'instagram')}
      </p>
      {collaborators.length > 0 && (
        <div className="space-y-0.5">
          <p className="flex items-start gap-1.5 text-[12.5px] leading-snug hub-tx2">
            <Users size={13} aria-hidden="true" className="shrink-0 mt-[2px] hub-tx3" />
            <span>
              {t('collab.partnership', 'Em parceria com {{names}}', { names: collaboratorNames })}
            </span>
          </p>
          <p className="pl-[19px] text-[12px] leading-snug hub-tx3">
            {t(
              'collab.note',
              'No Instagram, o post vai aparecer também no perfil dessas contas, se elas aceitarem o convite.',
            )}
          </p>
        </div>
      )}
      <p className="flex items-center gap-1.5 text-[12.5px] hub-tx2">
        <CalendarDays size={13} aria-hidden="true" className="shrink-0 hub-tx3" />
        {formatDate(post.scheduled_at, dateLang)}
      </p>
      {post.workflow_titulo && (
        <p className="flex items-start gap-1.5 min-w-0 text-[12.5px] leading-snug hub-tx3">
          <FolderKanban size={13} aria-hidden="true" className="shrink-0 mt-[2px]" />
          <span className="line-clamp-2" title={post.workflow_titulo}>
            {post.workflow_titulo}
          </span>
        </p>
      )}
    </div>
  );

  // Every published destination's link (a post on both platforms gets both).
  const publishedLinks =
    post.status === 'postado'
      ? [
          post.instagram_permalink && {
            href: post.instagram_permalink,
            label: t('shared.viewOnInstagram', 'Ver no Instagram'),
          },
          post.tiktok_post_url && {
            href: post.tiktok_post_url,
            label: t('shared.viewOnTikTok', 'Ver no TikTok'),
          },
        ].filter((l): l is { href: string; label: string } => !!l)
      : [];

  const geralDownload = canDownloadGeral(post);

  const autocleanedLink = post.media_autocleaned_at
    ? post.instagram_permalink
      ? { href: post.instagram_permalink, label: t('shared.viewOnInstagram', 'Ver no Instagram') }
      : post.tiktok_post_url
        ? { href: post.tiktok_post_url, label: t('shared.viewOnTikTok', 'Ver no TikTok') }
        : null
    : null;

  // A text post's caption, under its body. One destination keeps today's "Legenda do Instagram"
  // block; several get the per-platform captions under a plain "Legenda" title.
  const textCaptionSection = hasTextCaptions && (
    <div className="border-t hub-border pt-3">
      <p className="text-[12px] font-semibold uppercase tracking-[0.06em] hub-tx3 mb-1">
        {textCaptionGroups
          ? t('textCard.captionLabel', 'Legenda')
          : t('textCard.instagramCaptionLabel', 'Legenda do Instagram')}
      </p>
      {textCaptionGroups ? (
        <PlatformCaptions
          key={post.id}
          groups={textCaptionGroups}
          textClassName="text-[13px] hub-tx2 leading-relaxed"
        />
      ) : (
        <p className="text-[13px] hub-tx2 leading-relaxed whitespace-pre-wrap">{textCaption}</p>
      )}
    </div>
  );

  const readingBody =
    kind === 'text' ? (
      <div className="space-y-4">
        {post.media_autocleaned_at && (
          <div className="hub-bg-soft rounded-[4px] px-4 py-5 flex flex-col items-center gap-2 text-center">
            <ImageOff size={20} className="hub-tx3 opacity-60" aria-hidden="true" />
            <span className="text-[12.5px] font-medium hub-tx2">
              {t('textCard.mediaRemoved', 'Mídia removida para liberar espaço')}
            </span>
            {autocleanedLink && (
              <a
                href={sanitizeExternalUrl(autocleanedLink.href)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[12px] font-semibold"
                style={{ color: 'var(--hub-acc)' }}
              >
                {autocleanedLink.label}
              </a>
            )}
          </div>
        )}
        {bodyConteudo ? (
          // Keyed by version: RichTextContent only reads `content` on mount.
          <RichTextContent
            key={showOriginal ? 'original' : 'suggestion'}
            content={bodyConteudo}
            className="font-display text-[16px] leading-[1.55] hub-txt"
            editable={false}
            fallbackText={bodyPlain}
          />
        ) : (
          <p className="font-display text-[16px] leading-[1.55] hub-txt whitespace-pre-wrap">
            {bodyPlain}
          </p>
        )}
        {textCaptionSection}
      </div>
    ) : mediaCaptionGroups ? (
      <PlatformCaptions
        key={post.id}
        groups={mediaCaptionGroups}
        textClassName="text-[14px] hub-txt leading-[1.55]"
      />
    ) : (
      <p className="text-[14px] hub-txt leading-[1.55] whitespace-pre-wrap">{caption}</p>
    );

  // Only destinations that publish on their own: a post that is only Geral is never scheduled.
  const autoTargets = autoPublishDestinations(post);
  const autoPublishNote = isPending && isAutoPublish(post) && autoTargets.length > 0 && (
    <p className="text-[12px] hub-tx3 mt-4">
      {post.scheduled_at
        ? t(
            'instagramCard.autoPublishScheduled',
            'Ao aprovar, este post será publicado automaticamente no {{platforms}} em {{date}}.',
            {
              platforms: platformNames(autoTargets),
              date: new Date(post.scheduled_at).toLocaleDateString(dateLang, {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              }),
            },
          )
        : t(
            'instagramCard.autoPublishUnscheduled',
            'Ao aprovar, este post será agendado para publicação automática no {{platforms}}.',
            { platforms: platformNames(autoTargets) },
          )}
    </p>
  );

  // One pair only (jsdom ignores responsive classes, so a mobile + desktop pair
  // would double every getByRole). Absolute inside the relative wrapper: on the
  // dialog's edges at mid-height on phones, outside the card on md+.
  const navButton = (dir: 'prev' | 'next') => {
    const target = dir === 'prev' ? nav.prev : nav.next;
    return (
      <button
        type="button"
        aria-label={
          dir === 'prev' ? t('posts.previous', 'Post anterior') : t('posts.next', 'Próximo post')
        }
        disabled={!target || navLocked}
        onClick={() => go(target)}
        className={`absolute z-30 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/90 text-[#222] flex items-center justify-center shadow disabled:opacity-30 disabled:cursor-default ${
          dir === 'prev' ? 'left-2 md:-left-14' : 'right-2 md:-right-14'
        }`}
      >
        {dir === 'prev' ? <ChevronLeft size={20} /> : <ChevronRight size={20} />}
      </button>
    );
  };

  const singleColumn = kind === 'text';
  // Reels and stories are 9:16: on md+ the media column is sized to the card height so the
  // frame fits edge to edge instead of sitting in a wider pane with black side bars.
  const reelColumn = post.tipo === 'reels' || post.tipo === 'stories';

  const flashText =
    flash === 'approved'
      ? t('shared.postApproved', 'Post aprovado!')
      : flash === 'approvedScheduled'
        ? t('instagramCard.postApprovedAndScheduled', 'Post aprovado e agendado para publicação!')
        : flash === 'correctionSent'
          ? t('shared.correctionSent', 'Correção enviada!')
          : null;

  // The ghost only ever plays its exit; a live card keeps the enter class it mounted with.
  const slideClass = exit
    ? `hub-card-exit-${exit}`
    : enteredFrom
      ? `hub-card-enter-${enteredFrom}`
      : '';

  return (
    <>
      {!ghost && !standalone && navButton('prev')}
      {!ghost && !standalone && navButton('next')}
      <div
        ref={cardRef}
        tabIndex={-1}
        role="group"
        aria-label={post.titulo}
        data-slide={exit ? 'exit' : enteredFrom ? 'enter' : undefined}
        className={`hub-bg-card md:rounded-[4px] overflow-hidden flex flex-col md:grid w-full h-full md:h-[min(92vh,820px)] outline-none ${slideClass} ${
          singleColumn
            ? 'md:w-[min(560px,calc(100vw-7rem))] md:grid-cols-[minmax(0,1fr)]'
            : reelColumn
              ? 'md:w-[min(1040px,calc(100vw-7rem))] md:grid-cols-[auto_minmax(0,1fr)]'
              : 'md:w-[min(1040px,calc(100vw-7rem))] md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]'
        }`}
      >
        {!singleColumn && (
          <div
            className={`relative h-[55svh] md:h-full min-h-0 shrink-0 ${
              reelColumn ? 'md:w-[calc(min(92vh,820px)*9/16)]' : ''
            }`}
          >
            {!standalone && (
              <span className="absolute top-3 left-3 z-20 rounded-full bg-black/45 text-white text-[12px] px-2 py-0.5">
                {t('posts.counter', '{{current}} de {{total}}', {
                  current: nav.index + 1,
                  total: posts.length,
                })}
              </span>
            )}
            <PostMediaPane
              post={post}
              onOpenLightbox={openLightbox}
              priority
              notes={postNotes}
              placing={placingNow}
              pending={pending}
              onPlace={(linkId, p) => {
                setPending(p);
                setComposer({ linkId, point: p });
              }}
              currentIndexChange={setSlideIdx}
              jumpTo={jumpTo}
            />
            {/* Phones: centered in the band between the post arrows (left-2/right-2, w-10,
                at mid-dialog height, near the bottom of the 55svh media) and above the dots;
                the pair wraps onto two rows when the band is too narrow. The open badge moves
                to the top there. md+: bottom right, as the arrows sit outside the card. */}
            {(canComment || canCommentVideo) && !ghost && (
              <div className="absolute bottom-8 inset-x-14 z-30 flex flex-col items-center gap-1.5 md:inset-x-auto md:right-3 md:bottom-10 md:items-end">
                {placingNow && (
                  <p
                    role="status"
                    className="rounded-full bg-black/65 px-3 py-1 text-[12px] text-white"
                  >
                    {t('mediaNotes.tapHint')}
                  </p>
                )}
                {canCommentVideo ? (
                  <button
                    type="button"
                    onClick={() => openLightbox(slideIdx)}
                    className="min-h-[44px] rounded-full bg-white/90 px-3 text-[12px] font-semibold text-neutral-900 shadow"
                  >
                    {t('mediaNotes.comment')}
                  </button>
                ) : (
                  <div className="flex flex-wrap justify-center gap-1.5 md:justify-end">
                    <button
                      type="button"
                      aria-pressed={placingNow}
                      onClick={() => setPlacing((v) => !v)}
                      className="min-h-[44px] whitespace-nowrap rounded-full bg-white/90 px-3 text-[12px] font-semibold text-neutral-900 shadow aria-pressed:bg-neutral-900 aria-pressed:text-white"
                    >
                      {t('mediaNotes.comment')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPending(null);
                        setComposer({ linkId: slideMedia.id, point: null });
                      }}
                      className="min-h-[44px] whitespace-nowrap rounded-full bg-white/90 px-3 text-[12px] font-semibold text-neutral-900 shadow"
                    >
                      {t('mediaNotes.commentWholeSlide')}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col min-h-0 flex-1">
          {flashText && (
            <p
              role="status"
              className="flex items-center gap-2 px-4 py-2 text-[12.5px] font-semibold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-b border-emerald-200/60 dark:border-emerald-800/40"
            >
              <CheckCircle size={14} aria-hidden="true" /> {flashText}
            </p>
          )}
          {/* On phones the header, tabs and body share ONE scroll region so the strip and
              the action footer below always stay inside the card, whatever the title and
              chip rows cost. On md+ `contents` dissolves the wrapper and the three stay
              direct column items, exactly as before. */}
          <div className="flex-1 min-h-0 overflow-y-auto md:contents">
            <div className="flex items-start gap-3 px-4 pt-4 pb-3 border-b hub-border">
              <div className="flex-1 min-w-0 space-y-2">
                <h3 className="font-display text-[18px] leading-[1.15] hub-txt">{post.titulo}</h3>
                {chips}
                {singleColumn && !standalone && (
                  <span className="text-[12px] hub-tx3">
                    {t('posts.counter', '{{current}} de {{total}}', {
                      current: nav.index + 1,
                      total: posts.length,
                    })}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {/* The approved Geral footer already has the labeled download button. */}
                {!geralDownload && <PostDownloadButton post={post} />}
                <SharePostButton postId={post.id} />
                <button
                  type="button"
                  onClick={close}
                  aria-label={t('posts.closeDialog', 'Fechar postagem')}
                  className="w-8 h-8 rounded-full hub-bg-soft hub-tx2 flex items-center justify-center"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {materialRequest && !ghost && (
              <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 px-4 py-2 text-[12.5px] hub-tx2 hub-bg-soft border-b hub-border">
                <FolderUp size={14} aria-hidden="true" className="shrink-0 hub-tx3" />
                <span>{tMaterial('aviso.texto')}</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setMaterialOpen(true)}
                  className="font-semibold hub-txt underline-offset-2 hover:underline"
                >
                  {tMaterial('aviso.ver')}
                </button>
              </p>
            )}
            <div
              role="tablist"
              className="sticky top-0 z-10 hub-bg-card md:static flex gap-5 px-4 border-b hub-border overflow-x-auto"
            >
              {tabKeys.map((key) => (
                <button
                  key={key}
                  role="tab"
                  type="button"
                  aria-selected={activeTab === key}
                  onClick={() => {
                    if (key === 'history') setHistoryVisited(true);
                    if (key === 'references') setReferencesVisited(true);
                    setTab(key);
                  }}
                  className={`py-2.5 text-[12px] font-semibold border-b-2 -mb-px transition-colors whitespace-nowrap shrink-0 ${activeTab === key ? 'hub-txt border-[var(--hub-txt)]' : 'hub-tx3 border-transparent'}`}
                >
                  {key === 'history' ? (
                    t('posts.tabHistory', 'Histórico e comentários')
                  ) : key === 'postText' ? (
                    t('posts.tabPostText', 'Texto do post')
                  ) : key === 'references' ? (
                    <span className="inline-flex items-center gap-1.5">
                      {t('references.tab', 'Referências')}{' '}
                      {refs.data && (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full hub-bg-soft hub-tx2 text-[11px] leading-[18px] text-center tabular-nums">
                          {refs.items.length}
                        </span>
                      )}
                    </span>
                  ) : kind === 'text' ? (
                    t('posts.tabText', 'Texto')
                  ) : (
                    t('posts.tabCaption', 'Legenda')
                  )}
                </button>
              ))}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4">
              {historyVisited && (
                <div hidden={activeTab !== 'history'}>
                  <PostHistoryPanel
                    post={post}
                    token={token}
                    approvals={approvals}
                    onCommentSent={onApprovalSubmitted}
                    onDirtyChange={handleHistoryDirtyChange}
                    references={refs.items}
                    onOpenReference={setViewerItem}
                    embedded
                  />
                </div>
              )}
              {showPostTextTab && activeTab === 'postText' && (
                <div className="space-y-4">
                  {bodyConteudo ? (
                    <RichTextContent
                      key={showOriginal ? 'original-posttext' : 'suggestion-posttext'}
                      content={bodyConteudo}
                      className="font-display text-[16px] leading-[1.55] hub-txt"
                      editable={false}
                      fallbackText={bodyPlain}
                    />
                  ) : (
                    <p className="font-display text-[16px] leading-[1.55] hub-txt whitespace-pre-wrap">
                      {bodyPlain}
                    </p>
                  )}
                  {textCaptionSection}
                </div>
              )}
              {showReferencesTab && referencesVisited && (
                <div hidden={activeTab !== 'references'}>
                  <PostReferencesPanel
                    post={post}
                    refs={refs}
                    onOpen={setViewerItem}
                    onOverlayChange={handleOverlayChange}
                    onDirtyChange={handleReferencesDirtyChange}
                    itemLabels={materialItemLabels}
                  />
                </div>
              )}
              <div hidden={activeTab !== 'content'}>
                {showPanel ? (
                  <CorrectionPanel
                    key={post.id}
                    post={post}
                    edit={edit}
                    submitting={submitting || locked}
                    onSubmitCorrection={(c, m, ids) => submit('correcao', c, m, ids)}
                    references={refs}
                    onOpenReference={setViewerItem}
                    onOverlayChange={handleOverlayChange}
                    onDirtyChange={handleDirtyChange}
                    onContentDirtyChange={handleContentDirtyChange}
                    onSavedClean={handleSavedClean}
                    saveSlot={saveSlot}
                  />
                ) : (
                  <>
                    {isPending && edit.hasPendingSuggestion && (
                      <div className="mb-3">
                        <SuggestionPendingNotice
                          changedFields={suggestion?.changed_fields}
                          multiDestination={multiCaption}
                          view={suggestionView}
                          onViewChange={suggestion ? setSuggestionView : undefined}
                        />
                      </div>
                    )}
                    {isPending && edit.wasRejected && <RejectedSuggestionNotice />}
                    <InProductionNotice post={post} />
                    {suggestion && suggestionView === 'diff' ? (
                      <SuggestionDiff post={post} suggestion={suggestion} />
                    ) : (
                      readingBody
                    )}
                    {autoPublishNote}
                    {post.media.length > 0 && postNotes.length > 0 && (
                      <section className="mt-4 space-y-2">
                        <h3 className="text-[13px] font-semibold hub-txt">
                          {t('mediaNotes.title')}
                          {noteCount > 0 && (
                            <span className="ml-2 font-normal hub-tx3">
                              {t('mediaNotes.openCount', { count: noteCount })}
                            </span>
                          )}
                        </h3>
                        <MediaNotesList
                          notes={postNotes}
                          canReply={notesWritable}
                          onJump={jumpToNote}
                          onReply={sendReply}
                        />
                      </section>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          {((isPending && !readOnly) ||
            inProduction ||
            publishedLinks.length > 0 ||
            geralDownload) && (
            <div className="px-4 py-3 border-t hub-border hub-bg-soft shrink-0 space-y-2">
              {error && (
                <p className="text-[12px] text-rose-700 bg-rose-50 dark:bg-rose-950/50 dark:text-rose-300 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}
              {isPending && !readOnly ? (
                <>
                  <div className="flex gap-2">
                    {showPanel ? (
                      <button
                        type="button"
                        onClick={closePanel}
                        disabled={dirty && !saveFailed}
                        className="flex-1 rounded-[4px] border hub-border py-2.5 min-h-[44px] text-[13px] font-semibold hub-tx2 disabled:opacity-50"
                      >
                        {t('shared.fechar', 'Fechar')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setTab('content');
                          setPanelOpen(true);
                        }}
                        disabled={submitting || locked}
                        className="flex-1 flex items-center justify-center gap-1.5 hub-btn-secondary rounded-[4px] py-2.5 min-h-[44px] text-[13px] font-semibold disabled:opacity-50"
                      >
                        {edit.hasPendingSuggestion ? (
                          <>
                            <PencilLine size={15} aria-hidden="true" />{' '}
                            {t('shared.editSuggestion', 'Editar sugestão')}
                          </>
                        ) : (
                          <>
                            <AlertCircle size={15} /> {t('posts.correct', 'Corrigir')}
                          </>
                        )}
                      </button>
                    )}
                    {showSaveInFooter ? (
                      <div
                        ref={setSaveSlot}
                        data-testid="hub-post-save-slot"
                        className="flex-1 flex"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          noteCount > 0 ? setConfirmApprove(true) : submit('aprovado')
                        }
                        disabled={
                          submitting ||
                          locked ||
                          approvalBlocked ||
                          dirty ||
                          panelDirty ||
                          refs.uploadsInFlight
                        }
                        aria-describedby={refs.uploadsInFlight ? waitHintId : undefined}
                        className="flex-1 flex items-center justify-center gap-1.5 hub-btn-primary rounded-[4px] py-2.5 min-h-[44px] text-[13px] font-semibold disabled:opacity-50"
                      >
                        <CheckCircle size={15} />{' '}
                        {saveState === 'saving'
                          ? t('shared.saving', 'Salvando...')
                          : t('shared.aprovar', 'Aprovar')}
                      </button>
                    )}
                  </div>
                  {refs.uploadsInFlight && (
                    <p id={waitHintId} className="text-[12px] hub-tx3 text-center">
                      {t('references.waitUpload', 'Aguarde o envio terminar')}
                    </p>
                  )}
                </>
              ) : publishedLinks.length > 0 || geralDownload ? (
                // The status already sits in the header chips; only the Geral download and the
                // permalinks live here.
                <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
                  {geralDownload && (
                    <div className="mr-auto">
                      <GeralDownload post={post} />
                    </div>
                  )}
                  {publishedLinks.map((link) => (
                    <a
                      key={link.href}
                      href={sanitizeExternalUrl(link.href)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[12px] font-semibold"
                      style={{ color: 'var(--hub-acc)' }}
                    >
                      {link.label}
                    </a>
                  ))}
                </div>
              ) : inProduction ? (
                <p className="flex items-center justify-center gap-1.5 text-[12.5px] hub-tx3">
                  <Lock size={14} aria-hidden="true" />
                  {t('production.footer', 'Em produção: nada para aprovar agora')}
                </p>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {!ghost && (
        <MediaNoteComposer
          open={composer !== null}
          title={composerTitle}
          onSubmit={sendNote}
          onCancel={() => {
            setComposer(null);
            setPending(null);
          }}
          onOverlayChange={handleOverlayChange}
        />
      )}
      {!ghost && (
        <HubConfirmDialog
          open={confirmApprove}
          title={t('mediaNotes.approveConfirmTitle', { count: noteCount })}
          description={t('mediaNotes.approveConfirmBody')}
          confirmLabel={t('mediaNotes.approveConfirm')}
          cancelLabel={t('mediaNotes.cancel')}
          onConfirm={() => {
            setConfirmApprove(false);
            void submit('aprovado');
          }}
          onCancel={() => setConfirmApprove(false)}
        />
      )}
      {!ghost && lightboxIdx !== null && post.media.length > 0 && (
        <PostMediaLightbox
          media={post.media}
          initialIndex={lightboxIdx}
          onClose={() => setLightboxIdx(null)}
          onStaleUrl={onApprovalSubmitted}
          notes={postNotes}
          canWrite={notesWritable}
          onCreateNote={writeNote}
          initialSeek={lightboxSeek}
          onOverlayChange={handleOverlayChange}
        />
      )}
      {!ghost && viewerItem && (
        <ReferenceViewer item={viewerItem} onClose={() => setViewerItem(null)} />
      )}
      {!ghost && materialDialog.entry && (
        <MaterialRequestDialog
          token={token}
          entry={materialDialog.entry}
          closed={materialDialog.closed}
          open={materialDialogOpen}
          onOpenChange={setMaterialOpen}
          showViewPost={false}
        />
      )}
    </>
  );
}

/** "@a, @b e @c" no idioma do Hub. Intl.ListFormat falta em Safari < 14.5: cai para vírgulas. */
function formatCollaboratorNames(collaborators: string[], language: string): string {
  if (collaborators.length === 0) return '';
  const handles = collaborators.map((name) => `@${name}`);
  try {
    return new Intl.ListFormat(language, { style: 'long', type: 'conjunction' }).format(handles);
  } catch {
    return handles.join(', ');
  }
}
