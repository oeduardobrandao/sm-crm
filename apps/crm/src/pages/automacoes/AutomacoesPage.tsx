import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { enUS, ptBR } from 'date-fns/locale';
import {
  ChevronDown,
  ChevronRight,
  Info,
  Link2,
  MessageCircle,
  MoreVertical,
  Pencil,
  Plus,
  Reply,
  Trash2,
  Users,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  CardListSkeleton,
  ListSkeleton,
  PageSkeleton,
  TableSkeleton,
} from '@/components/ui/skeletons';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
import { FeatureGate } from '@/components/paywall/FeatureGate';
import { PhoneConfirmSheet } from '@/components/mobile/PhoneConfirmSheet';
import { PhoneIconButton } from '@/components/mobile/LargeTitleHeader';
import { PhonePageHeader } from '@/components/mobile/PhonePageHeader';
import { UpgradeLockedScreen } from '@/components/paywall/UpgradeLockedScreen';
import { useAuth } from '../../context/AuthContext';
import { useEntitlements } from '../../hooks/useEntitlements';
import { useIsDesktop } from '../../hooks/useIsDesktop';
import { usePageToolbar } from '@/components/layout/PageToolbarContext';
import { avatarColorClass } from '@/lib/avatarColor';
import { cn } from '@/lib/utils';
import { handleEntitlementMutationError } from '../../lib/entitlement-toast';
import { deleteAutomationMedia } from '../../services/automationMedia';
import {
  getInstagramAutomations,
  updateInstagramAutomation,
  deleteInstagramAutomation,
  getInstagramAutomationSends,
  getClientes,
  sortClientesByNome,
  getInitials,
  hasAutomationReadyAccount,
  getContactCounts,
  countInstagramContacts,
  CONTACT_COUNTS_KEY,
  CONTACTS_COUNT_KEY,
  CONTACTS_KEY,
  type InstagramCommentAutomation,
  type InstagramAutomationSend,
  type Cliente,
} from '../../store';
import AutomationFormDialog from './AutomationFormDialog';
import { AutomationTargetCell } from './AutomationTargetCell';
import { TriggerBadge } from './TriggerBadge';
import { answersAnyReply, hasStoryAutomation, showsTrigger, storyUiOn } from './automationTrigger';
import AutomacoesChecklist from './AutomacoesChecklist';
import { ContactsTab } from './contacts/ContactsTab';
import { contactsHref, useAutomacoesTab } from './contacts/useContactsFilters';
import TourOverlay from './tour/TourOverlay';
import { useAutomationTour } from './tour/useAutomationTour';
import { TOUR_STEPS } from './tour/tourSteps';
import { AutomacoesPhone } from './phone/AutomacoesPhone';
import { ClienteFoto } from '@/components/ClienteFoto';
import { useClienteAvatars } from '@/hooks/useClienteAvatars';

/** Module-level so other surfaces (e.g. useEffectiveNavFeatures' sibling
 * count query) can invalidate the same cache entry after a write. */
export const AUTOMATIONS_KEY = ['instagram-automations'];

const SEND_STATUS_VARIANT: Record<
  InstagramAutomationSend['status'],
  NonNullable<BadgeProps['variant']>
> = {
  sent: 'success',
  sent_partial: 'warning',
  failed: 'danger',
  skipped: 'neutral',
  retry: 'info',
  processing: 'info',
};

function formatDate(iso: string, lang: string): string {
  return format(new Date(iso), "dd MMM yyyy '·' HH:mm", {
    locale: lang.startsWith('en') ? enUS : ptBR,
  });
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** Detects the DB's `ica_tombstone_inactive` CHECK violation (reactivating an
 * automation whose target was deleted before it ever published). Checks the
 * `message`/`details` text too so an unrelated CHECK failure (23514 is a
 * generic Postgres code) doesn't get mislabeled with this specific copy. */
function isTombstoneCheckViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string; details?: string };
  if (e.code !== '23514') return false;
  const haystack = `${e.message ?? ''} ${e.details ?? ''}`;
  return haystack.includes('ica_tombstone_inactive');
}

