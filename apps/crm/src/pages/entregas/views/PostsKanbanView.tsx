import { Fragment, memo, useCallback, useMemo, useState, type CSSProperties } from 'react';
import { BoardScroller } from '@/components/BoardScroller';
import { useVidroShell } from '@/components/layout/PageToolbarContext';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  useDroppable,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlertTriangle,
  ArrowUpDown,
  CalendarClock,
  Check,
  CheckCheck,
  CircleCheck,
  CircleDashed,
  Eye,
  Image,
  Lock,
  MessageSquareWarning,
  PencilLine,
  Plus,
  MessageSquare,
  Route,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { usePostDiscussaoNaoLidas } from '../discussao/usePostDiscussaoNaoLidas';
import { TIPO_ICONS } from '../tipoIcons';
import { cardAutoScheduleGates, reorderBoardPosts, type ActivePost } from '@/store';
import type { BoardCard } from '../hooks/useEntregasData';
import { DestinationChips } from '../components/DestinationStatusPill';
import {
  shouldOfferAutoSchedule,
  shouldShowAwaitingApproval,
  nextApprovalAwaited,
  isEligibleToScheduleNow,
} from '../autoScheduleNudge';
import {
  AutoSchedulePromptDialog,
  type AutoSchedulePromptPost,
} from '../components/AutoSchedulePromptDialog';
import { AutoScheduleBadge } from '../components/AutoScheduleBadge';
import { PostMaterialBadge } from '../materialContext';
import { AwaitingApprovalBadge } from '../components/AwaitingApprovalBadge';
import { Button } from '@/components/ui/button';
import { BoardSkeleton } from '@/components/ui/skeletons';
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from '@/components/ui/tooltip';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatPostDate } from '@/utils/postDate';
import { PessoaAvatar } from '@/components/PessoaAvatar';
import { BoardClienteAvatar } from '../components/BoardClienteAvatar';
import { formatEtapaPrazo } from '../etapaPrazo';
import {
  TIPO_LABELS,
  LOCKED_STATUSES,
  LOCKED_TOOLTIPS,
  getPostPublishState,
  postFormat,
} from '../postLabels';
import {
  BOARD_COLUMN_SORTS,
  BOARD_COLUMN_SORT_LABELS,
  planBoardPlacement,
  sortColumnPosts,
  type BoardColumnSort,
} from '../postsBoardOrder';
import { useStatusRegistry } from '@/hooks/useStatusRegistry';
import { canonicalOfStatusKey } from '../statusRegistry';
import type { StatusKey, StatusOption, StatusRegistry } from '../statusRegistry';
import {
  COL_PREFIX,
  buildUndoableStatusMove,
  resolvePostsKanbanDrop,
  resolvePostsKanbanHover,
  resolveUndoGuard,
  type PostsKanbanHoverSlot,
} from '../postsKanbanDrop';
import { getCustomStatusIcon } from '../statusIcons';
import { ACTIVE_POSTS_KEY, useUpdatePostStatus } from '../hooks/useUpdatePostStatus';
import { useSuggestionMoveGuard } from '../hooks/useSuggestionMoveGuard';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { PhoneStatusBoard } from '../phone/PhoneStatusBoard';
import { PhoneConfirmSheet } from '../phone/PhoneConfirmSheet';
import { scopeErrorOr } from '@/lib/client-scope-errors';

/* Column-header icon per canonical status; color only where the status carries
 * a semantic outcome (approved/scheduled/published/failed), muted otherwise.
 * Custom statuses keep their user-picked color dot instead. */
const STATUS_HEADER_META: Record<ActivePost['status'], { icon: typeof Image; color?: string }> = {
  rascunho: { icon: PencilLine },
  revisao_interna: { icon: Eye },
  aprovado_interno: { icon: ShieldCheck },
  enviado_cliente: { icon: Send },
  aprovado_cliente: { icon: CircleCheck, color: 'var(--success)' },
  correcao_cliente: { icon: MessageSquareWarning, color: 'var(--warning)' },
  agendado: { icon: CalendarClock, color: 'var(--primary-hover)' },
  postado: { icon: CheckCheck, color: 'var(--success)' },
  falha_publicacao: { icon: AlertTriangle, color: 'var(--danger-text)' },
};

/* Solid hex per canonical status for the pastel column treatment (same recipe
 * as the Fluxos board: header/border at 30 alpha, count pill 3d, body 0a) --
 * CSS vars can't take an alpha suffix, hence concrete deep stops. FIXED by
 * design: statuses are a fixed rail, so each keeps one color for good
 * (semantic greens/orange/gold/red where the status carries an outcome), and
 * the Fluxos etapa palette deliberately avoids all of these hues. */
const STATUS_COLUMN_TINTS: Record<ActivePost['status'], string> = {
  rascunho: '#0284c7',
  revisao_interna: '#4f46e5',
  aprovado_interno: '#7c3aed',
  enviado_cliente: '#db2777',
  aprovado_cliente: '#059669',
  correcao_cliente: '#c2410c',
  agendado: '#ca8a04',
  postado: '#047857',
  falha_publicacao: '#b91c1c',
};

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

/** Custom statuses tint with their user-picked color; anything that is not a
 *  plain 6-digit hex (alpha suffixes need one) falls back to the neutral look. */
function columnTintFor(option: StatusOption): string | null {
  const color = option.kind === 'custom' ? option.color : STATUS_COLUMN_TINTS[option.canonical];
  return color && HEX_COLOR_RE.test(color) ? color : null;
}

