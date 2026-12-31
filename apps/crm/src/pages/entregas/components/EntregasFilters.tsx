import type { DisplayFormat } from '@mesaas/platforms';
import { i18n } from '@mesaas/i18n';
import { useTranslation } from 'react-i18next';
import { useState, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  CalendarClock,
  Check,
  ChevronDown,
  CircleDot,
  Gauge,
  LayoutTemplate,
  Milestone,
  PackageOpen,
  Shapes,
  SlidersHorizontal,
  UserCheck,
  UserPen,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { PessoaAvatar } from '@/components/PessoaAvatar';
import { getInitials } from '@/lib/initials';
import type { Cliente, Membro, WorkflowTemplate } from '../../../store';
import { FORMAT_ORDER, TIPO_LABELS, TIPO_COLORS } from '../postLabels';
import { useStatusRegistry } from '@/hooks/useStatusRegistry';
import type { StatusKey } from '../statusRegistry';
import { PRAZO_PRESET_LABELS, PRAZO_PRESET_ORDER, type PrazoPreset } from '../etapaPrazo';
import type { MaterialKind } from '../materialSummary';
import { ClienteFoto } from '@/components/ClienteFoto';
import { useClienteAvatars } from '@/hooks/useClienteAvatars';

export type StatusFilter = 'atrasado' | 'urgente' | 'em_dia';

/** Every dropdown is multi-select: an empty array means "no filter" (show all). */
export interface FilterState {
  filterClientes: number[];
  filterMembros: number[];
  filterPostResponsaveis: number[];
  filterStatus: StatusFilter[];
  filterSearch: string;
  filterEtapas: string[];
  filterTemplates: number[];
  filterTipos: DisplayFormat[];
  filterPostStatus: StatusKey[];
  /** Pedido de material (Publicações only). Read as `?? []`: callers/saved views may lack it. */
  filterMaterial: MaterialKind[];
  filterPrazo: PrazoPreset[];
  /** Custom etapa-deadline range, 'YYYY-MM-DD' or '' for an open end. */
  filterPrazoFrom: string;
  filterPrazoTo: string;
}

export const EMPTY_FILTERS: FilterState = {
  filterClientes: [],
  filterMembros: [],
  filterPostResponsaveis: [],
  filterStatus: [],
  filterSearch: '',
  filterEtapas: [],
  filterTemplates: [],
  filterTipos: [],
  filterPostStatus: [],
  filterMaterial: [],
  filterPrazo: [],
  filterPrazoFrom: '',
  filterPrazoTo: '',
};

/** 'posts': the Publicações modes — busca, cliente, status do post, tipo,
 *  responsável, responsável do post, etapa and prazo are shown; "Responsável"
 *  and "Todas as etapas" read the etapa the post is IN (postStageOf: a do
 *  fluxo, ou a do processo individual), while "Responsável do post" reads the
 *  post's own responsavel_id. Só templates e o status de prazo ficam
 *  escondidos, com o estado preservado. */
export type FiltersMode = 'entregas' | 'posts';

interface EntregasFiltersProps {
  filters: FilterState;
  onChange: (filters: FilterState) => void;
  clientes: Cliente[];
  membros: Membro[];
  templates: WorkflowTemplate[];
  etapaNames: string[];
  mode?: FiltersMode;
  /** Vidro shell: right-aligned item at the end of the desktop pill row (the busca input). */
  trailing?: ReactNode;
}

export const STATUS_OPTIONS: { value: StatusFilter; label: string; color: string }[] = [
  {
    value: 'atrasado',
    get label() {
      return i18n.t('entregas:entregasFilters.statusAtrasado');
    },
    color: 'var(--danger)',
  },
  {
    value: 'urgente',
    get label() {
      return i18n.t('entregas:entregasFilters.statusUrgente');
    },
    color: 'var(--warning)',
  },
  {
    value: 'em_dia',
    get label() {
      return i18n.t('entregas:entregasFilters.statusEmDia');
    },
    color: 'var(--success)',
  },
];

export function countActiveFilters(filters: FilterState, mode: FiltersMode): number {
  const counted =
    mode === 'posts'
      ? [
          filters.filterClientes,
          filters.filterMembros,
          filters.filterPostResponsaveis,
          filters.filterEtapas,
          filters.filterTipos,
          filters.filterPostStatus,
          filters.filterMaterial ?? [],
        ]
      : [
          filters.filterClientes,
          filters.filterMembros,
          filters.filterPostResponsaveis,
          filters.filterStatus,
          filters.filterEtapas,
          filters.filterTemplates,
        ];
  // Prazo applies in BOTH modes: the fluxos board reads it through
  // matchesEtapaPrazo just like the posts one does.
  const prazoActive =
    filters.filterPrazo.length > 0 || !!filters.filterPrazoFrom || !!filters.filterPrazoTo;
  return counted.filter((v) => v.length > 0).length + (prazoActive ? 1 : 0);
}

interface MultiSelectOption<T extends string | number> {
  value: T;
  label: string;
  color?: string;
  /** Small leading visual (initials avatar), same pattern as the card's
   *  responsável menu. Rendered in the menu rows and in the trigger summary. */
  avatar?: React.ReactNode;
}

function membroAvatar(m: Pick<Membro, 'id' | 'nome' | 'avatar_url'>): React.ReactNode {
  return (
    <PessoaAvatar
      nome={m.nome}
      fotoUrl={m.avatar_url}
      seed={m.id}
      size={18}
      className="!text-[0.5rem]"
    />
  );
}

function clienteAvatar(c: Cliente, fotos: string[]): React.ReactNode {
  return (
    <ClienteFoto
      srcs={fotos}
      style={{ width: 18, height: 18, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
      fallback={
        <span
          aria-hidden="true"
          style={{
            width: 18,
            height: 18,
            borderRadius: '50%',
            background: c.cor || 'var(--surface-hover)',
            color: '#fff',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '0.5rem',
            fontWeight: 700,
            flexShrink: 0,
          }}
        >
          {(c.sigla || getInitials(c.nome)).slice(0, 2).toUpperCase()}
        </span>
      }
    />
  );
}

/** "<first label> +N" summary once more than one option is picked. */
function summarizeSelection<T extends string | number>(
  options: MultiSelectOption<T>[],
  selected: T[],
): string | null {
  const selectedOptions = options.filter((o) => selected.includes(o.value));
  const first = selectedOptions[0];
  if (!first) return null;
  return selectedOptions.length === 1
    ? first.label
    : `${first.label} +${selectedOptions.length - 1}`;
}

/**
 * Pill dropdown holding any number of selected values.
 * Trigger reads "<first label> +N" once more than one option is picked.
 */
function MultiSelectFilter<T extends string | number>({
  placeholder,
  icon: Icon,
  options,
  selected,
  onSelectedChange,
  isStacked,
}: {
  placeholder: string;
  icon?: LucideIcon;
  options: MultiSelectOption<T>[];
  selected: T[];
  onSelectedChange: (next: T[]) => void;
  isStacked: boolean;
}) {
  const { t } = useTranslation('entregas');
  const selectedOptions = options.filter((o) => selected.includes(o.value));
  const first = selectedOptions[0];
  const label = summarizeSelection(options, selected) ?? placeholder;

  const toggle = (value: T) => {
    onSelectedChange(
      selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value],
    );
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size={isStacked ? 'default' : 'sm'}
          className={`text-xs font-normal shadow-sm mb-0 justify-between ${
            isStacked
              ? 'h-9 px-3 gap-1.5 w-full rounded-lg'
              : 'entregas-filter-pill h-8 px-2.5 gap-1 rounded-full w-auto [&_svg]:size-3.5'
          } ${selected.length > 0 ? 'border-[var(--primary-color)]' : ''}`}
        >
          <span className="flex items-center gap-1 truncate">
            {first?.avatar ?? (Icon && <Icon className="h-3.5 w-3.5 opacity-60 shrink-0" />)}
            {first?.color && (
              <span
                className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
                style={{ background: first.color }}
              />
            )}
            <span className="truncate">{label}</span>
          </span>
          <ChevronDown className="h-3.5 w-3.5 opacity-60 shrink-0" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[320px] overflow-y-auto min-w-[200px]">
        {options.length === 0 && (
          <DropdownMenuItem disabled className="text-xs">
            {t('entregasFilters.noOptions')}
          </DropdownMenuItem>
        )}
        {options.map((o) => {
          const isChecked = selected.includes(o.value);
          return (
            // A plain item with an always-visible box: the shared CheckboxItem only
            // renders a tick once checked, which hides that these are multi-select.
            <DropdownMenuItem
              key={String(o.value)}
              role="menuitemcheckbox"
              aria-checked={isChecked}
              className="gap-2 text-xs"
              // Keep the menu open so several values can be picked in one go
              onSelect={(e) => {
                e.preventDefault();
                toggle(o.value);
              }}
            >
              <span
                aria-hidden
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border ${
                  isChecked
                    ? 'border-[var(--primary-color)] bg-[var(--primary-color)]'
                    : 'border-input'
                }`}
              >
                {isChecked && <Check className="h-3 w-3 text-black" strokeWidth={3} />}
              </span>
              <span className="flex items-center gap-2">
                {o.avatar}
                {o.color && (
                  <span
                    className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ background: o.color }}
                  />
                )}
                {o.label}
              </span>
            </DropdownMenuItem>
          );
        })}
        {selected.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onSelectedChange([])} className="text-xs">
              {t('entregasFilters.clearSelection')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Summary the prazo trigger and its chip share: "Hoje +1" | "Personalizado". */
function prazoSummary(filters: FilterState): string | null {
  const rangeActive = !!filters.filterPrazoFrom || !!filters.filterPrazoTo;
  const activeCount = filters.filterPrazo.length + (rangeActive ? 1 : 0);
  if (activeCount === 0) return null;
  return filters.filterPrazo.length > 0
    ? `${PRAZO_PRESET_LABELS[filters.filterPrazo[0]]}${activeCount > 1 ? ` +${activeCount - 1}` : ''}`
    : i18n.t('entregas:entregasFilters.custom');
}

/**
 * "Prazo da etapa" filter: preset buckets (Atrasado/Hoje/Amanhã/Próximos 7 dias)
 * plus a custom date range for fine-tuning. A Popover instead of a DropdownMenu
 * because it embeds date inputs — menu keyboard/typeahead would fight them.
 */
function PrazoEtapaFilter({
  filters,
  onChange,
  isStacked,
}: {
  filters: FilterState;
  onChange: (f: FilterState) => void;
  isStacked: boolean;
}) {
  const { filterPrazo, filterPrazoFrom, filterPrazoTo } = filters;
  const summary = prazoSummary(filters);
  const { t } = useTranslation('entregas');
  const label = summary ?? t('entregasFilters.prazo');

  const togglePreset = (preset: PrazoPreset) => {
    onChange({
      ...filters,
      filterPrazo: filterPrazo.includes(preset)
        ? filterPrazo.filter((p) => p !== preset)
        : [...filterPrazo, preset],
    });
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size={isStacked ? 'default' : 'sm'}
          className={`text-xs font-normal shadow-sm mb-0 justify-between ${
            isStacked
              ? 'h-9 px-3 gap-1.5 w-full rounded-lg'
              : 'entregas-filter-pill h-8 px-2.5 gap-1 rounded-full w-auto [&_svg]:size-3.5'
          } ${summary ? 'border-[var(--primary-color)]' : ''}`}
        >
          <span className="flex items-center gap-1 truncate">
            <CalendarClock className="h-3.5 w-3.5 opacity-60 shrink-0" />
            <span className="truncate">{label}</span>
          </span>
          <ChevronDown className="h-3.5 w-3.5 opacity-60 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[300px] p-2">
        <div className="flex flex-col">
          {PRAZO_PRESET_ORDER.map((preset) => {
            const isChecked = filterPrazo.includes(preset);
            return (
              <button
                key={preset}
                type="button"
                role="menuitemcheckbox"
                aria-checked={isChecked}
                onClick={() => togglePreset(preset)}
                className="flex items-center gap-2 rounded-sm px-2 py-1.5 text-xs hover:bg-accent text-left"
              >
                <span
                  aria-hidden
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border ${
                    isChecked
                      ? 'border-[var(--primary-color)] bg-[var(--primary-color)]'
                      : 'border-input'
                  }`}
                >
                  {isChecked && <Check className="h-3 w-3 text-black" strokeWidth={3} />}
                </span>
                {PRAZO_PRESET_LABELS[preset]}
              </button>
            );
          })}
        </div>
        <div className="mt-2 border-t pt-2">
          <p className="px-2 pb-1.5 text-[0.65rem] font-semibold uppercase tracking-wide text-muted-foreground">
            {t('entregasFilters.custom')}
          </p>
          <div className="flex items-center gap-2 px-2">
            <label className="flex flex-1 min-w-0 flex-col gap-1 text-[0.65rem] text-muted-foreground">
              {t('entregasFilters.from')}
              <Input
                type="date"
                value={filterPrazoFrom}
                onChange={(e) => onChange({ ...filters, filterPrazoFrom: e.target.value })}
                className="h-8 w-full min-w-0 !text-xs mb-0 px-2"
              />
            </label>
            <label className="flex flex-1 min-w-0 flex-col gap-1 text-[0.65rem] text-muted-foreground">
              {t('entregasFilters.to')}
              <Input
                type="date"
                value={filterPrazoTo}
                onChange={(e) => onChange({ ...filters, filterPrazoTo: e.target.value })}
                className="h-8 w-full min-w-0 !text-xs mb-0 px-2"
              />
            </label>
          </div>
        </div>
        {summary && (
          <button
            type="button"
            onClick={() =>
              onChange({ ...filters, filterPrazo: [], filterPrazoFrom: '', filterPrazoTo: '' })
            }
            className="mt-2 w-full rounded-sm px-2 py-1.5 text-xs hover:bg-accent text-left"
          >
            {t('entregasFilters.clearSelection')}
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function EntregasFilters({
  filters,
  onChange,
  clientes,
  membros,
  templates,
  etapaNames,
  mode = 'entregas',
  trailing,
}: EntregasFiltersProps) {
  const { t } = useTranslation('entregas');
  const isPosts = mode === 'posts';
  const [sheetOpen, setSheetOpen] = useState(false);
  const statusRegistry = useStatusRegistry();
  const { fotosDe } = useClienteAvatars(clientes);
  const activeClientes = clientes
    .filter((c) => c.status === 'ativo')
    .sort((a, b) => a.nome.localeCompare(b.nome));
  const sortedMembros = [...membros].sort((a, b) => a.nome.localeCompare(b.nome));
  const sortedTemplates = [...templates].sort((a, b) => a.nome.localeCompare(b.nome));
  const sortedEtapaNames = [...etapaNames].sort((a, b) => a.localeCompare(b));
  const activeCount = countActiveFilters(filters, mode);

  const clienteOptions = activeClientes
    .filter((c) => c.id != null)
    .map((c) => ({ value: c.id!, label: c.nome, avatar: clienteAvatar(c, fotosDe(c)) }));
  const membroOptions = sortedMembros
    .filter((m) => m.id != null)
    .map((m) => ({ value: m.id!, label: m.nome, avatar: membroAvatar(m) }));
  const etapaOptions = sortedEtapaNames.map((name) => ({ value: name, label: name }));
  const templateOptions = sortedTemplates
    .filter((tpl) => tpl.id != null)
    .map((tpl) => ({ value: tpl.id!, label: tpl.nome }));
  const tipoOptions = FORMAT_ORDER.map((format) => ({
    value: format,
    label: TIPO_LABELS[format],
    color: TIPO_COLORS[format],
  }));
  const postStatusOptions = statusRegistry.options.map((o) => ({
    value: o.key,
    label: o.kind === 'custom' ? `· ${o.label}` : o.label,
    color: o.color,
  }));

  const materialOptions: MultiSelectOption<MaterialKind>[] = [
    { value: 'aguardando', label: t('entregasFilters.materialAguardando') },
    { value: 'recebido', label: t('entregasFilters.materialRecebido') },
  ];

  // Same set of dropdowns rendered two ways: inline pills on desktop
  // (isStacked=false) and stacked full-width rows inside the mobile sheet
  // (isStacked=true) -- mirrors the pattern already shipped in TarefasFilters.
  const renderControls = (isStacked: boolean) =>
    isPosts ? (
      <>
        <MultiSelectFilter
          placeholder={t('entregasFilters.cliente')}
          icon={Users}
          options={clienteOptions}
          selected={filters.filterClientes}
          onSelectedChange={(filterClientes) => onChange({ ...filters, filterClientes })}
          isStacked={isStacked}
        />
        <MultiSelectFilter
          placeholder={t('entregasFilters.postStatus')}
          icon={CircleDot}
          options={postStatusOptions}
          selected={filters.filterPostStatus}
          onSelectedChange={(filterPostStatus) => onChange({ ...filters, filterPostStatus })}
          isStacked={isStacked}
        />
        <MultiSelectFilter
          placeholder={t('entregasFilters.material')}
          icon={PackageOpen}
          options={materialOptions}
          selected={filters.filterMaterial ?? []}
          onSelectedChange={(filterMaterial) => onChange({ ...filters, filterMaterial })}
          isStacked={isStacked}
        />
        <MultiSelectFilter
          placeholder={t('entregasFilters.responsavel')}
          icon={UserCheck}
          options={membroOptions}
          selected={filters.filterMembros}
          onSelectedChange={(filterMembros) => onChange({ ...filters, filterMembros })}
          isStacked={isStacked}
        />
        <MultiSelectFilter
          placeholder={t('entregasFilters.postResponsavel')}
          icon={UserPen}
          options={membroOptions}
          selected={filters.filterPostResponsaveis}
          onSelectedChange={(filterPostResponsaveis) =>
            onChange({ ...filters, filterPostResponsaveis })
          }
          isStacked={isStacked}
        />
        <MultiSelectFilter
          placeholder={t('entregasFilters.allEtapas')}
          icon={Milestone}
          options={etapaOptions}
          selected={filters.filterEtapas}
          onSelectedChange={(filterEtapas) => onChange({ ...filters, filterEtapas })}
          isStacked={isStacked}
        />
        <MultiSelectFilter
          placeholder={t('entregasFilters.allTipos')}
          icon={Shapes}
          options={tipoOptions}
          selected={filters.filterTipos}
          onSelectedChange={(filterTipos) => onChange({ ...filters, filterTipos })}
          isStacked={isStacked}
        />
        <PrazoEtapaFilter filters={filters} onChange={onChange} isStacked={isStacked} />
      </>
    ) : (
      <>
        <MultiSelectFilter
          placeholder={t('entregasFilters.status')}
          icon={Gauge}
          options={STATUS_OPTIONS}
          selected={filters.filterStatus}
          onSelectedChange={(filterStatus) => onChange({ ...filters, filterStatus })}
          isStacked={isStacked}
        />
        <MultiSelectFilter
          placeholder={t('entregasFilters.cliente')}
          icon={Users}
          options={clienteOptions}
          selected={filters.filterClientes}
          onSelectedChange={(filterClientes) => onChange({ ...filters, filterClientes })}
          isStacked={isStacked}
        />
        <MultiSelectFilter
          placeholder={t('entregasFilters.responsavel')}
          icon={UserCheck}
          options={membroOptions}
          selected={filters.filterMembros}
          onSelectedChange={(filterMembros) => onChange({ ...filters, filterMembros })}
          isStacked={isStacked}
        />
        <MultiSelectFilter
          placeholder={t('entregasFilters.postResponsavel')}
          icon={UserPen}
          options={membroOptions}
          selected={filters.filterPostResponsaveis}
          onSelectedChange={(filterPostResponsaveis) =>
            onChange({ ...filters, filterPostResponsaveis })
          }
          isStacked={isStacked}
        />
        <MultiSelectFilter
          placeholder={t('entregasFilters.allEtapas')}
          icon={Milestone}
          options={etapaOptions}
          selected={filters.filterEtapas}
          onSelectedChange={(filterEtapas) => onChange({ ...filters, filterEtapas })}
          isStacked={isStacked}
        />
        <MultiSelectFilter
          placeholder={t('entregasFilters.allTemplates')}
          icon={LayoutTemplate}
          options={templateOptions}
          selected={filters.filterTemplates}
          onSelectedChange={(filterTemplates) => onChange({ ...filters, filterTemplates })}
          isStacked={isStacked}
        />
        <PrazoEtapaFilter filters={filters} onChange={onChange} isStacked={isStacked} />
      </>
    );

  return (
    <>
      {/* Desktop: every dropdown inline on the toolbar. The busca input lives
          on the VistasTabs row above (EntregasPage renders it), not here. */}
      <div className="hidden min-[901px]:flex flex-wrap items-center gap-1.5 mb-0 animate-up grow basis-full min-w-[240px]">
        {renderControls(false)}
        {activeCount > 0 && (
          <Button
            variant="ghost"
            className="h-8 px-2.5 text-xs font-normal mb-0 shrink-0"
            onClick={() => onChange({ ...EMPTY_FILTERS, filterSearch: filters.filterSearch })}
          >
            {t('entregasFilters.clearFilters')}
          </Button>
        )}
        {/* The busca is a bit narrower here than on its own row, so it still fits beside
            the pills with a filter active and "Limpar filtros" showing. */}
        {trailing != null && <div className="ml-auto shrink-0 [&>div]:!w-[180px]">{trailing}</div>}
      </div>

      {/* Mobile: a single "Filtros" button opening a bottom sheet, instead of
          every pill wrapping across two or three lines of the first fold. */}
      <div className="flex min-[901px]:hidden items-center animate-up shrink-0">
        <Button
          variant="outline"
          className="h-9 rounded-full px-3 text-xs gap-1.5 font-normal shadow-sm shrink-0 mb-0"
          onClick={() => setSheetOpen(true)}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          {t('entregasFilters.filters')}
          {activeCount > 0 && (
            <span
              className="inline-flex items-center justify-center rounded-full text-[0.6rem] font-semibold leading-none"
              style={{
                background: 'var(--primary-color)',
                color: '#000',
                width: '1.1rem',
                height: '1.1rem',
              }}
            >
              {activeCount}
            </span>
          )}
        </Button>
      </div>

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="bottom" className="rounded-t-[24px] max-h-[85vh] overflow-y-auto pb-24">
          <SheetHeader className="mb-4">
            <SheetTitle className="text-base">{t('entregasFilters.filters')}</SheetTitle>
            <SheetDescription className="sr-only">
              {isPosts ? t('entregasFilters.sheetDescPosts') : t('entregasFilters.sheetDescFluxos')}
            </SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-3">{renderControls(true)}</div>
          {activeCount > 0 && (
            <Button
              variant="ghost"
              className="w-full mt-4 text-xs"
              onClick={() => onChange({ ...EMPTY_FILTERS, filterSearch: filters.filterSearch })}
            >
              {t('entregasFilters.clearFilters')}
            </Button>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
