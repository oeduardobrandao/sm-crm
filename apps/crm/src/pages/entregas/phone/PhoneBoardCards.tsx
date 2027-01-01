import type { ReactNode } from 'react';
import { Check, FileText, GripVertical, MessageSquare, MoreHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { i18n } from '@mesaas/i18n';
import type { ContextMenuTriggerProps } from '@/components/mobile/ContextMenu';
import { MediaUnavailable } from '@/components/MediaUnavailable';
import { getInitials } from '@/lib/initials';
import { useFotoFallback } from '@/components/ClienteFoto';
import { useStatusRegistry } from '@/hooks/useStatusRegistry';
import type { BoardCard } from '../hooks/useEntregasData';
import { publicacaoPill, type PostEntity } from '../boardEntity';
import { TIPO_ICONS } from '../tipoIcons';
import { TIPO_LABELS, postFormat } from '../postLabels';
import { progressColor } from '../progressColor';
import { PostStatusChip } from '../components/PostStatusChip';
import { PublicacaoPillContent } from '../components/PublicacaoPillContent';
import {
  deadlineTone,
  relativeDeadline,
  workflowForwardLabel,
  workflowStatusLine,
} from './phoneFormat';
import './entregasPhone.css';

export interface WorkflowCardCounts {
  /** Unread discussion messages across the fluxo's posts; the badge shows only when > 0. */
  discussaoNaoLidas?: number;
  postsCount: number;
  approvedPostsCount: number;
  clearedClienteCount: number;
  revisaoInternaCount: number;
  awaitingClienteCount: number;
}

function discussaoLabel(n: number): string {
  return i18n.t('entregasPhone:cards.discussaoUnread', { count: n });
}

function ClienteAvatar({
  nome,
  cor,
  url,
  fotoUrl,
}: {
  nome: string;
  cor?: string | null;
  url?: string | null;
  fotoUrl?: string | null;
}) {
  const foto = useFotoFallback([url, fotoUrl]);
  return foto.src ? (
    <img
      src={foto.src}
      alt=""
      loading="lazy"
      decoding="async"
      className="phone-ent-card__avatar"
      onError={foto.onError}
    />
  ) : (
    <span
      className="phone-ent-card__avatar phone-ent-card__avatar--initials"
      style={{ background: cor || 'var(--phone-neutral-action)' }}
      aria-hidden="true"
    >
      {getInitials(nome)}
    </span>
  );
}

function Progress({ idx, total, label }: { idx: number; total: number; label: string }) {
  const pct = total > 0 && idx >= 0 ? Math.round((idx / total) * 100) : 0;
  return (
    <span
      className="phone-ent-card__progress"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={idx + 1}
      aria-valuetext={`${label} ${idx + 1}/${total}`}
      aria-label={label}
    >
      <span style={{ width: `${pct}%`, background: progressColor(idx, total) }} />
    </span>
  );
}

export interface PhoneWorkflowCardProps {
  card: BoardCard;
  counts: WorkflowCardCounts;
  onOpen?: () => void;
  onForward?: () => void;
  /** "…" button: the card menu's explicit trigger. */
  triggerProps?: ContextMenuTriggerProps;
  /** Reordenar mode: a drag handle replaces the action buttons. */
  dragHandle?: ReactNode;
  /** Static copy for the menu preview and the drag overlay. */
  preview?: boolean;
}

/** Fluxo card on the phone board (EntregasKanban mockup). */
export function PhoneWorkflowCard({
  card,
  counts,
  onOpen,
  onForward,
  triggerProps,
  dragHandle,
  preview,
}: PhoneWorkflowCardProps) {
  const { t } = useTranslation('entregasPhone');
  const tone = deadlineTone(card.deadline);
  const status = workflowStatusLine(card, counts);
  const meta = [
    card.membro?.nome ?? t('shared.noResponsavel'),
    t('cards.posts', { count: counts.postsCount }),
    counts.approvedPostsCount ? `${counts.approvedPostsCount} ✓` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const title = card.workflow.titulo;
  return (
    <article
      className="phone-ent-card"
      data-tone={tone}
      aria-label={
        preview
          ? undefined
          : t('cards.workflowAria', {
              title,
              cliente: card.cliente?.nome ?? t('cards.noClienteLower'),
            })
      }
      data-testid={preview ? undefined : 'phone-workflow-card'}
    >
      <button
        type="button"
        className="phone-ent-card__main"
        onClick={onOpen}
        disabled={preview || !onOpen}
        tabIndex={preview ? -1 : undefined}
      >
        <span className="phone-ent-card__top">
          <span className="phone-ent-card__client">
            {card.cliente ? (
              <>
                <ClienteAvatar
                  nome={card.cliente.nome}
                  cor={card.cliente.cor}
                  url={card.clienteAvatarUrl}
                  fotoUrl={card.cliente.foto_url}
                />
                <span className="phone-ent-card__client-name">{card.cliente.nome}</span>
              </>
            ) : (
              <span className="phone-ent-card__client-name">{t('shared.noCliente')}</span>
            )}
            {card.workflow.recorrente && (
              <span
                className="phone-ent-card__badge"
                aria-label={t('cards.recurring')}
                title={t('cards.recurring')}
              >
                ↻
              </span>
            )}
            {card.workflow.created_via === 'agent' && (
              <span className="phone-ent-card__badge" title={t('cards.createdByAgent')}>
                {t('cards.ai')}
              </span>
            )}
            {!!counts.discussaoNaoLidas && counts.discussaoNaoLidas > 0 && (
              <span
                className="phone-ent-card__badge"
                role="img"
                aria-label={discussaoLabel(counts.discussaoNaoLidas)}
                title={discussaoLabel(counts.discussaoNaoLidas)}
              >
                <MessageSquare size={11} aria-hidden="true" />
                {counts.discussaoNaoLidas}
              </span>
            )}
          </span>
          <span className="phone-ent-card__deadline" data-tone={tone}>
            {relativeDeadline(card.deadline)}
          </span>
        </span>
        <strong className="phone-ent-card__title">{title}</strong>
        {status && <span className="phone-ent-card__status">{status}</span>}
      </button>
      <div className="phone-ent-card__foot">
        <span className="phone-ent-card__meta">
          <span className="phone-ent-card__meta-text">{meta}</span>
          <Progress
            idx={card.etapaIdx}
            total={card.totalEtapas}
            label={t('cards.fluxoProgress', { etapa: card.etapa.nome })}
          />
        </span>
        {dragHandle ? (
          dragHandle
        ) : preview ? null : (
          <>
            {triggerProps && (
              <button
                {...triggerProps}
                className="phone-ent-card__icon-btn"
                aria-label={t('shared.moreActions', { title })}
              >
                <MoreHorizontal aria-hidden="true" />
              </button>
            )}
            {onForward && (
              <button
                type="button"
                className="phone-ent-card__icon-btn phone-ent-card__forward"
                aria-label={workflowForwardLabel(card)}
                onClick={onForward}
              >
                <Check aria-hidden="true" />
              </button>
            )}
          </>
        )}
      </div>
    </article>
  );
}

export interface PhonePostProcessCardProps {
  entity: PostEntity;
  onOpen?: () => void;
  onForward?: () => void;
  forwardLabel?: string;
  triggerProps?: ContextMenuTriggerProps;
  dragHandle?: ReactNode;
  preview?: boolean;
  /** The column sorts by publish date: the pill shows that date instead of the
   *  etapa deadline. */
  showPublishDate?: boolean;
  /** Unread discussion messages on this post; the badge shows only when > 0. */
  discussaoNaoLidas?: number;
}

/** Post individual card on the phone board: same family as the fluxo card. */
export function PhonePostProcessCard({
  entity,
  onOpen,
  onForward,
  forwardLabel,
  triggerProps,
  dragHandle,
  preview,
  showPublishDate,
  discussaoNaoLidas,
}: PhonePostProcessCardProps) {
  const { t } = useTranslation('entregasPhone');
  const registry = useStatusRegistry();
  const post = entity.process.post;
  const hasDeadline = entity.prazoEfetivo != null;
  const publicacao = showPublishDate ? publicacaoPill(entity) : null;
  const tone = publicacao || !hasDeadline ? 'ok' : deadlineTone(entity.deadline);
  const TipoIcon = TIPO_ICONS[postFormat(post)];
  const etapaIdx = entity.steps.findIndex((s) => s.ordem === entity.etapaOrdem);
  const title = entity.titulo || t('shared.untitledPost');
  const clienteNome = entity.cliente?.nome ?? post.cliente_nome ?? t('shared.noCliente');
  return (
    <article
      className="phone-ent-card phone-ent-card--post"
      data-tone={tone}
      aria-label={preview ? undefined : t('cards.postAria', { title })}
      data-testid={preview ? undefined : 'phone-post-process-card'}
    >
      <button
        type="button"
        className="phone-ent-card__main"
        onClick={onOpen}
        disabled={preview || !onOpen}
        tabIndex={preview ? -1 : undefined}
      >
        <span className="phone-ent-card__top">
          <span className="phone-ent-card__client">
            <span className="phone-ent-card__thumb" aria-hidden="true">
              {entity.cover?.media_lost_at ? (
                <MediaUnavailable size="compact" />
              ) : entity.cover ? (
                <img src={entity.cover.thumbnail_url ?? entity.cover.url} alt="" loading="lazy" />
              ) : (
                <TipoIcon size={13} />
              )}
            </span>
            <span className="phone-ent-card__client-name">
              {clienteNome} · {TIPO_LABELS[postFormat(post)]}
            </span>
            {!!discussaoNaoLidas && discussaoNaoLidas > 0 && (
              <span
                className="phone-ent-card__badge"
                role="img"
                aria-label={discussaoLabel(discussaoNaoLidas)}
                title={discussaoLabel(discussaoNaoLidas)}
              >
                <MessageSquare size={11} aria-hidden="true" />
                {discussaoNaoLidas}
              </span>
            )}
            <span
              className="phone-ent-card__badge"
              role="img"
              aria-label={t('cards.individualProcess')}
              title={t('cards.individualProcess')}
            >
              <FileText size={11} aria-hidden="true" />
            </span>
          </span>
          <span className="phone-ent-card__deadline" data-tone={tone} title={publicacao?.title}>
            {publicacao ? (
              <PublicacaoPillContent pill={publicacao} />
            ) : hasDeadline ? (
              relativeDeadline(entity.deadline)
            ) : (
              t('cards.noDeadline')
            )}
          </span>
        </span>
        <strong className="phone-ent-card__title">{title}</strong>
        <span className="phone-ent-card__status">
          <PostStatusChip post={post} registry={registry} />
        </span>
      </button>
      <div className="phone-ent-card__foot">
        <span className="phone-ent-card__meta">
          <span className="phone-ent-card__meta-text">
            {entity.responsavel?.nome ?? t('shared.noResponsavel')} · {entity.etapaNome}
          </span>
          <Progress
            idx={etapaIdx}
            total={entity.steps.length}
            label={t('cards.processProgress', { etapa: entity.etapaNome })}
          />
        </span>
        {dragHandle ? (
          dragHandle
        ) : preview ? null : (
          <>
            {triggerProps && (
              <button
                {...triggerProps}
                className="phone-ent-card__icon-btn"
                aria-label={t('shared.moreActions', { title })}
              >
                <MoreHorizontal aria-hidden="true" />
              </button>
            )}
            {onForward && (
              <button
                type="button"
                className="phone-ent-card__icon-btn phone-ent-card__forward"
                aria-label={forwardLabel ?? t('shared.advanceEtapa')}
                onClick={onForward}
              >
                <Check aria-hidden="true" />
              </button>
            )}
          </>
        )}
      </div>
    </article>
  );
}

/** Drag handle for Reordenar mode (listeners go on it, nothing else drags). */
export function PhoneDragHandle({
  label,
  ...listeners
}: { label: string } & React.HTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className="phone-ent-card__icon-btn phone-ent-card__handle"
      aria-label={label}
      {...listeners}
    >
      <GripVertical aria-hidden="true" />
    </button>
  );
}