interface PostsKanbanViewProps {
  posts: ActivePost[];
  isLoading: boolean;
  openableWorkflowIds: Set<number>;
  onPostClick: (post: ActivePost) => void;
  /** Unfiltered board cards keyed by workflow id — source of the workflow's
   *  cliente (avatar/cor), current etapa, its responsible and its deadline. */
  cardsByWorkflowId: Map<number, BoardCard>;
  /** True while any Publicações filter (busca, cliente, etc.) narrows `posts` --
   *  the empty state only offers "Criar post avulso" once it's genuinely empty. */
  filtersActive: boolean;
  /** Opens NewAvulsoDialog from the unfiltered empty state's CTA. */
  onCreateAvulso: () => void;
  /** Per-column sort mode; a column absent from the map (or the whole prop
   *  omitted) defaults to 'manual'. */
  columnSorts?: Partial<Record<StatusKey, BoardColumnSort>>;
  /** Fires when the user picks a sort mode from a column's header menu.
   *  Stable across renders (owned by the page) so it can be passed straight
   *  into the memoized PostBoardColumn without breaking memo. */
  onColumnSortChange?: (columnKey: string, sort: BoardColumnSort) => void;
  /** post id → etapa ativa do processo individual (spec §4.4). Só posts
   *  avulsos aparecem aqui. */
  processEtapaByPostId?: Map<number, string>;
  /** post id → nome da próxima aprovação do cliente que um avulso aprovado ainda
   *  espera (selo "Aguarda aprovação"). Só entram avulsos de clientes com
   *  agendamento automático. */
  awaitedApprovalByPostId?: Map<number, string>;
  /** features?.feature_post_scheduling === true, vindo da EntregasPage. Gate do
   *  aviso de agendamento automático: instagram-publish devolve 403
   *  feature_disabled para action "schedule" sem esse flag no plano
   *  (supabase/functions/instagram-publish/handler.ts:70-77), então um aviso que
   *  termina em erro é pior do que nenhum aviso. Ausente = desligado. */
  schedulingEnabled?: boolean;
  /** features?.feature_tiktok === true, vindo da EntregasPage. Gate ADICIONAL só
   *  para post `tiktok`/`both`: tiktok-publish/handler.ts:85-89 exige
   *  feature_post_scheduling E feature_tiktok para a action "schedule", então um
   *  workspace com agendamento e sem o add-on de TikTok tomaria 403
   *  feature_disabled (feature: "feature_tiktok") ao confirmar. Ausente =
   *  desligado. */
  tiktokEnabled?: boolean;
  /** feature_multiplatform: um chip por destino no card (P2). */
  multiplatformEnabled?: boolean;
}

/** A post avulso (no workflow) is always openable -- only a wired post depends
 *  on its workflow still being an active, loaded card. */
function isPostOpenable(post: ActivePost, openableWorkflowIds: Set<number>): boolean {
  return post.workflow_id == null || openableWorkflowIds.has(post.workflow_id);
}

