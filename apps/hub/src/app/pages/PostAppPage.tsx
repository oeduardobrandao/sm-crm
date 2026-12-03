import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Share } from 'lucide-react';
import {
  BottomActionBar,
  Cell,
  GroupedList,
  PhoneConfirmSheet,
  PhoneIconButton,
  SegmentedControl,
} from '@mesaas/ios-kit';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import { useHub } from '../../HubContext';
import { useReadOnly } from '../../shell/useReadOnly';
import { HubApiError } from '../../api';
import { hubPostQuery, hubPostsQuery, invalidateHubPosts } from '../../queries';
import { buildHubPostLink, compactHubToken } from '../../lib/hubLinks';
import {
  getClientStatusLabel,
  getPostPublishState,
  hasDistinctPostText,
  isPostClientVisible,
  pickPostCardKind,
} from '../../lib/postView';
import { postCaptions, textCaptionGroups } from '../../lib/postCaptions';
import { postFacts, publishedLinks, type Fact } from '../../lib/postFacts';
import { firstOpenNoteIndex } from '../../lib/mediaNotes';
import { rejectedSuggestionWarningText } from '../../lib/suggestionText';
import { canDownloadGeral, downloadGeralContent } from '../../lib/geralDownload';
import { usePostReferences } from '../../hooks/usePostReferences';
import { usePostApproval } from '../../hooks/usePostApproval';
import { useMediaNotes } from '../../hooks/useMediaNotes';
import { useEditSuggestion } from '../../hooks/useEditSuggestion';
import { useSuggestionDraft } from '../../hooks/useSuggestionDraft';
import { useReferenceAdd } from '../../hooks/useReferenceAdd';
import { useOpenMaterialRequest } from '../../hooks/useOpenMaterialRequest';
import { formatDate, getPlatformLabel } from '../../components/PostCard';
import { usePlatformNames } from '../../components/posts/PlatformCaptions';
import type { CorrectionReason, HubPost, HubPostsResponse } from '../../types';
import type { ReferenceItem } from '../../types/postReferences';
import { useAppChrome, type AppChrome } from '../ui/AppChromeContext';
import { openExternal } from '../externalLink';
import { isHubAppNative } from '../mode';
import { HubMediaViewer } from '../ui/HubMediaViewer';
import {
  viewerItemFromReference,
  viewerItemsFromMedia,
  type ViewerItem,
} from '../ui/viewer/viewerItems';
import { getScrollY, scrollToY } from '../ui/scroller';
import { AjusteSheet } from './aprovacoes/AjusteSheet';
import { PostMediaPager } from './post/PostMediaPager';
import { PostHistorySheet } from './post/PostHistorySheet';
import { ReferencesSheet } from './post/ReferencesSheet';
import { SuggestionEditor } from './post/SuggestionEditor';
import { ReferenceInputs, type ReferenceInputsHandle } from './references/ReferenceInputs';

type Parent = 'aprovacoes' | 'postagens';

/** React Router's index of the current history entry (null outside a browser router). */
function currentSlot(): number | null {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === 'number' ? idx : null;
}

/** HubViewerFrame's mark on its own history entry (see HubViewerFrame). */
const VIEWER_FRAME_MARK = 'hubViewerFrame';

/**
 * The chrome of the states without a post (loading, failed, unavailable). With a post,
 * PostBody is the only caller of useAppChrome: two callers would overwrite each other.
 */
function StateChrome(props: AppChrome) {
  useAppChrome(props);
  return null;
}

