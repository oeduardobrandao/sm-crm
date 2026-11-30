import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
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
  isPostClientVisible,
  pickPostCardKind,
} from '../../lib/postView';
import { postCaptions, textCaptionGroups } from '../../lib/postCaptions';
import { postFacts, publishedLinks, type Fact } from '../../lib/postFacts';
import { notesForPost, openNoteCount } from '../../lib/mediaNotes';
import { canDownloadGeral, downloadGeralContent } from '../../lib/geralDownload';
import { sanitizeExternalUrl } from '../../lib/security';
import { usePostReferences } from '../../hooks/usePostReferences';
import { usePostApproval } from '../../hooks/usePostApproval';
import { formatDate, getPlatformLabel } from '../../components/PostCard';
import { usePlatformNames } from '../../components/posts/PlatformCaptions';
import type { CorrectionReason, HubPost, HubPostsResponse } from '../../types';
import { useAppChrome } from '../ui/AppChromeContext';
import { AjusteSheet } from './aprovacoes/AjusteSheet';
import { PostMediaPager } from './post/PostMediaPager';
import { PostHistorySheet } from './post/PostHistorySheet';
import { PostWebFallback } from './post/PostWebFallback';

const PostMediaLightbox = lazy(() =>
  import('../../components/PostMediaLightbox').then((m) => ({ default: m.PostMediaLightbox })),
);

type Parent = 'aprovacoes' | 'postagens';