/** Card guts shared by the real card and its DragOverlay clone. */
function PostBoardCardContent({
  post,
  registry,
  card,
  processEtapa,
  awaitedApproval,
  onAutoScheduleClick,
  schedulingEnabled,
  tiktokEnabled,
  multiplatformEnabled,
  discussaoNaoLidas,
}: {
  post: ActivePost;
  registry: StatusRegistry;
  card: BoardCard | undefined;
  processEtapa?: string;
  /** Mensagens não lidas na discussão do post (só aparece quando > 0). */
  discussaoNaoLidas?: number;
  /** Próxima aprovação esperada por um avulso (já filtrada por cliente com
   *  agendamento automático). Posts de fluxo derivam isso de `card`. */
  awaitedApproval?: string;
  /** Abre o aviso de agendamento automático para este post. Ausente no clone do
   *  DragOverlay, que renderiza o badge estático. */
  onAutoScheduleClick?: () => void;
  schedulingEnabled?: boolean;
  tiktokEnabled?: boolean;
  multiplatformEnabled?: boolean;
}) {
  const { t } = useTranslation('entregasViews');
  const opt = registry.resolve(post);
  const locked = LOCKED_STATUSES.has(opt.canonical);
  const membro = card?.membro;
  const prazo = card ? formatEtapaPrazo(card.deadline) : null;
  const TipoIcon = TIPO_ICONS[postFormat(post)];
  // Quinto e último ponto de chamada de shouldOfferAutoSchedule (spec peça 3):
  // sem platform/tiktokEnabled aqui, um post tiktok num workspace sem o add-on
  // carregaria um badge permanente que toma 403 a cada clique.
  const offerAutoSchedule = shouldOfferAutoSchedule({
    status: post.status,
    platform: post.platform,
    schedulingFeatureEnabled: schedulingEnabled === true,
    tiktokFeatureEnabled: tiktokEnabled === true,
    ...cardAutoScheduleGates(card),
  });

  const awaitedApprovalName =
    post.workflow_id != null
      ? card
        ? nextApprovalAwaited(
            card.allEtapas.map((e) => ({
              ordem: e.ordem,
              nome: e.nome,
              tipo: e.tipo ?? 'padrao',
              open: e.status !== 'concluido',
            })),
          )
        : null
      : (awaitedApproval ?? null);
  const showAwaitingApproval = shouldShowAwaitingApproval({
    status: post.status,
    autoPublishOnApproval:
      post.workflow_id != null ? cardAutoScheduleGates(card).autoPublishOnApproval : true,
    awaitedApproval: awaitedApprovalName,
  });

  return (
    <>
      <div className="item-top">
        <span className="board-post-tipo">
          <TipoIcon size={13} aria-hidden="true" style={{ flexShrink: 0 }} />
          {TIPO_LABELS[postFormat(post)]}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
          {discussaoNaoLidas != null && discussaoNaoLidas > 0 && (
            <span
              className="board-card-discussao-badge"
              role="img"
              aria-label={t('postsKanbanView.discussaoNaoLidas', { count: discussaoNaoLidas })}
              title={t('postsKanbanView.discussaoNaoLidas', { count: discussaoNaoLidas })}
            >
              <MessageSquare className="h-3 w-3" aria-hidden="true" />
              {discussaoNaoLidas}
            </span>
          )}
          {getPostPublishState(post) === 'publicando' && (
            <span className="board-post-prazo-pill board-post-publicando">
              {t('postsKanbanView.publicando')}
            </span>
          )}
          {prazo && (
            <span
              className="board-post-prazo-pill"
              style={
                prazo.color.startsWith('#')
                  ? { color: prazo.color, background: `${prazo.color}1f` }
                  : { color: prazo.color }
              }
            >
              {prazo.shortLabel}
            </span>
          )}
          <PostMaterialBadge postId={post.id} status={post.status} />
          {showAwaitingApproval && awaitedApprovalName && (
            <AwaitingApprovalBadge approvalName={awaitedApprovalName} />
          )}
          {offerAutoSchedule && (
            <AutoScheduleBadge
              onClick={onAutoScheduleClick}
              needsDate={!isEligibleToScheduleNow(post.scheduled_at)}
            />
          )}
          {locked && (
            <TooltipProvider delayDuration={200}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Lock
                    className="h-3 w-3"
                    style={{ color: 'var(--text-light)' }}
                    aria-hidden="true"
                  />
                </TooltipTrigger>
                <TooltipContent>{LOCKED_TOOLTIPS[opt.canonical]}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}
        </span>
      </div>
      <div className="item-title">{post.titulo || t('shared.untitledPost')}</div>
      {multiplatformEnabled && <DestinationChips post={post} />}
      {card ? (
        <span className="post-fluxo-tag post-fluxo-tag--static">
          <Route size={11} aria-hidden="true" style={{ flexShrink: 0 }} />
          {card.etapa.nome}
        </span>
      ) : post.workflow_id === null && processEtapa ? (
        <span className="post-fluxo-tag post-fluxo-tag--avulso post-fluxo-tag--individual">
          <Route size={11} aria-hidden="true" style={{ flexShrink: 0 }} />
          {t('shared.individual')} · {processEtapa}
        </span>
      ) : post.workflow_id === null ? (
        <span className="post-fluxo-tag post-fluxo-tag--avulso">
          <CircleDashed size={11} aria-hidden="true" style={{ flexShrink: 0 }} />
          {t('shared.avulso')}
        </span>
      ) : null}
      <div className="item-meta board-post-footer">
        <span className="board-post-footer-left">
          <span className="board-post-avatar-pair">
            {post.cliente_id != null && (
              <TooltipProvider delayDuration={200}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <BoardClienteAvatar
                      srcs={[card?.clienteAvatarUrl, card?.cliente?.foto_url]}
                      nome={post.cliente_nome || '?'}
                      cor={card?.cliente?.cor}
                    />
                  </TooltipTrigger>
                  <TooltipContent>{post.cliente_nome || '—'}</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
            {membro && (
              <PessoaAvatar
                nome={membro.nome}
                fotoUrl={membro.avatar_url}
                seed={membro.id}
                className="board-post-assignee-avatar"
              />
            )}
          </span>
          {card && membro && (
            <TooltipProvider delayDuration={200}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="board-post-assignee">{membro.nome.split(' ')[0]}</span>
                </TooltipTrigger>
                <TooltipContent>
                  {`${card.etapa.nome}: ${membro.nome}${prazo ? ` · ${prazo.label}` : ''}`}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}
        </span>
        <span className="board-post-date">
          {post.scheduled_at ? formatPostDate(post.scheduled_at) : t('postsKanbanView.semData')}
        </span>
      </div>
    </>
  );
}

/** Draggable card wrapper: click still opens the drawer (openable posts only,
 *  regardless of drag lock); dragging is disabled only for a locked source. */
/* memo: when the slot column re-renders on every slot move, its cards (74+ in
 * Rascunho) bail out here instead of re-rendering tooltips and avatars. */
const PostBoardCard = memo(function PostBoardCard({
  post,
  registry,
  card,
  openable,
  onPostClick,
  processEtapa,
  awaitedApproval,
  onAutoScheduleClick,
  schedulingEnabled,
  tiktokEnabled,
  multiplatformEnabled,
  discussaoNaoLidas,
}: {
  post: ActivePost;
  registry: StatusRegistry;
  card: BoardCard | undefined;
  openable: boolean;
  discussaoNaoLidas?: number;
  onPostClick: (post: ActivePost) => void;
  processEtapa?: string;
  awaitedApproval?: string;
  onAutoScheduleClick?: (post: ActivePost) => void;
  schedulingEnabled?: boolean;
  tiktokEnabled?: boolean;
  multiplatformEnabled?: boolean;
}) {
  const opt = registry.resolve(post);
  const locked = LOCKED_STATUSES.has(opt.canonical);
  // Attributes (role/aria/tabIndex) are deliberately omitted, same call as
  // CalendarGrid's PostPill: this card owns its own click semantics, and
  // dnd-kit's activation-constraint click-swallow only engages once an actual
  // drag crosses the distance/delay threshold, so a plain click still reaches
  // onClick untouched.
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: String(post.id),
    disabled: locked,
  });

  return (
    <div
      ref={setNodeRef}
      className="scheduled-item board-post-card"
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        cursor: locked ? (openable ? 'pointer' : 'default') : 'grab',
        opacity: isDragging ? 0.4 : 1,
      }}
      onClick={openable ? () => onPostClick(post) : undefined}
      {...listeners}
    >
      <PostBoardCardContent
        post={post}
        registry={registry}
        card={card}
        processEtapa={processEtapa}
        awaitedApproval={awaitedApproval}
        onAutoScheduleClick={onAutoScheduleClick ? () => onAutoScheduleClick(post) : undefined}
        schedulingEnabled={schedulingEnabled}
        tiktokEnabled={tiktokEnabled}
        multiplatformEnabled={multiplatformEnabled}
        discussaoNaoLidas={discussaoNaoLidas}
      />
    </div>
  );
});

