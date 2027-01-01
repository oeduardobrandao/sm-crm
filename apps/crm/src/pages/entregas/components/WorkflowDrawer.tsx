import { useState, useRef, useCallback, useEffect, useId } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import {
  X,
  Plus,
  Trash2,
  Send,
  ChevronDown,
  ChevronRight,
  MessageSquare,
  GripVertical,
  ImageIcon,
  Eye,
  EyeOff,
  Calendar as CalendarIcon,
  LayoutGrid,
  Maximize2,
  Minimize2,
  History,
  MoreVertical,
  Copy,
  CopyPlus,
  CalendarClock,
  Paperclip,
} from 'lucide-react';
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
import { isTransientDbError, retryTransient } from '@/lib/transientError';
import { Checkbox } from '@/components/ui/checkbox';
import { CardListSkeleton } from '@/components/ui/skeletons';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
  verticalListSortingStrategy,
  arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  getWorkflowPostsWithProperties,
  addWorkflowPost,
  updateWorkflowPost,
  removeWorkflowPost,
  reorderWorkflowPosts,
  sendPostsToCliente,
  sendSelectedPostsToCliente,
  isSendableFromSelection,
  getPostApprovals,
  getPostStatusEvents,
  replyToPostApproval,
  getPostCommentThreads,
  createCommentThread,
  saveIgCaption,
  addPostComment,
  updatePostComment,
  deletePostComment,
  resolveCommentThread,
  reopenCommentThread,
  deleteCommentThread,
  getWorkspaceUsers,
  getPostEditSuggestions,
  acceptEditSuggestion,
  rejectEditSuggestion,
  getClientePosts,
  syncMentions,
  getPostProcessEvents,
  type MovePostsResult,
  type Workflow,
  type WorkflowEtapa,
  type WorkflowPost,
  type PostApproval,
  type PostStatusEvent,
  type PostProcessEvent,
  type Membro,
  type PostPropertyValue,
  type CommentThreadWithComments,
  type DiscussaoNaoLidas,
  type CaptionAnchorPatch,
  type CommentAnchor,
  type PostEditSuggestion,
  type ClientePost,
  type DetachPostsResult,
  type DetachKeepingProcessResult,
  isFinalClientApprovalCycle,
  cardAutoScheduleGates,
  advanceWorkflowFromApproval,
  resolveWorkflowRascunhoBanner,
} from '../../../store';
import {
  discussaoTriggerBadge,
  usePostDiscussaoNaoLidas,
} from '../discussao/usePostDiscussaoNaoLidas';
import { shouldOfferAutoSchedule, isEligibleToScheduleNow } from '../autoScheduleNudge';
import { AutoSchedulePromptDialog, type AutoSchedulePromptPost } from './AutoSchedulePromptDialog';
import { AutoScheduleBadge } from './AutoScheduleBadge';
import { AutoScheduleBatchDialog } from './AutoScheduleBatchDialog';
import type { BoardCard } from '../hooks/useEntregasData';
import { shouldAutoCompleteApproval } from './autoComplete';
import { fluxoRascunhoBanner } from '../approvalExit';
import { restrictToListVertical } from '../restrictToListVertical';
import type { SuggestionField } from '../editSuggestionFields';
import {
  classifyAcceptError,
  destinationAcceptErrorKey,
  mentionIdsToSyncAfterAccept,
} from '../editSuggestionAccept';
import { getErrorIdentifier, getPostProcessErrorToast } from '../postProcessErrors';
import { RascunhoBanner } from './RascunhoBanner';
import { PostTimelinePopover } from './PostTimelinePopover';
import { useAuth } from '@/context/AuthContext';
import { hasVideoMissingThumbnail } from './PostMediaGallery';
import { listPostMedia } from '../../../services/postMedia';
import { WorkflowCalendarView } from './WorkflowCalendarView';
import { WorkflowGridView } from './WorkflowGridView';
import { WorkflowHistoryView } from './WorkflowHistoryView';
import { CopyPostLinkButton } from '@/components/CopyPostLinkButton';
import { CopyLinkButton } from '@/components/CopyLinkButton';
import { copyAppLink } from '@/lib/copyAppLink';
import { buildHubPostLink } from '@/lib/hubLinks';
import {
  TIPO_LABELS,
  getPostPublishState,
  isVisibleToClient,
  VISIBILITY_BADGE_LABEL,
  postFormat,
} from '../postLabels';
import { useStatusRegistry } from '@/hooks/useStatusRegistry';
import { useClienteContexto } from '@/hooks/useClienteContexto';
import { isOutsideClientScope } from '@/lib/permissions';
import {
  canonicalOfStatusKey,
  statusChangeNeedsConfirm,
  statusKeyToPatch,
  type StatusKey,
} from '../statusRegistry';
import { useMaterialSummary } from '../hooks/useMaterialSummary';
import { materialBadge, type MaterialBadgeData } from '../materialSummary';
import { MaterialBadge } from './MaterialBadge';
import { useSuggestionMoveGuard } from '../hooks/useSuggestionMoveGuard';
import { requeueFailedPostAfterReschedule } from '../requeueOnReschedule';
import { PostStatusChip } from './PostStatusChip';
import { formatPostDate, formatPostDateFull } from '@/utils/postDate';
import { PostEditorBody } from './PostEditorBody';
// By path, not through the store barrel: the drawer test harnesses mock '@/store'.
import {
  getMediaNotes,
  mediaNotesKey,
  replyToMediaNote,
  setMediaNoteStatus,
} from '@/store/mediaNotes';
import type { MediaNotesBinding } from './mediaNotes/ClientConversation';
import { OpenNotesBadge } from './mediaNotes/OpenNotesBadge';
import { useClienteSocialAccounts } from '@/hooks/useClienteSocialAccounts';
import { MovePostsToFluxoDialog } from './MovePostsToFluxoDialog';
import { DuplicateDialog, type DuplicateTarget } from './DuplicateDialog';
import { DetachPostsDialog } from './DetachPostsDialog';
import { useWorkspaceLimits } from '@/hooks/useWorkspaceLimits';
import { Badge } from '@/components/ui/badge';
// By path, not through the '../../../store' barrel: the drawer test harnesses mock '@/store'
// with explicit factories, so a new barrel export would be missing from every one of them.
import { getPostReferenceCounts } from '@/store/postReferences';
import { isGeralThread } from '@/store/comments';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import {
  FluxoPhoneHeader,
  FluxoPhonePostsToolbar,
  FluxoPhoneSelectionBar,
  FluxoPhonePostRow,
  type FluxoPhoneListMode,
} from '../phone/FluxoPhone';
import '../phone/fluxoSheet.css';
import { useIsPhoneEditor } from './postEditorPhone/useIsPhoneEditor';
import { PhoneEditorScreen, type PhoneEditorScreenApi } from './postEditorPhone/PhoneEditorScreen';
import type { PhoneMenuAction } from './postEditorPhone/types';
import { scopeErrorOr } from '@/lib/client-scope-errors';

// Stable empty array so the fallback in `useQuery({ data: processEvents = ... })` never
// changes identity across renders when the flag is off or the query hasn't resolved yet.
const EMPTY_PROCESS_EVENTS: PostProcessEvent[] = [];
const EMPTY_REFERENCE_COUNTS: Record<number, number> = {};

// ── Props ─────────────────────────────────────────────────────────────────────

interface WorkflowDrawerProps {
  card: BoardCard;
  membros: Membro[];
  onClose: () => void;
  onRefresh: () => void;
  initialPostId?: number;
  /** `&discussao=1` deep link: after opening `initialPostId`, scroll to its team discussion
   *  and focus the composer (phone: open Comentários on Equipe, no keyboard). A counter, not
   *  a flag: a new value (also for the post that is already open) asks again without a
   *  remount; 0/undefined = no request. */
  focusRequest?: number;
  /** Fires once `focusRequest` has been applied, so the host stops asking. */
  onDiscussaoFocused?: () => void;
  /** Opens another workflow's drawer (used after moving posts to a new or
   *  existing flow, so the user lands where the posts went). `seed` carries a
   *  freshly created flow's row + etapas so the caller can open its drawer
   *  without waiting for the board refetch. Optional: call sites without it
   *  just close this drawer. */
  onOpenWorkflow?: (
    workflowId: number,
    seed?: { workflow: Workflow; etapas: WorkflowEtapa[] },
  ) => void;
  /** Desmembrar mantendo etapas: a página revela o card no quadro (spec §4.1).
   *  Sem o callback (EntregasTab), só refresh. */
  onDetachedKeepingProcess?: (postIds: number[]) => void;
}

// ── Main Component ────────────────────────────────────────────────────────────

