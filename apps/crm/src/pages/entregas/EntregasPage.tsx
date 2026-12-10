import { i18n } from '@mesaas/i18n';
import { useTranslation } from 'react-i18next';
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Plus,
  LayoutGrid,
  Info,
  BarChart2,
  Calendar,
  List,
  Columns,
  Archive,
  BookOpen,
  Search,
  Route,
  CircleDashed,
  ListChecks,
  Table2,
  CircleHelp,
  PlayCircle,
  ChevronDown,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageSkeleton, type PageSkeletonBody } from '@/components/ui/skeletons';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { useAuth } from '@/context/AuthContext';
import { useWorkspaceLimits } from '@/hooks/useWorkspaceLimits';
import { useEntitlements } from '@/hooks/useEntitlements';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { usePageToolbar } from '@/components/layout/PageToolbarContext';
import { startEntregasTour, tourStorageKey } from './tour/entregasTour';
import { shouldAutoStartTour } from './tour/tourGating';
import { shouldShowExample } from './tour/exampleGate';
import { ComoFuncionaPanel, explainerStorageKey } from './components/ComoFuncionaPanel';
import { useEntregasData, type BoardCard } from './hooks/useEntregasData';
import { EntregasFilters, type FilterState, type StatusFilter } from './components/EntregasFilters';
import {
  EditWorkflowModal,
  TemplatesModal,
  RecurringWorkflowDialog,
} from './components/WorkflowModals';
import { NewWorkflowWizard } from './wizard/NewWorkflowWizard';
import { NewAvulsoDialog } from './components/NewAvulsoDialog';
import { DuplicateDialog, type DuplicateTarget } from './components/DuplicateDialog';
import { KanbanView } from './views/KanbanView';
import { ChartView } from './views/ChartView';
import { CalendarView } from './views/CalendarView';
import { ListView } from './views/ListView';
import { PostsKanbanView } from './views/PostsKanbanView';
import { PostsListView } from './views/PostsListView';
import { ConcludedView } from './views/ConcludedView';
import { MinhaFilaView } from './views/MinhaFilaView';
import { LinhaEditorialView } from './linha/LinhaEditorialView';
import { buildMinhaFila, EMPTY_FILA, type FilaOrdem } from './minhaFila';
import { useCurrentMembro } from '@/hooks/useCurrentMembro';
import { useStatusRegistry } from '@/hooks/useStatusRegistry';
import { useOverlayHistoryEntry } from '@/hooks/useOverlayHistoryEntry';
import { WorkflowDrawer } from './components/WorkflowDrawer';
import { StandalonePostDrawer } from './components/StandalonePostDrawer';
import { SemProcessoSection } from './components/SemProcessoSection';
import { ApplyProcessDialog } from './components/ApplyProcessDialog';
import { ModeToggle, type EntregasMode } from './components/ModeToggle';
import { EntidadeToggle } from './components/EntidadeToggle';
import { ListToolbar } from './components/ListToolbar';
import { ResponsaveisPanel } from './components/ResponsaveisPanel';
import { VistasTabs } from './components/VistasTabs';
import { BottomSheet } from '@/components/mobile/BottomSheet';
import { useWorkflowStageCommands } from './hooks/useWorkflowStageCommands';
import { usePostProcessCommands } from './hooks/usePostProcessCommands';
import { canConcluir } from './postProcessCommands';
import {
  PhoneBoardActionsContext,
  processTargetOf,
  type PhoneBoardActions,
} from './phone/boardActions';
import { EntregasPhoneHeader } from './phone/EntregasPhoneHeader';
import { PhoneFiltersSheet, activeFilterChips, clearedFilters } from './phone/PhoneFiltersSheet';
import { countActiveFilters } from './components/EntregasFilters';
import './phone/entregasPhone.css';
import { FilaMembroPicker } from './components/FilaMembroPicker';
import { FilaOrdemPicker } from './components/FilaOrdemPicker';
import { useActivePosts } from './hooks/useActivePosts';
import { useMaterialSummary } from './hooks/useMaterialSummary';
import { MaterialSummaryContext } from './materialContext';
import { selectSemProcessoPosts, productionFiltersActive, SEM_PROCESSO_LIMIT } from './semProcesso';
import { useOpenParam } from '../../hooks/useOpenParam';
import { filterActivePosts, filterBoardCards, withoutPostados } from './boardFilters';
import { postStageOf, postResponsavelIdOf } from './postStage';
import { countByResponsavel } from './listGrouping';
import { matchesPostEntityFilters } from './entityFilters';
import { filtersToReveal } from './revealFilters';
import type { PostEntity } from './boardEntity';
import { isOutsideClientScope } from '@/lib/permissions';
import { nextApprovalAwaited } from './autoScheduleNudge';
import {
  DEFAULT_LIST_GROUP_BY,
  LIST_GROUP_BYS,
  parseEntregasQuery,
  serializeEntregasQuery,
  type ActiveView,
  type EntidadeFilter,
  type ListGroupBy,
} from './viewQuery';
import {
  loadLastMode,
  persistLastMode,
  loadBoardColumnSorts,
  persistBoardColumnSort,
  loadLastEntidade,
  persistLastEntidade,
  loadFilaOrdem,
  persistFilaOrdem,
  hasLastMode,
  loadListGroupBy,
  persistListGroupBy,
} from './entregasPrefs';
import type { BoardColumnSort } from './postsBoardOrder';
import {
  duplicateWorkflow,
  getStandalonePost,
  getDeadlineInfo,
  removeWorkflow,
  removeWorkflowPost,
  type ActivePost,
  type ScheduledPost,
  type Workflow,
  type WorkflowEtapa,
} from '../../store';
import { captureEvent } from '@/lib/analytics';

/** Labels resolve at render (`entregasPage.views.<id>`). */
const VIEW_TABS: { id: ActiveView; icon: React.ReactNode }[] = [
  { id: 'kanban', icon: <Columns className="h-3.5 w-3.5" /> },
  { id: 'chart', icon: <BarChart2 className="h-3.5 w-3.5" /> },
  { id: 'calendar', icon: <Calendar className="h-3.5 w-3.5" /> },
  { id: 'list', icon: <List className="h-3.5 w-3.5" /> },
  { id: 'linha', icon: <Table2 className="h-3.5 w-3.5" /> },
  { id: 'fila', icon: <ListChecks className="h-3.5 w-3.5" /> },
  { id: 'concluded', icon: <Archive className="h-3.5 w-3.5" /> },
];

/** Mês corrente no formato `YYYY-MM` (o `mes` da URL da Linha editorial). */
function currentMonthKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const EMPTY_POST_ENTITIES: PostEntity[] = [];
const EMPTY_CARDS: BoardCard[] = [];
const EMPTY_ETAPA_MAP: Map<number, string> = new Map();
const EMPTY_POST_ENTITY_MAP: Map<number, PostEntity> = new Map();
const EMPTY_COUNTS: ReadonlyMap<number, number> = new Map();