/** The native Post screen (pushed from Aprovações or Postagens, or a cold `postagens/<id>`). */
export function PostAppPage({ parent }: { parent: Parent }) {
  const { t } = useTranslation('hubApp');
  const { token, workspace } = useHub();
  const { postId } = useParams<{ postId: string }>();
  const id = postId !== undefined && /^\d+$/.test(postId) ? parseInt(postId, 10) : NaN;
  const valid = !isNaN(id) && id > 0;
  const base = `/${workspace}/hub/${compactHubToken(token)}`;

  // Same sources as PostagensPage: the loaded list, else that one post (a deep link to an
  // older post). Both pass the list's visibility guard.
  const list = useQuery(hubPostsQuery(token));
  const inList = valid
    ? list.data?.posts?.find((p) => p.id === id && isPostClientVisible(p))
    : undefined;
  const wantsSingle = valid && !list.isPending && !inList;
  const single = useQuery({ ...hubPostQuery(token, valid ? id : 0), enabled: wantsSingle });
  const singlePost = wantsSingle
    ? single.data?.posts?.find((p) => p.id === id && isPostClientVisible(p))
    : undefined;
  const resolved = inList ?? singlePost;
  const resolvedData = inList ? list.data : single.data;

  // The last post shown. A background refetch that drops it from the list must not unmount
  // the body through a loading state: keep it while the single query runs, and keep it after
  // that query says "gone" while the body is busy (a sheet, the viewer, the editor, unsent
  // text or an upload in flight).
  const [last, setLast] = useState<{ post: HubPost; data: HubPostsResponse | undefined } | null>(
    null,
  );
  if (resolved && (last?.post !== resolved || last?.data !== resolvedData)) {
    setLast({ post: resolved, data: resolvedData });
  }
  const [bodyBusy, setBodyBusy] = useState(false);
  const singleSettled = wantsSingle && !single.isPending && !single.isFetching;
  const kept =
    !resolved && last && last.post.id === id && (!singleSettled || bodyBusy) ? last : null;
  const post = resolved ?? kept?.post;
  const data = resolved ? resolvedData : kept?.data;

  // A 404 (or a post outside the client's view) is "indisponível"; anything else failed to load.
  const failed =
    !post &&
    valid &&
    wantsSingle &&
    single.isError &&
    !(single.error instanceof HubApiError && single.error.status === 404);
  const loading =
    valid && !post && !failed && (list.isPending || (wantsSingle && single.isPending));

  // Every state hides the tab bar: loading and "indisponível" are pushed screens too.
  if (loading) {
    return (
      <>
        <StateChrome hideTabBar />
        <p className="hub-app-post__note">{t('post.loading')}</p>
      </>
    );
  }
  if (failed) {
    return (
      <div className="hub-app-post__empty">
        <StateChrome hideTabBar />
        <h2 className="hub-app-post__empty-title">{t('post.loadFailed')}</h2>
        <button
          type="button"
          className="hub-app-post__btn hub-app-post__btn--block"
          onClick={() => {
            void list.refetch();
            void single.refetch();
          }}
        >
          {t('post.retry')}
        </button>
      </div>
    );
  }
  if (!post) {
    return (
      <div className="hub-app-post__empty">
        <StateChrome hideTabBar />
        <h2 className="hub-app-post__empty-title">{t('post.unavailableTitle')}</h2>
        <p className="hub-app-post__note">{t('post.unavailableBody')}</p>
        <Link to={`${base}/${parent}`} className="hub-app-post__btn hub-app-post__btn--block">
          {t('post.back')}
        </Link>
      </div>
    );
  }
  return (
    <PostBody
      key={post.id}
      post={post}
      data={data}
      base={base}
      parent={parent}
      onBusyChange={setBodyBusy}
    />
  );
}

/** What the viewer shows: the post's media (with notes) or one reference file. */
type ViewerState =
  | { kind: 'post'; index: number }
  | { kind: 'ref'; item: ViewerItem; fromReferences: boolean };