/** React Router's index of the current history entry (null outside a browser router). */
function currentSlot(): number | null {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === 'number' ? idx : null;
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
  // that query says "gone" while the body has a sheet open or unsent text.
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

  const share = useCallback(async () => {
    const url = buildHubPostLink(`${window.location.origin}${base}`, id);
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
  }, [base, id, t]);

  const hasPost = !!post;
  const trailing = useMemo(
    () =>
      hasPost ? (
        <PhoneIconButton label={t('post.share')} onClick={() => void share()}>
          <Share aria-hidden="true" />
        </PhoneIconButton>
      ) : undefined,
    [hasPost, share, t],
  );
  // Every state hides the tab bar: loading and "indisponível" are pushed screens too.
  useAppChrome({ hideTabBar: true, trailing });

  if (loading) {
    return <p className="hub-app-post__note">{t('post.loading')}</p>;
  }
  if (failed) {
    return (
      <div className="hub-app-post__empty">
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
      parentPath={`${base}/${parent}`}
      onBusyChange={setBodyBusy}
    />
  );
}

function PostBody({
  post,
  data,
  parentPath,
  onBusyChange,
}: {
  post: HubPost;
  data: HubPostsResponse | undefined;
  parentPath: string;
  /** A sheet is open or text is unsent: the screen keeps this body even if the post goes. */
  onBusyChange: (busy: boolean) => void;
}) {
  const { t } = useTranslation('hubApp');
  const { t: tp, i18n } = useTranslation('hubPosts');
  const { t: tCard } = useTranslation('hubPostCard');
  const dateLang = i18n.language === 'en' ? 'en-US' : 'pt-BR';
  const platformNames = usePlatformNames();
  const { token, bootstrap } = useHub();
  const readOnly = useReadOnly();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();

  const [historyOpen, setHistoryOpen] = useState(false);
  const [ajusteOpen, setAjusteOpen] = useState(false);
  const [commentDirty, setCommentDirty] = useState(false);
  // One confirmation at a time (open media notes, an unsent comment, or both in one sheet).
  const [ask, setAsk] = useState<{
    title: string;
    message?: string;
    action: string;
    resolve: (ok: boolean) => void;
  } | null>(null);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [fallbackArmed, setFallbackArmed] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [captionIdx, setCaptionIdx] = useState(0);
  const [download, setDownload] = useState<{ busy: boolean; progress: number | null }>({
    busy: false,
    progress: null,
  });

  const refetch = useCallback(() => void invalidateHubPosts(qc, token), [qc, token]);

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
    setFallbackOpen(false);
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
      // This screen decided: a decision the fallback reported earlier must not leave again.
      setFallbackArmed(false);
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

  const isPending = post.status === 'enviado_cliente';
  const canAct = isPending && !readOnly;
  const noteCount = openNoteCount(notesForPost(data?.mediaNotes ?? [], post.id));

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

  const busy = historyOpen || ajusteOpen || fallbackOpen || commentDirty || ask !== null;
  useEffect(() => onBusyChange(busy), [busy, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  function confirmFirst(opts: { title: string; message?: string; action: string }) {
    return new Promise<boolean>((resolve) => setAsk({ ...opts, resolve }));
  }
  const discardText = tp(
    'shared.discardCorrectionConfirm',
    'Descartar as alterações não enviadas?',
  );

  async function approve() {
    const notes = noteCount > 0;
    if (notes || commentDirty) {
      const ok = await confirmFirst(
        notes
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

  // A decision taken in the web fallback dialog leaves through the same path (ruling 4).
  // The dialog's `onApprovalSubmitted` also fires for a comment, a saved suggestion, a
  // refused approval and a stale media URL, all with the dialog still open. Only a real
  // decision reports it in the same tick as the close (the hold ending or cut short), so
  // that pair is what arms the leave.
  const pendingAtFallback = useRef(false);
  const fallbackTick = useRef<'closed' | 'changed' | null>(null);
  function markFallbackTick(kind: 'closed' | 'changed') {
    const other = fallbackTick.current;
    if (other && other !== kind && pendingAtFallback.current) setFallbackArmed(true);
    fallbackTick.current = kind;
    queueMicrotask(() => {
      fallbackTick.current = null;
    });
  }
  function openFallback() {
    pendingAtFallback.current = isPending;
    setFallbackArmed(false);
    setFallbackOpen(true);
  }
  useEffect(() => {
    if (!fallbackArmed) return;
    if (
      post.status !== 'aprovado_cliente' &&
      post.status !== 'agendado' &&
      post.status !== 'correcao_cliente'
    )
      return;
    setFallbackArmed(false);
    toast.success(
      t(
        post.status === 'correcao_cliente'
          ? 'post.sentBack'
          : post.status === 'agendado'
            ? 'post.approvedScheduled'
            : 'post.approved',
      ),
    );
    leave();
    // leave() is a plain per-render function; only the status or the arming re-runs this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post.status, fallbackArmed]);

  function openAjuste() {
    ajusteBaseSlot.current = currentSlot();
    setAjusteOpen(true);
  }

  const kind = pickPostCardKind(post);
  const captions = postCaptions(post, null);
  const groups = kind === 'text' ? textCaptionGroups(captions, post.ig_caption) : captions.groups;
  const singleCaption = kind === 'text' ? (post.ig_caption ?? '') : captions.caption;
  const shownIdx = groups ? Math.min(captionIdx, groups.length - 1) : 0;
  const captionText = groups ? (groups[shownIdx]?.text ?? '') : singleCaption;

  const facts = postFacts(post, tp, i18n.language);
  const platformsFact = facts.find(
    (f): f is Extract<Fact, { kind: 'platforms' }> => f.kind === 'platforms',
  );
  const network = platformsFact?.targets
    ? platformNames(platformsFact.targets)
    : getPlatformLabel(tCard, platformsFact?.legacyPlatform ?? 'instagram');
  const links = publishedLinks(post);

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

  return (
    <div className="hub-app-post">
      {post.titulo && <h2 className="hub-app-post__title">{post.titulo}</h2>}

      <PostMediaPager post={post} onOpen={setLightboxIdx} />

      {error && (
        <p className="hub-app-post__notice" role="status">
          {error}
        </p>
      )}

      {kind === 'text' && post.conteudo_plain && (
        <GroupedList header={t('post.text')}>
          <li className="phone-cell">
            <p className="hub-app-post__caption">{post.conteudo_plain}</p>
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
              download.busy && download.progress !== null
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
            onClick={() => {
              const href = sanitizeExternalUrl(link.url);
              if (href !== '#') window.open(href, '_blank', 'noopener,noreferrer');
            }}
          />
        ))}
      </GroupedList>

      {/* Ruling 5: these open the web dialog for this post until the native versions land. */}
      <GroupedList header={t('post.more')}>
        <Cell
          label={t('post.notes')}
          value={noteCount > 0 ? String(noteCount) : undefined}
          chevron
          onClick={openFallback}
        />
        <Cell label={t('post.suggestEdit')} chevron onClick={openFallback} />
        <Cell label={t('post.references')} chevron onClick={openFallback} />
      </GroupedList>

      {canAct && (
        <BottomActionBar>
          <button
            type="button"
            className="hub-app-post__btn"
            disabled={submitting || refs.uploadsInFlight}
            onClick={openAjuste}
          >
            {t('post.requestChange')}
          </button>
          <button
            type="button"
            className="hub-app-post__btn hub-app-post__btn--primary"
            disabled={submitting || refs.uploadsInFlight}
            onClick={() => void approve()}
          >
            {t('post.approve')}
          </button>
        </BottomActionBar>
      )}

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
      />

      <PostWebFallback
        open={fallbackOpen}
        onClose={() => {
          markFallbackTick('closed');
          setFallbackOpen(false);
        }}
        post={post}
        token={token}
        data={data}
        workspaceName={bootstrap.workspace?.name}
        onChanged={() => {
          markFallbackTick('changed');
          refetch();
        }}
      />

      {lightboxIdx !== null && post.media.length > 0 && (
        <Suspense fallback={null}>
          <PostMediaLightbox
            media={post.media}
            initialIndex={lightboxIdx}
            onClose={() => setLightboxIdx(null)}
            onStaleUrl={refetch}
          />
        </Suspense>
      )}
    </div>
  );
}