export default function EntregasPage() {
  const { t } = useTranslation('entregas');
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  // Frozen at mount, same as initialQuery below: the sync effect eventually writes
  // `mode` back into the URL for a non-default mode, so reading this as a plain
  // (non-ref) value would flip once that happens and re-seed from the URL forever.
  const hadModeParam = useRef(searchParams.has('mode')).current;
  const hadEntidadeParam = useRef(searchParams.has('entidade')).current;
  const hadAgruparParam = useRef(searchParams.has('agrupar')).current;
  // Parsed exactly once: the URL is only an INPUT at mount time; afterwards the
  // page state is the source of truth and the sync effect below writes it back.
  const initialQuery = useRef(parseEntregasQuery(searchParams)).current;

  // contaId is needed by the mode-seeding below, so useAuth is read up front
  // (its own state, tourDone/explainerOpen, is still set up further down).
  const { profile, can, membership } = useAuth();
  // Acesso por cliente: on a restricted member's own post in a client outside their
  // scope, apply_post_process is allowed but remove_post_process is refused.
  const canRemoveProcess = useCallback(
    (entity: PostEntity) =>
      !isOutsideClientScope(
        membership,
        entity.process.post.cliente_id,
        entity.process.post.cliente_nome,
      ),
    [membership],
  );
  const canDuplicate = can('entregas', 'editar') === true;
  const contaId = profile?.active_workspace_id ?? profile?.conta_id ?? 'unknown';

  // Processos individuais de produção (spec 2026-09-10). Ships dark.
  const { features } = useWorkspaceLimits();
  // Duas verdades (spec §11, PO 2026-09-11): `postProcessesEnabled` é a flag do
  // plano e gate SÓ criação (Aplicar processo, Manter etapas, seção Sem
  // processo). `postProcessesVisible` (hook) = flag OU processo existente, e
  // gate tudo que é exibição e operação de processos existentes.
  const postProcessesEnabled = features?.feature_post_processes === true;

  // Aviso de agendamento automático (spec 2026-09-17): schedulingEnabled é o
  // gate incondicional (feature_post_scheduling); tiktokEnabled é o gate
  // ADICIONAL só para post tiktok/both (decisão 5 da spec).
  const schedulingEnabled = features?.feature_post_scheduling === true;
  const tiktokEnabled = features?.feature_tiktok === true;
  // Plataformas por fluxo (P2): chips por destino no card. Dark por plano.
  const multiplatformEnabled = features?.feature_multiplatform === true;
  // Linha editorial (spec 2026-10-26): a aba some com a flag desligada. `features` é null
  // enquanto os limites carregam, então só `features != null` autoriza o fallback.
  const linhaEnabled = features?.feature_linha_editorial === true;
  const viewTabs = useMemo(
    () =>
      (linhaEnabled ? VIEW_TABS : VIEW_TABS.filter((tab) => tab.id !== 'linha')).map((tab) => ({
        ...tab,
        label: t(`entregasPage.views.${tab.id}`),
      })),
    [linhaEnabled, t],
  );

  const { isAtLimit } = useEntitlements();

  const [activeView, setActiveView] = useState<ActiveView>(initialQuery.view);
  // Mês da Linha editorial (`YYYY-MM`); vazio = mês corrente. Só vale na vista 'linha'.
  const [linhaMes, setLinhaMes] = useState<string>(initialQuery.mes ?? '');
  // Link ou vista salva com view=linha e a flag desligada cai no Kanban, mas só depois que
  // `features` resolve: durante o carregamento o link não pode "quicar" para o Kanban.
  useEffect(() => {
    if (features != null && !linhaEnabled && activeView === 'linha') setActiveView('kanban');
  }, [features, linhaEnabled, activeView]);
  const [filters, setFilters] = useState<FilterState>(initialQuery.filters);
  const [concludedClientSearch, setConcludedClientSearch] = useState('');
  const [listSort, setListSort] = useState<{ column: string; direction: 'asc' | 'desc' }>({
    column: 'titulo',
    direction: 'asc',
  });
  const [newWorkflowOpen, setNewWorkflowOpen] = useState(false);
  // Deep link do guia de primeiros passos: ?novo-fluxo=1 abre o wizard direto.
  useOpenParam('novo-fluxo', () => setNewWorkflowOpen(true));
  // Template preselected by the board's quick-add button; null = normal wizard.
  const [quickAddTemplateId, setQuickAddTemplateId] = useState<number | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [editCard, setEditCard] = useState<BoardCard | null>(null);
  const [drawerCard, setDrawerCard] = useState<BoardCard | null>(null);
  const [recurringWfId, setRecurringWfId] = useState<number | null>(null);
  // Confirmações do kebab dos cards do quadro de Fluxos (spec §4): excluir
  // fluxo e excluir post. "Encerrar processo" NÃO passa por aqui -- o kebab
  // chama commands.remover do usePostProcessCommands direto no KanbanView,
  // que já tem o diálogo, o tratamento de revisão obsoleta e a invalidação.
  const [deleteWorkflowTarget, setDeleteWorkflowTarget] = useState<BoardCard | null>(null);
  const [deletePostTarget, setDeletePostTarget] = useState<PostEntity | null>(null);
  const [duplicateTarget, setDuplicateTarget] = useState<DuplicateTarget | null>(null);
  // One page-wide mode: flipping Fluxos/Publicações persists across Kanban,
  // Calendário and Lista. An explicit ?mode= in the URL wins; with no ?mode=
  // param, it seeds from the conta's last-used mode.
  const [mode, setMode] = useState<EntregasMode>(() =>
    hadModeParam ? initialQuery.mode : loadLastMode(contaId),
  );
  // Filtro de entidade do quadro de Fluxos (spec §4.1). URL vence a preferência
  // local; sem as duas, quem já usou Entregas neste navegador começa em Fluxos e
  // quem nunca usou começa em Todos. Só é consumido através de effectiveEntidade.
  const [entidade, setEntidade] = useState<EntidadeFilter>(() => {
    if (hadEntidadeParam) return initialQuery.entidade;
    return loadLastEntidade(contaId) ?? (hasLastMode(contaId) ? 'fluxos' : 'todos');
  });
  // "Agrupar por" da Lista: `agrupar=` na URL vence a preferência da conta; sem
  // as duas, prazo. Mesmo esquema do modo (hadModeParam / loadLastMode).
  const [listGroupBy, setListGroupBy] = useState<ListGroupBy>(() =>
    hadAgruparParam && initialQuery.view === 'list'
      ? initialQuery.listGroupBy
      : (loadListGroupBy(contaId) ?? DEFAULT_LIST_GROUP_BY),
  );
  // Lista de Publicações: postados ficam ocultos até o botão da barra (ou
  // `postados=1` na URL) os mostrar. Sem preferência salva: o padrão é ocultar.
  const [showPostados, setShowPostados] = useState(initialQuery.showPostados);
  // Painel Responsáveis da Lista: aside ao lado da tabela a partir de 901px
  // (mesmo breakpoint da barra de filtros), Sheet de baixo abaixo disso.
  const [responsaveisOpen, setResponsaveisOpen] = useState(false);
  // Botão "Responsáveis" da barra da Lista: recebe o foco de volta quando o X do
  // aside fecha o painel (closeResponsaveisAside).
  const responsaveisToggleRef = useRef<HTMLButtonElement>(null);
  const isDesktop = useIsDesktop(901);
  // Layout de celular (abaixo de 768px, PLAN C3): cabeçalho, filtros e painéis
  // próprios. 768-900 segue com os Sheets de baixo do layout compacto.
  const isPhone = !useIsDesktop(768);
  const [phoneFiltersOpen, setPhoneFiltersOpen] = useState(false);
  const [phoneExplainerOpen, setPhoneExplainerOpen] = useState(false);
  const phoneFiltersButtonRef = useRef<HTMLButtonElement>(null);
  // Cruzar o breakpoint com o painel aberto montaria o Sheet já aberto (ou
  // sumiria com o aside): fecha e deixa o usuário reabrir no layout novo.
  useEffect(() => {
    setResponsaveisOpen(false);
  }, [isDesktop, isPhone]);
  // Minha fila (spec 2026-09-23): membro escolhido EXPLICITAMENTE no seletor
  // ou vindo de `?membro=`. null = "o próprio usuário", que é o que uma URL ou
  // vista salva sem `membro=` significa para quem a abre. O id efetivo é
  // `filaMembroId` abaixo; a reconciliação com a lista de membros roda só
  // depois de ['membros'] resolver (efeito após useEntregasData).
  const [filaMembro, setFilaMembro] = useState<number | null>(initialQuery.filaMembro);
  const {
    membro: currentMembro,
    isPending: membrosPending,
    isSuccess: membrosReady,
    isError: membrosError,
  } = useCurrentMembro();
  const currentMembroId = currentMembro?.id ?? null;
  const filaMembroId = filaMembro ?? currentMembroId;
  // Eixo das seções da fila: preferência por conta, fora da URL e das vistas salvas.
  const [filaOrdem, setFilaOrdemState] = useState<FilaOrdem>(() => loadFilaOrdem(contaId));
  const setFilaOrdem = useCallback(
    (ordem: FilaOrdem) => {
      setFilaOrdemState(ordem);
      persistFilaOrdem(contaId, ordem);
      captureEvent('minha_fila_ordem_changed', { ordem });
    },
    [contaId],
  );
  const registry = useStatusRegistry();
  const [drawerInitialPostId, setDrawerInitialPostId] = useState<number | null>(null);
  // Post avulso (fora de fluxo) currently open in the standalone slot below.
  const [standalonePostId, setStandalonePostId] = useState<number | null>(null);
  // `&discussao=1` deep link: the post whose team discussion the open drawer must scroll to
  // and focus. Cleared by the drawer once it handled it, so reopening the post by hand later
  // does not steal focus again. `discussaoNonce` counts such links and reaches the drawers
  // as `focusRequest`: a link to the post that is already open changes the counter, so the
  // open drawer expands the post and focuses again WITHOUT remounting (a remount would drop
  // the typed drafts and unsaved edits).
  const [discussaoFocusPostId, setDiscussaoFocusPostId] = useState<number | null>(null);
  const [discussaoNonce, setDiscussaoNonce] = useState(0);
  const clearDiscussaoFocus = useCallback(() => setDiscussaoFocusPostId(null), []);
  const [newAvulsoOpen, setNewAvulsoOpen] = useState(false);
  // Template pré-vinculado quando NewAvulsoDialog é aberto a partir do "+ Novo ▾"
  // da coluna (spec §3, item "Post individual"). null = fluxo normal do "Post
  // avulso" do dropdown de cabeçalho, sem template.
  const [avulsoTemplateId, setAvulsoTemplateId] = useState<number | null>(null);
  // Post avulso alvo do diálogo "Aplicar processo" (Task 12), aberto a partir
  // de um card da seção Sem processo.
  const [applyTarget, setApplyTarget] = useState<ActivePost | null>(null);
  // Mesmo diálogo, aberto pelo NewAvulsoDialog quando o template pré-vinculado
  // tem modo_prazo != 'padrao' (exige input extra que o quick-add não coleta).
  const [manualApplyPost, setManualApplyPost] = useState<{
    id: number;
    titulo: string | null;
    cliente_id: number | null;
    templateId: number;
  } | null>(null);
  // ApplyProcessDialog chama onApplied() e DEPOIS onClose() no sucesso (outros
  // dois call sites dependem dessa ordem) -- sem esta flag, o fallback de
  // onClose (abrir Publicações) roda também depois de aplicar com sucesso e
  // sobrescreve o revealPostProcesses (Fluxos) que acabou de rodar.
  const manualApplyAppliedRef = useRef(false);
  // Desmembrar mantendo etapas / aplicar processo: aguarda a entidade aparecer
  // em `postEntities` (não filtrado) depois do refresh disparado por
  // revealPostProcesses, para então limpar filtros e abrir o drawer (spec §4.1).
  const [pendingReveal, setPendingReveal] = useState<{
    postIds: number[];
    openDrawer: boolean;
  } | null>(null);
  // Per-column sort mode for the Publicações board, remembered per conta.
  const [boardColumnSorts, setBoardColumnSorts] = useState<
    Partial<Record<string, BoardColumnSort>>
  >(() => loadBoardColumnSorts(contaId));
  const handleBoardColumnSortChange = useCallback(
    (columnKey: string, sort: BoardColumnSort) => {
      setBoardColumnSorts((prev) => ({ ...prev, [columnKey]: sort }));
      persistBoardColumnSort(contaId, columnKey, sort);
    },
    [contaId],
  );
  const {
    clientes,
    membros,
    templates,
    cards,
    postEntities,
    processByPostId,
    activePostProcessCount,
    postProcessesVisible,
    activeWorkflows,
    postsCounts,
    approvedPostsCounts,
    clearedClienteCounts,
    revisaoInternaCounts,
    awaitingClienteCounts,
    postResponsaveis,
    isLoading,
    isFetching,
    isPending: entregasPending,
    isError: entregasError,
    refresh,
  } = useEntregasData({ postProcessesEnabled });

  // Só valida `membro=<id>` com a lista carregada: antes disso `membros` é []
  // e todo deep link válido pareceria desconhecido. O próprio id vira null
  // (o serializador então omite `membro=`); id desconhecido idem. Com erro em
  // ['membros'] nada é reescrito.
  useEffect(() => {
    if (!membrosReady || filaMembro == null) return;
    if (filaMembro === currentMembroId || !membros.some((m) => m.id === filaMembro)) {
      setFilaMembro(null);
    }
  }, [membrosReady, filaMembro, currentMembroId, membros]);

  const templatesAtLimit = isAtLimit('max_workflow_templates', templates.length);

  // Sem processos visíveis (flag desligada E nenhum processo vigente): o quadro
  // é sempre o de fluxos, a URL não ganha ?entidade= e nenhuma chave nova entra
  // no localStorage.
  const effectiveEntidade: EntidadeFilter = postProcessesVisible ? entidade : 'fluxos';

  // Data de postagem só existe em Publicações: na Lista de Fluxos ela vale como
  // prazo, sem apagar a escolha (voltar a Publicações a traz de volta).
  const effectiveListGroupBy: ListGroupBy =
    listGroupBy === 'postagem' && mode !== 'publicacoes' ? DEFAULT_LIST_GROUP_BY : listGroupBy;
  const listGroupByOptions =
    mode === 'publicacoes' ? LIST_GROUP_BYS : LIST_GROUP_BYS.filter((g) => g !== 'postagem');

  // Same inline pattern as NotFoundPage: an app route, not one of the
  // manifest-driven public pages usePageMeta covers, so nothing else would set
  // the tab title and it would keep whatever the previous route left behind.
  // Restoring the prior title on unmount is what stops THIS page's title from
  // leaking into every other route the same way.
  useEffect(() => {
    const previousTitle = document.title;
    document.title = i18n.t('entregas:entregasPage.documentTitle');
    return () => {
      document.title = previousTitle;
    };
  }, []);

  // --- Onboarding tour + example board ---------------------------------------------------------
  // The persistence key is per-conta. `tourDone` is read once at mount from the current conta's
  // key; it is not recomputed if `contaId` changes within the same mount.
  const [tourDone, setTourDone] = useState(
    () => localStorage.getItem(tourStorageKey(contaId)) === 'true',
  );
  const [replayActive, setReplayActive] = useState(false);

  // The "Como funciona" panel. Open by default and dismissed per conta — unlike the
  // tour it does not wait for an empty board, because the model it explains is
  // exactly as opaque on a full one.
  const [explainerOpen, setExplainerOpen] = useState(
    () => localStorage.getItem(explainerStorageKey(contaId)) !== 'true',
  );

  const dismissExplainer = useCallback(() => {
    localStorage.setItem(explainerStorageKey(contaId), 'true');
    setExplainerOpen(false);
    captureEvent('entregas_explainer_dismissed');
  }, [contaId]);

  const reopenExplainer = useCallback(() => {
    setExplainerOpen(true);
    captureEvent('entregas_explainer_reopened');
  }, []);

  // One impression per mount that actually renders the panel.
  const explainerSeen = useRef(false);
  useEffect(() => {
    // No celular o painel não abre sozinho (vira uma folha sob demanda).
    if (!explainerOpen || isPhone || explainerSeen.current) return;
    explainerSeen.current = true;
    captureEvent('entregas_explainer_shown');
  }, [explainerOpen, isPhone]);

  // The example board stands in for a real board on an empty first visit, and comes back
  // temporarily during a replay. A board emptied by filters (but with real cards) shows the
  // plain "Nenhuma entrega" message instead — hence the unfiltered count, not filteredCards.
  // activeBoardCount is the single place to extend when the board gains new card kinds.
  const activeBoardCount = activeWorkflows.length + activePostProcessCount;
  const showExample = shouldShowExample({ activeBoardCount, tourDone, replayActive });

  const markTourDone = useCallback(() => {
    localStorage.setItem(tourStorageKey(contaId), 'true');
    setTourDone(true);
    setReplayActive(false);
  }, [contaId]);

  const launchTour = useCallback(() => {
    captureEvent('entregas_tour_started');
    // rAF: the data-tour anchors must be painted before driver.js queries for them.
    requestAnimationFrame(() =>
      startEntregasTour({
        onComplete: () => {
          captureEvent('entregas_tour_completed');
          markTourDone();
        },
        onDismiss: (step) => {
          captureEvent('entregas_tour_dismissed', { step });
          markTourDone();
        },
        postProcesses: postProcessesVisible,
      }),
    );
  }, [markTourDone, postProcessesVisible]);

  // Auto-start once on the first visit that shows the example board. Suppressed while the
  // new-workflow wizard is open (?novo-fluxo=1 deep link) so the two onboarding overlays
  // never stack. Reads the URL param directly (not just newWorkflowOpen state) because on a
  // warm TanStack Query cache this effect and useOpenParam's setNewWorkflowOpen(true) can fire
  // in the same effects flush, and this effect would otherwise still see the stale `false`.
  const autoStarted = useRef(false);
  const wizardOpenForTour = newWorkflowOpen || searchParams.get('novo-fluxo') === '1';
  useEffect(() => {
    if (
      !shouldAutoStartTour({
        isLoading,
        alreadyStarted: autoStarted.current,
        tourDone,
        showExample,
        wizardOpen: wizardOpenForTour,
        isPhone,
      })
    )
      return;
    autoStarted.current = true;
    launchTour();
  }, [isLoading, tourDone, showExample, wizardOpenForTour, launchTour, isPhone]);

  const handleReplay = () => {
    setReplayActive(true); // forces the example board back if the board is empty
    launchTour(); // replay does NOT clear localStorage; completing again just re-sets the flag
  };

  // Auto-open drawer when navigated with ?drawer=<workflowId>, optionally expanding a
  // single post with &post=<postId> (how a linked post in /mensagens is reached).
  // `workflowId: null` means the link arrived as `?post=<id>` alone (the universal
  // post deep-link form used by mentions, PostChip, todayAgenda etc.) -- which
  // post's workflow to actually match is only known after resolving it below.
  // State, not a ref: GlobalSearchTrigger is mounted globally and can fire a deep link while
  // the user is already on /entregas. `cards` keeps its identity across that navigation, so a
  // resolver keyed only on `cards` would never re-run and the link would silently do nothing.
  // Storing the pending target in state re-triggers the resolver below on every new link.
  const [pendingDeepLink, setPendingDeepLink] = useState<{
    workflowId: number | null;
    postId: number | null;
    /** Chegou aqui porque o `?drawer=` não casou com nenhum card. Se o post ainda
     *  estiver em um fluxo, não devolver ao resolvedor de cards (evita loop). */
    fromDrawerFallback?: boolean;
    /** Verdadeiro quando o alvo veio de um link real (`?drawer=`/`?post=`), direto ou
     *  via handoff do resolvedor de post. `onOpenWorkflow` ("mover posts para outro
     *  fluxo", abaixo) reaproveita este mesmo estado só para esperar o card do fluxo
     *  novo aparecer após o refetch -- sem esse marcador, o card ainda inexistente
     *  seria lido como "fluxo não encontrado" e a espera seria cancelada cedo demais. */
    fromUrl?: boolean;
    /** Definido junto com `fromDrawerFallback`: o `workflow_id` que já falhou no
     *  quadro. Se o post continuar apontando para ESTE fluxo na segunda consulta,
     *  é terminal -- mas se ele foi movido para outro fluxo (recurso "mover posts
     *  para outro fluxo"), vale mais uma tentativa nesse fluxo novo. */
    failedWorkflowId?: number;
    /** `&discussao=1`: after opening the post, land on its team discussion. */
    focusDiscussao?: boolean;
  } | null>(null);
  const drawerParam = searchParams.get('drawer');
  const postParam = searchParams.get('post');
  const discussaoParam = searchParams.get('discussao') === '1';
  useEffect(() => {
    // Drop only the transient params — the rest of the query is the shareable view state
    // and must survive. On mount the sync effect below runs in the same commit and wins;
    // this removal is what covers a navigation that leaves `currentQuery` unchanged.
    const consumeParams = () =>
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('drawer');
          next.delete('post');
          next.delete('discussao');
          return next;
        },
        { replace: true },
      );
    if (drawerParam) {
      const parsed = parseInt(drawerParam, 10);
      if (!isNaN(parsed)) {
        const parsedPost = postParam ? parseInt(postParam, 10) : NaN;
        setPendingDeepLink({
          workflowId: parsed,
          postId: isNaN(parsedPost) ? null : parsedPost,
          fromUrl: true,
          focusDiscussao: discussaoParam,
        });
        consumeParams();
      }
    } else if (postParam) {
      // `?post=` alone, no `?drawer=`: could be a post avulso (no workflow) or an
      // attached post reached through the universal `?post=` form -- resolved
      // asynchronously below via getStandalonePost.
      const parsedPost = parseInt(postParam, 10);
      if (!isNaN(parsedPost)) {
        setPendingDeepLink({
          workflowId: null,
          postId: parsedPost,
          fromUrl: true,
          focusDiscussao: discussaoParam,
        });
        consumeParams();
      }
    }
  }, [drawerParam, postParam, discussaoParam, setSearchParams]);

  // Keep the URL in sync with the shareable view state (view + mode + filters),
  // so any Entregas screen can be shared or bookmarked as-is.
  const activeMode: EntregasMode =
    activeView === 'kanban' || activeView === 'calendar' || activeView === 'list'
      ? mode
      : 'entregas';
  const currentQuery = serializeEntregasQuery({
    view: activeView,
    mode: activeMode,
    filaMembro: activeView === 'fila' ? filaMembro : null,
    listGroupBy: effectiveListGroupBy,
    showPostados,
    mes: activeView === 'linha' ? linhaMes : undefined,
    entidade:
      activeMode === 'entregas' && (activeView === 'kanban' || activeView === 'list')
        ? effectiveEntidade
        : 'fluxos',
    filters,
  });
  useEffect(() => {
    // `currentQuery` alone — the transient ?drawer=/?post= params are deliberately dropped.
    // They were previously carried over from `prev`, but `prev` is the render-time snapshot,
    // which still holds them even after the drawer effect above ran in the same commit. That
    // re-added them on every sync and pinned them in the URL, so every reload of a shared or
    // bookmarked link re-opened the drawer. The refs above already hold what was consumed.
    setSearchParams(new URLSearchParams(currentQuery), { replace: true });
  }, [currentQuery, setSearchParams]);
  // A phone sheet (filters, views menu) pushes a history entry, so a filter changed
  // while it is open replaces THAT entry's URL; closing it pops back to the entry
  // underneath, which still has the old query. Re-sync after a pop only, and only
  // when the URL really differs (a replace gets a new location.key too).
  const currentQueryRef = useRef(currentQuery);
  currentQueryRef.current = currentQuery;
  useEffect(() => {
    if (navigationType !== 'POP') return;
    const want = new URLSearchParams(currentQueryRef.current).toString();
    if (new URLSearchParams(location.search).toString() === want) return;
    setSearchParams(new URLSearchParams(want), { replace: true });
  }, [location.key, location.search, navigationType, setSearchParams]);

  // Both drawers share one history entry, so Back (the iOS edge swipe included) closes
  // the open drawer instead of leaving Entregas. One boolean on purpose: swapping one
  // drawer for the other in a single commit must keep the entry, not pop and re-push it.
  useOverlayHistoryEntry(drawerCard !== null || standalonePostId !== null, () => {
    setDrawerCard(null);
    setDrawerInitialPostId(null);
    setStandalonePostId(null);
    setDiscussaoFocusPostId(null);
  });

  // Remembers the last mode the user actively left one of these three views in,
  // per conta -- read back by the `hadModeParam` seeds above on the next visit
  // with no explicit ?mode= in the URL.
  useEffect(() => {
    if (activeView === 'kanban' || activeView === 'list' || activeView === 'calendar') {
      persistLastMode(contaId, activeMode);
    }
  }, [activeView, activeMode, contaId]);

  useEffect(() => {
    if (activeView === 'list') persistListGroupBy(contaId, listGroupBy);
  }, [activeView, listGroupBy, contaId]);

  useEffect(() => {
    if (!postProcessesVisible) return;
    if ((activeView === 'kanban' || activeView === 'list') && activeMode === 'entregas') {
      persistLastEntidade(contaId, effectiveEntidade);
    }
  }, [postProcessesVisible, activeView, activeMode, effectiveEntidade, contaId]);

  useEffect(() => {
    if (pendingDeepLink === null || pendingDeepLink.workflowId == null) return;
    const { workflowId, postId, fromUrl, focusDiscussao } = pendingDeepLink;
    const match = cards.find((c) => c.workflow.id === workflowId);
    if (match) {
      setPendingDeepLink(null);
      setStandalonePostId(null);
      setDrawerInitialPostId(postId);
      setDrawerCard(match);
      if (focusDiscussao && postId != null) {
        setDiscussaoFocusPostId(postId);
        setDiscussaoNonce((n) => n + 1);
      } else {
        setDiscussaoFocusPostId(null);
      }
      return;
    }
    // `onOpenWorkflow` (mover posts, abaixo) reaproveita este mesmo estado para
    // esperar o card do fluxo recém-criado aparecer após o refetch -- sem
    // `fromUrl`, essa espera é legítima e deve continuar indefinidamente.
    if (!fromUrl) return;
    // `cards` chega assíncrono: só decidir que o fluxo não existe com a lista
    // final -- nem carregando, nem em refetch em background (isLoading fica
    // false com cache stale, e `cards` ainda reflete o snapshot antigo).
    if (isLoading || isFetching) return;
    if (pendingDeepLink.fromDrawerFallback) {
      // Segunda tentativa (o post apontou para outro fluxo e ele também não está
      // no quadro): parar aqui.
      toast.error(i18n.t('entregas:entregasPage.toast.fluxoNotOnBoard'));
      setPendingDeepLink(null);
      return;
    }
    // Fluxo concluído, arquivado, excluído, ou post desmembrado depois que o
    // link foi compartilhado. Com post no link, o post é o que interessa.
    if (postId != null) {
      setPendingDeepLink({
        workflowId: null,
        postId,
        fromUrl: true,
        fromDrawerFallback: true,
        failedWorkflowId: workflowId,
        focusDiscussao,
      });
      return;
    }
    toast.error(i18n.t('entregas:entregasPage.toast.fluxoNotFound'));
    setPendingDeepLink(null);
  }, [cards, isLoading, isFetching, pendingDeepLink]);

  // Resolves a `?post=` deep link that arrived with no `?drawer=` (workflowId
  // still null above): looks the post up directly since only its own row says
  // whether it is a post avulso or attached to a workflow.
  useEffect(() => {
    if (pendingDeepLink === null || pendingDeepLink.workflowId != null) return;
    const postId = pendingDeepLink.postId;
    if (postId == null) {
      setPendingDeepLink(null);
      return;
    }
    let cancelled = false;
    getStandalonePost(postId)
      .then((post) => {
        if (cancelled) return;
        if (!post) {
          toast.error(i18n.t('entregas:entregasPage.toast.postNotFound'));
          setPendingDeepLink(null);
          return;
        }
        if (post.workflow_id == null) {
          // Post avulso: open the standalone slot, closing any open WorkflowDrawer
          // so only one drawer is ever visible at a time.
          setDrawerCard(null);
          setDrawerInitialPostId(null);
          setStandalonePostId(post.id!);
          setPendingDeepLink(null);
          if (pendingDeepLink.focusDiscussao) {
            setDiscussaoFocusPostId(post.id!);
            setDiscussaoNonce((n) => n + 1);
          } else {
            setDiscussaoFocusPostId(null);
          }
        } else if (
          pendingDeepLink.fromDrawerFallback &&
          post.workflow_id === pendingDeepLink.failedWorkflowId
        ) {
          // O post continua no fluxo que já não casou com o quadro: parar aqui.
          toast.error(i18n.t('entregas:entregasPage.toast.fluxoNotOnBoard'));
          setPendingDeepLink(null);
        } else {
          // Reanexado (e.g. re-attached since the link was shared) ou movido para
          // outro fluxo -- hand off to the card-lookup resolver above for one more
          // attempt. `fromUrl: true`: this state only exists because the original
          // target came from `?drawer=`/`?post=`. `fromDrawerFallback` segue
          // marcado (quando já vinha marcado) para que essa tentativa seja a
          // última -- evita loop se o post for movido de novo para outro fluxo
          // que também não está no quadro.
          setPendingDeepLink({
            workflowId: post.workflow_id,
            postId,
            fromUrl: true,
            fromDrawerFallback: pendingDeepLink.fromDrawerFallback,
            failedWorkflowId: pendingDeepLink.failedWorkflowId,
            focusDiscussao: pendingDeepLink.focusDiscussao,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          toast.error(i18n.t('entregas:entregasPage.toast.postNotFound'));
          setPendingDeepLink(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [pendingDeepLink]);

  // Derive unique active etapa names for the filter dropdown
  const etapaNames = useMemo(() => {
    const names = new Set<string>();
    for (const c of cards) names.add(c.etapa.nome);
    for (const e of postEntities) names.add(e.etapaNome);
    return Array.from(names);
  }, [cards, postEntities]);

  // Resolve a post's workflow back to its board card (O(1)) for drawer opening.
  // Built from the UNFILTERED cards so a filtered-out workflow's post is still openable.
  const cardsByWorkflowId = useMemo(() => new Map(cards.map((c) => [c.workflow.id!, c])), [cards]);

  // Builds a BoardCard for a flow the board has not refetched yet (one just
  // created by "mover para outro fluxo"), mirroring useEntregasData's builder.
  // Covers/avatar/hubUrl are omitted -- they arrive with the background refresh.
  const buildProvisionalCard = (seed: {
    workflow: Workflow;
    etapas: WorkflowEtapa[];
  }): BoardCard | null => {
    if (seed.workflow.status !== 'ativo' || seed.etapas.length === 0) return null;
    const etapas = [...seed.etapas].sort((a, b) => a.ordem - b.ordem);
    const activeEtapa = etapas.find((e) => e.status === 'ativo') ?? etapas[0];
    return {
      workflow: seed.workflow,
      etapa: activeEtapa,
      cliente: clientes.find((c) => c.id === seed.workflow.cliente_id),
      membro: activeEtapa.responsavel_id
        ? membros.find((m) => m.id === activeEtapa.responsavel_id)
        : undefined,
      deadline: getDeadlineInfo(activeEtapa),
      totalEtapas: etapas.length,
      etapaIdx: activeEtapa.ordem,
      allEtapas: etapas,
    };
  };
  const openableWorkflowIds = useMemo(() => new Set(cards.map((c) => c.workflow.id!)), [cards]);

  const handleCardClick = (card: BoardCard) => {
    setStandalonePostId(null);
    setDrawerInitialPostId(null);
    setDrawerCard(card);
  };
  // Card de post individual: abre o drawer do post (StandalonePostDrawer), que
  // mostra a seção de produção. Mesmo slot exclusivo dos demais drawers.
  const handlePostEntityClick = (entity: PostEntity) => {
    setDrawerCard(null);
    setDrawerInitialPostId(null);
    setStandalonePostId(entity.process.post_id);
  };
  // Kebab do card de fluxo (spec §4): mesma RPC que EditWorkflowModal usa,
  // só que sem passar pelo modal — confirmação própria no card.
  const confirmDeleteWorkflow = async () => {
    const card = deleteWorkflowTarget;
    if (!card) return;
    setDeleteWorkflowTarget(null);
    try {
      await removeWorkflow(card.workflow.id!);
      toast.success(t('entregasPage.toast.fluxoDeleted'));
      refresh();
    } catch {
      toast.error(t('entregasPage.toast.fluxoDeleteError'));
    }
  };
  // "Excluir post" no kebab: mesma RPC que StandalonePostDrawer usa no botão
  // de excluir do drawer.
  const confirmDeletePost = async () => {
    const entity = deletePostTarget;
    if (!entity) return;
    setDeletePostTarget(null);
    try {
      await removeWorkflowPost(entity.process.post_id);
      toast.success(t('entregasPage.toast.postDeleted'));
      refresh();
    } catch {
      toast.error(t('entregasPage.toast.postDeleteError'));
    }
  };
  // "Duplicar" nos cards do quadro. "Abrir" usa os mesmos caminhos do deep
  // link: post individual abre no drawer avulso; fluxo espera o card chegar
  // no refetch via pendingDeepLink.
  const handleDuplicated = (newId: number, target: DuplicateTarget) => {
    refresh();
    if (target.kind === 'post') {
      toast.success(t('entregasPage.toast.postDuplicated'), {
        action: {
          label: t('entregasPage.toast.open'),
          onClick: () => {
            setDrawerCard(null);
            setDrawerInitialPostId(null);
            setStandalonePostId(newId);
          },
        },
      });
      return;
    }
    toast.success(
      t('entregasPage.toast.fluxoDuplicated'),
      target.active
        ? {
            action: {
              label: t('entregasPage.toast.open'),
              onClick: () => setPendingDeepLink({ workflowId: newId, postId: null }),
            },
          }
        : undefined,
    );
  };
  // Object-based click contract shared by the four post-list views (Kanban/Lista/
  // Calendário/PublicacoesPanel): a post avulso has no workflow card to open, so it
  // always goes to the standalone slot instead -- avulsos are always "openable".
  const handlePostClick = (post: ActivePost) => {
    if (post.workflow_id == null) {
      setDrawerCard(null);
      setDrawerInitialPostId(null);
      setStandalonePostId(post.id);
      return;
    }
    const card = cardsByWorkflowId.get(post.workflow_id);
    if (!card) return;
    setStandalonePostId(null);
    setDrawerInitialPostId(post.id);
    setDrawerCard(card);
  };
  // Fluxo tag in the posts list: opens the whole workflow card, not a single post.
  const handleFluxoClick = (workflowId: number) => {
    const card = cardsByWorkflowId.get(workflowId);
    if (!card) return;
    handleCardClick(card);
  };

  // StandalonePostDrawer's AttachToFluxoDialog just moved this post into an active
  // workflow: close the standalone slot and open that workflow's WorkflowDrawer with
  // this exact post expanded, same target-lookup as handlePostClick's attached branch.
  const handlePostAttached = (workflowId: number, postId: number) => {
    setStandalonePostId(null);
    const card = cardsByWorkflowId.get(workflowId);
    if (!card) return;
    setDrawerInitialPostId(postId);
    setDrawerCard(card);
  };

  // NewAvulsoDialog submit flow: switch into a Publicações-capable view (kanban
  // stays as-is if already kanban/list; anything else -- chart/calendar/concluded --
  // switches to kanban), put that view's mode in Publicações, and open the new
  // post in the standalone slot.
  const handleAvulsoCreated = (postId: number) => {
    const targetView: ActiveView =
      activeView === 'kanban' || activeView === 'list' ? activeView : 'kanban';
    if (targetView !== activeView) setActiveView(targetView);
    setMode('publicacoes');
    setDrawerCard(null);
    setDrawerInitialPostId(null);
    setStandalonePostId(postId);
  };

  // A saved view is just a serialized query string; applying one replays it over
  // the live state (only the target view's mode is touched).
  const applySavedView = (query: string) => {
    const parsed = parseEntregasQuery(new URLSearchParams(query));
    setActiveView(parsed.view);
    if (parsed.view === 'kanban' || parsed.view === 'calendar' || parsed.view === 'list') {
      setMode(parsed.mode);
      setEntidade(parsed.entidade);
    }
    setFilters(parsed.filters);
    if (parsed.view === 'list') {
      setListGroupBy(parsed.listGroupBy);
      setShowPostados(parsed.showPostados);
    }
    // null para qualquer vista que não seja a fila: aplicar uma vista do Kanban
    // também limpa uma escolha explícita de membro, como uma URL sem `membro=`.
    setFilaMembro(parsed.filaMembro);
    setLinhaMes(parsed.mes ?? '');
  };

  // Publicações mode (Kanban/Lista/Calendário): every post of every active workflow,
  // fetched only while one of those modes is actually visible. The calendar shows its
  // own month query, but the filters read these (material summary, filter options).
  // The "Sem processo"
  // section of the Fluxos board (spec §4.3) reads the same cache, so it turns
  // the query on too; the 15 s poll stays conditioned on a post being published.
  const postsMode =
    (activeView === 'kanban' && mode === 'publicacoes') ||
    (activeView === 'list' && mode === 'publicacoes') ||
    (activeView === 'calendar' && mode === 'publicacoes');
  const semProcessoMode =
    postProcessesEnabled &&
    activeView === 'kanban' &&
    mode === 'entregas' &&
    effectiveEntidade !== 'fluxos';
  const filaView = activeView === 'fila';
  const {
    posts: activePosts,
    isLoading: activePostsLoading,
    isPending: activePostsPending,
    isError: activePostsError,
  } = useActivePosts(postsMode || semProcessoMode || filaView);
  // Pedido de material de todos os posts da lista, numa passada (blocos de 200): alimenta o
  // selo dos cards (contexto) e o filtro "Material". Só no modo Publicações.
  const activePostIds = useMemo(() => activePosts.map((p) => p.id), [activePosts]);
  const materialByPostId = useMaterialSummary(activePostIds, 'list', postsMode);
  const materialOf = useCallback((id: number) => materialByPostId.get(id), [materialByPostId]);
  const semProcessoPosts = useMemo(
    () =>
      semProcessoMode
        ? selectSemProcessoPosts(activePosts, (id) => processByPostId.has(id), filters)
        : [],
    [semProcessoMode, activePosts, processByPostId, filters],
  );

  // The busca input (on the VistasTabs row) and the filter pills show together:
  // hidden on Concluídas, Minha fila and Linha editorial, where they don't apply.
  const showFilters = activeView !== 'concluded' && activeView !== 'fila' && activeView !== 'linha';

  // Processo individual ativo de cada avulso, pela projeção que o quadro de
  // Fluxos já resolve (etapa ativa, responsável e prazo). Declarado ANTES de
  // stageOfPost de propósito: o useCallback dele lê este mapa nas dependências
  // durante o render.
  const postEntityByPostId = useMemo(() => {
    if (postEntities.length === 0) return EMPTY_POST_ENTITY_MAP;
    return new Map(postEntities.map((e) => [e.process.post_id, e]));
  }, [postEntities]);

  // Minha fila: derivada só quando a vista está ativa e há um membro efetivo.
  // EMPTY_FILA é estável para não invalidar o memo da vista à toa.
  const fila = useMemo(
    () =>
      filaView && filaMembroId != null
        ? buildMinhaFila(
            { cards, posts: activePosts, postEntities },
            filaMembroId,
            new Date(),
            filaOrdem,
          )
        : EMPTY_FILA,
    [filaView, filaMembroId, cards, activePosts, postEntities, filaOrdem],
  );
  // Dependências obrigatórias da fila (spec § Estados): workflows/etapas/
  // processos (entregasPending: o spinner de página só vê isLoading, que é
  // false num cold start pausado), active-posts e membros. Os três `isError` são "erro SEM dados" (isLoadingError): um
  // refetch em background que falha com cache presente mantém a fila na tela.
  // Carregando = isPending (sem dados e sem erro), não isLoading: num cold start
  // pausado/offline isLoading é false e a fila apareceria como "não vinculado"
  // ou vazia. active-posts está habilitada sempre que filaView (useActivePosts
  // acima), então o isPending dela aqui nunca é o de uma query desligada.
  // Erro vence carregando: uma dependência com erro mostra o erro mesmo que
  // outra ainda esteja pausada.
  const filaError = filaView && (entregasError || activePostsError || membrosError);
  const filaLoading =
    filaView && !filaError && (entregasPending || activePostsPending || membrosPending);

  // Um evento por entrada na vista com dados prontos; de novo ao trocar o membro.
  // A página continua montada ao trocar de aba, então sair da fila zera o ref:
  // voltar para a fila conta como uma nova abertura.
  const filaOpenedFor = useRef<number | null>(null);
  useEffect(() => {
    if (!filaView) {
      filaOpenedFor.current = null;
      return;
    }
    if (filaLoading || filaError || filaMembroId == null) return;
    if (filaOpenedFor.current === filaMembroId) return;
    filaOpenedFor.current = filaMembroId;
    captureEvent('minha_fila_opened', {
      membro_is_self: filaMembroId === currentMembroId,
      total: fila.counts.total,
      atrasados: fila.counts.atrasados,
      chegando: fila.chegando.length,
      // atrasados conta a primeira seção, que muda de sentido com a ordem.
      ordem: filaOrdem,
    });
  }, [filaView, filaLoading, filaError, filaMembroId, currentMembroId, fila, filaOrdem]);

  // Posts-mode filtering (boardFilters.filterActivePosts): busca / cliente /
  // status / tipo aplicam ao post; etapa, responsável e prazo aplicam à etapa
  // em que ele está -- a do fluxo para um post amarrado, a do processo
  // individual para um avulso que tenha um (postStageOf).
  const stageOfPost = useCallback(
    (p: ActivePost) =>
      postStageOf(
        p.workflow_id != null ? cardsByWorkflowId.get(p.workflow_id) : undefined,
        p.workflow_id == null ? postEntityByPostId.get(p.id) : undefined,
      ),
    [cardsByWorkflowId, postEntityByPostId],
  );
  const filteredPosts = useMemo(
    () => filterActivePosts(activePosts, filters, stageOfPost, materialOf),
    [activePosts, filters, stageOfPost, materialOf],
  );
  // Calendário de Publicações: os mesmos filtros, sobre os posts do mês que ele busca.
  const filterCalendarPosts = useCallback(
    (posts: ScheduledPost[]) => filterActivePosts(posts, filters, stageOfPost, materialOf),
    [filters, stageOfPost, materialOf],
  );
  // Lista de Publicações: postados ficam fora por padrão (withoutPostados) até o
  // botão da barra os mostrar. Com o filtro de status do post em uso, ele decide
  // e o botão some. O Kanban de Publicações segue com filteredPosts e a coluna
  // Postado.
  const postadosToggleable = mode === 'publicacoes' && filters.filterPostStatus.length === 0;
  const hidePostados = postadosToggleable && !showPostados;
  const listPosts = useMemo(
    () => (hidePostados ? withoutPostados(filteredPosts) : filteredPosts),
    [hidePostados, filteredPosts],
  );
  const postadosCount = useMemo(
    () => (postadosToggleable ? filteredPosts.length - withoutPostados(filteredPosts).length : 0),
    [postadosToggleable, filteredPosts],
  );
  const hiddenPostados = hidePostados ? postadosCount : 0;

  // Mirrors exactly the fields boardFilters.filterActivePosts reads (what
  // filteredPosts above runs) -- a post-mode filter this omits would silently
  // show "Ajuste os filtros" instead of the create-avulso empty state (or vice
  // versa) despite `posts` really being filtered by it.
  const postsFiltersActive =
    !!filters.filterSearch ||
    filters.filterClientes.length > 0 ||
    filters.filterMembros.length > 0 ||
    filters.filterPostResponsaveis.length > 0 ||
    filters.filterEtapas.length > 0 ||
    filters.filterTipos.length > 0 ||
    filters.filterPostStatus.length > 0 ||
    (filters.filterMaterial?.length ?? 0) > 0 ||
    filters.filterPrazo.length > 0 ||
    !!filters.filterPrazoFrom ||
    !!filters.filterPrazoTo;

  // Apply filters (boardFilters.filterBoardCards). Memoized on purpose: the
  // Visão geral derives every chart dataset from this array, and a fresh
  // identity on each render re-animates all of them (and re-runs their
  // builders) on any unrelated state change.
  const filteredCards = useMemo(
    () => filterBoardCards(cards, filters, postResponsaveis),
    [cards, filters, postResponsaveis],
  );

  // Posts individuais passam pelos MESMOS filtros do modo Fluxos (entityFilters
  // espelha boardFilters.filterBoardCards campo a campo). O filtro de entidade
  // só decide o que o Kanban e a Lista recebem; Calendário e Gráfico seguem
  // lendo filteredCards (spec §4.1: "não afeta ... o gráfico").
  const filteredPostEntities = useMemo(
    () =>
      postEntities.length === 0
        ? EMPTY_POST_ENTITIES
        : postEntities.filter((e) => matchesPostEntityFilters(e, filters)),
    [postEntities, filters],
  );
  const visibleCards = effectiveEntidade === 'posts' ? EMPTY_CARDS : filteredCards;
  const visiblePostEntities =
    effectiveEntidade === 'fluxos' ? EMPTY_POST_ENTITIES : filteredPostEntities;

  const handleListGroupByChange = (next: ListGroupBy) => {
    setListGroupBy(next);
    captureEvent('entregas_lista_agrupar', { agrupar: next, mode: activeMode });
  };
  const toggleResponsaveis = () => {
    const next = !responsaveisOpen;
    setResponsaveisOpen(next);
    if (next) captureEvent('entregas_lista_responsaveis_aberto', { mode: activeMode });
  };
  // X do aside: o botão focado sai da tela e o foco cairia no <body>. Devolve ao
  // botão da barra, que segue montado. O Sheet do celular faz o mesmo no
  // onCloseAutoFocus do SheetContent.
  const closeResponsaveisAside = () => {
    setResponsaveisOpen(false);
    responsaveisToggleRef.current?.focus();
  };

  const membroNomeById = useMemo(
    () => new Map(membros.filter((m) => m.id != null).map((m) => [m.id!, m.nome])),
    [membros],
  );

  // Painel Responsáveis (Lista): contagem por responsável sobre as linhas que a
  // Lista mostraria SEM o filtro de responsável (facetas), com a regra de
  // "responsável" de cada modo e o mesmo filtro de entidade da Lista de Fluxos.
  // Só roda com o painel aberto. Reexecuta o pipeline da Lista menos o filtro
  // de responsável (filterBoardCards + matchesPostEntityFilters + o switch de
  // entidade, ou filterActivePosts + withoutPostados): um passo novo lá tem de
  // entrar aqui também.
  const responsavelCounts = useMemo(() => {
    if (activeView !== 'list' || !responsaveisOpen) return EMPTY_COUNTS;
    const semResponsavel: FilterState = { ...filters, filterMembros: [] };
    if (mode === 'publicacoes') {
      const posts = filterActivePosts(activePosts, semResponsavel, stageOfPost, materialOf);
      return countByResponsavel(
        (hidePostados ? withoutPostados(posts) : posts).map((p) =>
          postResponsavelIdOf(p, stageOfPost(p)),
        ),
      );
    }
    const cardIds =
      effectiveEntidade === 'posts'
        ? []
        : filterBoardCards(cards, semResponsavel, postResponsaveis).map(
            (c) => c.etapa.responsavel_id ?? null,
          );
    const entityIds =
      effectiveEntidade === 'fluxos'
        ? []
        : postEntities
            .filter((e) => matchesPostEntityFilters(e, semResponsavel))
            .map((e) => e.step.responsavel_id ?? null);
    return countByResponsavel([...cardIds, ...entityIds]);
  }, [
    activeView,
    responsaveisOpen,
    filters,
    mode,
    activePosts,
    stageOfPost,
    materialOf,
    hidePostados,
    effectiveEntidade,
    cards,
    postResponsaveis,
    postEntities,
  ]);

  const renderResponsaveisPanel = (onClose?: () => void) => (
    <ResponsaveisPanel
      membros={membros}
      counts={responsavelCounts}
      selected={filters.filterMembros}
      onChange={(filterMembros) => setFilters({ ...filters, filterMembros })}
      caption={
        mode === 'publicacoes'
          ? t('entregasPage.responsaveisCaptionPosts')
          : t('entregasPage.responsaveisCaptionFluxos')
      }
      onClose={onClose}
    />
  );

  const listToolbar = (
    <ListToolbar
      groupBy={effectiveListGroupBy}
      groupByOptions={listGroupByOptions}
      onGroupByChange={handleListGroupByChange}
      responsaveisOpen={responsaveisOpen}
      onToggleResponsaveis={toggleResponsaveis}
      selectedResponsaveis={filters.filterMembros.length}
      responsaveisToggleRef={responsaveisToggleRef}
      postados={
        postadosToggleable
          ? {
              count: postadosCount,
              shown: showPostados,
              onToggle: () => setShowPostados((shown) => !shown),
            }
          : undefined
      }
    />
  );

  // Publicações (Kanban/Lista): "Individual · <etapa>" no card de um avulso
  // com processo ativo (spec §4.4). Vazio e estável com a flag desligada.
  const processEtapaByPostId = useMemo(() => {
    if (postEntityByPostId.size === 0) return EMPTY_ETAPA_MAP;
    return new Map([...postEntityByPostId].map(([postId, e]) => [postId, e.etapaNome]));
  }, [postEntityByPostId]);

  // Selo "Aguarda aprovação" (Kanban): avulso aprovado pelo cliente cujo processo
  // ainda tem outra aprovação pela frente. Só clientes com agendamento
  // automático entram: para os demais o post espera agendamento manual e o
  // selo seria ruído.
  const awaitedApprovalByPostId = useMemo(() => {
    const map = new Map<number, string>();
    for (const e of postEntities) {
      if (e.cliente?.auto_publish_on_approval !== true) continue;
      const awaited = nextApprovalAwaited(
        e.process.steps.map((s) => ({
          ordem: s.ordem,
          nome: s.nome,
          tipo: s.tipo,
          open: s.estado === 'pendente' || s.estado === 'ativo',
        })),
      );
      if (awaited) map.set(e.process.post_id, awaited);
    }
    return map;
  }, [postEntities]);

  // Spec §4.1: desmembrar mantendo etapas / aplicar processo abrem Fluxos em
  // Kanban, selecionam Todos e revelam o card, removendo só os filtros que o
  // esconderiam, com aviso. Um post abre o drawer; vários só revelam.
  const revealPostProcesses = useCallback(
    (postIds: number[]) => {
      setDrawerCard(null);
      setDrawerInitialPostId(null);
      setActiveView('kanban');
      setMode('entregas');
      setEntidade('todos');
      refresh();
      setPendingReveal({ postIds, openDrawer: postIds.length === 1 });
    },
    [refresh],
  );

  // O refetch disparado por refresh() pode ainda não ter virado isFetching na
  // primeira renderização após o clique: só desistir depois de ter VISTO o
  // fetch acontecer uma vez desde o início da revelação.
  const sawFetchingRef = useRef(false);
  useEffect(() => {
    if (!pendingReveal) {
      sawFetchingRef.current = false;
      return;
    }
    if (isFetching) sawFetchingRef.current = true;
    const found = postEntities.filter((e) => pendingReveal.postIds.includes(e.process.post_id));
    if (found.length < pendingReveal.postIds.length) {
      if (isLoading || isFetching || !sawFetchingRef.current) return;
      toast.error(i18n.t('entregas:entregasPage.toast.postNotOnBoard'));
      setPendingReveal(null);
      return;
    }
    const { filters: next, cleared } = filtersToReveal(found, filters);
    if (cleared.length) {
      setFilters(next);
      toast.info(i18n.t('entregas:entregasPage.toast.filtersCleared'));
    }
    if (pendingReveal.openDrawer) setStandalonePostId(pendingReveal.postIds[0]);
    setPendingReveal(null);
  }, [pendingReveal, postEntities, isLoading, isFetching, filters]);

  // Ações de card para as linhas do celular (Lista, Publicações, Minha fila):
  // uma instância da cadeia de etapas do fluxo e dos comandos do processo
  // individual, com as mesmas confirmações e RPCs do quadro. O Kanban mantém as
  // suas (overlays otimistas e posição do drag).
  const phoneStage = useWorkflowStageCommands({
    onRefresh: refresh,
    onRecurring: setRecurringWfId,
    postsCounts,
    clearedClienteCounts,
    schedulingEnabled,
    tiktokEnabled,
    recurringWfId,
    resolveCard: (workflowId) => cardsByWorkflowId.get(workflowId),
  });
  const phonePostCommands = usePostProcessCommands({ onRefresh: refresh });
  const duplicateWorkflowCard = canDuplicate
    ? (card: BoardCard, postsCount: number | null) =>
        setDuplicateTarget({
          kind: 'workflow',
          workflowId: card.workflow.id!,
          postsCount,
          active: card.workflow.status === 'ativo',
        })
    : undefined;
  const duplicatePostEntity = canDuplicate
    ? (entity: PostEntity) =>
        setDuplicateTarget({
          kind: 'post',
          postId: entity.process.post_id,
          status: entity.process.post.status,
        })
    : undefined;
  const phoneBoardActions: PhoneBoardActions | null = isPhone
    ? {
        membros,
        onRefresh: refresh,
        countsFor: (id) => ({
          postsCount: postsCounts.get(id) ?? 0,
          approvedPostsCount: approvedPostsCounts.get(id) ?? 0,
          clearedClienteCount: clearedClienteCounts.get(id) ?? 0,
          revisaoInternaCount: revisaoInternaCounts.get(id) ?? 0,
          awaitingClienteCount: awaitingClienteCounts.get(id) ?? 0,
        }),
        workflow: {
          open: handleCardClick,
          edit: setEditCard,
          forward: phoneStage.forward,
          revert: phoneStage.revert,
          duplicate: duplicateWorkflowCard
            ? (card) => duplicateWorkflowCard(card, postsCounts.get(card.workflow.id!) ?? null)
            : undefined,
          remove: setDeleteWorkflowTarget,
        },
        post: {
          open: handlePostEntityClick,
          forward: (entity) =>
            canConcluir(entity.process)
              ? phonePostCommands.concluir(processTargetOf(entity))
              : phonePostCommands.avancar(processTargetOf(entity)),
          revert: (entity) => phonePostCommands.voltar(processTargetOf(entity)),
          removeProcess: (entity) => phonePostCommands.remover(processTargetOf(entity)),
          canRemoveProcess,
          duplicate: duplicatePostEntity,
          remove: setDeletePostTarget,
        },
        openPost: handlePostClick,
        cardOfPost: (post) =>
          post.workflow_id != null ? cardsByWorkflowId.get(post.workflow_id) : undefined,
        entityOfPost: (post) => postEntityByPostId.get(post.id),
      }
    : null;

  const overdue = cards.filter((c) => c.deadline.estourado).length;
  const urgent = cards.filter((c) => c.deadline.urgente && !c.deadline.estourado).length;

  const handleRecurringConfirm = async () => {
    if (!recurringWfId) return;
    try {
      await duplicateWorkflow(recurringWfId);
      toast.success(t('entregasPage.toast.cycleCreated'));
    } catch {
      toast.error(t('entregasPage.toast.cycleError'));
    }
    setRecurringWfId(null);
    refresh();
  };

  // Classic in-page header pieces. The Vidro toolbar has its own (toolbarHelp, toolbarCounts).
  const headerTitleAccessory = (
    <>
      <span
        data-tooltip={t('entregasPage.headerHint')}
        data-tooltip-dir="right"
        style={{ display: 'flex' }}
      >
        <Info className="h-5 w-5 cursor-pointer" style={{ color: 'var(--text-muted)' }} />
      </span>
      {!explainerOpen && (
        <button type="button" onClick={reopenExplainer} className="entregas-explainer-reopen">
          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
          {t('entregasPage.comoFunciona')}
        </button>
      )}
      {/* Only on the kanban view in Entregas mode — the tour's data-tour anchors live
    there, so a click elsewhere (other views, or the Publicações board) would fire
    a "started" event and hit startEntregasTour's zero-anchor early return with no
    visible tour. */}
      {activeView === 'kanban' && mode === 'entregas' && (
        <button
          type="button"
          onClick={handleReplay}
          style={{
            fontSize: '0.72rem',
            color: 'var(--text-muted)',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            textDecoration: 'underline',
          }}
        >
          {t('entregasPage.replayTour')}
        </button>
      )}
    </>
  );
  const headerCounts = (
    <>
      {t('entregasPage.header.activeFluxos', { n: activeWorkflows.length })}
      {postProcessesVisible &&
        t('entregasPage.header.individualPosts', { n: activePostProcessCount })}
      {overdue > 0 && (
        <span style={{ color: 'var(--danger)', fontWeight: 600 }}>
          {' '}
          {t('entregasPage.header.overdue', { count: overdue })}
        </span>
      )}
      {urgent > 0 && (
        <span style={{ color: 'var(--warning)', fontWeight: 600 }}>
          {' '}
          {t('entregasPage.header.urgent', { count: urgent })}
        </span>
      )}
    </>
  );
  // Vidro toolbar only (the classic header keeps the pieces above): one help menu instead of
  // three side-by-side controls, and the counts as a line under the title, led by pills that
  // filter the board to overdue or urgent.
  const statusFilterOnly = (status: StatusFilter) =>
    filters.filterStatus.length === 1 && filters.filterStatus[0] === status;
  const toggleStatusFilter = (status: StatusFilter) => {
    const active = statusFilterOnly(status);
    setFilters({ ...filters, filterStatus: active ? [] : [status] });
    // Only the fluxos views apply the deadline filter; anywhere else, land on the fluxos kanban.
    const showsFilter =
      mode === 'entregas' &&
      (activeView === 'kanban' ||
        activeView === 'list' ||
        activeView === 'calendar' ||
        activeView === 'chart');
    if (!active && !showsFilter) {
      setActiveView('kanban');
      setMode('entregas');
    }
  };
  const toolbarHelp = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('entregasPage.help')}
          className="vidro-toolbar-help"
        >
          <CircleHelp className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="font-normal text-muted-foreground">
          {t('entregasPage.headerHint')}
        </DropdownMenuLabel>
        {!explainerOpen && (
          <DropdownMenuItem onClick={reopenExplainer}>
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            {t('entregasPage.comoFunciona')}
          </DropdownMenuItem>
        )}
        {/* Same gate as the classic link: the tour's anchors only exist on this board. */}
        {activeView === 'kanban' && mode === 'entregas' && (
          <DropdownMenuItem onClick={handleReplay}>
            <PlayCircle className="h-4 w-4" aria-hidden="true" />
            {t('entregasPage.replayTour')}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const toolbarCounts = (
    <>
      {overdue > 0 && (
        <button
          type="button"
          className="vidro-status-pill vidro-status-pill--bad"
          aria-pressed={statusFilterOnly('atrasado')}
          onClick={() => toggleStatusFilter('atrasado')}
        >
          {t('entregasPage.toolbar.overdue', { count: overdue })}
        </button>
      )}
      {urgent > 0 && (
        <button
          type="button"
          className="vidro-status-pill vidro-status-pill--warn"
          aria-pressed={statusFilterOnly('urgente')}
          onClick={() => toggleStatusFilter('urgente')}
        >
          {t('entregasPage.toolbar.urgent', { count: urgent })}
        </button>
      )}
      <span title={t('entregasPage.totalsTitle')}>
        {t('entregasPage.toolbar.fluxos', { count: activeWorkflows.length })}
        {postProcessesVisible && (
          <>
            {' · '}
            {t('entregasPage.toolbar.posts', { count: activePostProcessCount })}
          </>
        )}
      </span>
    </>
  );
  const headerActions = (
    <>
      <Button
        variant="outline"
        size="icon"
        onClick={() => setTemplatesOpen(true)}
        className="header-actions-icon-only"
      >
        <LayoutGrid className="h-4 w-4" />
      </Button>
      <Button
        variant="outline"
        onClick={() => setTemplatesOpen(true)}
        className="header-actions-full-only"
      >
        <LayoutGrid className="h-4 w-4" style={{ marginRight: '0.5rem' }} />{' '}
        {t('entregasPage.templates')}
      </Button>
    </>
  );
  const primaryAction = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button data-tour="novo-fluxo-btn">
          <Plus className="h-4 w-4" style={{ marginRight: '0.5rem' }} /> {t('entregasPage.new')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => setNewWorkflowOpen(true)}>
          <Route aria-hidden="true" /> {t('entregasPage.newFluxo')}
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => {
            setAvulsoTemplateId(null);
            setNewAvulsoOpen(true);
          }}
        >
          <CircleDashed aria-hidden="true" /> {t('rescheduleToast.ownerAvulso')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const showModeToggle =
    activeView === 'kanban' || activeView === 'list' || activeView === 'calendar';
  const showEntidadeToggle =
    postProcessesVisible &&
    (activeView === 'kanban' || activeView === 'list') &&
    mode === 'entregas';
  const concludedSearch = (
    <div className="relative w-[220px]" style={{ marginLeft: 'auto', flexShrink: 0 }}>
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 opacity-50" />
      <Input
        placeholder={t('entregasPage.searchCliente')}
        value={concludedClientSearch}
        onChange={(e) => setConcludedClientSearch(e.target.value)}
        className="!rounded-full !text-xs h-8 pl-8 pr-4 mb-0 w-full"
      />
    </div>
  );
  const vidroViewControls =
    showModeToggle || showEntidadeToggle ? (
      <>
        {showModeToggle && <ModeToggle mode={mode} onModeChange={setMode} />}
        {showEntidadeToggle && <EntidadeToggle value={effectiveEntidade} onChange={setEntidade} />}
      </>
    ) : undefined;
  // Sempre lado a lado: a linha das abas rola na horizontal no celular, então quebrar só a
  // deixaria mais alta.
  const filaPickers = (
    <div className="flex items-center gap-2">
      <FilaOrdemPicker ordem={filaOrdem} onChange={setFilaOrdem} />
      <FilaMembroPicker
        membros={membros}
        membroId={filaMembroId}
        currentMembroId={currentMembroId}
        onChange={setFilaMembro}
      />
    </div>
  );
  const searchInput = (
    <div className="relative w-[220px]">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 opacity-50" />
      <Input
        placeholder={postsMode ? t('entregasPage.searchPost') : t('entregasPage.searchFluxo')}
        value={filters.filterSearch}
        onChange={(e) => setFilters({ ...filters, filterSearch: e.target.value })}
        className="!rounded-full !text-xs h-8 pl-8 pr-4 mb-0 w-full"
      />
    </div>
  );
  // Vidro: the search sits at the end of the template tabs on the Fluxos board, and at the
  // end of the filter pills everywhere else.
  const searchOnBoardTabs = activeView === 'kanban' && mode === 'entregas';

  // Under the Vidro shell the view switcher is one dropdown in the toolbar (like the vista picker
  // below it). The classic tablist in the content keeps its inline styles.
  const activeViewTab = viewTabs.find((tab) => tab.id === activeView) ?? viewTabs[0];
  const toolbarViewTabs = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="vidro-view-picker" title={t('entregasPage.viewMode')}>
          {activeViewTab.icon}
          <span>{activeViewTab.label}</span>
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[200px]">
        <DropdownMenuRadioGroup
          value={activeView}
          onValueChange={(view) => setActiveView(view as ActiveView)}
          aria-label={t('entregasPage.viewModes')}
        >
          {viewTabs.map((tab) => (
            <DropdownMenuRadioItem key={tab.id} value={tab.id} className="gap-2">
              {tab.icon} {tab.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  // Vidro: the saved vistas, the board toggles and the view switcher all live in the toolbar,
  // which takes a whole control row off the page body.
  const toolbarControls = (
    <div className="vidro-entregas-controls">
      <VistasTabs
        contaId={contaId}
        currentQuery={currentQuery}
        onApply={applySavedView}
        controls={vidroViewControls}
        trailing={
          activeView === 'fila'
            ? filaPickers
            : activeView === 'concluded'
              ? concludedSearch
              : undefined
        }
      />
      {toolbarViewTabs}
    </div>
  );

  const inToolbar = usePageToolbar(
    isLoading
      ? null
      : {
          title: t('entregasPage.title'),
          titleAccessory: toolbarHelp,
          // Same unfiltered totals as the classic header's line (see the note there), under the
          // title so neither gets cut. The neutral totals carry a native title tooltip.
          subtitle: toolbarCounts,
          subtitleBelow: true,
          segmented: toolbarControls,
          actions: headerActions,
          primary: primaryAction,
        },
  );

  if (isLoading) {
    // Shaped like the view about to render (kanban by default, or the one in the URL).
    const body: PageSkeletonBody =
      activeView === 'kanban'
        ? 'board'
        : activeView === 'calendar'
          ? 'calendar'
          : activeView === 'chart'
            ? 'report'
            : 'list';
    return <PageSkeleton body={body} />;
  }

  const filtersMode = postsMode ? 'posts' : 'entregas';
  // With the view tabs in the Vidro toolbar, the filters row can end up empty (Minha fila)
  // or hold an empty scroll strip (Visão geral); skip them there so the column gap leaves
  // no blank band. Always true in the classic shell, whose markup stays as it was.
  // Under Vidro the Etapas/Status and entity toggles (and the Concluídas search) move up onto
  // the VistasTabs row instead, so the filters row only holds the filter pills and the Lista bar.
  const showViewControls = !inToolbar;
  const showFiltersRow = showFilters || showViewControls;
  const phoneResultCount =
    activeView === 'list' && mode === 'publicacoes'
      ? listPosts.length
      : postsMode
        ? filteredPosts.length
        : (activeView === 'kanban' || activeView === 'list') && mode === 'entregas'
          ? visibleCards.length + visiblePostEntities.length
          : filteredCards.length;
  const phoneChips = isPhone
    ? activeFilterChips(filters, filtersMode, { clientes, membros, templates }, registry)
    : [];

  return (
    <PhoneBoardActionsContext.Provider value={phoneBoardActions}>
      <div
        className={isPhone ? 'phone-ent-page' : undefined}
        style={isPhone ? undefined : { display: 'flex', flexDirection: 'column', gap: '1.5rem' }}
      >
        {isPhone ? (
          <>
            <EntregasPhoneHeader
              contaId={contaId}
              currentQuery={currentQuery}
              onApplyView={applySavedView}
              activeView={activeView}
              linhaEnabled={linhaEnabled}
              onViewChange={setActiveView}
              mode={mode}
              onModeChange={setMode}
              showMode={
                activeView === 'kanban' || activeView === 'list' || activeView === 'calendar'
              }
              entidade={effectiveEntidade}
              onEntidadeChange={setEntidade}
              showEntidade={
                postProcessesVisible &&
                (activeView === 'kanban' || activeView === 'list') &&
                mode === 'entregas'
              }
              subtitle={
                <>
                  {t('entregasPage.phone.activeFluxos', { count: activeWorkflows.length })}
                  {postProcessesVisible &&
                    t('entregasPage.phone.individuais', { n: activePostProcessCount })}
                  {overdue > 0 && (
                    <span className="phone-ent-header__overdue">
                      {' '}
                      {t('entregasPage.phone.overdue', { count: overdue })}
                    </span>
                  )}
                  {urgent > 0 && <> {t('entregasPage.phone.urgent', { count: urgent })}</>}
                </>
              }
              showFilters={showFilters}
              search={filters.filterSearch}
              onSearchChange={(filterSearch) => setFilters({ ...filters, filterSearch })}
              searchPlaceholder={
                postsMode ? t('entregasPage.searchPostShort') : t('entregasPage.searchFluxoShort')
              }
              activeFilterCount={countActiveFilters(filters, filtersMode)}
              onOpenFilters={() => setPhoneFiltersOpen(true)}
              filtersButtonRef={phoneFiltersButtonRef}
              chips={phoneChips}
              onApplyChip={(chip) => setFilters(chip.next)}
              onClearFilters={() => setFilters(clearedFilters(filters))}
              onNewWorkflow={() => setNewWorkflowOpen(true)}
              onNewAvulso={() => {
                setAvulsoTemplateId(null);
                setNewAvulsoOpen(true);
              }}
              onTemplates={() => setTemplatesOpen(true)}
              onComoFunciona={() => {
                setPhoneExplainerOpen(true);
                captureEvent('entregas_explainer_reopened');
              }}
            />
            {activeView === 'list' && listToolbar}
            <PhoneFiltersSheet
              open={phoneFiltersOpen}
              onOpenChange={setPhoneFiltersOpen}
              returnFocusRef={phoneFiltersButtonRef}
              filters={filters}
              onChange={setFilters}
              mode={filtersMode}
              resultCount={phoneResultCount}
              clientes={clientes}
              membros={membros}
              templates={templates}
              etapaNames={etapaNames}
            />
            <BottomSheet
              open={phoneExplainerOpen}
              onOpenChange={setPhoneExplainerOpen}
              title={t('comoFunciona.title')}
              detents={['large']}
            >
              <div className="phone-ent-explainer">
                <ComoFuncionaPanel
                  embedded
                  onDismiss={() => setPhoneExplainerOpen(false)}
                  postProcessesEnabled={postProcessesVisible}
                />
              </div>
            </BottomSheet>
          </>
        ) : (
          <>
            {!inToolbar && (
              <header className="header header--flush animate-up">
                <div className="header-title">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <h1>{t('entregasPage.title')}</h1>
                    {headerTitleAccessory}
                  </div>
                  {/* Deliberately unfiltered: the Visão geral's KPIs are the filtered
              read of the same numbers, and the two disagreeing looks like a bug
              unless the header says which one it is. */}
                  <p data-tooltip={t('entregasPage.totalsTitle')} data-tooltip-dir="right">
                    {headerCounts}
                  </p>
                </div>
                <div className="header-actions">
                  {headerActions}
                  {primaryAction}
                </div>
              </header>
            )}

            {explainerOpen && (
              <ComoFuncionaPanel
                onDismiss={dismissExplainer}
                postProcessesEnabled={postProcessesVisible}
              />
            )}

            {/* Under Vidro the vistas row lives in the toolbar (toolbarControls). */}
            {!inToolbar && (
              <VistasTabs
                contaId={contaId}
                currentQuery={currentQuery}
                onApply={applySavedView}
                trailing={
                  activeView === 'fila' ? filaPickers : showFilters ? searchInput : undefined
                }
              />
            )}

            {/* Below 901px the compact "Filtros" button and the view/mode/entity
          toggles share one row. From 901px up the full pill set takes its own
          row (EntregasFilters is basis-full there) and the toggles wrap onto
          the next one -- without that they split the row 50/50 and the
          toggles get clipped. */}
            {showFiltersRow && (
              <div className="flex flex-wrap items-center gap-3 min-[901px]:gap-y-6">
                {showFilters && (
                  <EntregasFilters
                    filters={filters}
                    onChange={setFilters}
                    clientes={clientes}
                    membros={membros}
                    templates={templates}
                    etapaNames={etapaNames}
                    mode={postsMode ? 'posts' : 'entregas'}
                    trailing={inToolbar && !searchOnBoardTabs ? searchInput : undefined}
                  />
                )}

                {showViewControls && (
                  <>
                    {/* View tabs + mode + entity toggles. Scrolls horizontally within its
            own space instead of wrapping into several stacked control rows,
            which was eating the first fold on phones. */}
                    <div
                      // Below 901px, flex-basis 0% (flex-1, not 'auto') so the outer row's
                      // line-wrapping decision -- made from each item's hypothetical size
                      // BEFORE shrinking is applied -- doesn't see this item's full content
                      // width and wrap it onto its own line. minWidth:0 then lets it
                      // actually shrink to fit next to the Filtros button, and this
                      // element's own overflow-x:auto scrolls whatever doesn't fit. From
                      // 901px up the filters take a line of their own and the basis goes
                      // back to auto, so the Lista toolbar after this row wraps onto the
                      // next line when it doesn't fit beside the tabs, instead of
                      // squeezing them into a scroll.
                      className="no-scrollbar flex-1 min-[901px]:basis-auto"
                      style={{
                        display: 'flex',
                        flexWrap: 'nowrap',
                        overflowX: 'auto',
                        alignItems: 'center',
                        gap: '0.5rem',
                        minWidth: 0,
                      }}
                    >
                      {!inToolbar && (
                        <div
                          role="tablist"
                          aria-label={t('entregasPage.viewModes')}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.25rem',
                            background: 'var(--card-bg)',
                            border: '1px solid var(--border-color)',
                            padding: '0.25rem',
                            borderRadius: '8px',
                            overflowX: 'auto',
                            width: 'fit-content',
                            maxWidth: '100%',
                            flexShrink: 0,
                          }}
                          className="animate-up no-scrollbar"
                        >
                          {viewTabs.map((tab) => (
                            <button
                              key={tab.id}
                              type="button"
                              role="tab"
                              aria-selected={activeView === tab.id}
                              onClick={() => setActiveView(tab.id)}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.35rem',
                                padding: '0.3rem 0.65rem',
                                borderRadius: '6px',
                                border: 'none',
                                background: activeView === tab.id ? 'var(--cta-bg)' : 'transparent',
                                color:
                                  activeView === tab.id ? 'var(--cta-fg)' : 'var(--text-secondary)',
                                fontSize: '0.8rem',
                                fontWeight: activeView === tab.id ? 600 : 400,
                                cursor: 'pointer',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {tab.icon} {tab.label}
                            </button>
                          ))}
                        </div>
                      )}

                      {showModeToggle && (
                        <div style={{ flexShrink: 0 }}>
                          <ModeToggle mode={mode} onModeChange={setMode} />
                        </div>
                      )}

                      {showEntidadeToggle && (
                        <div style={{ flexShrink: 0 }}>
                          <EntidadeToggle value={effectiveEntidade} onChange={setEntidade} />
                        </div>
                      )}

                      {activeView === 'concluded' && concludedSearch}
                    </div>
                  </>
                )}

                {/* Barra da Lista (Agrupar por, Mostrar postados, Responsáveis) na linha
            das abas quando cabe, alinhada à direita, sobre onde o painel lateral
            abre. Fica fora da rolagem das abas, que a escondia no fim da
            rolagem: abaixo de 901px tem linha própria, e a partir daí quebra
            para a linha de baixo quando não cabe ao lado das abas. */}
                {activeView === 'list' && (
                  <div className="basis-full min-[901px]:basis-auto min-[901px]:ml-auto">
                    {listToolbar}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {activeView === 'kanban' &&
          (mode === 'entregas' ? (
            <>
              <KanbanView
                contaId={contaId}
                cards={visibleCards}
                allCards={cards}
                postEntities={visiblePostEntities}
                allPostEntities={postEntities}
                postProcessesEnabled={postProcessesVisible}
                onPostClick={handlePostEntityClick}
                onCardClick={handleCardClick}
                onEditClick={setEditCard}
                onPostsClick={handleCardClick}
                onRefresh={refresh}
                onRecurring={setRecurringWfId}
                onDeleteWorkflowClick={setDeleteWorkflowTarget}
                onDeletePostClick={setDeletePostTarget}
                onDuplicateWorkflowClick={
                  canDuplicate
                    ? (card, postsCount) =>
                        setDuplicateTarget({
                          kind: 'workflow',
                          workflowId: card.workflow.id!,
                          postsCount,
                          active: card.workflow.status === 'ativo',
                        })
                    : undefined
                }
                canRemoveProcess={canRemoveProcess}
                onDuplicatePostClick={
                  canDuplicate
                    ? (entity) =>
                        setDuplicateTarget({
                          kind: 'post',
                          postId: entity.process.post_id,
                          status: entity.process.post.status,
                        })
                    : undefined
                }
                onAddWorkflow={(templateId) => {
                  setQuickAddTemplateId(templateId);
                  setNewWorkflowOpen(true);
                }}
                onCreateTemplate={() => setTemplatesOpen(true)}
                tabsTrailing={inToolbar ? searchInput : undefined}
                createTemplateDisabled={templatesAtLimit}
                // Criar processo individual é CRIAÇÃO: gate na flag do plano
                // (`postProcessesEnabled`), não em `postProcessesVisible` — ver o
                // comentário das "duas verdades" no topo. Sem a flag o próprio
                // apply_post_process levanta feature_disabled.
                onAddPostIndividual={
                  postProcessesEnabled
                    ? (templateId) => {
                        setAvulsoTemplateId(templateId);
                        setNewAvulsoOpen(true);
                      }
                    : undefined
                }
                membros={membros}
                templates={templates}
                postsCounts={postsCounts}
                approvedPostsCounts={approvedPostsCounts}
                clearedClienteCounts={clearedClienteCounts}
                revisaoInternaCounts={revisaoInternaCounts}
                awaitingClienteCounts={awaitingClienteCounts}
                showExample={showExample}
                onDismissExample={() => {
                  captureEvent('entregas_tour_dismissed', { step: -1 });
                  markTourDone();
                }}
                schedulingEnabled={schedulingEnabled}
                tiktokEnabled={tiktokEnabled}
                recurringWfId={recurringWfId}
              />
              {semProcessoMode && (
                <SemProcessoSection
                  posts={semProcessoPosts.slice(0, SEM_PROCESSO_LIMIT)}
                  total={semProcessoPosts.length}
                  productionFiltersActive={productionFiltersActive(filters)}
                  onPostClick={handlePostClick}
                  onApplyProcess={setApplyTarget}
                  onVerTodos={() => setMode('publicacoes')}
                />
              )}
            </>
          ) : (
            <MaterialSummaryContext.Provider value={materialByPostId}>
              <PostsKanbanView
                posts={filteredPosts}
                isLoading={activePostsLoading}
                openableWorkflowIds={openableWorkflowIds}
                onPostClick={handlePostClick}
                cardsByWorkflowId={cardsByWorkflowId}
                filtersActive={postsFiltersActive}
                onCreateAvulso={() => {
                  setAvulsoTemplateId(null);
                  setNewAvulsoOpen(true);
                }}
                columnSorts={boardColumnSorts}
                onColumnSortChange={handleBoardColumnSortChange}
                processEtapaByPostId={processEtapaByPostId}
                awaitedApprovalByPostId={awaitedApprovalByPostId}
                schedulingEnabled={schedulingEnabled}
                tiktokEnabled={tiktokEnabled}
                multiplatformEnabled={multiplatformEnabled}
              />
            </MaterialSummaryContext.Provider>
          ))}
        {activeView === 'chart' && (
          <ChartView
            cards={filteredCards}
            totalCards={cards.length}
            filters={filters}
            onFiltersChange={setFilters}
            onCardClick={handleCardClick}
            onGoToView={setActiveView}
            postProcessesEnabled={postProcessesVisible}
            onGoToKanban={() => {
              setActiveView('kanban');
              setEntidade('todos');
              setMode('entregas');
            }}
          />
        )}
        {activeView === 'calendar' && (
          <CalendarView
            cards={filteredCards}
            clientes={clientes}
            onCardClick={handleCardClick}
            mode={mode}
            openableWorkflowIds={openableWorkflowIds}
            onPostClick={handlePostClick}
            postProcessesEnabled={postProcessesVisible}
            filterPosts={filterCalendarPosts}
            onGoToKanban={() => {
              setActiveView('kanban');
              setEntidade('todos');
              setMode('entregas');
            }}
          />
        )}
        {activeView === 'list' && (
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '1rem' }}>
            <div style={{ flex: '1 1 0%', minWidth: 0 }}>
              {mode === 'entregas' ? (
                <ListView
                  cards={visibleCards}
                  postEntities={visiblePostEntities}
                  onPostClick={handlePostEntityClick}
                  sort={listSort}
                  onSortChange={setListSort}
                  onCardClick={handleCardClick}
                  groupBy={effectiveListGroupBy}
                />
              ) : (
                <MaterialSummaryContext.Provider value={materialByPostId}>
                  <PostsListView
                    posts={listPosts}
                    hiddenPostados={hiddenPostados}
                    isLoading={activePostsLoading}
                    openableWorkflowIds={openableWorkflowIds}
                    onPostClick={handlePostClick}
                    onFluxoClick={handleFluxoClick}
                    cardsByWorkflowId={cardsByWorkflowId}
                    filtersActive={postsFiltersActive}
                    onCreateAvulso={() => {
                      setAvulsoTemplateId(null);
                      setNewAvulsoOpen(true);
                    }}
                    postEntityByPostId={postEntityByPostId}
                    groupBy={effectiveListGroupBy}
                    membroNomeById={membroNomeById}
                  />
                </MaterialSummaryContext.Provider>
              )}
            </div>
            {isDesktop && responsaveisOpen && (
              <aside
                className="card animate-up"
                aria-label={t('listToolbar.responsaveis')}
                style={{ width: 260, flexShrink: 0, padding: '1rem' }}
              >
                {renderResponsaveisPanel(closeResponsaveisAside)}
              </aside>
            )}
          </div>
        )}
        {activeView === 'list' && isPhone && (
          <BottomSheet
            open={responsaveisOpen}
            onOpenChange={setResponsaveisOpen}
            title={t('listToolbar.responsaveis')}
            description={t('entregasPage.responsaveisDesc')}
            detents={['medium', 'large']}
            returnFocusRef={responsaveisToggleRef}
          >
            <div className="phone-ent-responsaveis">{renderResponsaveisPanel()}</div>
          </BottomSheet>
        )}
        {activeView === 'list' && !isDesktop && !isPhone && (
          <Sheet open={responsaveisOpen} onOpenChange={setResponsaveisOpen}>
            <SheetContent
              side="bottom"
              className="rounded-t-[24px] max-h-[85vh] overflow-y-auto pb-24"
              // Sem SheetTrigger o Radix não sabe a quem devolver o foco e ele cairia
              // no <body>: devolve ao botão Responsáveis da barra.
              onCloseAutoFocus={(e) => {
                e.preventDefault();
                responsaveisToggleRef.current?.focus();
              }}
            >
              <SheetTitle className="sr-only">{t('listToolbar.responsaveis')}</SheetTitle>
              <SheetDescription className="sr-only">
                {t('entregasPage.responsaveisDesc')}
              </SheetDescription>
              {renderResponsaveisPanel()}
            </SheetContent>
          </Sheet>
        )}
        {activeView === 'concluded' && (
          <ConcludedView
            clientSearch={concludedClientSearch}
            onClientSearchChange={setConcludedClientSearch}
            onOpenPost={(postId) => {
              setDrawerCard(null);
              setDrawerInitialPostId(null);
              setStandalonePostId(postId);
            }}
          />
        )}
        {activeView === 'linha' && linhaEnabled && (
          <LinhaEditorialView
            contaId={contaId}
            clientes={clientes}
            filterClientes={filters.filterClientes}
            mes={linhaMes || currentMonthKey()}
            onChange={(q) => {
              if (q.clientes) setFilters((f) => ({ ...f, filterClientes: q.clientes! }));
              if (q.mes) setLinhaMes(q.mes);
            }}
            onVerPosts={(id) => applySavedView(`view=list&mode=publicacoes&clientes=${id}`)}
          />
        )}
        {activeView === 'fila' && (
          <MinhaFilaView
            // Trocar de membro ou de ordem remonta a vista: expandido/recolhido
            // não vaza da fila de uma pessoa para a de outra, nem de um eixo de
            // seções para o outro.
            key={`${filaMembroId ?? 'none'}:${filaOrdem}`}
            fila={fila}
            membros={membros}
            membroId={filaMembroId}
            currentMembroId={currentMembroId}
            ordem={filaOrdem}
            registry={registry}
            isLoading={filaLoading}
            isError={filaError}
            onPostClick={handlePostClick}
            onFluxoClick={handleFluxoClick}
            onMembroChange={setFilaMembro}
            onOrdemChange={setFilaOrdem}
          />
        )}

        {newWorkflowOpen && (
          <NewWorkflowWizard
            open={newWorkflowOpen}
            onClose={() => {
              setNewWorkflowOpen(false);
              setQuickAddTemplateId(null);
            }}
            initialTemplateId={quickAddTemplateId ?? undefined}
            clientes={clientes}
            membros={membros}
            templates={templates}
            onCreated={() => {
              captureEvent('workflow_created');
              refresh();
            }}
          />
        )}
        {newAvulsoOpen && (
          <NewAvulsoDialog
            open={newAvulsoOpen}
            onClose={() => {
              setNewAvulsoOpen(false);
              setAvulsoTemplateId(null);
            }}
            clientes={clientes}
            templates={templates}
            templateId={avulsoTemplateId ?? undefined}
            onCreated={(post) => handleAvulsoCreated(post.id!)}
            onProcessApplied={(post) => revealPostProcesses([post.id!])}
            onNeedsManualApply={(post, template) => {
              setManualApplyPost({
                id: post.id!,
                titulo: post.titulo,
                cliente_id: post.cliente_id,
                templateId: template.id!,
              });
            }}
          />
        )}
        <AlertDialog
          open={!!deleteWorkflowTarget}
          onOpenChange={(open) => !open && setDeleteWorkflowTarget(null)}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('entregasPage.deleteFluxo.title')}</AlertDialogTitle>
              <AlertDialogDescription>
                {t('entregasPage.deleteFluxo.description', {
                  title: deleteWorkflowTarget?.workflow.titulo ?? '',
                })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => setDeleteWorkflowTarget(null)}>
                {t('entregasPage.cancel')}
              </AlertDialogCancel>
              <AlertDialogAction onClick={confirmDeleteWorkflow}>
                {t('vistasTabs.delete')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <AlertDialog
          open={!!deletePostTarget}
          onOpenChange={(open) => !open && setDeletePostTarget(null)}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('entregasPage.deletePost.title')}</AlertDialogTitle>
              <AlertDialogDescription>
                {t('entregasPage.deletePost.description', {
                  title: deletePostTarget?.titulo ?? '',
                })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => setDeletePostTarget(null)}>
                {t('entregasPage.cancel')}
              </AlertDialogCancel>
              <AlertDialogAction onClick={confirmDeletePost}>
                {t('vistasTabs.delete')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <DuplicateDialog
          target={duplicateTarget}
          onClose={() => setDuplicateTarget(null)}
          onDuplicated={handleDuplicated}
        />
        {editCard && (
          <EditWorkflowModal
            card={editCard}
            membros={membros}
            clientes={clientes}
            templates={templates}
            onClose={() => setEditCard(null)}
            onSaved={refresh}
            onDeleted={refresh}
            onOpenPosts={() => {
              handleCardClick(editCard);
              setEditCard(null);
            }}
          />
        )}
        {templatesOpen && (
          <TemplatesModal
            open={templatesOpen}
            onClose={() => setTemplatesOpen(false)}
            templates={templates}
            membros={membros}
            onRefresh={refresh}
          />
        )}
        {drawerCard && (
          <WorkflowDrawer
            key={`${drawerCard.workflow.id}:${drawerInitialPostId ?? ''}`}
            card={drawerCard}
            initialPostId={drawerInitialPostId ?? undefined}
            focusRequest={
              drawerInitialPostId != null && discussaoFocusPostId === drawerInitialPostId
                ? discussaoNonce
                : 0
            }
            onDiscussaoFocused={clearDiscussaoFocus}
            membros={membros}
            onClose={() => {
              setDrawerCard(null);
              setDrawerInitialPostId(null);
              setDiscussaoFocusPostId(null);
            }}
            onRefresh={refresh}
            onDetachedKeepingProcess={revealPostProcesses}
            onOpenWorkflow={(workflowId, seed) => {
              // Posts just moved to another flow: land the user there NOW when
              // possible. An existing target already has a board card; a freshly
              // created flow rides in via `seed` (the RPC returns its row +
              // etapas), from which a provisional card opens the drawer without
              // waiting for the workflows + all-active-etapas refetch cascade
              // (the latter re-keys on the active-id list, refetching etapas for
              // EVERY active flow). Covers/hubUrl arrive with the background
              // refresh, same as any card. Fallback: the pending-deep-link
              // resolver, which holds the target until its card exists. Not a
              // URL navigation: the query-sync effect would fight over ?drawer=.
              setDrawerCard(null);
              setDrawerInitialPostId(null);
              setStandalonePostId(null);
              const existing = cardsByWorkflowId.get(workflowId);
              if (existing) {
                setDrawerCard(existing);
                return;
              }
              const seededCard = seed ? buildProvisionalCard(seed) : null;
              if (seededCard) {
                setDrawerCard(seededCard);
                return;
              }
              setPendingDeepLink({ workflowId, postId: null });
            }}
          />
        )}
        {standalonePostId != null && (
          <StandalonePostDrawer
            key={standalonePostId}
            postId={standalonePostId}
            focusRequest={discussaoFocusPostId === standalonePostId ? discussaoNonce : 0}
            onDiscussaoFocused={clearDiscussaoFocus}
            membros={membros}
            onClose={() => {
              setStandalonePostId(null);
              setDiscussaoFocusPostId(null);
            }}
            onRefresh={refresh}
            onAttached={handlePostAttached}
            onProcessApplied={(id) => revealPostProcesses([id])}
            onDuplicated={(id) => setStandalonePostId(id)}
          />
        )}
        {applyTarget && (
          <ApplyProcessDialog
            open
            onClose={() => setApplyTarget(null)}
            post={{
              id: applyTarget.id,
              titulo: applyTarget.titulo,
              cliente_id: applyTarget.cliente_id,
            }}
            membros={membros}
            onApplied={(r) => {
              setApplyTarget(null);
              revealPostProcesses([r.post_id]);
            }}
          />
        )}
        {manualApplyPost && (
          // Post individual criado via "+ Novo ▾" da coluna, mas o template
          // pré-vinculado tem modo_prazo != 'padrao' (spec §3): NewAvulsoDialog
          // já criou o post e repassa aqui em vez de tentar aplicar sozinho.
          <ApplyProcessDialog
            open
            onClose={() => {
              // onApplied já rodou (sucesso): não sobrescrever o
              // revealPostProcesses com o fallback de cancelamento abaixo.
              if (manualApplyAppliedRef.current) {
                manualApplyAppliedRef.current = false;
                return;
              }
              // Cancelou sem aplicar: o post avulso já existe sem processo --
              // fechar só o estado o faria sumir do quadro de Fluxos (não tem
              // processo nem card). Mesmo fallback do fluxo normal do
              // NewAvulsoDialog (handleAvulsoCreated).
              const postId = manualApplyPost.id;
              setManualApplyPost(null);
              handleAvulsoCreated(postId);
            }}
            post={manualApplyPost}
            initialTemplateId={manualApplyPost.templateId}
            membros={membros}
            onApplied={(r) => {
              manualApplyAppliedRef.current = true;
              setManualApplyPost(null);
              revealPostProcesses([r.post_id]);
            }}
          />
        )}
        <RecurringWorkflowDialog
          open={!!recurringWfId}
          onConfirm={handleRecurringConfirm}
          onCancel={() => setRecurringWfId(null)}
        />
        {isPhone && phoneStage.dialogs}
        {isPhone && phonePostCommands.dialogs}
      </div>
    </PhoneBoardActionsContext.Provider>
  );
}