export function WorkflowDrawer({
  card,
  membros,
  onClose,
  onRefresh,
  initialPostId,
  focusRequest,
  onDiscussaoFocused,
  onOpenWorkflow,
  onDetachedKeepingProcess,
}: WorkflowDrawerProps) {
  const { t } = useTranslation('workflows');
  const workflowId = card.workflow.id!;
  const qc = useQueryClient();
  const { features } = useWorkspaceLimits();
  const keepStepsEnabled = features?.feature_post_processes === true;
  const schedulingEnabled = features?.feature_post_scheduling === true;
  const tiktokEnabled = features?.feature_tiktok === true;
  const [nudgePost, setNudgePost] = useState<AutoSchedulePromptPost | null>(null);
  /** Fluxo cujo diálogo de agendamento em lote está aberto (spec peça 3,
   *  resumo do cabeçalho). Este drawer não tem um diálogo de fluxo recorrente
   *  para disputar com este, então não precisa da guarda de mútua exclusão
   *  que KanbanView/EntregasTab aplicam ao mesmo diálogo. */
  const [batchScheduleWfId, setBatchScheduleWfId] = useState<number | null>(null);

  /** Um só lugar para os gates da spec, usado pelos dois pontos de escrita de
   *  status abaixo e pelo indicador persistente da linha do post. `platform` vem
   *  da linha atualizada porque o gate de feature_tiktok depende dela. */
  const offerAutoSchedule = (updated: WorkflowPost): boolean =>
    shouldOfferAutoSchedule({
      status: updated.status,
      platform: updated.platform,
      schedulingFeatureEnabled: schedulingEnabled,
      tiktokFeatureEnabled: tiktokEnabled,
      ...cardAutoScheduleGates(card),
    });

  const maybeNudge = (updated: WorkflowPost) => {
    if (!offerAutoSchedule(updated)) return;
    setNudgePost({
      id: updated.id!,
      titulo: updated.titulo,
      platform: updated.platform,
      scheduled_at: updated.scheduled_at ?? null,
      tiktok_settings: updated.tiktok_settings,
    });
  };

  // Expanded post id (accordion). Seeded from initialPostId when opened from the
  // calendar; the call site keys the drawer by initialPostId so a new target remounts.
  const [expandedId, setExpandedId] = useState<number | null>(initialPostId ?? null);
  // Post a deep link, the calendar or "Novo Post" pointed at: once its row is in the DOM the body
  // scrolls so the whole expanded post is visible, not just its trigger row.
  const [scrollTargetId, setScrollTargetId] = useState<number | null>(initialPostId ?? null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);

  const [replyText, setReplyText] = useState<Record<number, string>>({});
  const [sendingReply, setSendingReply] = useState<number | null>(null);
  const [isSending, setIsSending] = useState(false);
  // "Enviar ao cliente" from the selection bar: ids awaiting the confirm dialog.
  const [sendSelectedTarget, setSendSelectedTarget] = useState<number[] | null>(null);
  const [isSendingSelected, setIsSendingSelected] = useState(false);
  const saveTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const [savingIds, setSavingIds] = useState<Set<number>>(new Set());
  useUnsavedWork(savingIds.size > 0);
  const [pendingEditPost, setPendingEditPost] = useState<WorkflowPost | null>(null);
  const [pendingEditData, setPendingEditData] = useState<{
    json: Record<string, unknown>;
    plain: string;
  } | null>(null);
  const confirmedEditIds = useRef<Set<number>>(new Set());
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    id: number;
    newStatusKey: StatusKey;
  } | null>(null);
  const [pendingRejectSuggestionId, setPendingRejectSuggestionId] = useState<number | null>(null);
  const [editorVersions, setEditorVersions] = useState<Record<number, number>>({});
  const statusRegistry = useStatusRegistry();
  const { confirmMove, dialog: moveGuardDialog } = useSuggestionMoveGuard();
  const [drawerView, setDrawerView] = useState<'posts' | 'calendar' | 'grid' | 'history'>('posts');
  // A `&discussao=1` link to the post this drawer already shows (no remount, so the typed
  // drafts survive): back to the Posts view (the request would otherwise stay armed behind
  // Grade/Calendário/Histórico), open the post again if the user collapsed it and bring it
  // into view; the row then scrolls to and focuses its discussion. First mount is covered
  // by the seeds.
  useEffect(() => {
    if (!focusRequest || initialPostId == null) return;
    setDrawerView('posts');
    setExpandedId(initialPostId);
    setScrollTargetId(initialPostId);
  }, [focusRequest, initialPostId]);
  const [isFullscreen, setIsFullscreen] = useState(
    () => localStorage.getItem('workflow-drawer-fullscreen') === '1',
  );

  // Desmembrar do fluxo: multi-select + confirm. `detachTarget` holds the ids
  // pending confirmation (set either from the selection bar's bulk action or
  // from a single post's kebab menu) -- the archive checkbox in the confirm
  // dialog only ever shows when that batch covers every post of this workflow.
  const [selectedPostIds, setSelectedPostIds] = useState<Set<number>>(new Set());
  const [detachTarget, setDetachTarget] = useState<number[] | null>(null);
  // Mover para outro fluxo: same two entry points as detach (selection bar +
  // per-post kebab); the dialog itself carries the destination choice.
  const [moveTarget, setMoveTarget] = useState<number[] | null>(null);
  // Duplicar post: entry point is the per-post kebab; the dialog owns the RPC.
  const [duplicateTarget, setDuplicateTarget] = useState<DuplicateTarget | null>(null);

  // Phone layout (< 768px): the drawer becomes a full-screen iOS screen. Its history entry is
  // owned by EntregasPage (one useOverlayHistoryEntry for the drawer), so nothing here pushes one.
  const isPhone = !useIsDesktop(768);
  /** Phone only: Selecionar and Reordenar are explicit modes (D20: drag is never a hold). */
  const [phoneListMode, setPhoneListMode] = useState<FluxoPhoneListMode>('normal');
  const phonePanelId = `fluxo-${useId().replace(/:/g, '')}`;

  // On phones a TouchSensor arms on a 250ms hold so a swipe still scrolls (the
  // WorkflowCalendarView pattern); the handle it listens on only exists in Reordenar mode.
  const touchSensor = useSensor(TouchSensor, {
    activationConstraint: { delay: 250, tolerance: 8 },
  });
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    isPhone ? touchSensor : null,
  );

  // Phone (C4): the expanded post opens as its own pushed screen instead of inline.
  // Contract for the phone list: setting `expandedId` (the row's onToggle, a deep link's
  // initialPostId, "Novo Post", Duplicar) opens it; clearing it closes it.
  const isPhoneEditor = useIsPhoneEditor();
  const phoneScreenRef = useRef<PhoneEditorScreenApi | null>(null);

  // ── Data queries ──────────────────────────────────────────────────────────

  const { data: posts = [], isLoading } = useQuery({
    queryKey: ['workflow-posts-with-props', workflowId],
    queryFn: () => getWorkflowPostsWithProperties(workflowId),
    // Poll while a post in this workflow is mid-publishing so the drawer flips
    // agendado → Publicando… → postado without a manual refresh.
    refetchInterval: (query) =>
      (query.state.data ?? []).some((p) => getPostPublishState(p) === 'publicando') ? 15000 : false,
  });

  // Auto-complete the active client-approval etapa the moment the last post awaiting the
  // client gets approved while this drawer is open. Guarded on the awaiting → approved
  // transition (see shouldAutoCompleteApproval) so it never fires on open for a cycle that
  // was already approved.
  const prevPostsRef = useRef<WorkflowPost[] | null>(null);
  useEffect(() => {
    if (isLoading) return;
    const prev = prevPostsRef.current;
    prevPostsRef.current = posts;
    if (!shouldAutoCompleteApproval(prev, posts)) return;
    const approvalEtapa = card.allEtapas.find(
      (e) => e.tipo === 'aprovacao_cliente' && e.status === 'ativo',
    );
    if (!approvalEtapa) return;
    (async () => {
      try {
        await advanceWorkflowFromApproval({
          workflowId,
          expectedEtapaId: approvalEtapa.id!,
          choice: 'manter',
          expectedCounts: null,
        });
        toast.success(t('workflowDrawer.allApproved'));
        qc.invalidateQueries({ queryKey: ['workflow-events', workflowId] });
        onRefresh();
      } catch {
        /* silent, etapa completion is a bonus */
      }
    })();
    // card.allEtapas / workflowId / onRefresh are stable for an open drawer; re-running this
    // on their identity would risk a duplicate completion.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posts, isLoading]);

  // "Voltar todos para rascunho" banner: shown after an approval etapa closed with posts still
  // approved. `dismissedCiclo` hides it at once (optimistic) so the X does not flash back
  // before the refetch; it is cleared when the resolve call fails.
  const [dismissedCiclo, setDismissedCiclo] = useState<string | null>(null);
  const [bannerBusy, setBannerBusy] = useState(false);
  const bannerApprovedCount = posts.filter((p) => p.status === 'aprovado_cliente').length;
  const rascunhoBanner = fluxoRascunhoBanner({
    etapas: card.allEtapas,
    approvedCount: bannerApprovedCount,
    dispensadoEm: card.workflow.aviso_rascunho_dispensado_em,
    workflowStatus: card.workflow.status,
  });
  const resolveRascunhoBanner = async (ciclo: string, reset: boolean) => {
    if (bannerBusy) return;
    setBannerBusy(true);
    setDismissedCiclo(ciclo);
    try {
      await resolveWorkflowRascunhoBanner(workflowId, ciclo, reset);
      if (reset) toast.success(t('workflowDrawer.backToDraft'));
      qc.invalidateQueries({ queryKey: ['workflow-posts-with-props', workflowId] });
      onRefresh();
    } catch (err) {
      setDismissedCiclo(null);
      toast.error(getPostProcessErrorToast(err, t('workflowDrawer.bannerUpdateError')));
      if (getErrorIdentifier(err) === 'ciclo_changed') onRefresh();
    } finally {
      setBannerBusy(false);
    }
  };

  // Drops any selected id that no longer belongs to this workflow's post list --
  // e.g. the post was removed (trash icon) or detached from another tab while
  // still checked here. Otherwise the selection bar's count would keep a ghost
  // entry no row exists for.
  useEffect(() => {
    setSelectedPostIds((prev) => {
      if (prev.size === 0) return prev;
      const validIds = new Set(posts.map((p) => p.id).filter((id): id is number => id != null));
      let changed = false;
      const next = new Set<number>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [posts]);

  // Local ordered list for optimistic DnD reordering
  const [localOrder, setLocalOrder] = useState<number[] | null>(null);
  const orderedPosts = localOrder
    ? (localOrder.map((id) => posts.find((p) => p.id === id)).filter(Boolean) as WorkflowPost[])
    : posts;

  useEffect(() => {
    if (scrollTargetId == null || drawerView !== 'posts') return;
    const body = bodyRef.current;
    const item = body?.querySelector<HTMLElement>(`[data-post-id="${scrollTargetId}"]`);
    // Posts still loading: re-runs when they land.
    if (!body || !item) return;
    setScrollTargetId(null);
    const bodyRect = body.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    if (itemRect.top >= bodyRect.top && itemRect.bottom <= bodyRect.bottom) return;
    // Align the post's top with the body's padding edge. An expanded post is
    // usually taller than the drawer, so this shows as much of it as fits.
    const paddingTop = parseFloat(getComputedStyle(body).paddingTop) || 0;
    body.scrollTop += itemRect.top - bodyRect.top - paddingTop;
  }, [scrollTargetId, drawerView, posts]);

  const postIds = posts.map((p) => p.id).filter(Boolean) as number[];
  const { data: approvals = [] } = useQuery({
    queryKey: ['post-approvals', postIds.join(',')],
    queryFn: () => getPostApprovals(postIds),
    enabled: postIds.length > 0,
  });

  const { data: mediaNotes = [] } = useQuery({
    queryKey: mediaNotesKey(postIds),
    queryFn: () => getMediaNotes(postIds),
    enabled: postIds.length > 0,
  });

  const { data: statusEvents = [] } = useQuery({
    queryKey: ['post-status-events', postIds.join(',')],
    queryFn: () => getPostStatusEvents(postIds),
    enabled: postIds.length > 0,
  });

  // Histórico de processo dos posts do fluxo (spec §5.4): um post vinculado
  // depois de ter tido processo carrega os eventos do processo encerrado.
  // Sempre que houver posts: histórico de processo encerrado é história, não
  // criação (PO 2026-09-11).
  const { data: processEvents = EMPTY_PROCESS_EVENTS } = useQuery({
    queryKey: ['post-process-events', postIds.join(',')],
    queryFn: () => getPostProcessEvents(postIds),
    enabled: postIds.length > 0,
  });

  const { data: editSuggestions = [] } = useQuery({
    queryKey: ['post-edit-suggestions', postIds.join(',')],
    queryFn: () => getPostEditSuggestions(postIds),
    enabled: postIds.length > 0,
  });

  // Client references per post for the collapsed row's badge: one RLS-scoped select of post_id
  // for the whole workflow, counted client-side. Keyed by workflow (not by postIds), so a post
  // added later is picked up through refresh() below, which invalidates this key; the
  // references section's delete invalidates the ['post-reference-counts'] prefix.
  const { data: referenceCounts = EMPTY_REFERENCE_COUNTS } = useQuery({
    queryKey: ['post-reference-counts', workflowId],
    queryFn: () => getPostReferenceCounts(postIds),
    enabled: postIds.length > 0,
  });

  // Material-request summary per post for the collapsed rows' badge (one call for the drawer).
  const materialByPost = useMaterialSummary(postIds, workflowId, postIds.length > 0);

  const { user, role, can, membership } = useAuth();
  const canDuplicate = can('entregas', 'editar') === true;
  // Was `currentUserRole === 'owner' || 'admin'` inside PostAutomationSection
  // -- AGENT_ROLE_PRESET.automacoes is 'editar' (lib/permissions.ts), so a
  // legacy agent already gets full write on instagram_comment_automations
  // everywhere else; only this drawer shortcut denied it.
  const canManageAutomations = can('automacoes', 'editar') === true;

  const { data: workspaceUsers = [] } = useQuery({
    queryKey: ['workspace-users'],
    queryFn: getWorkspaceUsers,
  });

  const { data: commentThreads = [], refetch: refetchComments } = useQuery({
    queryKey: ['post-comment-threads', postIds.join(',')],
    queryFn: () => getPostCommentThreads(postIds),
    enabled: postIds.length > 0,
  });

  // Discussion total / unread per post for the collapsed rows' badge: one RPC for the drawer.
  const { byPost: discussaoByPost } = usePostDiscussaoNaoLidas({ postIds });

  const clienteId = card.workflow.cliente_id;
  // Acesso por cliente: a restricted member's own post can sit in a client outside their
  // scope, which then is not in the visible clients list behind `card.cliente`.
  const clienteContexto = useClienteContexto(clienteId, !card.cliente);
  const clienteNome = card.cliente?.nome ?? clienteContexto?.nome;
  // Phone "Referências do cliente": opening a material request needs full visibility.
  const canRequestMaterial =
    canDuplicate && !isOutsideClientScope(membership, clienteId, card.cliente?.nome);

  // Reuses the same ['clientePosts', clienteId] key as WorkflowCalendarView, so opening the
  // calendar first turns this into a cache hit instead of a new round trip. Feeds the
  // per-row scheduled-day markers in the date pickers below (see SortablePostItem).
  const { data: clientePosts = [] } = useQuery({
    queryKey: ['clientePosts', clienteId],
    queryFn: () => getClientePosts(clienteId),
    enabled: !!clienteId,
  });

  const { hasInstagramAccount, igAccountStatus, hasActiveTikTokAccount, ttAccountStatus } =
    useClienteSocialAccounts(clienteId);

  const toggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => {
      const next = !prev;
      localStorage.setItem('workflow-drawer-fullscreen', next ? '1' : '0');
      return next;
    });
  }, []);

  const refresh = useCallback(() => {
    setLocalOrder(null);
    qc.invalidateQueries({ queryKey: ['workflow-posts-with-props', workflowId] });
    qc.invalidateQueries({ queryKey: ['post-approvals'] });
    qc.invalidateQueries({ queryKey: ['workflow-posts-counts'] });
    qc.invalidateQueries({ queryKey: ['post-comment-threads'] });
    qc.invalidateQueries({ queryKey: ['post-edit-suggestions'] });
    qc.invalidateQueries({ queryKey: ['post-status-events'] });
    qc.invalidateQueries({ queryKey: ['post-content-versions'] });
    qc.invalidateQueries({ queryKey: ['post-process-events'] });
    qc.invalidateQueries({ queryKey: ['post-reference-counts', workflowId] });
    qc.invalidateQueries({ queryKey: ['workflow-events', workflowId] });
    // Field changes (incl. scheduled_at, tipo) must also refresh the day-dot markers other
    // rows' date pickers derive from this same client-wide query — see the ['clientePosts',
    // clienteId] useQuery above. WorkflowCalendarView's own reschedule path already
    // invalidates this key; this drawer is otherwise the only path that doesn't.
    qc.invalidateQueries({ queryKey: ['clientePosts', clienteId] });
    // Desmembrar do fluxo changes a post's workflow_id -> NULL, which every
    // Publicações surface reads via ['active-posts'] (useActivePosts) --
    // without this the post keeps showing under its old workflow there until
    // an unrelated refetch happens to fire.
    qc.invalidateQueries({ queryKey: ['active-posts'] });
  }, [qc, workflowId, clienteId]);

  const handleDragEnd = useCallback(
    async (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;

      const ids = orderedPosts.map((p) => p.id!);
      const oldIndex = ids.indexOf(active.id as number);
      const newIndex = ids.indexOf(over.id as number);
      const newIds = arrayMove(ids, oldIndex, newIndex);

      // Optimistic update
      setLocalOrder(newIds);

      try {
        await reorderWorkflowPosts(newIds.map((id, ordem) => ({ id, ordem })));
        qc.invalidateQueries({ queryKey: ['workflow-posts-with-props', workflowId] });
      } catch (err) {
        toast.error(scopeErrorOr(err, t('workflowDrawer.reorderError')));
        setLocalOrder(null);
      }
    },
    [orderedPosts, qc, workflowId, t],
  );

  // ── Actions ───────────────────────────────────────────────────────────────

  const handleAddPost = async () => {
    try {
      const newPost = await addWorkflowPost({
        workflow_id: workflowId,
        titulo: `Post ${posts.length + 1}`,
        conteudo: null,
        conteudo_plain: '',
        tipo: 'feed',
        // After the highest ordem, not posts.length: deletes, moves and detaches leave
        // gaps, and the count would sort the new post into the middle of the list.
        ordem: posts.reduce((max, p) => Math.max(max, p.ordem), -1) + 1,
        status: 'rascunho',
        responsavel_id: null,
      });
      refresh();
      setExpandedId(newPost.id!);
      setScrollTargetId(newPost.id!);
    } catch {
      toast.error(t('workflowDrawer.createError'));
    }
  };

  const handleDeletePost = (id: number) => setPendingDeleteId(id);

  const confirmDeletePost = async () => {
    if (!pendingDeleteId) return;
    const id = pendingDeleteId;
    setPendingDeleteId(null);
    try {
      await removeWorkflowPost(id);
      if (expandedId === id) setExpandedId(null);
      refresh();
    } catch {
      toast.error(t('workflowDrawer.removeError'));
    }
  };

  /** The suggestion guard for a status pick, run after the "post aprovado" confirm. A custom
   *  status is judged by the canonical status it behaves as. */
  const confirmStatusKeyMove = (id: number, key: StatusKey) => {
    const canonical = canonicalOfStatusKey(key, statusRegistry);
    const current = posts.find((p) => p.id === id)?.status;
    return canonical ? confirmMove(id, canonical, current) : Promise.resolve(true);
  };

  /** One `workflow_posts` write; `false` = failed (already toasted). */
  const savePatch = async (id: number, patch: Partial<WorkflowPost>) => {
    try {
      await updateWorkflowPost(id, patch);
      refresh();
      return true;
    } catch (err) {
      toast.error(scopeErrorOr(err, t('workflowDrawer.updateError')));
      return false;
    }
  };

  const handleFieldChange = async (
    id: number,
    field: keyof WorkflowPost | 'status',
    value: unknown,
  ) => {
    if (field === 'status') {
      // The select emits a StatusKey (canonical status or 'custom:<uuid>').
      const key = value as StatusKey;
      const post = posts.find((p) => p.id === id);
      if (statusChangeNeedsConfirm(post, key, statusRegistry)) {
        setPendingStatusChange({ id, newStatusKey: key });
        return;
      }
      if (!(await confirmStatusKeyMove(id, key))) return;
      try {
        const updated = await updateWorkflowPost(id, statusKeyToPatch(key));
        refresh();
        maybeNudge(updated);
      } catch (err) {
        toast.error(scopeErrorOr(err, t('workflowDrawer.updateError')));
      }
      return;
    }
    const before = posts.find((p) => p.id === id);
    if (!(await savePatch(id, { [field]: value } as Partial<WorkflowPost>))) return false;
    // A failed post is invisible to the publish cron: a new future date puts it back in line.
    if (field === 'scheduled_at' && before) {
      if (await requeueFailedPostAfterReschedule(before, value as string | null)) refresh();
    }
    return true;
  };

  const handleConfirmStatusChange = async () => {
    if (!pendingStatusChange) return;
    const { id, newStatusKey } = pendingStatusChange;
    setPendingStatusChange(null);
    if (!(await confirmStatusKeyMove(id, newStatusKey))) return;
    try {
      const updated = await updateWorkflowPost(id, statusKeyToPatch(newStatusKey));
      refresh();
      maybeNudge(updated);
    } catch (err) {
      toast.error(scopeErrorOr(err, t('workflowDrawer.statusError')));
    }
  };

  const scheduleContentSave = (
    post: WorkflowPost,
    json: Record<string, unknown>,
    plain: string,
  ) => {
    const id = post.id!;
    const isApproved = post.status === 'aprovado_interno' || post.status === 'aprovado_cliente';

    // If post is approved and not yet confirmed in this session, show confirmation dialog
    if (isApproved && !confirmedEditIds.current.has(id)) {
      setPendingEditPost(post);
      setPendingEditData({ json, plain });
      return;
    }

    setSavingIds((prev) => new Set(prev).add(id));
    if (saveTimers.current[id]) clearTimeout(saveTimers.current[id]);
    saveTimers.current[id] = setTimeout(async () => {
      try {
        await updateWorkflowPost(id, { conteudo: json, conteudo_plain: plain });
        refresh();
      } catch {
        toast.error(t('workflowDrawer.contentSaveError'));
      } finally {
        setSavingIds((prev) => {
          const s = new Set(prev);
          s.delete(id);
          return s;
        });
      }
    }, 1500);
  };

  const handleConfirmEdit = async () => {
    if (!pendingEditPost || !pendingEditData) return;
    const id = pendingEditPost.id!;
    const editData = pendingEditData;
    setPendingEditPost(null);
    setPendingEditData(null);
    // The approval invalidation must land BEFORE the content save is armed:
    // saving new content on a still-approved post would defeat the confirm.
    try {
      // Mudar para revisao_interna é idempotente, então dá para repetir após
      // um 504 ou queda de rede (o primeiro pode até ter gravado).
      await retryTransient(() => updateWorkflowPost(id, { status: 'revisao_interna' }));
      refresh();
    } catch (err) {
      toast.error(
        t(
          isTransientDbError(err)
            ? 'workflowDrawer.invalidateTransientError'
            : 'workflowDrawer.invalidateError',
        ),
      );
      return;
    }
    confirmedEditIds.current.add(id);
    setSavingIds((prev) => new Set(prev).add(id));
    if (saveTimers.current[id]) clearTimeout(saveTimers.current[id]);
    saveTimers.current[id] = setTimeout(async () => {
      try {
        await updateWorkflowPost(id, {
          conteudo: editData.json,
          conteudo_plain: editData.plain,
        });
        refresh();
      } catch {
        toast.error(t('workflowDrawer.contentSaveError'));
      } finally {
        setSavingIds((prev) => {
          const s = new Set(prev);
          s.delete(id);
          return s;
        });
      }
    }, 1500);
  };

  const handleCancelEdit = () => {
    setPendingEditPost(null);
    setPendingEditData(null);
    refresh();
  };

  /** Block sending if any of these posts has a video without a thumbnail. Shared by the
   *  header button and the selection bar so neither path bypasses the other's guard. */
  const blockedByMissingThumbnail = async (toSend: WorkflowPost[]): Promise<boolean> => {
    const mediaByPost = await Promise.all(
      toSend.map(async (p) => ({ post: p, media: await listPostMedia(p.id!) })),
    );
    const blocked = mediaByPost.filter((m) => hasVideoMissingThumbnail(m.media));
    if (blocked.length > 0) {
      toast.error(t('workflowDrawer.missingThumbnail', { n: blocked.length }));
      return true;
    }
    return false;
  };

  const handleSendToCliente = async () => {
    const readyPosts = posts.filter((p) => p.status === 'aprovado_interno');
    if (readyPosts.length === 0) {
      toast.error(t('workflowDrawer.noneReady'));
      return;
    }

    if (await blockedByMissingThumbnail(readyPosts)) return;

    setIsSending(true);
    try {
      await sendPostsToCliente(workflowId);
      toast.success(t('workflowDrawer.sent', { count: readyPosts.length }));
      refresh();
      onRefresh();
    } catch {
      toast.error(t('workflowDrawer.sendError'));
    } finally {
      setIsSending(false);
    }
  };

  /** Selection bar: sends the selected posts from any team-owned status, not only
   *  aprovado_interno. Posts already in the portal, approved or scheduled are skipped. */
  const openSendSelected = () => {
    const sendable = posts.filter(
      (p) => p.id != null && selectedPostIds.has(p.id) && isSendableFromSelection(p.status),
    );
    if (sendable.length === 0) {
      toast.error(t('workflowDrawer.noneSendable'));
      return;
    }
    setSendSelectedTarget(sendable.map((p) => p.id!));
  };

  const confirmSendSelected = async () => {
    const ids = sendSelectedTarget;
    setSendSelectedTarget(null);
    if (!ids || ids.length === 0) return;
    const toSend = posts.filter((p) => p.id != null && ids.includes(p.id));
    setIsSendingSelected(true);
    try {
      if (await blockedByMissingThumbnail(toSend)) return;
      const sent = await sendSelectedPostsToCliente(workflowId, ids);
      const skipped = selectedPostIds.size - sent;
      if (sent === 0) {
        toast.error(t('workflowDrawer.noneSent'));
      } else {
        toast.success(
          t('workflowDrawer.sent', { count: sent }) +
            (skipped > 0 ? ` ${t('workflowDrawer.skipped', { count: skipped })}` : ''),
        );
        setSelectedPostIds(new Set());
      }
      refresh();
      onRefresh();
    } catch {
      toast.error(t('workflowDrawer.sendError'));
    } finally {
      setIsSendingSelected(false);
    }
  };

  const refreshMediaNotes = useCallback(async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['media-notes'] }),
      qc.invalidateQueries({ queryKey: ['post-approvals'] }),
    ]);
  }, [qc]);

  const mediaNotesFor = (postId: number | undefined): MediaNotesBinding => ({
    notes: mediaNotes.filter((n) => n.post_id === postId),
    clientName: clienteNome,
    onChanged: refreshMediaNotes,
    onReply: async (noteId, body) => {
      await replyToMediaNote(noteId, body);
      await refreshMediaNotes();
    },
    onStatus: async (noteIds, status) => {
      await setMediaNoteStatus(noteIds, status);
      await refreshMediaNotes();
    },
  });

  const handleReply = async (postId: number) => {
    const text = (replyText[postId] || '').trim();
    if (!text) return;
    setSendingReply(postId);
    try {
      await replyToPostApproval(postId, workflowId, text);
      setReplyText((prev) => ({ ...prev, [postId]: '' }));
      refresh();
    } catch (err: any) {
      toast.error(err.message || t('workflowDrawer.replyError'));
    } finally {
      setSendingReply(null);
    }
  };

  // ── Selection / desmembrar do fluxo ───────────────────────────────────────

  const toggleSelectPost = useCallback((id: number, checked: boolean) => {
    setSelectedPostIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const selectAllPosts = useCallback(() => {
    setSelectedPostIds(new Set(posts.map((p) => p.id!).filter((id) => id != null)));
  }, [posts]);

  const clearSelection = useCallback(() => setSelectedPostIds(new Set()), []);

  /** Phone: switching modes. Leaving Selecionar drops the selection, like Cancelar on iOS. */
  const changePhoneListMode = useCallback((mode: FluxoPhoneListMode) => {
    setPhoneListMode(mode);
    if (mode !== 'select') setSelectedPostIds(new Set());
  }, []);

  const openDetachConfirm = useCallback((ids: number[]) => {
    setDetachTarget(ids);
  }, []);

  const afterDetach = (n: number, archived: boolean) => {
    toast.success(t('workflowDrawer.detached', { count: n }));
    setSelectedPostIds(new Set());
    setDetachTarget(null);
    if (archived) {
      // The flow itself got archived along with the last posts leaving it --
      // this drawer no longer has anything left to show, so close it instead
      // of refreshing its own (now pointless) queries.
      onRefresh();
      onClose();
    } else {
      refresh();
      onRefresh();
    }
  };

  const handleDetachedWithoutProcess = (result: DetachPostsResult, archived: boolean) =>
    afterDetach(result.detached, archived);

  const handleDetachedKeepingProcess = (result: DetachKeepingProcessResult, archived: boolean) => {
    const ids = result.processes.map((p) => p.post_id);
    afterDetach(result.detached, archived);
    onDetachedKeepingProcess?.(ids);
  };

  // Posts left for another flow (new or existing): this drawer's list just
  // shrank (or emptied), so refresh the board and land the user where the
  // posts went. A new flow's row + etapas ride along so the caller can open
  // its drawer instantly instead of waiting for the board refetch. Falls back
  // to only closing when the call site can't open another drawer.
  const handleMoved = useCallback(
    (result: MovePostsResult) => {
      setSelectedPostIds(new Set());
      setMoveTarget(null);
      onRefresh();
      onClose();
      onOpenWorkflow?.(
        result.target_workflow_id,
        result.workflow && result.etapas
          ? { workflow: result.workflow, etapas: result.etapas }
          : undefined,
      );
    },
    [onRefresh, onClose, onOpenWorkflow],
  );

  // ── Edit suggestion handlers ──────────────────────────────────────────────

  const handleAcceptSuggestion = useCallback(
    async (
      suggestion: PostEditSuggestion,
      fields: SuggestionField[],
      acknowledged: SuggestionField[],
    ) => {
      try {
        // `fields` is what the reviewer chose to apply (the card, or its conflict dialog).
        // `suggestion.updated_at` is the version on screen: the client may have saved a newer one.
        await acceptEditSuggestion(suggestion.id, suggestion.updated_at, fields, acknowledged);
        // accept_edit_suggestion writes workflow_posts.conteudo server-side, bypassing
        // updateWorkflowPost -- sync mentions here so @-mentions in an accepted client
        // suggestion still land in the mencoes ledger (when exactly: see the helper).
        const mentionIds = mentionIdsToSyncAfterAccept(suggestion, fields);
        if (mentionIds) await syncMentions('workflow_post', suggestion.post_id, mentionIds);
        // Wait for the posts query to actually land the accepted content before
        // bumping editorVersions (which remounts <PostEditor> via its key prop).
        // PostEditor's TipTap instance is only ever hydrated once, at mount --
        // remounting while ['workflow-posts-with-props'] is still serving the
        // stale pre-suggestion doc hydrates the editor with that stale doc, and
        // the next autosave (even a non-user content-normalization update) writes
        // it back over the suggestion we just accepted.
        await qc.invalidateQueries({ queryKey: ['workflow-posts-with-props', workflowId] });
        // An accepted Geral caption lives in post_targets, outside the posts query.
        void qc.invalidateQueries({ queryKey: ['post-targets', suggestion.post_id] });
        setEditorVersions((prev) => ({
          ...prev,
          [suggestion.post_id]: (prev[suggestion.post_id] ?? 0) + 1,
        }));
        toast.success(t('workflowDrawer.suggestionAccepted'));
        refresh();
        onRefresh();
      } catch (err) {
        // PostgrestError is a plain object, not an Error instance.
        const kind = classifyAcceptError(err);
        const destinationKey = destinationAcceptErrorKey(kind, fields);
        if (destinationKey) {
          // target_gone / target_locked: a destination moved under the card; retry: a deadlock
          // with a concurrent destination change. Refetch so the card reflects the post now.
          toast.error(t(destinationKey));
          refresh();
          void qc.invalidateQueries({ queryKey: ['post-targets', suggestion.post_id] });
          return;
        }
        if (kind !== 'other') {
          // changed: the client saved a newer version. conflict: the post moved since the card
          // was loaded. refresh() refetches both, so the next Aceitar is judged against fresh data.
          toast.error(
            t(
              kind === 'changed'
                ? 'workflowDrawer.suggestionChanged'
                : 'workflowDrawer.suggestionConflict',
            ),
          );
          refresh();
          return;
        }
        toast.error(t('workflowDrawer.suggestionAcceptError'));
      }
    },
    [refresh, onRefresh, qc, workflowId, t],
  );

  const handleRejectSuggestion = useCallback((id: number) => {
    setPendingRejectSuggestionId(id);
  }, []);

  const confirmRejectSuggestion = useCallback(async () => {
    if (!pendingRejectSuggestionId) return;
    const id = pendingRejectSuggestionId;
    setPendingRejectSuggestionId(null);
    try {
      await rejectEditSuggestion(id);
      toast.success(t('workflowDrawer.suggestionRejected'));
      refresh();
    } catch {
      toast.error(t('workflowDrawer.suggestionRejectError'));
    }
  }, [pendingRejectSuggestionId, refresh, t]);

  // ── Comment thread handlers ───────────────────────────────────────────────

  const handleCreateComment = useCallback(
    async (postId: number, quotedText: string, comment: string, anchor?: CommentAnchor) => {
      const thread = await createCommentThread(postId, quotedText, comment, anchor);
      await refetchComments();
      return thread.id;
    },
    [refetchComments],
  );

  // Caption text + anchors commit atomically. Refetch the THREADS first and refresh the
  // post second: the field's draft keeps shadowing props until the post refetch lands,
  // by which time the threads already carry the saved offsets (the other order lets the
  // draft drop while threads are stale, orphaning repeated quotes in memory).
  const handleSaveCaption = useCallback(
    async (postId: number, text: string, anchors: CaptionAnchorPatch[]) => {
      try {
        await saveIgCaption(postId, text, anchors);
      } catch (err) {
        toast.error(scopeErrorOr(err, t('workflowDrawer.updateError')));
        throw err;
      }
      await refetchComments();
      refresh();
    },
    [refresh, refetchComments, t],
  );

  const handleReplyToComment = useCallback(
    async (threadId: number, content: string) => {
      const postId = commentThreads.find((t) => t.id === threadId)?.post_id;
      if (postId === undefined) throw new Error(`Comment thread ${threadId} not found`);
      await addPostComment(postId, threadId, content);
      await refetchComments();
    },
    [refetchComments, commentThreads],
  );

  const handleResolveThread = useCallback(
    async (threadId: number) => {
      await resolveCommentThread(threadId);
      await refetchComments();
    },
    [refetchComments],
  );

  const handleReopenThread = useCallback(
    async (threadId: number) => {
      await reopenCommentThread(threadId);
      await refetchComments();
    },
    [refetchComments],
  );

  const handleEditComment = useCallback(
    async (commentId: number, content: string) => {
      await updatePostComment(commentId, content);
      await refetchComments();
    },
    [refetchComments],
  );

  const handleDeleteComment = useCallback(
    async (commentId: number, threadId: number) => {
      const thread = commentThreads.find((t) => t.id === threadId);
      // The post's general thread is permanent (the database rejects deleting it): even
      // with a single message left, only the comment goes.
      if (thread && !isGeralThread(thread) && thread.post_comments.length <= 1) {
        await deleteCommentThread(threadId);
      } else {
        await deletePostComment(commentId);
      }
      await refetchComments();
    },
    [refetchComments, commentThreads],
  );

  // ── Stats ─────────────────────────────────────────────────────────────────

  const approvedCount = orderedPosts.filter((p) => p.status === 'aprovado_cliente').length;
  const clientFacingCount = orderedPosts.filter((p) =>
    ['enviado_cliente', 'aprovado_cliente', 'correcao_cliente'].includes(p.status),
  ).length;
  const readyToSend = orderedPosts.filter((p) => p.status === 'aprovado_interno').length;
  /** Posts que passaram os gates de shouldOfferAutoSchedule e estão esperando um agendamento que não
   *  vai acontecer sozinho (spec peça 3, resumo do cabeçalho). */
  const awaitingAutoScheduleCount = orderedPosts.filter((p) => offerAutoSchedule(p)).length;

  // ── Phone editor (C4) ─────────────────────────────────────────────────────
  const phoneExpandedPost =
    isPhoneEditor && expandedId != null
      ? (orderedPosts.find((p) => p.id === expandedId) ?? null)
      : null;
  /** Everything the desktop row's buttons and kebab offer for one post. Mover and
   *  Desmembrar can close this drawer when they finish, so they run over the drawer
   *  after the editor screen has closed (its history entry popped first). */
  const phoneMenuActions = (post: WorkflowPost): PhoneMenuAction[] => {
    const id = post.id!;
    const actions: PhoneMenuAction[] = [
      {
        label: t('workflowDrawer.copyLink'),
        immediate: true,
        onSelect: () => void copyAppLink(`/entregas?post=${id}`),
      },
    ];
    if (card.hubUrl) {
      const hubUrl = card.hubUrl;
      actions.push({
        label: t('workflowDrawer.copyPostingLink'),
        immediate: true,
        onSelect: () => {
          navigator.clipboard.writeText(buildHubPostLink(hubUrl, id)).then(
            () => toast.success(t('shared.linkCopied')),
            () => toast.error(t('shared.linkCopyFailed')),
          );
        },
      });
    }
    if (canDuplicate) {
      actions.push({
        label: t('workflowDrawer.duplicate'),
        // Com um save de conteúdo pendente ou em voo a cópia sairia sem a edição.
        disabled: savingIds.has(id),
        onSelect: () => setDuplicateTarget({ kind: 'post', postId: id, status: post.status }),
      });
    }
    actions.push(
      {
        label: t('shared.moveToOtherFlow'),
        onSelect: () => phoneScreenRef.current?.closeThen(() => setMoveTarget([id])),
      },
      {
        label: t('shared.detachFromFlow'),
        onSelect: () => phoneScreenRef.current?.closeThen(() => openDetachConfirm([id])),
      },
      {
        label: t('workflowDrawer.deletePost'),
        destructive: true,
        onSelect: () => handleDeletePost(id),
      },
    );
    return actions;
  };

  // The archive-empty-flow checkbox in the detach confirm dialog only shows when the
  // pending batch covers every post currently in this workflow.
  const isTotalDetachSelection = !!detachTarget && detachTarget.length === posts.length;

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <>
      {/* Overlay */}
      <div className="drawer-overlay" onClick={onClose} />

      {/* Panel */}
      <div
        className={
          isPhone
            ? 'drawer-panel phone-kit phone-ent-fluxo'
            : `drawer-panel${isFullscreen ? ' fullscreen' : ''}`
        }
      >
        {/* Header */}
        {isPhone ? (
          <FluxoPhoneHeader
            workflowId={workflowId}
            title={card.workflow.titulo}
            clienteNome={clienteNome}
            etapaNome={card.etapa.nome}
            readyToSend={readyToSend}
            isSending={isSending}
            onSend={handleSendToCliente}
            onClose={onClose}
            view={drawerView}
            onViewChange={setDrawerView}
            panelId={phonePanelId}
            tabIdPrefix={phonePanelId}
          />
        ) : (
          <div className="drawer-header">
            <div className="drawer-header-info">
              <div className="drawer-header-title">{card.workflow.titulo}</div>
              <div className="drawer-header-subtitle">
                {clienteNome || '—'} &bull;{' '}
                {t('workflowDrawer.stageLabel', { name: card.etapa.nome })}
              </div>
            </div>
            <div className="drawer-header-actions">
              {readyToSend > 0 && (
                <button
                  className="drawer-send-btn"
                  onClick={handleSendToCliente}
                  disabled={isSending}
                  title={t('workflowDrawer.sendApprovedTitle', { count: readyToSend })}
                >
                  <Send className="h-3.5 w-3.5" />
                  {t('workflowDrawer.sendToClientCount', { n: readyToSend })}
                </button>
              )}
              <div className="drawer-view-toggle" role="tablist">
                <button
                  className={`drawer-calendar-btn${drawerView === 'posts' ? ' active' : ''}`}
                  onClick={() => setDrawerView('posts')}
                  title={t('workflowDrawer.viewPosts')}
                >
                  {t('shared.posts')}
                </button>
                <button
                  className={`drawer-calendar-btn${drawerView === 'grid' ? ' active' : ''}`}
                  onClick={() => setDrawerView('grid')}
                  title={t('workflowDrawer.viewGrid')}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  {t('workflowDrawer.grid')}
                </button>
                <button
                  className={`drawer-calendar-btn${drawerView === 'calendar' ? ' active' : ''}`}
                  onClick={() => setDrawerView('calendar')}
                  title={t('workflowDrawer.viewCalendar')}
                >
                  <CalendarIcon className="h-3.5 w-3.5" />
                  {t('workflowDrawer.calendar')}
                </button>
                <button
                  className={`drawer-calendar-btn${drawerView === 'history' ? ' active' : ''}`}
                  onClick={() => setDrawerView('history')}
                  title={t('workflowDrawer.viewHistory')}
                >
                  <History className="h-3.5 w-3.5" />
                  {t('workflowDrawer.history')}
                </button>
              </div>
              <CopyLinkButton
                path={`/entregas?drawer=${workflowId}`}
                label={t('workflowDrawer.copyFlowLink')}
                className="drawer-close-btn"
              />
              <button
                className="drawer-close-btn drawer-fullscreen-btn"
                onClick={toggleFullscreen}
                title={isFullscreen ? t('workflowDrawer.collapse') : t('workflowDrawer.expand')}
              >
                {isFullscreen ? (
                  <Minimize2 className="h-4 w-4" />
                ) : (
                  <Maximize2 className="h-4 w-4" />
                )}
              </button>
            </div>
            <button
              className="drawer-close-btn drawer-dismiss-btn"
              onClick={onClose}
              title={t('ui.close')}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        )}

        {/* Posts section */}
        <div
          ref={bodyRef}
          className={`drawer-body${drawerView === 'calendar' ? ' drawer-body--calendar' : ''}${isPhone ? ' phone-ent-fluxo__body' : ''}`}
          {...(isPhone
            ? {
                id: phonePanelId,
                role: 'tabpanel',
                'aria-labelledby': `${phonePanelId}-${drawerView}`,
              }
            : {})}
        >
          {drawerView === 'calendar' ? (
            <WorkflowCalendarView
              clienteId={clienteId}
              clienteNome={clienteNome || '—'}
              currentWorkflowId={workflowId}
              currentWorkflowTitulo={card.workflow.titulo}
              membros={membros}
              hubUrl={card.hubUrl}
              onOpenPost={(postId) => {
                setDrawerView('posts');
                setExpandedId(postId);
                setScrollTargetId(postId);
              }}
              onBack={() => setDrawerView('posts')}
            />
          ) : drawerView === 'grid' ? (
            <WorkflowGridView clienteId={clienteId} clienteNome={clienteNome || '—'} />
          ) : drawerView === 'history' ? (
            <WorkflowHistoryView workflowId={workflowId} />
          ) : (
            <>
              {isPhone ? (
                <FluxoPhonePostsToolbar
                  mode={phoneListMode}
                  onModeChange={changePhoneListMode}
                  postsCount={posts.length}
                  approvedCount={approvedCount}
                  clientFacingCount={clientFacingCount}
                  awaitingAutoScheduleCount={awaitingAutoScheduleCount}
                  onBatchSchedule={() => setBatchScheduleWfId(workflowId)}
                  onAddPost={handleAddPost}
                  onSelectAll={selectAllPosts}
                />
              ) : (
                <div className="drawer-section-header">
                  <span className="drawer-section-title">
                    {isLoading
                      ? t('shared.posts')
                      : t('workflowDrawer.postsCount', { n: posts.length })}
                    {clientFacingCount > 0 && (
                      <span className="drawer-post-count">
                        {t('workflowDrawer.approvedByClient', {
                          approved: approvedCount,
                          total: clientFacingCount,
                        })}
                      </span>
                    )}
                    {awaitingAutoScheduleCount > 0 && (
                      <button
                        type="button"
                        className="auto-schedule-badge auto-schedule-badge--action"
                        onClick={() => setBatchScheduleWfId(workflowId)}
                        title={t('workflowDrawer.batchScheduleTitle')}
                      >
                        <CalendarClock className="h-3 w-3" aria-hidden="true" />
                        {t('workflowDrawer.awaitingAutoSchedule', { n: awaitingAutoScheduleCount })}
                      </button>
                    )}
                  </span>
                  <button className="drawer-add-post-btn" onClick={handleAddPost}>
                    <Plus className="h-3.5 w-3.5" /> {t('workflowDrawer.newPost')}
                  </button>
                </div>
              )}

              {rascunhoBanner.show && rascunhoBanner.ciclo !== dismissedCiclo && (
                <RascunhoBanner
                  count={bannerApprovedCount}
                  entityKind="fluxo"
                  busy={bannerBusy}
                  onReset={() => void resolveRascunhoBanner(rascunhoBanner.ciclo, true)}
                  onDismiss={() => void resolveRascunhoBanner(rascunhoBanner.ciclo, false)}
                />
              )}

              {isLoading ? (
                <CardListSkeleton rows={4} />
              ) : posts.length === 0 ? (
                <div className="drawer-empty">{t('workflowDrawer.empty')}</div>
              ) : (
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  modifiers={[restrictToListVertical]}
                  onDragEnd={handleDragEnd}
                >
                  <SortableContext
                    items={orderedPosts.map((p) => p.id!)}
                    strategy={verticalListSortingStrategy}
                  >
                    <div className={`drawer-posts-list${isPhone ? ' phone-ent-fluxo__list' : ''}`}>
                      {orderedPosts.map((post) => (
                        <SortablePostItem
                          key={post.id}
                          post={post}
                          hubUrl={card.hubUrl}
                          templateId={card.workflow.template_id}
                          workflowId={workflowId}
                          clienteId={clienteId}
                          clientePosts={clientePosts}
                          isExpanded={!isPhoneEditor && expandedId === post.id}
                          isSaving={savingIds.has(post.id!)}
                          approvals={approvals.filter((a) => a.post_id === post.id)}
                          mediaNotes={mediaNotesFor(post.id)}
                          statusEvents={statusEvents.filter((e) => e.post_id === post.id)}
                          processEvents={processEvents.filter((e) => e.post_id === post.id)}
                          editSuggestion={
                            editSuggestions.find((s) => s.post_id === post.id) ?? null
                          }
                          referenceCount={referenceCounts[post.id!] ?? 0}
                          material={materialBadge(materialByPost.get(post.id!), post.status)}
                          membros={membros}
                          replyText={replyText[post.id!] || ''}
                          sendingReply={sendingReply === post.id}
                          commentThreads={commentThreads.filter((t) => t.post_id === post.id)}
                          discussao={discussaoByPost.get(post.id!)}
                          currentUserId={user?.id}
                          currentUserRole={role}
                          canManageAutomations={canManageAutomations}
                          workspaceUsers={workspaceUsers}
                          hasMedia={(post as any).has_media ?? false}
                          hasInstagramAccount={hasInstagramAccount}
                          igAccountStatus={igAccountStatus}
                          hasActiveTikTokAccount={hasActiveTikTokAccount}
                          ttAccountStatus={ttAccountStatus}
                          isSelected={selectedPostIds.has(post.id!)}
                          onSelectChange={(checked) => toggleSelectPost(post.id!, checked)}
                          onDetachRequest={() => openDetachConfirm([post.id!])}
                          onMoveRequest={() => setMoveTarget([post.id!])}
                          onDuplicateRequest={
                            canDuplicate
                              ? () =>
                                  setDuplicateTarget({
                                    kind: 'post',
                                    postId: post.id!,
                                    status: post.status,
                                  })
                              : undefined
                          }
                          onToggle={() => setExpandedId(expandedId === post.id ? null : post.id!)}
                          onDelete={() => handleDeletePost(post.id!)}
                          onFieldChange={(field, value) =>
                            handleFieldChange(post.id!, field, value)
                          }
                          onPatch={(patch) => savePatch(post.id!, patch)}
                          onContentUpdate={(json, plain) => scheduleContentSave(post, json, plain)}
                          onReplyChange={(text) =>
                            setReplyText((prev) => ({ ...prev, [post.id!]: text }))
                          }
                          onReplySend={() => handleReply(post.id!)}
                          onRefresh={refresh}
                          onCreateComment={handleCreateComment}
                          onSaveCaption={handleSaveCaption}
                          onReplyToComment={handleReplyToComment}
                          onResolveThread={handleResolveThread}
                          onReopenThread={handleReopenThread}
                          onEditComment={handleEditComment}
                          onDeleteComment={handleDeleteComment}
                          editorVersion={editorVersions[post.id!] ?? 0}
                          onAcceptSuggestion={handleAcceptSuggestion}
                          onRejectSuggestion={handleRejectSuggestion}
                          showAutoScheduleBadge={offerAutoSchedule(post)}
                          onAutoScheduleClick={() => maybeNudge(post)}
                          phoneListMode={isPhone ? phoneListMode : undefined}
                          focusRequest={post.id === initialPostId ? focusRequest : 0}
                          onDiscussaoFocused={
                            post.id === initialPostId ? onDiscussaoFocused : undefined
                          }
                        />
                      ))}
                    </div>
                  </SortableContext>
                </DndContext>
              )}
              {/* Outside .drawer-posts-list: the list's box bounds a dragged post
                  (restrictToListVertical), which must stop at the last post. */}
              {!isLoading && posts.length > 0 && !isPhone && (
                <button
                  type="button"
                  className="drawer-add-post-btn drawer-add-post-btn--row"
                  onClick={handleAddPost}
                >
                  <Plus className="h-4 w-4" /> {t('workflowDrawer.newPost')}
                </button>
              )}

              {/* Floating: sticky to the bottom of the scrolling drawer body, so the
                  actions stay in reach while the user scrolls a long list. */}
              {!isPhone && selectedPostIds.size > 0 && (
                <div
                  className="drawer-selection-bar"
                  role="toolbar"
                  aria-label={t('workflowDrawer.selectionActions')}
                  data-testid="drawer-selection-bar"
                >
                  <span className="drawer-selection-bar-count">
                    {t('workflowDrawer.selected', { count: selectedPostIds.size })}
                  </span>
                  <span aria-hidden="true">&middot;</span>
                  <button
                    type="button"
                    className="drawer-selection-bar-link"
                    onClick={selectAllPosts}
                  >
                    {t('workflowDrawer.selectAll')}
                  </button>
                  <div className="drawer-selection-bar-actions">
                    <button
                      type="button"
                      className="drawer-selection-bar-btn drawer-selection-bar-btn--primary"
                      onClick={openSendSelected}
                      disabled={isSendingSelected}
                    >
                      <Send className="h-3.5 w-3.5" /> {t('shared.sendToClient')}
                    </button>
                    <button
                      type="button"
                      className="drawer-selection-bar-btn"
                      onClick={() => setMoveTarget(Array.from(selectedPostIds))}
                    >
                      {t('shared.moveToOtherFlow')}
                    </button>
                    <button
                      type="button"
                      className="drawer-selection-bar-btn"
                      onClick={() => openDetachConfirm(Array.from(selectedPostIds))}
                    >
                      {t('shared.detachFromFlow')}
                    </button>
                    <button
                      type="button"
                      className="drawer-selection-bar-btn drawer-selection-bar-btn--ghost"
                      onClick={clearSelection}
                    >
                      {t('ui.clear')}
                    </button>
                  </div>
                </div>
              )}

              {isPhone && phoneListMode === 'select' && (
                <FluxoPhoneSelectionBar
                  count={selectedPostIds.size}
                  onMove={() => setMoveTarget(Array.from(selectedPostIds))}
                  onDetach={() => openDetachConfirm(Array.from(selectedPostIds))}
                  onSend={openSendSelected}
                  sending={isSendingSelected}
                />
              )}
            </>
          )}
        </div>
      </div>

      {/* ── Phone only (C4): the expanded post as its own pushed screen, with its own
          history entry on top of the drawer's. Desktop never opens it. ── */}
      {isPhoneEditor && (
        <PhoneEditorScreen
          open={phoneExpandedPost != null}
          onClose={() => setExpandedId(null)}
          label={t('workflowDrawer.postEditor')}
          apiRef={phoneScreenRef}
        >
          {phoneExpandedPost && (
            <PostEditorBody
              key={phoneExpandedPost.id}
              layout="phone"
              phone={{
                onBack: () => setExpandedId(null),
                subtitle: `${clienteNome || '—'} · ${card.workflow.titulo}`,
                clientName: clienteNome,
                saving: savingIds.has(phoneExpandedPost.id!),
                menuActions: phoneMenuActions(phoneExpandedPost),
                sendToClient: {
                  count: readyToSend,
                  sending: isSending,
                  onSend: handleSendToCliente,
                },
                autoSchedule: offerAutoSchedule(phoneExpandedPost)
                  ? {
                      needsDate: !isEligibleToScheduleNow(phoneExpandedPost.scheduled_at),
                      onClick: () => maybeNudge(phoneExpandedPost),
                    }
                  : null,
                processEvents: processEvents.filter((e) => e.post_id === phoneExpandedPost.id),
              }}
              post={phoneExpandedPost}
              templateId={card.workflow.template_id}
              workflowId={workflowId}
              clienteId={clienteId}
              clientePosts={clientePosts}
              isExpanded
              approvals={approvals.filter((a) => a.post_id === phoneExpandedPost.id)}
              mediaNotes={mediaNotesFor(phoneExpandedPost.id)}
              statusEvents={statusEvents.filter((e) => e.post_id === phoneExpandedPost.id)}
              editSuggestion={
                editSuggestions.find((s) => s.post_id === phoneExpandedPost.id) ?? null
              }
              membros={membros}
              replyText={replyText[phoneExpandedPost.id!] || ''}
              sendingReply={sendingReply === phoneExpandedPost.id}
              commentThreads={commentThreads.filter((t) => t.post_id === phoneExpandedPost.id)}
              currentUserId={user?.id}
              currentUserRole={role}
              canManageAutomations={canManageAutomations}
              canRequestMaterial={canRequestMaterial}
              workspaceUsers={workspaceUsers}
              hasInstagramAccount={hasInstagramAccount}
              igAccountStatus={igAccountStatus}
              hasActiveTikTokAccount={hasActiveTikTokAccount}
              ttAccountStatus={ttAccountStatus}
              onFieldChange={(field, value) =>
                handleFieldChange(phoneExpandedPost.id!, field, value)
              }
              onPatch={(patch) => savePatch(phoneExpandedPost.id!, patch)}
              onContentUpdate={(json, plain) => scheduleContentSave(phoneExpandedPost, json, plain)}
              onReplyChange={(text) =>
                setReplyText((prev) => ({ ...prev, [phoneExpandedPost.id!]: text }))
              }
              onReplySend={() => handleReply(phoneExpandedPost.id!)}
              onRefresh={refresh}
              onCreateComment={handleCreateComment}
              onSaveCaption={handleSaveCaption}
              onReplyToComment={handleReplyToComment}
              onResolveThread={handleResolveThread}
              onReopenThread={handleReopenThread}
              onEditComment={handleEditComment}
              onDeleteComment={handleDeleteComment}
              editorVersion={editorVersions[phoneExpandedPost.id!] ?? 0}
              onAcceptSuggestion={handleAcceptSuggestion}
              onRejectSuggestion={handleRejectSuggestion}
              focusRequest={phoneExpandedPost.id === initialPostId ? focusRequest : 0}
              onDiscussaoFocused={
                phoneExpandedPost.id === initialPostId ? onDiscussaoFocused : undefined
              }
            />
          )}
        </PhoneEditorScreen>
      )}

      <AlertDialog
        open={!!pendingDeleteId}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('workflowDrawer.removePostTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('workflowDrawer.removePostDesc')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPendingDeleteId(null)}>
              {t('actions.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeletePost}>{t('actions.delete')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirmation dialog for editing approved posts */}
      <AlertDialog
        open={!!pendingEditPost}
        onOpenChange={(open) => {
          if (!open) handleCancelEdit();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('workflowDrawer.approvedPostTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('workflowDrawer.editApprovedDesc')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={handleCancelEdit}>{t('actions.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmEdit}>
              {t('workflowDrawer.confirmEdit')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirmation dialog for changing status of approved posts */}
      <AlertDialog
        open={!!pendingStatusChange}
        onOpenChange={(open) => {
          if (!open) setPendingStatusChange(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('workflowDrawer.approvedPostTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('workflowDrawer.statusApprovedDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPendingStatusChange(null)}>
              {t('actions.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmStatusChange}>
              {t('actions.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {moveGuardDialog}

      <AutoSchedulePromptDialog
        post={nudgePost}
        onClose={() => setNudgePost(null)}
        onScheduled={() => {
          setNudgePost(null);
          refresh();
        }}
      />

      <AutoScheduleBatchDialog
        workflowId={batchScheduleWfId}
        tiktokFeatureEnabled={tiktokEnabled}
        // Computado fresco aqui: `card` é uma prop estável deste drawer (um só
        // fluxo por vida do componente), então não precisa de um estado próprio
        // para carregar o booleano até o render, ao contrário de KanbanView e
        // EntregasTab (board com vários cards).
        isFinalApprovalCycle={isFinalClientApprovalCycle(card.allEtapas)}
        onClose={() => setBatchScheduleWfId(null)}
        onScheduled={() => {
          setBatchScheduleWfId(null);
          refresh();
        }}
      />

      <AlertDialog
        open={!!pendingRejectSuggestionId}
        onOpenChange={(open) => {
          if (!open) setPendingRejectSuggestionId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('workflowDrawer.rejectSuggestionTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('workflowDrawer.rejectSuggestionDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPendingRejectSuggestionId(null)}>
              {t('actions.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction onClick={confirmRejectSuggestion}>
              {t('workflowDrawer.reject')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirmation dialog for "Enviar ao cliente" from the selection bar */}
      <AlertDialog
        open={!!sendSelectedTarget}
        onOpenChange={(open) => {
          if (!open) setSendSelectedTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('workflowDrawer.sendSelectedTitle', { count: sendSelectedTarget?.length ?? 0 })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('workflowDrawer.sendSelectedDesc', { count: sendSelectedTarget?.length ?? 0 })}
              {sendSelectedTarget && selectedPostIds.size > sendSelectedTarget.length
                ? ` ${t('workflowDrawer.alreadySent', {
                    count: selectedPostIds.size - sendSelectedTarget.length,
                  })}`
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('actions.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmSendSelected}>
              {t('shared.sendToClient')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirmation dialog for desmembrar do fluxo (single post or bulk selection) */}
      {detachTarget && (
        <DetachPostsDialog
          open
          onClose={() => setDetachTarget(null)}
          card={card}
          posts={detachTarget.map((id) => ({
            id,
            titulo: posts.find((p) => p.id === id)?.titulo ?? null,
          }))}
          isTotalSelection={isTotalDetachSelection}
          keepStepsEnabled={keepStepsEnabled}
          onDetachedWithoutProcess={handleDetachedWithoutProcess}
          onDetachedKeepingProcess={handleDetachedKeepingProcess}
        />
      )}

      <MovePostsToFluxoDialog
        open={!!moveTarget}
        onClose={() => setMoveTarget(null)}
        postIds={moveTarget ?? []}
        sourceWorkflow={card.workflow}
        sourceEtapas={card.allEtapas}
        isTotalSelection={(moveTarget?.length ?? 0) === posts.length}
        onMoved={handleMoved}
      />

      <DuplicateDialog
        target={duplicateTarget}
        onClose={() => setDuplicateTarget(null)}
        onDuplicated={(newId) => {
          refresh();
          setExpandedId(newId);
          setScrollTargetId(newId);
          toast.success(t('workflowDrawer.duplicated'));
        }}
      />
    </>
  );
}

// ── Sortable post row ─────────────────────────────────────────────────────────

interface SortablePostItemProps {
  post: WorkflowPost & { property_values?: PostPropertyValue[] };
  hubUrl?: string;
  templateId: number | null | undefined;
  workflowId: number;
  clienteId: number;
  clientePosts: ClientePost[];
  isExpanded: boolean;
  isSaving: boolean;
  approvals: PostApproval[];
  mediaNotes: MediaNotesBinding;
  statusEvents: PostStatusEvent[];
  processEvents: PostProcessEvent[];
  editSuggestion: PostEditSuggestion | null;
  /** Client references on this post (Hub uploads and links), for the collapsed-row badge. */
  referenceCount: number;
  material: MaterialBadgeData | null;
  membros: Membro[];
  replyText: string;
  sendingReply: boolean;
  commentThreads: CommentThreadWithComments[];
  /** Discussion total and unread count for this post (get_post_discussao_nao_lidas). */
  discussao?: DiscussaoNaoLidas;
  currentUserId?: string;
  currentUserRole: 'owner' | 'admin' | 'agent';
  canManageAutomations: boolean;
  workspaceUsers: { id: string; nome: string; avatar_url: string }[];
  hasMedia: boolean;
  hasInstagramAccount: boolean;
  igAccountStatus: { revoked: boolean; expired: boolean; canPublish: boolean } | null;
  hasActiveTikTokAccount: boolean;
  ttAccountStatus: { revoked: boolean; expired: boolean } | null;
  isSelected: boolean;
  onSelectChange: (checked: boolean) => void;
  onDetachRequest: () => void;
  onMoveRequest: () => void;
  /** "Duplicar post". Ausente quando o usuário não pode editar entregas. */
  onDuplicateRequest?: () => void;
  onToggle: () => void;
  onDelete: () => void;
  onFieldChange: (field: keyof WorkflowPost, value: unknown) => void | Promise<unknown>;
  onPatch: (patch: Partial<WorkflowPost>) => Promise<boolean>;
  onContentUpdate: (json: Record<string, unknown>, plain: string) => void;
  onReplyChange: (text: string) => void;
  onReplySend: () => void;
  onRefresh: () => void;
  onCreateComment: (
    postId: number,
    quotedText: string,
    comment: string,
    anchor?: CommentAnchor,
  ) => Promise<number>;
  onSaveCaption: (postId: number, text: string, anchors: CaptionAnchorPatch[]) => Promise<void>;
  onReplyToComment: (threadId: number, content: string) => Promise<void>;
  onResolveThread: (threadId: number) => Promise<void>;
  onReopenThread: (threadId: number) => Promise<void>;
  onEditComment: (commentId: number, content: string) => Promise<void>;
  onDeleteComment: (commentId: number, threadId: number) => Promise<void>;
  editorVersion: number;
  onAcceptSuggestion: (
    suggestion: PostEditSuggestion,
    fields: SuggestionField[],
    acknowledged: SuggestionField[],
  ) => void;
  onRejectSuggestion: (id: number) => void;
  /** True quando este post passou os gates do aviso de agendamento
   *  automático (spec peça 3). Calculado pelo drawer, não pela linha. */
  showAutoScheduleBadge: boolean;
  /** Abre o aviso para este post. */
  onAutoScheduleClick: () => void;
  /** Set only on phones (< 768px): the trigger row becomes FluxoPhonePostRow in this mode. */
  phoneListMode?: FluxoPhoneListMode;
  focusRequest?: number;
  onDiscussaoFocused?: () => void;
}

function SortablePostItem({
  post,
  hubUrl,
  templateId,
  workflowId,
  clienteId,
  clientePosts,
  isExpanded,
  isSaving,
  approvals,
  mediaNotes,
  statusEvents,
  processEvents,
  editSuggestion,
  referenceCount,
  material,
  membros,
  replyText,
  sendingReply,
  commentThreads,
  discussao,
  currentUserId,
  currentUserRole,
  canManageAutomations,
  workspaceUsers,
  hasMedia,
  hasInstagramAccount,
  igAccountStatus,
  hasActiveTikTokAccount,
  ttAccountStatus,
  isSelected,
  onSelectChange,
  onDetachRequest,
  onMoveRequest,
  onDuplicateRequest,
  onToggle,
  onDelete,
  onFieldChange,
  onPatch,
  onContentUpdate,
  onReplyChange,
  onReplySend,
  onRefresh,
  onCreateComment,
  onSaveCaption,
  onReplyToComment,
  onResolveThread,
  onReopenThread,
  onEditComment,
  onDeleteComment,
  editorVersion,
  onAcceptSuggestion,
  onRejectSuggestion,
  showAutoScheduleBadge,
  onAutoScheduleClick,
  phoneListMode,
  focusRequest,
  onDiscussaoFocused,
}: SortablePostItemProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: post.id!,
  });

  const { t } = useTranslation('workflows');
  const statusRegistry = useStatusRegistry();

  // Translate only: rows differ in height (expanded vs collapsed), and a scale would stretch them.
  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const isExternallyVisible = isVisibleToClient(post.status);
  const discussaoBadge = discussaoTriggerBadge(discussao);

  // Publish date shown in the collapsed row: once a post is actually live the real
  // published_at wins, otherwise fall back to the scheduled "Data de postagem".
  const publishIso = post.published_at || post.scheduled_at || null;
  const isPublished = post.published_at != null;

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-post-id={post.id}
      className={`drawer-post-item${isExpanded ? ' expanded' : ''}`}
    >
      {/* Accordion trigger */}
      {phoneListMode ? (
        <FluxoPhonePostRow
          post={post}
          mode={phoneListMode}
          hubUrl={hubUrl}
          isExpanded={isExpanded}
          isSaving={isSaving}
          isSelected={isSelected}
          hasMedia={hasMedia}
          editSuggestion={editSuggestion}
          referenceCount={referenceCount}
          discussaoBadge={discussaoBadge}
          approvals={approvals}
          statusEvents={statusEvents}
          processEvents={processEvents}
          showAutoScheduleBadge={showAutoScheduleBadge}
          onAutoScheduleClick={onAutoScheduleClick}
          dragHandleProps={{ ...attributes, ...listeners }}
          onToggle={onToggle}
          onSelectChange={onSelectChange}
          onDuplicateRequest={onDuplicateRequest}
          onMoveRequest={onMoveRequest}
          onDetachRequest={onDetachRequest}
          onDelete={onDelete}
        />
      ) : (
        <div className="drawer-post-trigger" onClick={onToggle}>
          <div className="drawer-post-trigger-left">
            <Checkbox
              className="drawer-post-select-checkbox"
              checked={isSelected}
              onCheckedChange={(checked) => onSelectChange(checked === true)}
              onClick={(e) => e.stopPropagation()}
              aria-label={t('workflowDrawer.selectPostAria', {
                title: post.titulo || t('workflowDrawer.postUntitledLower'),
              })}
            />
            <span
              className="drawer-drag-handle"
              {...attributes}
              {...listeners}
              onClick={(e) => e.stopPropagation()}
            >
              <GripVertical className="h-4 w-4" />
            </span>
            {isExpanded ? (
              <ChevronDown className="h-4 w-4 drawer-post-chevron" />
            ) : (
              <ChevronRight className="h-4 w-4 drawer-post-chevron" />
            )}
            <span className="post-tipo-badge">{TIPO_LABELS[postFormat(post)]}</span>
            <span
              className={`drawer-post-visibility${isExternallyVisible ? ' is-visible' : ''}`}
              title={
                isExternallyVisible
                  ? VISIBILITY_BADGE_LABEL.visible
                  : VISIBILITY_BADGE_LABEL.internal
              }
              aria-label={
                isExternallyVisible
                  ? VISIBILITY_BADGE_LABEL.visible
                  : VISIBILITY_BADGE_LABEL.internal
              }
            >
              {isExternallyVisible ? (
                <Eye className="h-3.5 w-3.5" />
              ) : (
                <EyeOff className="h-3.5 w-3.5" />
              )}
            </span>
            <span className="drawer-post-titulo">{post.titulo || t('shared.postUntitled')}</span>
            {hasMedia && (
              <span className="drawer-post-media-badge" title={t('workflowDrawer.mediaAttached')}>
                <ImageIcon className="h-3.5 w-3.5" />
              </span>
            )}
            {editSuggestion && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold rounded bg-amber-100 text-amber-800">
                {t('workflowDrawer.pendingSuggestion')}
              </span>
            )}
            {material && <MaterialBadge {...material} />}
            {referenceCount > 0 && (
              <Badge
                variant="info"
                size="sm"
                className="inline-flex items-center gap-1"
                title={t('workflowDrawer.referencesTitle')}
              >
                <Paperclip className="h-3 w-3" aria-hidden="true" />
                {t('workflowDrawer.references', { count: referenceCount })}
              </Badge>
            )}
            {discussaoBadge && (
              <span
                className={`drawer-post-comment-badge${discussaoBadge.unread ? ' drawer-post-comment-badge--unread' : ''}`}
                role="img"
                title={discussaoBadge.label}
                aria-label={discussaoBadge.label}
              >
                <MessageSquare className="h-3 w-3" aria-hidden="true" />
                {discussaoBadge.count}
              </span>
            )}
          </div>
          <div className="drawer-post-trigger-right" onClick={(e) => e.stopPropagation()}>
            {isSaving && (
              <span className="drawer-saving-indicator">{t('workflowDrawer.saving')}</span>
            )}
            <PostTimelinePopover
              post={post}
              events={statusEvents}
              approvals={approvals}
              processEvents={processEvents}
            />
            {publishIso ? (
              <span
                className="drawer-post-date"
                title={t(
                  isPublished ? 'workflowDrawer.publishedAt' : 'workflowDrawer.scheduledFor',
                  {
                    date: formatPostDateFull(publishIso),
                  },
                )}
              >
                {formatPostDate(publishIso)}
              </span>
            ) : (
              <span className="drawer-post-date drawer-post-date--empty">
                {t('workflowDrawer.toBeDefined')}
              </span>
            )}
            <PostStatusChip post={post} registry={statusRegistry} />
            <OpenNotesBadge approvals={approvals} notes={mediaNotes.notes} />
            {showAutoScheduleBadge && (
              <AutoScheduleBadge
                onClick={onAutoScheduleClick}
                needsDate={!isEligibleToScheduleNow(post.scheduled_at)}
              />
            )}
            <CopyPostLinkButton hubUrl={hubUrl} postId={post.id!} />
            <button
              className="drawer-delete-btn"
              onClick={onDelete}
              title={t('workflowDrawer.removePost')}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="drawer-kebab-btn" title={t('workflowDrawer.moreActions')}>
                  <MoreVertical className="h-3.5 w-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => copyAppLink(`/entregas?post=${post.id}`)}>
                  <Copy className="h-3.5 w-3.5" />
                  {t('workflowDrawer.copyPostLink')}
                </DropdownMenuItem>
                {onDuplicateRequest && (
                  // Com um save de conteúdo pendente ou em voo a cópia sairia sem a edição.
                  <DropdownMenuItem onClick={onDuplicateRequest} disabled={isSaving}>
                    <CopyPlus className="h-3.5 w-3.5" />
                    {t('workflowDrawer.duplicatePost')}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={onMoveRequest}>
                  {t('shared.moveToOtherFlow')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onDetachRequest}>
                  {t('shared.detachFromFlow')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      )}

      {/* Accordion content */}
      <PostEditorBody
        post={post}
        templateId={templateId}
        workflowId={workflowId}
        clienteId={clienteId}
        clientePosts={clientePosts}
        isExpanded={isExpanded}
        approvals={approvals}
        mediaNotes={mediaNotes}
        statusEvents={statusEvents}
        editSuggestion={editSuggestion}
        membros={membros}
        replyText={replyText}
        sendingReply={sendingReply}
        commentThreads={commentThreads}
        currentUserId={currentUserId}
        currentUserRole={currentUserRole}
        canManageAutomations={canManageAutomations}
        workspaceUsers={workspaceUsers}
        hasInstagramAccount={hasInstagramAccount}
        igAccountStatus={igAccountStatus}
        hasActiveTikTokAccount={hasActiveTikTokAccount}
        ttAccountStatus={ttAccountStatus}
        onFieldChange={onFieldChange}
        onPatch={onPatch}
        onContentUpdate={onContentUpdate}
        onReplyChange={onReplyChange}
        onReplySend={onReplySend}
        onRefresh={onRefresh}
        onCreateComment={onCreateComment}
        onSaveCaption={onSaveCaption}
        onReplyToComment={onReplyToComment}
        onResolveThread={onResolveThread}
        onReopenThread={onReopenThread}
        onEditComment={onEditComment}
        onDeleteComment={onDeleteComment}
        editorVersion={editorVersion}
        onAcceptSuggestion={onAcceptSuggestion}
        onRejectSuggestion={onRejectSuggestion}
        focusRequest={focusRequest}
        onDiscussaoFocused={onDiscussaoFocused}
      />
    </div>
  );
}