/** Column: droppable body, dimmed while a drag is active if its canonical
 *  status is system-driven (an invalid drop target — the drop still fires, so
 *  the drag-end handler can toast the reason, but never writes). */
/* memo: a drag start/slot move re-renders the parent on every state change;
 * without memo all nine columns (hundreds of cards) re-render, which is the
 * click-to-move delay and mid-drag jank the board used to have. Only the
 * column whose props actually changed (dragInvalid flip, slot enter/leave)
 * re-renders now. */
const PostBoardColumn = memo(function PostBoardColumn({
  option,
  posts,
  registry,
  openableWorkflowIds,
  onPostClick,
  cardsByWorkflowId,
  dragInvalid,
  dropSlot,
  dragHeight,
  sort,
  onColumnSortChange,
  processEtapaByPostId,
  awaitedApprovalByPostId,
  onAutoScheduleClick,
  schedulingEnabled,
  tiktokEnabled,
  multiplatformEnabled,
  discussaoNaoLidasByPostId,
}: {
  option: StatusOption;
  posts: ActivePost[];
  registry: StatusRegistry;
  openableWorkflowIds: Set<number>;
  onPostClick: (post: ActivePost) => void;
  cardsByWorkflowId: Map<number, BoardCard>;
  /** True only while a drag is active AND this column is a locked target --
   *  computed by the parent so unlocked columns keep a stable prop across a
   *  drag start and skip re-rendering entirely. */
  dragInvalid: boolean;
  /** Slot for THIS column only; null when the drag hovers elsewhere. */
  dropSlot: PostsKanbanHoverSlot | null;
  dragHeight: number;
  /** This column's current sort mode, resolved by the parent. */
  sort: BoardColumnSort;
  /** Stable callback from the page -- passed straight through (never wrapped
   *  in an inline arrow here) so this memoized column doesn't re-render on
   *  every parent render. */
  onColumnSortChange?: (columnKey: string, sort: BoardColumnSort) => void;
  /** post id → etapa ativa do processo individual (spec §4.4). */
  processEtapaByPostId?: Map<number, string>;
  /** post id → nome da próxima aprovação do cliente que um avulso aprovado ainda
   *  espera (selo "Aguarda aprovação"). Só entram avulsos de clientes com
   *  agendamento automático. */
  awaitedApprovalByPostId?: Map<number, string>;
  /** post id → mensagens não lidas na discussão (selo do card, só quando > 0). */
  discussaoNaoLidasByPostId?: Map<number, number>;
  /** Stable callback (spec peça 3) -- same identity guarantee as
   *  onColumnSortChange above. */
  onAutoScheduleClick?: (post: ActivePost) => void;
  schedulingEnabled?: boolean;
  tiktokEnabled?: boolean;
  multiplatformEnabled?: boolean;
}) {
  const { t } = useTranslation('entregasViews');
  const { setNodeRef } = useDroppable({ id: `${COL_PREFIX}${option.key}` });
  const tint = columnTintFor(option);
  // Vidro: neutral header and count; the status icon keeps the colour cue.
  const vidroShell = useVidroShell();
  const tinted = vidroShell ? null : tint;

  return (
    <div
      className={`board-column${dragInvalid ? ' board-column--drag-invalid' : ''}`}
      style={
        tint
          ? vidroShell
            ? ({ '--col-tint': tint } as CSSProperties)
            : { borderColor: `${tint}30` }
          : undefined
      }
    >
      <div
        className="board-column-header"
        style={tinted ? { background: `${tinted}30`, borderBottomColor: `${tinted}30` } : undefined}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.15rem', minWidth: 0 }}>
          <span className="board-column-title" style={tinted ? { color: tinted } : undefined}>
            {option.kind === 'custom'
              ? (() => {
                  const CustomIcon = getCustomStatusIcon(option.icone);
                  return CustomIcon ? (
                    <CustomIcon
                      size={13}
                      aria-hidden="true"
                      style={{ color: option.color, flexShrink: 0 }}
                    />
                  ) : (
                    <span
                      aria-hidden
                      style={{
                        display: 'inline-block',
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                        background: option.color,
                        flexShrink: 0,
                      }}
                    />
                  );
                })()
              : (() => {
                  const meta = STATUS_HEADER_META[option.canonical];
                  const HeaderIcon = meta.icon;
                  return (
                    <HeaderIcon
                      size={13}
                      aria-hidden="true"
                      style={{ color: tint ?? meta.color ?? 'var(--text-light)', flexShrink: 0 }}
                    />
                  );
                })()}
            {option.label}
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={t('kanbanView.sortColumn', { name: option.label })}
                className="board-column-sort"
                style={tinted ? { color: tinted } : undefined}
              >
                <ArrowUpDown size={12} aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-[170px]">
              {BOARD_COLUMN_SORTS.map((mode) => (
                <DropdownMenuItem
                  key={mode}
                  className="gap-2 text-xs"
                  onSelect={() => onColumnSortChange?.(option.key, mode)}
                >
                  <Check
                    className="h-3.5 w-3.5"
                    style={{ visibility: sort === mode ? 'visible' : 'hidden' }}
                  />
                  {BOARD_COLUMN_SORT_LABELS[mode]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
        <span
          className="board-column-count"
          style={
            tinted
              ? { background: `${tinted}3d`, color: tinted, borderColor: 'transparent' }
              : undefined
          }
        >
          {posts.length}
        </span>
      </div>
      <div
        ref={setNodeRef}
        className="board-column-body"
        style={tinted ? { background: `${tinted}0a` } : undefined}
      >
        <SortableContext
          items={posts.map((p) => String(p.id))}
          strategy={verticalListSortingStrategy}
        >
          {posts.length === 0 && dropSlot == null ? (
            <div className="board-empty">{t('postsKanbanView.columnEmpty')}</div>
          ) : (
            <>
              {posts.map((p, idx) => (
                <Fragment key={p.id}>
                  {dropSlot != null && dropSlot.index === idx && (
                    <div
                      className="board-drop-slot"
                      style={{ height: dragHeight }}
                      aria-hidden="true"
                    />
                  )}
                  <PostBoardCard
                    post={p}
                    registry={registry}
                    card={p.workflow_id != null ? cardsByWorkflowId.get(p.workflow_id) : undefined}
                    openable={isPostOpenable(p, openableWorkflowIds)}
                    onPostClick={onPostClick}
                    processEtapa={processEtapaByPostId?.get(p.id)}
                    awaitedApproval={awaitedApprovalByPostId?.get(p.id)}
                    onAutoScheduleClick={onAutoScheduleClick}
                    schedulingEnabled={schedulingEnabled}
                    tiktokEnabled={tiktokEnabled}
                    multiplatformEnabled={multiplatformEnabled}
                    discussaoNaoLidas={discussaoNaoLidasByPostId?.get(p.id)}
                  />
                </Fragment>
              ))}
              {dropSlot != null && dropSlot.index >= posts.length && (
                <div
                  className="board-drop-slot"
                  style={{ height: dragHeight }}
                  aria-hidden="true"
                />
              )}
            </>
          )}
        </SortableContext>
      </div>
    </div>
  );
});

/**
 * Draggable kanban of every post across active workflows, one column per post
 * status in pipeline order. Dragging a card writes its status (system-driven
 * columns and cards are locked); clicking a post still opens its workflow
 * drawer focused on it.
 */
export function PostsKanbanView({
  posts,
  isLoading,
  openableWorkflowIds,
  onPostClick,
  cardsByWorkflowId,
  filtersActive,
  onCreateAvulso,
  columnSorts,
  onColumnSortChange,
  processEtapaByPostId,
  awaitedApprovalByPostId,
  schedulingEnabled,
  tiktokEnabled,
  multiplatformEnabled,
}: PostsKanbanViewProps) {
  const { t } = useTranslation('entregasViews');
  const registry = useStatusRegistry();
  const updateStatus = useUpdatePostStatus();
  const { confirmMove, dialog: moveGuardDialog } = useSuggestionMoveGuard();
  const qc = useQueryClient();
  // Discussion badges: ONE batched RPC for every card on the board. The map handed to the
  // memoized columns only changes identity when the unread data does.
  const discussaoPostIds = useMemo(() => posts.map((p) => p.id), [posts]);
  const { byPost: discussaoByPost } = usePostDiscussaoNaoLidas({ postIds: discussaoPostIds });
  const discussaoNaoLidasByPostId = useMemo(() => {
    const m = new Map<number, number>();
    for (const [postId, row] of discussaoByPost) if (row.naoLidas > 0) m.set(postId, row.naoLidas);
    return m;
  }, [discussaoByPost]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [dropSlot, setDropSlot] = useState<PostsKanbanHoverSlot | null>(null);
  const [dragHeight, setDragHeight] = useState(120);
  const [pendingConfirm, setPendingConfirm] = useState<{
    post: ActivePost;
    key: StatusKey;
    /** Cross-column placement to persist once the (possibly dialog-gated)
     *  status write is confirmed -- undefined for a plain confirm with no
     *  captured drop slot. */
    place?: () => void;
  } | null>(null);

  /** Post cujo aviso de agendamento automático está aberto (peça 1 da spec). */
  const [nudgePost, setNudgePost] = useState<AutoSchedulePromptPost | null>(null);

  /** Abre o aviso para o post do indicador persistente (spec peça 3). Identidade
   *  estável (deps vazias, setNudgePost já é estável) para não quebrar o memo de
   *  PostBoardColumn/PostBoardCard a cada render desta página. */
  const handleAutoScheduleClick = useCallback((post: ActivePost) => {
    setNudgePost({
      id: post.id,
      titulo: post.titulo,
      platform: post.platform,
      scheduled_at: post.scheduled_at,
    });
  }, []);

  /** Driven by the column header menu; a column absent from `columnSorts`
   *  defaults to 'manual'. */
  const columnSortFor = (key: StatusKey): BoardColumnSort => columnSorts?.[key] ?? 'manual';

  const byStatus = useMemo(() => {
    const map = new Map<StatusKey, ActivePost[]>(registry.options.map((o) => [o.key, []]));
    // Input arrives ordered scheduled_at asc nulls-last from the query.
    // resolve() falls back to the canonical column while defs load, so posts
    // never vanish from the board.
    for (const p of posts) map.get(registry.resolve(p).key)?.push(p);
    return map;
  }, [posts, registry]);

  /** Each column's rendered order, per its own sort mode -- what the
   *  SortableContexts above and the drag handlers below both treat as ground
   *  truth for "where is this post right now". */
  const sortedByStatus = useMemo(() => {
    const map = new Map<StatusKey, ActivePost[]>();
    for (const [key, list] of byStatus) map.set(key, sortColumnPosts(list, columnSortFor(key)));
    return map;
    // columnSortFor only reads columnSorts (a plain prop), so it's covered by
    // the columnSorts dependency without needing to be listed itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [byStatus, columnSorts]);

  /** Reverse index for the drag handlers: which column (in the SORTED view)
   *  a given post id currently renders in. */
  const columnKeyByPostId = useMemo(() => {
    const map = new Map<number, StatusKey>();
    for (const [key, list] of sortedByStatus) for (const p of list) map.set(p.id, key);
    return map;
  }, [sortedByStatus]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  // Celular: segurar abre o menu do card; arrastar só pela alça, no modo
  // Reordenar (a PointerSensor acima disputaria o toque com a rolagem).
  const isPhone = !useIsDesktop(768);
  const phoneSensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  const activePost = activeId != null ? posts.find((p) => p.id === activeId) : undefined;

  /** Persists a manual-column placement: applies it to the cache the board
   *  reads from immediately (otimista), then fires the RPC in the background.
   *  A failure toasts and re-syncs from the server rather than rolling back
   *  in place -- the batch RPC is all-or-nothing, so there is nothing partial
   *  to unwind. `board_ordem: null` clears a post's rank (the undo restore
   *  path below uses that to put an unranked post back to unranked). */
  const persistPlacement = (updates: { id: number; board_ordem: number | null }[]) => {
    if (updates.length === 0) return;
    qc.setQueryData<ActivePost[]>(ACTIVE_POSTS_KEY, (old) => {
      if (!old) return old;
      const byId = new Map(updates.map((u) => [u.id, u.board_ordem]));
      return old.map((p) => (byId.has(p.id) ? { ...p, board_ordem: byId.get(p.id)! } : p));
    });
    reorderBoardPosts(updates).catch((err: unknown) => {
      toast.error(scopeErrorOr(err, t('postsKanbanView.saveOrderError')));
      qc.invalidateQueries({ queryKey: ACTIVE_POSTS_KEY });
    });
  };

  /** Drag-initiated status change with a temporary undo. The backward mutate
   *  deliberately skips the drop resolver: restoring an approved status must
   *  not re-open the confirm dialog. Before writing it, resolveUndoGuard checks
   *  the LIVE cache: if the post moved again after the drag (another agent,
   *  the client Hub, auto-scheduling) between the drag and the Desfazer click,
   *  the backward write would clobber that newer change, so it no-ops instead.
   *  `place`, when given, persists the cross-column manual placement captured
   *  at drop time -- run after the forward write so both land together.
   *
   *  Known race, worked around rather than eliminated: `place`/persistPlacement
   *  below patches `board_ordem` in the ['active-posts'] cache synchronously,
   *  but useUpdatePostStatus's onMutate starts with `await cancelQueries(...)`,
   *  so its rollback snapshot is only taken once that resolves -- AFTER the
   *  placement patch already landed. If the status write then fails, the
   *  hook-level onError restores a snapshot that already carries the new
   *  rank, even though the reorder RPC fired independently and the post never
   *  actually moved server-side. TanStack Query v5 runs per-mutate callbacks
   *  after the hook's own, so the `onError` below fires right after that
   *  corrupted restore and re-applies the correct rank to both cache and
   *  server through persistPlacement (which re-issues the RPC too). Same
   *  shape on the Desfazer path below. */
  const applyStatusChange = (post: ActivePost, key: StatusKey, place?: () => void) => {
    const move = buildUndoableStatusMove({ post, key, registry });
    if (!move) return;
    updateStatus.mutate(move.forward, {
      onError: () =>
        persistPlacement([{ id: move.forward.id, board_ordem: move.previousBoardOrdem }]),
      // Aviso de agendamento automático (spec peça 1). A linha devolvida pela
      // escrita é a fonte do status: o trigger do banco força `status` a partir
      // de um custom_status_id, então um status custom que se comporta como
      // aprovado_cliente também cai aqui, sem consultar o registry.
      onSuccess: (updated) => {
        const card = post.workflow_id != null ? cardsByWorkflowId.get(post.workflow_id) : undefined;
        const offer = shouldOfferAutoSchedule({
          status: updated?.status ?? move.forward.canonical,
          platform: updated?.platform ?? post.platform,
          schedulingFeatureEnabled: schedulingEnabled === true,
          tiktokFeatureEnabled: tiktokEnabled === true,
          ...cardAutoScheduleGates(card),
        });
        if (!offer) return;
        // The forward write is a network round trip; if the user clicks
        // Desfazer before it resolves, the backward mutate can revert the
        // post BEFORE this callback runs. Re-check the LIVE cache (same
        // resolveUndoGuard the Desfazer handler below uses to protect ITS
        // write) so a since-reverted post doesn't get offered a nudge for a
        // status it no longer has. Checked AFTER the gate above so tests
        // exercising the gate don't also need to seed this cache.
        const cachedPosts = qc.getQueryData<ActivePost[]>(ACTIVE_POSTS_KEY);
        if (resolveUndoGuard(cachedPosts, move, registry) === 'stale') return;
        setNudgePost({
          id: post.id,
          titulo: post.titulo,
          platform: post.platform,
          scheduled_at: updated?.scheduled_at ?? post.scheduled_at,
        });
      },
    });
    toast(t('postsKanbanView.movedTo', { label: move.targetLabel }), {
      duration: 6000,
      action: {
        label: t('postsKanbanView.undo'),
        onClick: () => {
          const cachedPosts = qc.getQueryData<ActivePost[]>(ACTIVE_POSTS_KEY);
          const guard = resolveUndoGuard(cachedPosts, move, registry);
          if (guard === 'stale') {
            toast.info(t('postsKanbanView.undoStale'));
            return;
          }
          // Same cached post the guard above just checked: its board_ordem
          // right now is whatever the forward drop placed it at (or
          // unchanged, when the target column wasn't manually sorted).
          const current = (cachedPosts ?? []).find((p) => p.id === move.forward.id);
          const rankBeforeUndo = current?.board_ordem ?? null;
          updateStatus.mutate(move.backward, {
            onError: () => persistPlacement([{ id: move.forward.id, board_ordem: rankBeforeUndo }]),
          });
          // O post está voltando para fora de aprovado_cliente; um aviso aberto
          // para ele ficaria oferecendo agendar um post que já não está aprovado.
          setNudgePost((current) => (current?.id === move.forward.id ? null : current));
          // The forward move may also have placed the post in the target
          // column's manual order -- Desfazer restores the rank it had
          // before the drag, not just the status. Skipped when the forward
          // drop never actually placed anything (non-manual target), so a
          // no-op restore doesn't fire an RPC for nothing.
          if (rankBeforeUndo !== move.previousBoardOrdem) {
            persistPlacement([{ id: move.forward.id, board_ordem: move.previousBoardOrdem }]);
          }
        },
      },
    });
    place?.();
  };

  /** `applyStatusChange` behind the suggestion guard: a move into `aprovado_cliente` with an
   *  unreviewed client suggestion asks first. Runs after the "post aprovado" confirm. The
   *  Desfazer write skips it on purpose (it restores where the post already was). */
  const guardedApplyStatusChange = async (post: ActivePost, key: StatusKey, place?: () => void) => {
    const canonical = canonicalOfStatusKey(key, registry);
    if (canonical && !(await confirmMove(post.id, canonical, post.status))) return;
    applyStatusChange(post, key, place);
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(Number(event.active.id));
    setDragHeight(event.active.rect.current?.initial?.height ?? 120);
  };

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event;
    const draggedId = Number(active.id);
    const dragged = posts.find((p) => p.id === draggedId);
    const overId = over ? String(over.id) : undefined;
    if (!dragged || !overId) {
      setDropSlot(null);
      return;
    }
    const sourceKey = columnKeyByPostId.get(draggedId);
    const targetKey = overId.startsWith(COL_PREFIX)
      ? (overId.slice(COL_PREFIX.length) as StatusKey)
      : columnKeyByPostId.get(Number(overId));
    if (!targetKey || targetKey === sourceKey) {
      setDropSlot(null);
      return;
    }

    // Same-column preview is dnd-kit's own sortable transform; a live slot is
    // only meaningful for a cross-column hover.
    let pointer: { index: number } | undefined;
    if (columnSortFor(targetKey) === 'manual') {
      // The dragged post never actually renders in the target column, so it
      // must be excluded before computing an over-card's index there.
      const targetList = (sortedByStatus.get(targetKey) ?? []).filter((p) => p.id !== draggedId);
      let index = targetList.length;
      if (!overId.startsWith(COL_PREFIX)) {
        const overIdx = targetList.findIndex((p) => String(p.id) === overId);
        if (overIdx !== -1) {
          const activeRect = active.rect.current?.translated;
          const overRect = over?.rect;
          const after =
            activeRect != null &&
            overRect != null &&
            activeRect.top > overRect.top + overRect.height / 2;
          index = after ? overIdx + 1 : overIdx;
        }
      }
      pointer = { index };
    }
    // Auto-sorted targets omit `pointer`: the slot opens at the true landing
    // index instead, so it never jumps once the optimistic move settles.

    const slot = resolvePostsKanbanHover({
      post: dragged,
      posts,
      overId,
      registry,
      columnOf: (id) => columnKeyByPostId.get(id),
      pointer,
    });
    // Identity-stable update so hovering in place never re-renders the board.
    setDropSlot((prev) =>
      prev && slot && prev.key === slot.key && prev.index === slot.index ? prev : slot,
    );
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const slotAtDrop = dropSlot;
    setActiveId(null);
    setDropSlot(null);
    const { active, over } = event;
    const draggedId = Number(active.id);
    const dragged = posts.find((p) => p.id === draggedId);
    if (!dragged || !over) return;
    const overId = String(over.id);
    const sourceKey = columnKeyByPostId.get(draggedId);
    const targetKey = overId.startsWith(COL_PREFIX)
      ? (overId.slice(COL_PREFIX.length) as StatusKey)
      : columnKeyByPostId.get(Number(overId));
    if (!targetKey || !sourceKey) return;

    // Same-column drop: pure manual reorder, no status change, no undo toast.
    if (targetKey === sourceKey) {
      if (columnSortFor(sourceKey) !== 'manual') return;
      const list = sortedByStatus.get(sourceKey) ?? [];
      const from = list.findIndex((p) => p.id === draggedId);
      const to = overId.startsWith(COL_PREFIX)
        ? list.length - 1
        : list.findIndex((p) => String(p.id) === overId);
      if (from === -1 || to === -1 || from === to) return;
      // `to` is the drop target's index in the FULL list (dragged post
      // included); inserting at that same index into the list WITHOUT the
      // dragged post reproduces dnd-kit's arrayMove landing spot regardless
      // of drag direction.
      const without = list.filter((p) => p.id !== draggedId);
      persistPlacement(planBoardPlacement(without, to, draggedId));
      return;
    }

    // Cross-column: existing status-change flow, then placement if the
    // target column is manually sorted.
    moveToStatus(dragged, targetKey, slotAtDrop?.key === targetKey ? slotAtDrop.index : undefined);
  };

  /** Status change of one post to `targetKey` (drag drop, or the phone card
   *  menu's "Mover para"): the drop resolver decides locked / confirm / write,
   *  and a manually sorted target gets the post at `slotIndex` (end when
   *  absent). */
  const moveToStatus = (dragged: ActivePost, targetKey: StatusKey, slotIndex?: number) => {
    const draggedId = dragged.id;
    const result = resolvePostsKanbanDrop({
      post: dragged,
      overId: `${COL_PREFIX}${targetKey}`,
      registry,
    });
    const placeAfter = () => {
      if (columnSortFor(targetKey) !== 'manual') return;
      const targetList = (sortedByStatus.get(targetKey) ?? []).filter((p) => p.id !== draggedId);
      const index = slotIndex ?? targetList.length;
      persistPlacement(planBoardPlacement(targetList, index, draggedId));
    };

    switch (result.kind) {
      case 'noop':
      case 'invalid':
        return;
      case 'locked-column':
        toast.error(result.message);
        return;
      case 'confirm':
        setPendingConfirm({ post: dragged, key: result.key, place: placeAfter });
        return;
      case 'write':
        void guardedApplyStatusChange(dragged, result.key, placeAfter);
        return;
    }
  };

  const handleConfirmStatusChange = () => {
    if (!pendingConfirm) return;
    const { post, key, place } = pendingConfirm;
    setPendingConfirm(null);
    void guardedApplyStatusChange(post, key, place);
  };

  if (isLoading) {
    return <BoardSkeleton columns={registry.options.length || 4} />;
  }

  if (posts.length === 0) {
    return (
      <div
        className="card animate-up"
        style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}
      >
        {filtersActive ? (
          <p>{t('shared.noPostsFiltered')}</p>
        ) : (
          <>
            <p>{t('shared.noPostsYet')}</p>
            <Button type="button" onClick={onCreateAvulso} style={{ marginTop: '1rem' }}>
              <Plus className="h-4 w-4" />
              {t('shared.createAvulso')}
            </Button>
          </>
        )}
      </div>
    );
  }

  const confirmTitle = t('postsKanbanView.confirmTitle');
  const confirmMessage = t('postsKanbanView.confirmMessage');
  const nudgeDialog = (
    <AutoSchedulePromptDialog
      post={nudgePost}
      onClose={() => setNudgePost(null)}
      onScheduled={() => {
        setNudgePost(null);
        qc.invalidateQueries({ queryKey: ACTIVE_POSTS_KEY });
        // Prefixo sem o workflowId de propósito: TanStack Query casa chaves por
        // prefixo, então isto invalida ['workflow-posts-with-props', <qualquer
        // id>]. O diálogo não carrega o workflow_id do post, e invalidar a lista
        // de outro fluxo é inofensivo (são listas refetch-on-demand).
        qc.invalidateQueries({ queryKey: ['workflow-posts-with-props'] });
        qc.invalidateQueries({ queryKey: ['workflow-posts-counts'] });
      }}
    />
  );

  const renderCardContent = (post: ActivePost) => (
    <PostBoardCardContent
      post={post}
      registry={registry}
      card={post.workflow_id != null ? cardsByWorkflowId.get(post.workflow_id) : undefined}
      processEtapa={processEtapaByPostId?.get(post.id)}
      awaitedApproval={awaitedApprovalByPostId?.get(post.id)}
      discussaoNaoLidas={discussaoNaoLidasByPostId.get(post.id)}
      onAutoScheduleClick={activeId == null ? () => handleAutoScheduleClick(post) : undefined}
      schedulingEnabled={schedulingEnabled}
      tiktokEnabled={tiktokEnabled}
      multiplatformEnabled={multiplatformEnabled}
    />
  );

  if (isPhone) {
    return (
      <>
        <PhoneStatusBoard
          options={registry.options}
          postsFor={(key) => sortedByStatus.get(key) ?? []}
          sortFor={columnSortFor}
          onSortChange={onColumnSortChange}
          renderContent={renderCardContent}
          isOpenable={(post) => isPostOpenable(post, openableWorkflowIds)}
          onOpen={onPostClick}
          isLockedOption={(o) => LOCKED_STATUSES.has(o.canonical)}
          lockedReason={(o) => LOCKED_TOOLTIPS[o.canonical] ?? t('postsKanbanView.lockedFallback')}
          optionOf={(post) => registry.resolve(post)}
          onMoveTo={(post, key) => moveToStatus(post, key)}
          sensors={phoneSensors}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={() => {
            setActiveId(null);
            setDropSlot(null);
          }}
          activePost={activePost}
        />
        <PhoneConfirmSheet
          open={!!pendingConfirm}
          title={confirmTitle}
          message={confirmMessage}
          actions={[{ label: t('actions.confirm'), onSelect: handleConfirmStatusChange }]}
          onCancel={() => setPendingConfirm(null)}
        />
        {moveGuardDialog}
        {nudgeDialog}
      </>
    );
  }

  return (
    <>
      <DndContext
        sensors={sensors}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={() => {
          setActiveId(null);
          setDropSlot(null);
        }}
      >
        <div className="board-rows-wrapper animate-up">
          <BoardScroller>
            {registry.options.map((option) => (
              <PostBoardColumn
                key={option.key}
                option={option}
                posts={sortedByStatus.get(option.key) ?? []}
                registry={registry}
                openableWorkflowIds={openableWorkflowIds}
                onPostClick={onPostClick}
                cardsByWorkflowId={cardsByWorkflowId}
                dragInvalid={activeId != null && LOCKED_STATUSES.has(option.canonical)}
                dropSlot={dropSlot?.key === option.key ? dropSlot : null}
                dragHeight={dragHeight}
                sort={columnSortFor(option.key)}
                onColumnSortChange={onColumnSortChange}
                processEtapaByPostId={processEtapaByPostId}
                awaitedApprovalByPostId={awaitedApprovalByPostId}
                discussaoNaoLidasByPostId={discussaoNaoLidasByPostId}
                onAutoScheduleClick={handleAutoScheduleClick}
                schedulingEnabled={schedulingEnabled}
                tiktokEnabled={tiktokEnabled}
                multiplatformEnabled={multiplatformEnabled}
              />
            ))}
          </BoardScroller>
        </div>
        <DragOverlay>
          {activePost && (
            <div className="scheduled-item board-post-card board-post-card--overlay">
              <PostBoardCardContent
                post={activePost}
                registry={registry}
                card={
                  activePost.workflow_id != null
                    ? cardsByWorkflowId.get(activePost.workflow_id)
                    : undefined
                }
                processEtapa={processEtapaByPostId?.get(activePost.id)}
                awaitedApproval={awaitedApprovalByPostId?.get(activePost.id)}
                discussaoNaoLidas={discussaoNaoLidasByPostId.get(activePost.id)}
                schedulingEnabled={schedulingEnabled}
                tiktokEnabled={tiktokEnabled}
                multiplatformEnabled={multiplatformEnabled}
              />
            </div>
          )}
        </DragOverlay>
      </DndContext>
      <AlertDialog
        open={!!pendingConfirm}
        onOpenChange={(open) => {
          if (!open) setPendingConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>{confirmMessage}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPendingConfirm(null)}>
              {t('actions.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmStatusChange}>
              {t('actions.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {moveGuardDialog}
      {nudgeDialog}
    </>
  );
}