export default function AutomacoesPage() {
  const { t, i18n } = useTranslation('automations');
  const { profile, can } = useAuth();
  const qc = useQueryClient();
  const isDesktop = useIsDesktop(901);
  // Phones (below 768) get the iOS layout; 768-900 keeps the card list as the tablet
  // fallback and 901+ the table.
  const isPhone = !useIsDesktop(768);
  const navigate = useNavigate();

  const [clientFilter, setClientFilter] = useState<number | 'todos'>('todos');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  /** Phone only: the automation whose detail sheet is open (the expand row's stand-in). */
  const [detailId, setDetailId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<InstagramCommentAutomation | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<InstagramCommentAutomation | null>(null);
  /** Overrides which tab `AutomationFormDialog` opens on -- only set by
   * `openRetarget` below, to jump an orphaned-target automation straight into
   * the "published" live media picker. Must be cleared whenever the dialog
   * closes (both `closeForm` and `onSaved`), or the next NORMAL edit would
   * inherit the "published" tab. */
  const [retargetTab, setRetargetTab] = useState<'production' | 'published' | undefined>();

  const automationsQuery = useQuery({
    queryKey: AUTOMATIONS_KEY,
    queryFn: getInstagramAutomations,
  });
  const automations = useMemo(() => automationsQuery.data ?? [], [automationsQuery.data]);
  const isLoading = automationsQuery.isLoading;
  const { data: clientes = [] } = useQuery({ queryKey: ['clientes'], queryFn: getClientes });
  const { fotosDe } = useClienteAvatars(clientes);

  const clientesById = useMemo(() => {
    const map = new Map<number, Cliente>();
    for (const c of clientes) if (c.id != null) map.set(c.id, c);
    return map;
  }, [clientes]);

  // The sends log belongs to the expanded row (tablet/desktop) or the open detail sheet
  // (phone): one query, keyed on whichever surface is showing it.
  const sendsFor = isPhone ? detailId : expandedId;
  const sendsQuery = useQuery({
    queryKey: ['instagram-automation-sends', sendsFor],
    queryFn: () => getInstagramAutomationSends(sendsFor as string),
    enabled: sendsFor != null,
  });

  const [tab, setTab, tabExplicit] = useAutomacoesTab();
  const countsQuery = useQuery({ queryKey: CONTACT_COUNTS_KEY, queryFn: getContactCounts });
  const reachedByAutomation = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of countsQuery.data ?? []) m.set(c.automation_id, c.reached_count);
    return m;
  }, [countsQuery.data]);
  const contactsCountQuery = useQuery({
    queryKey: CONTACTS_COUNT_KEY,
    queryFn: countInstagramContacts,
    staleTime: 300_000,
  });
  // Fail open: the locked screen is an upsell only (RLS guards the data), so an
  // errored count must never hide retained contacts behind it.
  const hasContacts = contactsCountQuery.isError || (contactsCountQuery.data ?? 0) > 0;

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: AUTOMATIONS_KEY });
    // Sidebar/MobileNav's automations-count query (useEffectiveNavFeatures)
    // has its own 5min staleTime -- without this, deleting the last
    // automation leaves the nav item visible for up to 5 minutes.
    qc.invalidateQueries({ queryKey: ['instagram-automations-count'] });
    qc.invalidateQueries({ queryKey: [CONTACTS_KEY] });
    qc.invalidateQueries({ queryKey: CONTACT_COUNTS_KEY });
    qc.invalidateQueries({ queryKey: CONTACTS_COUNT_KEY });
  };
  const onMutationError = (err: unknown, fallback: string) => {
    if (!handleEntitlementMutationError(err, profile?.conta_id ?? null)) toast.error(fallback);
  };

  // Toggle and delete route through the same onMutationError as the
  // create/edit dialog (handleEntitlementMutationError first, plain fallback
  // toast otherwise) for consistency -- in practice the entitlement branch is
  // a no-op here, since toggle/delete are never gated by the automation
  // feature flag (a downgrade only blocks CREATING new automations, per the
  // post-downgrade policy).
  const toggleMutation = useMutation({
    mutationFn: ({ id, ativo }: { id: string; ativo: boolean }) =>
      updateInstagramAutomation(id, { ativo }),
    onSuccess: invalidate,
    onError: (err) => {
      if (isTombstoneCheckViolation(err)) {
        toast.error(t('reactivateNeedsTarget'));
        return;
      }
      onMutationError(err, t('toastUpdateError'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (automation: InstagramCommentAutomation) =>
      deleteInstagramAutomation(automation.id),
    onSuccess: (_data, automation) => {
      toast.success(t('toastDeleted'));
      // A automação some da tabela AGORA (delete confirmado); só depois disso
      // libera a mídia dela, fire-and-forget -- exclusão é fluxo normal, não
      // a exceção de "sessão abandonada" do form (ver AutomationFormDialog).
      if (automation.dm_media) {
        deleteAutomationMedia(automation.dm_media).catch(() => {});
      }
      invalidate();
    },
    onError: (err) => onMutationError(err, t('toastDeleteError')),
  });

  const clientesComAutomacao = useMemo(() => {
    const ids = new Set(automations.map((a) => a.client_id));
    return sortClientesByNome(clientes.filter((c) => c.id != null && ids.has(c.id)));
  }, [automations, clientes]);

  const filtered = useMemo(
    () =>
      clientFilter === 'todos'
        ? automations
        : automations.filter((a) => a.client_id === clientFilter),
    [automations, clientFilter],
  );

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (a: InstagramCommentAutomation) => {
    setEditing(a);
    setFormOpen(true);
  };
  /** Reuses `openEdit` (same setters, same dialog) and additionally forces
   * the "published" tab -- `AutomationFormDialog` only turns that into its
   * re-mirror mode (live Graph API picker) when the automation being edited
   * also carries `target_unlinked_at`, so this is safe to call generically. */
  const openRetarget = (a: InstagramCommentAutomation) => {
    setRetargetTab('published');
    openEdit(a);
  };
  /** `formOpen`'s only setter besides `onSaved` below -- both closing paths
   * must clear `retargetTab`, or a retarget flow (published) followed by
   * closing without saving would leak into the next normal edit. */
  const closeForm = (open: boolean) => {
    setFormOpen(open);
    if (!open) setRetargetTab(undefined);
  };
  // Abre o formulário de criação e avança o tour quando o overlay do passo 1
  // (surface "page") está ativo. Usada por todo botão/CTA de "criar" que pode
  // ser clicado enquanto esse overlay está montado -- o botão real do
  // header, o CTA do próprio TourOverlay e o CTA "Criar" da checklist -- para
  // não depender de cada ponto de entrada reimplementar a mesma guarda.
  const openCreateAndAdvanceTour = () => {
    openCreate();
    if (tour.activeStep?.surface === 'page') tour.next();
  };

  const columnCount = 9;

  const { hasFeature, isLoading: entLoading, features } = useEntitlements();
  const canCreate = !entLoading && hasFeature('feature_instagram_automation');
  // Story trigger, off unless the workspace's flag says so (fail closed). Copy and
  // contacts also talk about stories when a story automation already exists, so a
  // workspace turned off later still reads its own history.
  const storyUi = storyUiOn(features);
  const storiesVisible = storyUi || hasStoryAutomation(automations);
  const flagOff = !entLoading && !hasFeature('feature_instagram_automation');

  const readyQuery = useQuery({
    queryKey: ['ig-automation-ready-account'],
    queryFn: hasAutomationReadyAccount,
    staleTime: 60_000,
  });

  const dismissKey = `automacoes_checklist_dismissed:${profile?.conta_id ?? ''}`;
  const [checklistDismissed, setChecklistDismissed] = useState(false);
  useEffect(() => {
    setChecklistDismissed(localStorage.getItem(dismissKey) === '1');
  }, [dismissKey]);
  const dismissChecklist = () => {
    localStorage.setItem(dismissKey, '1');
    setChecklistDismissed(true);
  };

  const tour = useAutomationTour({
    contaId: profile?.conta_id ?? null,
    eligibleForAutoStart:
      automationsQuery.isSuccess &&
      readyQuery.isSuccess &&
      readyQuery.data === true &&
      automations.length === 0 &&
      canCreate,
  });

  // Encerramento por fechamento do dialog: observa a TRANSIÇÃO de formOpen,
  // não onOpenChange, porque salvar fecha via onSaved -> setFormOpen(false)
  // sem passar por onOpenChange (decisão do spec).
  const prevFormOpenRef = useRef(formOpen);
  useEffect(() => {
    if (prevFormOpenRef.current && !formOpen) tour.handleDialogClose();
    prevFormOpenRef.current = formOpen;
  }, [formOpen, tour]);

  /** The gate screens below on phones: same content under the page header. */
  const phoneFrame = (content: ReactNode) => (
    <div className="phone-auto">
      <PhonePageHeader title={t('title')} />
      {content}
    </div>
  );

  const showGateSkeleton =
    flagOff &&
    (automationsQuery.isPending || (automations.length === 0 && contactsCountQuery.isPending));
  const showGateError = flagOff && automationsQuery.isError;
  const showGateLocked = flagOff && automations.length === 0 && !hasContacts;

  const primaryAction = (
    <FeatureGate flag="feature_instagram_automation" label={t('featureLabel')}>
      <Button onClick={openCreateAndAdvanceTour} data-tour="nova-automacao">
        <Plus className="h-4 w-4" style={{ marginRight: '0.5rem' }} /> {t('newAutomation')}
      </Button>
    </FeatureGate>
  );
  // The gate screens (skeleton, error, upgrade) have no header: they register null.
  const inToolbar = usePageToolbar(
    showGateSkeleton || showGateError || showGateLocked
      ? null
      : { title: t('title'), primary: primaryAction },
  );

  if (showGateSkeleton) {
    return isPhone ? (
      phoneFrame(<CardListSkeleton rows={4} />)
    ) : (
      <PageSkeleton body="table" style={inToolbar ? undefined : { padding: '1.5rem' }} />
    );
  }
  if (showGateError) {
    const errorState = (
      <div style={{ padding: isPhone ? '2rem 0' : '4rem', textAlign: 'center' }}>
        <p style={{ color: 'var(--text-muted)', marginBottom: '1rem' }}>{t('loadError')}</p>
        <Button variant="outline" onClick={() => automationsQuery.refetch()}>
          {t('retry')}
        </Button>
      </div>
    );
    return isPhone ? phoneFrame(errorState) : errorState;
  }
  if (showGateLocked) {
    const locked = (
      <UpgradeLockedScreen featureLabel={t('featureLabel')} feature="feature_instagram_automation">
        <p className="text-sm max-w-md" style={{ color: 'var(--text-muted)' }}>
          {t('locked.pitch')}
        </p>
        <div className="flex flex-wrap justify-center gap-2.5 my-2">
          {[
            { icon: MessageCircle, label: t('locked.cardKeyword') },
            { icon: Link2, label: t('locked.cardButtons') },
            { icon: Reply, label: t('locked.cardReply') },
          ].map(({ icon: Icon, label }) => (
            <div
              key={label}
              className="rounded-xl border px-4 py-3 text-xs max-w-[180px] flex flex-col items-center gap-1.5"
              style={{ background: 'var(--card-bg)', borderColor: 'var(--border-color)' }}
            >
              <Icon className="h-4 w-4" />
              {label}
            </div>
          ))}
        </div>
      </UpgradeLockedScreen>
    );
    return isPhone ? phoneFrame(locked) : locked;
  }

  const contactsOnly = flagOff && automations.length === 0;
  // Forced only until the user picks a tab, so Automações stays reachable.
  const activeTab = contactsOnly && !tabExplicit ? 'contatos' : tab;

  const sharedOverlays = (
    <>
      {/* Sem !formOpen aqui, o overlay de página ficaria preso por cima de
        QUALQUER dialog aberto enquanto o tour segue no passo de página --
        o botão real, o CTA do card, a checklist, editar uma linha
        existente, ou qualquer botão futuro que abra o formulário. O tour
        pode continuar no índice 0 até o dialog fechar (handleDialogClose
        só encerra passos de surface "dialog"); ao fechar um dialog não
        relacionado ao tour, o card "Comece por aqui" reaparece, o que é
        aceitável. */}
      {tour.activeStep?.surface === 'page' && !formOpen && (
        <TourOverlay
          step={tour.activeStep}
          index={tour.activeIndex ?? 0}
          total={TOUR_STEPS.length}
          onNext={tour.next}
          onBack={tour.back}
          onSkip={tour.skip}
          onFinish={tour.finish}
          onCta={openCreateAndAdvanceTour}
        />
      )}

      <AutomationFormDialog
        open={formOpen}
        onOpenChange={closeForm}
        editing={editing}
        initialTab={retargetTab}
        storyUi={storyUi}
        tour={
          tour.activeStep?.surface === 'dialog'
            ? {
                step: tour.activeStep,
                index: tour.activeIndex ?? 0,
                total: TOUR_STEPS.length,
                onNext: tour.next,
                onBack: tour.back,
                onSkip: tour.skip,
                onFinish: tour.finish,
              }
            : undefined
        }
        onSaved={() => {
          setFormOpen(false);
          setRetargetTab(undefined);
          invalidate();
        }}
      />
    </>
  );

  const deleteDescription =
    deleteTarget?.trigger_kind === 'story_reply'
      ? t('deleteDescriptionStory')
      : t('deleteDescription');

  if (isPhone) {
    return (
      <>
        <AutomacoesPhone
          activeCount={automations.filter((a) => a.ativo).length}
          createAction={
            flagOff ? null : (
              <FeatureGate flag="feature_instagram_automation" label={t('featureLabel')}>
                <PhoneIconButton
                  label={t('newAutomation')}
                  variant="ink"
                  onClick={openCreateAndAdvanceTour}
                  data-tour="nova-automacao"
                >
                  <Plus aria-hidden="true" />
                </PhoneIconButton>
              </FeatureGate>
            )
          }
          lockedNotice={
            flagOff ? (
              <FeatureGate flag="feature_instagram_automation" label={t('featureLabel')}>
                {null}
              </FeatureGate>
            ) : null
          }
          tab={activeTab}
          onTabChange={setTab}
          storyUi={storyUi}
          tiebreakHint={storiesVisible ? t('tiebreakHintStory') : t('tiebreakHint')}
          contacts={<ContactsTab showOrigin={storiesVisible} />}
          checklist={
            !checklistDismissed && automationsQuery.isSuccess && readyQuery.isSuccess ? (
              <AutomacoesChecklist
                accountReady={readyQuery.data === true}
                hasAutomation={automations.length > 0}
                hasFirstDm={automations.some((a) => a.dms_sent_count > 0)}
                canCreate={canCreate}
                onCreate={openCreateAndAdvanceTour}
                onDismiss={dismissChecklist}
                onStartTour={canCreate ? tour.start : undefined}
              />
            ) : null
          }
          clientOptions={clientesComAutomacao}
          clientFilter={clientFilter}
          onClientFilterChange={setClientFilter}
          isLoading={isLoading}
          automations={filtered}
          hasAny={automations.length > 0}
          clientesById={clientesById}
          canEdit={can('automacoes', 'editar') === true}
          detailId={detailId}
          onOpenDetail={setDetailId}
          sends={sendsQuery.data}
          sendsLoading={sendsQuery.isLoading}
          sendsError={sendsQuery.isError}
          reachedByAutomation={reachedByAutomation}
          formatDateTime={(iso) => formatDate(iso, i18n.language)}
          onToggle={(a, ativo) => toggleMutation.mutate({ id: a.id, ativo })}
          onEdit={openEdit}
          onDelete={setDeleteTarget}
          onRetarget={openRetarget}
          onViewContacts={(a) =>
            navigate(contactsHref({ clientId: a.client_id, automationId: a.id }))
          }
        />

        {sharedOverlays}

        {/* The AlertDialog's phone face: same copy, same handler. */}
        <PhoneConfirmSheet
          open={deleteTarget != null}
          title={t('deleteTitle', { name: deleteTarget?.name ?? '' })}
          message={deleteDescription}
          cancelLabel={t('cancel')}
          onCancel={() => setDeleteTarget(null)}
          actions={[
            {
              label: t('delete'),
              destructive: true,
              onSelect: () => {
                if (deleteTarget) deleteMutation.mutate(deleteTarget);
                setDeleteTarget(null);
              },
            },
          ]}
        />
      </>
    );
  }

  return (
    // Under Vidro the panel already pads the content.
    <div style={inToolbar ? undefined : { padding: '1.5rem' }}>
      {!inToolbar && (
        <div className="header">
          <div
            className="header-title"
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
          >
            <h1>{t('title')}</h1>
          </div>
          <div className="header-actions">{primaryAction}</div>
        </div>
      )}

      <p
        className="flex items-center gap-1.5"
        style={{ color: 'var(--text-muted)', fontSize: '0.8rem', margin: '0 0 1rem' }}
      >
        <Info className="h-3.5 w-3.5" style={{ flexShrink: 0 }} />
        {storiesVisible ? t('tiebreakHintStory') : t('tiebreakHint')}
      </p>

      <Tabs
        value={activeTab}
        onValueChange={(v) => setTab(v as 'automacoes' | 'contatos')}
        style={{ marginBottom: '1rem' }}
      >
        <TabsList>
          <TabsTrigger value="automacoes">{t('contacts.tabAutomations')}</TabsTrigger>
          <TabsTrigger value="contatos">{t('contacts.tabContacts')}</TabsTrigger>
        </TabsList>
      </Tabs>

      {activeTab === 'contatos' ? (
        <ContactsTab showOrigin={storiesVisible} />
      ) : (
        <>
          {!checklistDismissed && automationsQuery.isSuccess && readyQuery.isSuccess && (
            <AutomacoesChecklist
              accountReady={readyQuery.data === true}
              hasAutomation={automations.length > 0}
              hasFirstDm={automations.some((a) => a.dms_sent_count > 0)}
              canCreate={canCreate}
              onCreate={openCreateAndAdvanceTour}
              onDismiss={dismissChecklist}
              onStartTour={canCreate ? tour.start : undefined}
            />
          )}

          {clientesComAutomacao.length > 0 && (
            <div style={{ marginBottom: '1rem', maxWidth: 260 }}>
              <Select
                value={String(clientFilter)}
                onValueChange={(v) => setClientFilter(v === 'todos' ? 'todos' : Number(v))}
              >
                <SelectTrigger aria-label={t('filterByClient')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">{t('allClients')}</SelectItem>
                  {clientesComAutomacao.map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      {c.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {isLoading ? (
            isDesktop ? (
              <TableSkeleton rows={5} columns={7} />
            ) : (
              <CardListSkeleton rows={4} />
            )
          ) : isDesktop ? (
            <div className="card animate-up" style={{ padding: '0.25rem 0', overflowX: 'auto' }}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead style={{ width: 32 }} />
                    <TableHead style={{ paddingLeft: '0.5rem' }}>{t('table.automation')}</TableHead>
                    <TableHead>{t('table.client')}</TableHead>
                    <TableHead>{t('table.target')}</TableHead>
                    <TableHead>{t('table.keywords')}</TableHead>
                    <TableHead>{t('table.dmsSent')}</TableHead>
                    <TableHead>{t('table.lastTriggered')}</TableHead>
                    <TableHead>{t('table.active')}</TableHead>
                    <TableHead style={{ width: 60 }} />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.length === 0 && (
                    <TableRow>
                      <TableCell
                        colSpan={columnCount}
                        style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}
                      >
                        {automations.length === 0 ? t('emptyNone') : t('emptyForClient')}
                      </TableCell>
                    </TableRow>
                  )}
                  {filtered.map((a) => {
                    const cliente = clientesById.get(a.client_id);
                    const expanded = expandedId === a.id;
                    return (
                      <Fragment key={a.id}>
                        <TableRow
                          style={{ cursor: 'pointer' }}
                          onClick={() => setExpandedId(expanded ? null : a.id)}
                          aria-expanded={expanded}
                        >
                          <TableCell>
                            {expanded ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </TableCell>
                          <TableCell style={{ fontWeight: 600, paddingLeft: '0.5rem' }}>
                            {a.name}
                            {showsTrigger(a, storyUi) && (
                              <div style={{ marginTop: 4 }}>
                                <TriggerBadge kind={a.trigger_kind} />
                              </div>
                            )}
                          </TableCell>
                          <TableCell>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                              <ClienteFoto
                                srcs={fotosDe(cliente)}
                                className="avatar avatar--photo"
                                style={{ width: 24, height: 24, objectFit: 'cover', flexShrink: 0 }}
                                fallback={
                                  <div
                                    className={`avatar ${avatarColorClass(cliente?.id ?? cliente?.nome)}`}
                                    style={{
                                      width: 24,
                                      height: 24,
                                      fontSize: '0.65rem',
                                      flexShrink: 0,
                                    }}
                                  >
                                    {cliente ? getInitials(cliente.nome) : '?'}
                                  </div>
                                }
                              />
                              <span>{cliente?.nome ?? t('clientRemoved')}</span>
                            </div>
                          </TableCell>
                          <TableCell onClick={(e) => e.stopPropagation()}>
                            <AutomationTargetCell
                              automation={a}
                              canEdit={can('automacoes', 'editar') === true}
                              onRetarget={openRetarget}
                            />
                          </TableCell>
                          <TableCell>
                            <div
                              className={cn(
                                'flex flex-wrap gap-1',
                                answersAnyReply(a) && 'items-center',
                              )}
                            >
                              {answersAnyReply(a) && <span>{t('anyReply')}</span>}
                              {a.keywords.map((k) => (
                                <Badge key={k} variant="outline" size="sm">
                                  {k}
                                </Badge>
                              ))}
                              {(a.dm_buttons ?? []).length > 0 && (
                                <Badge variant="neutral" size="sm">
                                  {t('table.buttonsCount', { count: (a.dm_buttons ?? []).length })}
                                </Badge>
                              )}
                              {a.dm_media && (
                                <Badge variant="neutral" size="sm">
                                  {t('table.cardBadge')}
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>{a.dms_sent_count}</TableCell>
                          <TableCell style={{ whiteSpace: 'nowrap' }}>
                            {a.last_triggered_at
                              ? formatDate(a.last_triggered_at, i18n.language)
                              : t('neverTriggered')}
                          </TableCell>
                          <TableCell onClick={(e) => e.stopPropagation()}>
                            <Switch
                              checked={a.ativo}
                              aria-label={a.ativo ? t('switchDeactivate') : t('switchActivate')}
                              onCheckedChange={(ativo) =>
                                toggleMutation.mutate({ id: a.id, ativo })
                              }
                            />
                          </TableCell>
                          <TableCell
                            onClick={(e) => e.stopPropagation()}
                            style={{ textAlign: 'right' }}
                          >
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8"
                                  aria-label={t('rowActions', { name: a.name })}
                                >
                                  <MoreVertical className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => openEdit(a)}>
                                  <Pencil
                                    className="h-3.5 w-3.5"
                                    style={{ marginRight: '0.5rem' }}
                                  />
                                  {t('edit')}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => setDeleteTarget(a)}
                                  className="text-destructive"
                                >
                                  <Trash2
                                    className="h-3.5 w-3.5"
                                    style={{ marginRight: '0.5rem' }}
                                  />
                                  {t('delete')}
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        </TableRow>
                        {expanded && (
                          <TableRow>
                            <TableCell
                              colSpan={columnCount}
                              style={{ background: 'var(--surface-hover)' }}
                            >
                              {(reachedByAutomation.get(a.id) ?? 0) > 0 && (
                                <Link
                                  to={contactsHref({ clientId: a.client_id, automationId: a.id })}
                                  className="inline-flex items-center gap-1.5 hover:underline"
                                  style={{
                                    fontSize: '0.8rem',
                                    fontWeight: 600,
                                    marginTop: '0.5rem',
                                  }}
                                >
                                  <Users className="h-3.5 w-3.5" />
                                  {t('contacts.viewContacts', {
                                    count: reachedByAutomation.get(a.id),
                                  })}
                                </Link>
                              )}
                              <SendsLog
                                sends={sendsQuery.data}
                                isLoading={sendsQuery.isLoading}
                                isError={sendsQuery.isError}
                              />
                            </TableCell>
                          </TableRow>
                        )}
                      </Fragment>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {filtered.length === 0 && (
                <p style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem 0' }}>
                  {automations.length === 0 ? t('emptyNone') : t('emptyForClient')}
                </p>
              )}
              {filtered.map((a) => {
                const cliente = clientesById.get(a.client_id);
                const expanded = expandedId === a.id;
                return (
                  <div key={a.id} className="team-card card animate-up">
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '0.75rem',
                        cursor: 'pointer',
                      }}
                      onClick={() => setExpandedId(expanded ? null : a.id)}
                      aria-expanded={expanded}
                    >
                      <div style={{ paddingTop: '0.15rem', flexShrink: 0 }}>
                        {expanded ? (
                          <ChevronDown className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                        ) : (
                          <ChevronRight
                            className="h-4 w-4"
                            style={{ color: 'var(--text-muted)' }}
                          />
                        )}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>{a.name}</span>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            marginTop: 4,
                            fontSize: '0.75rem',
                            color: 'var(--text-muted)',
                          }}
                        >
                          <ClienteFoto
                            srcs={fotosDe(cliente)}
                            className="avatar avatar--photo"
                            style={{ width: 18, height: 18, objectFit: 'cover', flexShrink: 0 }}
                            fallback={
                              <div
                                className={`avatar ${avatarColorClass(cliente?.id ?? cliente?.nome)}`}
                                style={{ width: 18, height: 18, fontSize: '0.6rem', flexShrink: 0 }}
                              >
                                {cliente ? getInitials(cliente.nome) : '?'}
                              </div>
                            }
                          />
                          <span>{cliente?.nome ?? t('clientRemoved')}</span>
                        </div>
                        <div
                          className="flex flex-wrap items-center gap-1"
                          style={{ marginTop: 6 }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {showsTrigger(a, storyUi) && <TriggerBadge kind={a.trigger_kind} />}
                          <AutomationTargetCell
                            automation={a}
                            canEdit={can('automacoes', 'editar') === true}
                            onRetarget={openRetarget}
                          />
                        </div>
                        {(a.keywords.length > 0 ||
                          answersAnyReply(a) ||
                          (a.dm_buttons ?? []).length > 0 ||
                          a.dm_media) && (
                          <div
                            className={cn(
                              'flex flex-wrap gap-1',
                              answersAnyReply(a) && 'items-center',
                            )}
                            style={{ marginTop: 6 }}
                          >
                            {answersAnyReply(a) && (
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                {t('anyReply')}
                              </span>
                            )}
                            {a.keywords.map((k) => (
                              <Badge key={k} variant="outline" size="sm">
                                {k}
                              </Badge>
                            ))}
                            {(a.dm_buttons ?? []).length > 0 && (
                              <Badge variant="neutral" size="sm">
                                {t('table.buttonsCount', { count: (a.dm_buttons ?? []).length })}
                              </Badge>
                            )}
                            {a.dm_media && (
                              <Badge variant="neutral" size="sm">
                                {t('table.cardBadge')}
                              </Badge>
                            )}
                          </div>
                        )}
                        <div
                          style={{
                            display: 'flex',
                            gap: '0.4rem',
                            marginTop: 6,
                            fontSize: '0.75rem',
                            color: 'var(--text-muted)',
                            flexWrap: 'wrap',
                          }}
                        >
                          <span>{t('table.dmsSent')}:</span>
                          <span>{a.dms_sent_count}</span>
                          <span>&bull;</span>
                          <span>
                            {a.last_triggered_at
                              ? formatDate(a.last_triggered_at, i18n.language)
                              : t('neverTriggered')}
                          </span>
                        </div>
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'flex-end',
                          gap: '0.5rem',
                          flexShrink: 0,
                        }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Switch
                          checked={a.ativo}
                          aria-label={a.ativo ? t('switchDeactivate') : t('switchActivate')}
                          onCheckedChange={(ativo) => toggleMutation.mutate({ id: a.id, ativo })}
                        />
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 shrink-0 mb-0"
                              aria-label={t('rowActions', { name: a.name })}
                            >
                              <MoreVertical className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => openEdit(a)}>
                              <Pencil className="h-3.5 w-3.5" style={{ marginRight: '0.5rem' }} />
                              {t('edit')}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => setDeleteTarget(a)}
                              className="text-destructive"
                            >
                              <Trash2 className="h-3.5 w-3.5" style={{ marginRight: '0.5rem' }} />
                              {t('delete')}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>
                    {expanded && (
                      <div
                        style={{
                          marginTop: '0.75rem',
                          paddingTop: '0.75rem',
                          borderTop: '1px solid var(--border-color)',
                        }}
                      >
                        {(reachedByAutomation.get(a.id) ?? 0) > 0 && (
                          <Link
                            to={contactsHref({ clientId: a.client_id, automationId: a.id })}
                            className="inline-flex items-center gap-1.5 hover:underline"
                            style={{
                              fontSize: '0.8rem',
                              fontWeight: 600,
                              marginTop: '0.5rem',
                            }}
                          >
                            <Users className="h-3.5 w-3.5" />
                            {t('contacts.viewContacts', {
                              count: reachedByAutomation.get(a.id),
                            })}
                          </Link>
                        )}
                        <SendsLog
                          sends={sendsQuery.data}
                          isLoading={sendsQuery.isLoading}
                          isError={sendsQuery.isError}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {sharedOverlays}

      <AlertDialog
        open={deleteTarget != null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('deleteTitle', { name: deleteTarget?.name ?? '' })}
            </AlertDialogTitle>
            <AlertDialogDescription>{deleteDescription}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteTarget) deleteMutation.mutate(deleteTarget);
                setDeleteTarget(null);
              }}
            >
              {t('delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function SendsLog({
  sends,
  isLoading,
  isError,
}: {
  sends: InstagramAutomationSend[] | undefined;
  isLoading: boolean;
  isError: boolean;
}) {
  const { t, i18n } = useTranslation('automations');
  if (isLoading) {
    return <ListSkeleton rows={2} style={{ padding: '0.5rem 0' }} />;
  }
  if (isError) {
    return (
      <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem', padding: '0.5rem 0' }}>
        {t('sendsLoadError')}
      </p>
    );
  }
  if (!sends || sends.length === 0) {
    return (
      <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem', padding: '0.5rem 0' }}>
        {t('sendsEmpty')}
      </p>
    );
  }
  return (
    <div style={{ display: 'grid', gap: 6, padding: '0.5rem 0' }}>
      {sends.map((s) => {
        return (
          <div
            key={s.id}
            className="flex flex-wrap items-center gap-2"
            style={{ fontSize: '0.8rem' }}
          >
            <Badge variant={SEND_STATUS_VARIANT[s.status]} size="sm">
              {t(`sendStatus.${s.status}`)}
            </Badge>
            {s.dm_kind === 'buttons_fallback_text' && (
              <Badge variant="neutral" size="sm">
                {t('sendStatus.buttons_fallback_text')}
              </Badge>
            )}
            {s.dm_kind === 'card_fallback_buttons' && (
              <Badge variant="neutral" size="sm">
                {t('sendStatus.card_fallback_buttons')}
              </Badge>
            )}
            {s.dm_kind === 'card_fallback_text' && (
              <Badge variant="neutral" size="sm">
                {t('sendStatus.card_fallback_text')}
              </Badge>
            )}
            <span style={{ fontWeight: 600 }}>
              @{s.commenter_username ?? t('unknownCommenter')}
            </span>
            <span style={{ color: 'var(--text-muted)' }}>
              {formatDate(s.comment_created_at, i18n.language)}
            </span>
            {s.comment_text && (
              <span style={{ color: 'var(--text-muted)' }}>"{truncate(s.comment_text, 80)}"</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