function PostBody({
  post,
  data,
  base,
  parent,
  onBusyChange,
}: {
  post: HubPost;
  data: HubPostsResponse | undefined;
  base: string;
  parent: Parent;
  /** Something is open, unsent or uploading: the screen keeps this body even if the post goes. */
  onBusyChange: (busy: boolean) => void;
}) {
  const { t } = useTranslation('hubApp');
  const { t: tp, i18n } = useTranslation('hubPosts');
  const { t: tCard } = useTranslation('hubPostCard');
  const dateLang = i18n.language === 'en' ? 'en-US' : 'pt-BR';
  const platformNames = usePlatformNames();
  const { token } = useHub();
  const readOnly = useReadOnly();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const parentPath = `${base}/${parent}`;

  const [historyOpen, setHistoryOpen] = useState(false);
  const [ajusteOpen, setAjusteOpen] = useState(false);
  const [refsOpen, setRefsOpen] = useState(false);
  const [viewer, setViewer] = useState<ViewerState | null>(null);
  const [commentDirty, setCommentDirty] = useState(false);
  // One confirmation at a time (open media notes, an unsent comment, or both in one sheet).
  const [ask, setAsk] = useState<{
    title: string;
    message?: string;
    action: string;
    resolve: (ok: boolean) => void;
  } | null>(null);
  const [captionIdx, setCaptionIdx] = useState(0);
  const [download, setDownload] = useState<{ busy: boolean; progress: number | null }>({
    busy: false,
    progress: null,
  });

  const refetch = useCallback(() => void invalidateHubPosts(qc, token), [qc, token]);

  const share = useCallback(async () => {
    const url = buildHubPostLink(`${window.location.origin}${base}`, post.id);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ url });
        return;
      } catch (err) {
        if ((err as { name?: string } | null)?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast(t('post.linkCopied'));
    } catch {
      toast.error(t('post.shareFailed'));
    }
  }, [base, post.id, t]);

  // Leaving after a decision. The ajuste sheet owns a history entry: replacing the route
  // while that entry is current would leave the post under it, so wait for its pop.
  const ajusteBaseSlot = useRef<number | null>(null);
  const [leaveAfterSlot, setLeaveAfterSlot] = useState<number | null>(null);
  const left = useRef(false);
  const go = useCallback(() => {
    if (left.current) return;
    left.current = true;
    navigate(parentPath, { replace: true });
  }, [navigate, parentPath]);
  useEffect(() => {
    if (leaveAfterSlot === null) return;
    const now = currentSlot();
    if (now === null || now <= leaveAfterSlot) {
      go();
      return;
    }
    // The pop normally lands within a frame; never strand the user on the post.
    const timer = setTimeout(go, 600);
    return () => clearTimeout(timer);
  }, [leaveAfterSlot, location.key, go]);

  function leave() {
    const before = ajusteBaseSlot.current;
    const now = currentSlot();
    setAjusteOpen(false);
    setHistoryOpen(false);
    setRefsOpen(false);
    setViewer(null);
    if (before !== null && now !== null && now > before) setLeaveAfterSlot(before);
    else go();
  }

  /** Patches the post's status in the cache, so the tab never shows the decided card. */
  function patchStatus(status: HubPost['status']) {
    const update = (old: HubPostsResponse | undefined) =>
      old && {
        ...old,
        posts: old.posts.map((p) => (p.id === post.id ? { ...p, status } : p)),
      };
    qc.setQueryData<HubPostsResponse>(hubPostsQuery(token).queryKey, update);
    qc.setQueryData<HubPostsResponse>(hubPostQuery(token, post.id).queryKey, update);
  }

  const refs = usePostReferences(token, post.id);
  const approval = usePostApproval({
    token,
    post,
    refs,
    onConfirmed: (_sent, flash) => {
      patchStatus(
        flash === 'correctionSent'
          ? 'correcao_cliente'
          : flash === 'approvedScheduled'
            ? 'agendado'
            : 'aprovado_cliente',
      );
      refetch();
      toast.success(
        t(
          flash === 'correctionSent'
            ? 'post.sentBack'
            : flash === 'approvedScheduled'
              ? 'post.approvedScheduled'
              : 'post.approved',
        ),
      );
      leave();
    },
    onNoLongerPending: refetch,
    // The screen asks with its own sheet (open media notes) before calling submit.
    confirm: () => true,
  });
  const { submitting, error } = approval;
  useUnsavedWork(submitting);

  const notes = useMediaNotes({
    token,
    post,
    allNotes: data?.mediaNotes ?? [],
    readOnly,
    onChanged: refetch,
  });
  const noteCount = notes.openCount;

  // The suggestion draft lives here, not in the editor: going back to the post and into the
  // editor again keeps it (ruling 5).
  const edit = useEditSuggestion({ token, post, onSaved: refetch });
  const draft = useSuggestionDraft({ post, edit, otherUnsent: false });
  // Only while the post can still take the edit: decided elsewhere, a staged draft can no
  // longer be saved or discarded, and must not pin the screen or the silent update.
  const draftUnsaved = edit.isEditable && (draft.contentDirty || edit.dirty);
  useUnsavedWork(edit.isEditable && draft.contentDirty);

  const materialRequest = useOpenMaterialRequest(token, post.id);
  const materialItemLabels = useMemo(
    () =>
      materialRequest
        ? Object.fromEntries(materialRequest.request.items.map((i) => [i.id, i.label]))
        : undefined,
    [materialRequest],
  );

  const inputs = useRef<ReferenceInputsHandle>(null);
  const { addFiles } = useReferenceAdd({ refs, source: 'tab' });

  const isPending = post.status === 'enviado_cliente';
  const canAct = isPending && !readOnly;
  // A pending suggestion is never written to the post itself: `post.*` stays the original.
  const suggestion = isPending ? edit.suggestion : null;
  // Staff, and posts no longer pending, only read a pending suggestion's diff.
  const canOpenEditor = edit.isEditable || suggestion !== null;
  const editing = searchParams.get('editar') === '1' && canOpenEditor;

  // A cold `?editar=1` on a post with nothing to edit or show, or a post decided elsewhere
  // mid-edit: drop the param so the post shows and a later Back does not land in the editor.
  const strayEditor = searchParams.get('editar') === '1' && !canOpenEditor;
  useEffect(() => {
    if (!strayEditor) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('editar');
        return next;
      },
      { replace: true, state: location.state },
    );
  }, [strayEditor, setSearchParams, location.state]);

  // ScrollReset keys on the pathname, and the editor only changes the search: the body
  // goes to the top on entry and back to where it was on exit.
  const savedScroll = useRef(0);
  const wasEditing = useRef(editing);
  useLayoutEffect(() => {
    if (editing === wasEditing.current) return;
    wasEditing.current = editing;
    scrollToY(editing ? 0 : savedScroll.current);
  }, [editing]);

  // Set when this body pushed the editor entry, so its Back can pop it (the entry below is the
  // post, with its own state.back). A cold `?editar=1` has nothing of ours below it.
  const editorPushed = useRef(false);
  function openEditor() {
    savedScroll.current = getScrollY();
    editorPushed.current = true;
    navigate({ search: '?editar=1' }, { state: location.state });
  }
  const closeEditor = useCallback(() => {
    if (editorPushed.current) {
      editorPushed.current = false;
      navigate(-1);
      return;
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('editar');
        return next;
      },
      { replace: true, state: location.state },
    );
  }, [navigate, setSearchParams, location.state]);

  const trailing = useMemo(
    () =>
      editing ? undefined : (
        <PhoneIconButton label={t('post.share')} onClick={() => void share()}>
          <Share aria-hidden="true" />
        </PhoneIconButton>
      ),
    [editing, share, t],
  );
  // Leaving the post drops the suggestion draft (it lives in this body): with one unsaved,
  // the nav bar's Back and the material request cell ask first. The editor's own Back only
  // returns to the post, so it never asks.
  const draftUnsavedRef = useRef(draftUnsaved);
  draftUnsavedRef.current = draftUnsaved;
  const leaveDiscarding = useCallback(
    async (to: string, state?: unknown) => {
      if (draftUnsavedRef.current) {
        const ok = await new Promise<boolean>((resolve) =>
          setAsk({
            title: t('post.discardDraftTitle', 'Descartar a edição não salva?'),
            message: t('post.discardDraftMessage'),
            action: t('post.discardDraft', 'Descartar'),
            resolve,
          }),
        );
        if (!ok) return;
      }
      navigate(to, state === undefined ? undefined : { state });
    },
    [navigate, t],
  );
  const guardedBack = useCallback((to: string) => void leaveDiscarding(to), [leaveDiscarding]);
  useAppChrome(
    editing
      ? {
          title: edit.hasPendingSuggestion
            ? tp('shared.editSuggestion', 'Editar sugestão')
            : t('post.suggestionTitle', 'Sugerir edição'),
          backTo: location.pathname,
          // Pop (or replace on a cold link) so the post keeps its state.back and no extra
          // entry lands a later system Back in the editor again.
          onBack: closeEditor,
          hideTabBar: true,
        }
      : { hideTabBar: true, trailing, onBack: draftUnsaved ? guardedBack : undefined },
  );

  // The notice can sit out of view (under the media, behind the fixed bar): always toast it.
  const lastError = useRef<string | null>(null);
  useEffect(() => {
    if (error && error !== lastError.current) toast.error(error);
    lastError.current = error;
  }, [error]);

  // The post stopped being actionable (decided elsewhere): close the ajuste sheet. It
  // unmounts right after, so its draft and its unsaved-work hold go with it.
  useEffect(() => {
    if (!canAct && ajusteOpen) setAjusteOpen(false);
  }, [canAct, ajusteOpen]);
  // Same for a pending confirmation: answer it "no" so approve()/sendAjuste() send nothing.
  useEffect(() => {
    if (!canAct && ask) {
      ask.resolve(false);
      setAsk(null);
    }
  }, [canAct, ask]);
  // And on unmount, so an awaiting approve()/sendAjuste() never dangles.
  const askRef = useRef(ask);
  askRef.current = ask;
  useEffect(() => () => askRef.current?.resolve(false), []);

  const busy =
    historyOpen ||
    ajusteOpen ||
    refsOpen ||
    viewer !== null ||
    editing ||
    commentDirty ||
    ask !== null ||
    refs.uploadsInFlight ||
    draftUnsaved;
  useEffect(() => onBusyChange(busy), [busy, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  // Reopening the references sheet after the viewer: the frame pops its own history entry
  // as it closes, and that pop must land before the sheet pushes its entry, or it would
  // take the sheet's entry with it.
  const cancelReopen = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelReopen.current?.(), []);
  function reopenReferencesAfterViewer() {
    cancelReopen.current?.();
    const state = window.history.state as Record<string, unknown> | null;
    if (!state?.[VIEWER_FRAME_MARK]) {
      setRefsOpen(true);
      return;
    }
    let done = false;
    const cleanup = () => {
      done = true;
      clearTimeout(timer);
      window.removeEventListener('popstate', run);
      cancelReopen.current = null;
    };
    const run = () => {
      if (done) return;
      cleanup();
      setRefsOpen(true);
    };
    const timer = setTimeout(run, 600);
    window.addEventListener('popstate', run);
    cancelReopen.current = cleanup;
  }

  function closeViewer() {
    const reopen = viewer?.kind === 'ref' && viewer.fromReferences && refs.uploadsInFlight;
    setViewer(null);
    // An upload still runs: the references sheet's guarded close stays the only way out.
    if (reopen) reopenReferencesAfterViewer();
  }

  /** Images and videos only; the sheets open documents and links themselves. */
  function openReference(item: ReferenceItem, fromReferences: boolean) {
    const viewerItem = viewerItemFromReference(item);
    if (viewerItem) setViewer({ kind: 'ref', item: viewerItem, fromReferences });
  }

  function confirmFirst(opts: { title: string; message?: string; action: string }) {
    return new Promise<boolean>((resolve) => setAsk({ ...opts, resolve }));
  }
  const discardText = tp(
    'shared.discardCorrectionConfirm',
    'Descartar as alterações não enviadas?',
  );

  async function approve() {
    const hasNotes = noteCount > 0;
    if (hasNotes || commentDirty) {
      const ok = await confirmFirst(
        hasNotes
          ? {
              title: tp('mediaNotes.approveConfirmTitle', { count: noteCount }),
              message: [tp('mediaNotes.approveConfirmBody'), commentDirty ? discardText : null]
                .filter(Boolean)
                .join(' '),
              action: tp('mediaNotes.approveConfirm'),
            }
          : { title: discardText, action: t('post.discardAndContinue') },
      );
      if (!ok) return;
    }
    void approval.submit('aprovado');
  }

  async function sendAjuste(comentario: string, motivo: CorrectionReason | null) {
    if (commentDirty) {
      const ok = await confirmFirst({ title: discardText, action: t('post.discardAndContinue') });
      if (!ok) return false;
    }
    return approval.submit('correcao', comentario, motivo);
  }

  function openAjuste() {
    ajusteBaseSlot.current = currentSlot();
    setAjusteOpen(true);
  }

  const kind = pickPostCardKind(post);
  const captions = postCaptions(post, suggestion);
  // The displayed version (the web dialog's rule): a pending suggestion's text and caption.
  const bodyPlain = suggestion?.suggested_conteudo_plain ?? post.conteudo_plain;
  const textCaption = suggestion ? (edit.draftIgCaption ?? post.ig_caption) : post.ig_caption;
  const groups = kind === 'text' ? textCaptionGroups(captions, textCaption) : captions.groups;
  const singleCaption = kind === 'text' ? (textCaption ?? '') : captions.caption;
  const shownIdx = groups ? Math.min(captionIdx, groups.length - 1) : 0;
  const captionText = groups ? (groups[shownIdx]?.text ?? '') : singleCaption;
  const showPostText =
    kind !== 'text' &&
    hasDistinctPostText({ ...post, conteudo_plain: bodyPlain ?? '', ig_caption: textCaption });

  const facts = postFacts(post, tp, i18n.language);
  const platformsFact = facts.find(
    (f): f is Extract<Fact, { kind: 'platforms' }> => f.kind === 'platforms',
  );
  const network = platformsFact?.targets
    ? platformNames(platformsFact.targets)
    : getPlatformLabel(tCard, platformsFact?.legacyPlatform ?? 'instagram');
  const links = publishedLinks(post);

  const postItems = useMemo(
    () => viewerItemsFromMedia(post.media ?? [], (i) => tp('mediaNotes.slide', { n: i + 1 })),
    [post.media, tp],
  );
  const hasMedia = postItems.length > 0;
  const showReferences = refs.canAdd || refs.items.length > 0 || refs.uploads.length > 0;

  async function runDownload() {
    if (download.busy) return;
    setDownload({ busy: true, progress: null });
    try {
      if (
        (await downloadGeralContent(post, (p) => setDownload({ busy: true, progress: p }))) ===
        'pending'
      ) {
        toast(
          tp('download.readyToSave', 'Pronto. Toque em Baixar de novo para salvar no celular.'),
        );
      }
    } catch {
      toast.error(tp('download.failed', 'Não foi possível baixar agora. Tente de novo.'));
    } finally {
      setDownload({ busy: false, progress: null });
    }
  }

  // What holds the bar back, said above it (one line, the first that applies).
  const barNote = edit.hasPendingSuggestion
    ? tp(
        'shared.correctionBlockedBySuggestion',
        'Para pedir correção, aguarde a equipe revisar sua sugestão.',
      )
    : refs.uploadsInFlight
      ? tp('references.waitUpload', 'Aguarde o envio terminar')
      : null;

  const body = (
    <>
      {post.titulo && <h2 className="hub-app-post__title">{post.titulo}</h2>}

      <PostMediaPager
        post={post}
        onOpen={(index) => setViewer({ kind: 'post', index })}
        paused={viewer !== null}
      />

      {error && (
        <p className="hub-app-post__notice" role="status">
          {error}
        </p>
      )}

      {isPending && edit.hasPendingSuggestion && (
        <GroupedList
          header={tp(
            'shared.suggestionPendingReviewFull',
            'Sugestão enviada para revisão da equipe',
          )}
        >
          <Cell label={t('post.seeChanges', 'Ver alterações')} chevron onClick={openEditor} />
        </GroupedList>
      )}
      {isPending && edit.wasRejected && (
        <p className="hub-app-post__note">{rejectedSuggestionWarningText(tp)}</p>
      )}

      {kind === 'text' && bodyPlain && (
        <GroupedList header={t('post.text')}>
          <li className="phone-cell">
            <p className="hub-app-post__caption">{bodyPlain}</p>
          </li>
        </GroupedList>
      )}

      {(captionText || (groups && groups.length > 1)) && (
        <GroupedList header={t('post.caption')}>
          {groups && groups.length > 1 && (
            <li className="phone-cell hub-app-post__segments">
              <SegmentedControl
                aria-label={t('post.captionsLabel')}
                value={String(shownIdx)}
                onChange={(v) => setCaptionIdx(parseInt(v, 10))}
                options={groups.map((g, i) => ({
                  value: String(i),
                  label: platformNames(g.platforms),
                }))}
              />
            </li>
          )}
          <li className="phone-cell">
            <p className="hub-app-post__caption">{captionText}</p>
          </li>
        </GroupedList>
      )}

      {showPostText && (
        <GroupedList header={t('post.postText', 'Texto do post')}>
          <li className="phone-cell">
            <p className="hub-app-post__caption">{bodyPlain}</p>
          </li>
        </GroupedList>
      )}

      <GroupedList header={t('post.details')}>
        <Cell
          label={t('post.status')}
          value={getClientStatusLabel(tp, getPostPublishState(post))}
        />
        <Cell label={t('post.date')} value={formatDate(post.scheduled_at, dateLang)} />
        <Cell label={t('post.network')} value={network} />
        <Cell label={t('post.history')} chevron onClick={() => setHistoryOpen(true)} />
        {canDownloadGeral(post) && (
          <Cell
            label={t('post.download')}
            value={
              // The shell's share sheet downloads natively with no byte progress (ruling 10).
              download.busy && isHubAppNative()
                ? t('save.preparing')
                : download.busy && download.progress !== null
                  ? `${Math.round(download.progress * 100)}%`
                  : undefined
            }
            disabled={download.busy}
            onClick={() => void runDownload()}
          />
        )}
        {links.map((link) => (
          <Cell
            key={link.url}
            label={
              link.platform === 'instagram'
                ? tp('shared.viewOnInstagram', 'Ver no Instagram')
                : tp('shared.viewOnTikTok', 'Ver no TikTok')
            }
            chevron
            onClick={() => openExternal(link.url)}
          />
        ))}
      </GroupedList>

      {(hasMedia || canOpenEditor || showReferences || materialRequest) && (
        <GroupedList header={t('post.more')}>
          {hasMedia && (
            <Cell
              label={t('post.notes')}
              value={noteCount > 0 ? String(noteCount) : undefined}
              chevron
              onClick={() =>
                setViewer({ kind: 'post', index: firstOpenNoteIndex(post, notes.notes) })
              }
            />
          )}
          {canOpenEditor && <Cell label={t('post.suggestEdit')} chevron onClick={openEditor} />}
          {showReferences && (
            <Cell
              label={t('post.references')}
              value={
                refs.uploadsInFlight
                  ? t('post.uploading', 'Enviando...')
                  : refs.items.length > 0
                    ? String(refs.items.length)
                    : undefined
              }
              chevron
              onClick={() => setRefsOpen(true)}
            />
          )}
          {materialRequest && (
            <Cell
              label={t('post.materialRequest', 'Pedido de material')}
              chevron
              onClick={() =>
                void leaveDiscarding(`${base}/aprovacoes?aba=material&pedido=${post.id}`, {
                  back: `${parent}/${post.id}`,
                })
              }
            />
          )}
        </GroupedList>
      )}

      {canAct && draftUnsaved && (
        <GroupedList>
          <Cell
            label={t('post.unsavedEdit', 'Edição não salva')}
            value={
              edit.saveState === 'saving'
                ? tp('shared.saving', 'Salvando...')
                : t('post.unsavedEditContinue', 'Continuar')
            }
            chevron
            onClick={openEditor}
          />
        </GroupedList>
      )}

      {canAct && barNote && <p className="hub-app-post__note">{barNote}</p>}

      {canAct && (
        <BottomActionBar>
          <button
            type="button"
            className="hub-app-post__btn"
            disabled={submitting || refs.uploadsInFlight || edit.approvalBlocked || draftUnsaved}
            onClick={openAjuste}
          >
            {t('post.requestChange')}
          </button>
          <button
            type="button"
            className="hub-app-post__btn hub-app-post__btn--primary"
            disabled={submitting || refs.uploadsInFlight || edit.approvalBlocked || draftUnsaved}
            onClick={() => void approve()}
          >
            {t('post.approve')}
          </button>
        </BottomActionBar>
      )}
    </>
  );

  return (
    <div className="hub-app-post">
      {editing ? <SuggestionEditor post={post} edit={edit} draft={draft} /> : body}

      {/* Mounted outside every sheet: the pickers open synchronously inside the tap. */}
      <ReferenceInputs ref={inputs} onFiles={addFiles} />

      <PhoneConfirmSheet
        open={ask !== null}
        title={ask?.title ?? ''}
        message={ask?.message}
        cancelLabel={tp('mediaNotes.cancel')}
        onCancel={() => {
          ask?.resolve(false);
          setAsk(null);
        }}
        actions={[
          {
            label: ask?.action ?? '',
            onSelect: () => {
              ask?.resolve(true);
              setAsk(null);
            },
          },
        ]}
      />

      {(canAct || ajusteOpen) && (
        <AjusteSheet
          open={ajusteOpen && canAct}
          onOpenChange={setAjusteOpen}
          submitting={submitting}
          error={error}
          onSubmit={sendAjuste}
        />
      )}

      <PostHistorySheet
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        post={post}
        token={token}
        onDirtyChange={setCommentDirty}
        references={refs.items}
        onOpenReference={(item) => openReference(item, false)}
      />

      <ReferencesSheet
        open={refsOpen}
        onOpenChange={setRefsOpen}
        post={post}
        refs={refs}
        itemLabels={materialItemLabels}
        onOpenMedia={(item) => openReference(item, true)}
        onPickPhotos={() => inputs.current?.pickPhotos()}
        onPickFiles={() => inputs.current?.pickFiles()}
      />

      <HubMediaViewer
        open={viewer !== null}
        onOpenChange={(open) => {
          if (!open) closeViewer();
        }}
        items={viewer?.kind === 'ref' ? [viewer.item] : postItems}
        initialIndex={viewer?.kind === 'post' ? viewer.index : 0}
        notes={
          viewer?.kind === 'ref'
            ? undefined
            : {
                list: notes.notes,
                writable: notes.writable,
                write: notes.write,
                reply: notes.reply,
              }
        }
        onStaleUrl={refetch}
      />
    </div>
  );
}
