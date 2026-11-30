import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CorrectionReason, HubPost } from '../types';
import { submitApproval } from '../api';
import { isNoLongerPendingError } from '../lib/approvalErrors';
import type { ConfirmFlash } from './usePostAdvance';

export interface UsePostApprovalOptions {
  token: string;
  post: HubPost;
  /** The post's references (usePostReferences); refreshed after a decision. */
  refs: { refresh: () => void };
  /** The decision landed. Called after `refs.refresh()`. */
  onConfirmed: (post: HubPost, flash: ConfirmFlash) => void;
  /** The team (or another tab) already moved the post on: the caller refetches. */
  onNoLongerPending: () => void;
  /**
   * Asked synchronously before anything is sent, with the "discard unsent changes" copy.
   * The web dialog passes a `window.confirm` wrapper; a screen that already asked passes
   * `() => true`.
   */
  confirm: (message: string) => boolean;
}

export interface PostApprovalState {
  submitting: boolean;
  error: string | null;
  /** Resolves true once the decision was recorded; false when skipped, declined or failed. */
  submit: (
    action: 'aprovado' | 'correcao',
    comentario?: string,
    motivo?: CorrectionReason | null,
    referenceIds?: number[],
  ) => Promise<boolean>;
}

/** Approve or send back one post. No React Query: the dialog tests mount without a client. */
export function usePostApproval({
  token,
  post,
  refs,
  onConfirmed,
  onNoLongerPending,
  confirm,
}: UsePostApprovalOptions): PostApprovalState {
  const { t } = useTranslation('hubPosts');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A plain per-render function: it reads the options of the render it was created in.
  async function submit(
    action: 'aprovado' | 'correcao',
    comentario = '',
    motivo: CorrectionReason | null = null,
    referenceIds: number[] = [],
  ): Promise<boolean> {
    if (submitting) return false;
    if (!confirm(t('shared.discardCorrectionConfirm', 'Descartar as alterações não enviadas?')))
      return false;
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
      // The post just left enviado_cliente: can_add, can_remove and approval links changed.
      refs.refresh();
      onConfirmed(
        post,
        action === 'correcao'
          ? 'correctionSent'
          : res?.scheduled
            ? 'approvedScheduled'
            : 'approved',
      );
      return true;
    } catch (err) {
      if (isNoLongerPendingError(err)) {
        // Say so and let the caller refetch so it stops offering Aprovar.
        setError(err.message);
        onNoLongerPending();
      } else {
        setError(t('posts.submitError', 'Não foi possível enviar. Tente novamente.'));
      }
      return false;
    } finally {
      setSubmitting(false);
    }
  }

  return { submitting, error, submit };
}
