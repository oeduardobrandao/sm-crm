import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PhoneConfirmSheet } from '@mesaas/ios-kit';
import { useHub } from '../../../HubContext';
import { useReadOnly } from '../../../shell/useReadOnly';
import { usePostApproval } from '../../../hooks/usePostApproval';
import { HUB_POSTS_KEY, invalidateHubPosts } from '../../../queries';
import { getPostCover } from '../../../lib/postView';
import { postCaptions } from '../../../lib/postCaptions';
import { formatDate, getPlatformLabel } from '../../../components/PostCard';
import type { HubPost, HubPostsResponse } from '../../../types';
import { AjusteSheet } from './AjusteSheet';

const noRefs = { refresh() {} };

interface Props {
  post: HubPost;
  /** Link target of the Post screen. */
  href: string;
  /** Open media notes on this post: approving then asks first. */
  openNotes: number;
}

function Media({ post }: { post: HubPost }) {
  const { t } = useTranslation('hubApp');
  const cover = getPostCover(post);
  const src =
    cover && !cover.media_lost_at
      ? cover.kind === 'image'
        ? (cover.url ?? cover.thumbnail_url)
        : cover.thumbnail_url
      : null;
  if (!src) {
    return (
      <div className="hub-app-approval__media hub-app-approval__media--empty">
        {t('approvals.noMedia')}
      </div>
    );
  }
  return (
    <img
      className="hub-app-approval__media"
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
    />
  );
}

/** One post waiting for the client: cover, facts, two caption lines, and the two decisions. */
export function ApprovalCard({ post, href, openNotes }: Props) {
  const { t, i18n } = useTranslation('hubApp');
  const { t: tCard } = useTranslation('hubPostCard');
  const { token } = useHub();
  const readOnly = useReadOnly();
  const qc = useQueryClient();
  const [ajusteOpen, setAjusteOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const inFlight = useRef(false);
  // Set on success: the card stays inert until the refetch removes it.
  const [done, setDone] = useState<'approved' | 'sentBack' | null>(null);
  const dateLang = i18n.language === 'en' ? 'en-US' : 'pt-BR';

  const approval = usePostApproval({
    token,
    post,
    refs: noRefs,
    onConfirmed: (_post, flash) => {
      // Mirror what hub-approve wrote so the list drops the card now; the refetch confirms it.
      const status =
        flash === 'correctionSent'
          ? 'correcao_cliente'
          : flash === 'approvedScheduled'
            ? 'agendado'
            : 'aprovado_cliente';
      qc.setQueryData<HubPostsResponse>([HUB_POSTS_KEY, token], (old) =>
        old
          ? { ...old, posts: old.posts.map((p) => (p.id === post.id ? { ...p, status } : p)) }
          : old,
      );
      void invalidateHubPosts(qc, token);
    },
    onNoLongerPending: () => void invalidateHubPosts(qc, token),
    // The sheet above already asked.
    confirm: () => true,
  });

  async function approve() {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const ok = await approval.submit('aprovado');
      if (ok) {
        setDone('approved');
        toast.success(t('approvals.approved'));
      }
    } finally {
      inFlight.current = false;
    }
  }

  async function sendBack(comentario: string, motivo: Parameters<typeof approval.submit>[2]) {
    if (inFlight.current) return false;
    inFlight.current = true;
    try {
      const ok = await approval.submit('correcao', comentario, motivo);
      if (ok) {
        setDone('sentBack');
        setAjusteOpen(false);
        toast.success(t('approvals.sentBack'));
      }
      return ok;
    } finally {
      inFlight.current = false;
    }
  }

  // The Post screen's `approvalBlocked`: a suggestion with the team holds both decisions.
  const blocked = !!post.pending_suggestion;
  const caption = postCaptions(post, null).caption;
  const meta = [
    getPlatformLabel(tCard, post.platform ?? 'instagram'),
    formatDate(post.scheduled_at, dateLang),
  ].join(' · ');

  return (
    <article className="hub-app-approval">
      <Link
        to={href}
        className="hub-app-approval__link"
        aria-label={t('approvals.open', { title: post.titulo })}
      >
        <Media post={post} />
        <span className="hub-app-approval__title">{post.titulo}</span>
        <span className="hub-app-approval__meta">{meta}</span>
        {caption && <span className="hub-app-approval__caption">{caption}</span>}
      </Link>
      {approval.error && !ajusteOpen && (
        <p role="alert" className="hub-app-approval__error">
          {approval.error}
        </p>
      )}
      {!readOnly && done && (
        <p className="hub-app-approval__done">
          {done === 'approved' ? t('approvals.approved') : t('approvals.sentBack')}
        </p>
      )}
      {!readOnly && !done && blocked && (
        <p className="hub-app-approval__done">{t('approvals.suggestionPending')}</p>
      )}
      {!readOnly && !done && (
        <div className="hub-app-approval__actions">
          <button
            type="button"
            className="hub-app-approval__btn"
            disabled={approval.submitting || blocked}
            onClick={() => setAjusteOpen(true)}
          >
            {t('approvals.requestChange')}
          </button>
          <button
            type="button"
            className="hub-app-approval__btn hub-app-approval__btn--primary"
            disabled={approval.submitting || blocked}
            onClick={() => (openNotes > 0 ? setConfirmOpen(true) : void approve())}
          >
            {t('approvals.approve')}
          </button>
        </div>
      )}
      {!readOnly && (
        <>
          <AjusteSheet
            open={ajusteOpen}
            onOpenChange={setAjusteOpen}
            onSubmit={sendBack}
            submitting={approval.submitting}
            error={ajusteOpen ? approval.error : null}
          />
          <PhoneConfirmSheet
            open={confirmOpen}
            title={t('approvals.approveTitle')}
            message={t('approvals.approveWithNotes', { count: openNotes })}
            actions={[
              {
                label: t('approvals.approve'),
                onSelect: () => {
                  setConfirmOpen(false);
                  void approve();
                },
              },
            ]}
            onCancel={() => setConfirmOpen(false)}
            cancelLabel={t('approvals.cancel')}
          />
        </>
      )}
    </article>
  );
}
