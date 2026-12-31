import type { FilterState, StatusFilter } from './components/EntregasFilters';
import { EMPTY_FILTERS } from './components/EntregasFilters';
import { MATERIAL_KINDS } from './materialSummary';
import type { EntregasMode } from './components/ModeToggle';
import { FORMAT_ORDER } from './postLabels';
import { isStatusKeyToken } from './statusRegistry';
import type { StatusKey } from './statusRegistry';
import { PRAZO_PRESET_ORDER } from './etapaPrazo';

export type ActiveView = 'kanban' | 'chart' | 'calendar' | 'list' | 'concluded' | 'fila' | 'linha';

/** Spec §4.1: filtro de entidade do quadro de Fluxos. `fluxos` é o default do
 *  parser/serializador para que vistas salvas antigas continuem casando por
 *  igualdade de string enquanto o quadro estiver em Fluxos. */
export type EntidadeFilter = 'todos' | 'fluxos' | 'posts';
const ENTIDADES: readonly EntidadeFilter[] = ['todos', 'fluxos', 'posts'];

/** "Agrupar por" da vista Lista. `prazo` é o default do parser/serializador e
 *  sai da URL, para que vistas salvas antigas da Lista continuem casando por
 *  igualdade de string. */
export type ListGroupBy = 'prazo' | 'postagem' | 'cliente' | 'responsavel' | 'etapa' | 'nenhum';
export const LIST_GROUP_BYS: readonly ListGroupBy[] = [
  'prazo',
  'postagem',
  'cliente',
  'responsavel',
  'etapa',
  'nenhum',
];
export const DEFAULT_LIST_GROUP_BY: ListGroupBy = 'prazo';

const VIEWS: readonly ActiveView[] = [
  'kanban',
  'chart',
  'calendar',
  'list',
  'concluded',
  'fila',
  'linha',
];
const STATUS_VALUES: readonly StatusFilter[] = ['atrasado', 'urgente', 'em_dia'];

export interface EntregasViewState {
  view: ActiveView;
  /** Mode of the ACTIVE view (only meaningful for kanban/calendar/list). */
  mode: EntregasMode;
  /** Only meaningful for kanban/list in mode 'entregas'. */
  entidade: EntidadeFilter;
  /** Only meaningful for view 'fila': the member chosen EXPLICITLY in the
   *  picker. null = the logged-in user's own fila, which is what a URL or a
   *  saved vista without `membro=` means for whoever opens it. */
  filaMembro: number | null;
  /** Only meaningful for view 'list': how the Lista splits its rows. */
  listGroupBy: ListGroupBy;
  /** Only meaningful for the Publicações Lista: posts já postados ficam ocultos
   *  por padrão e `postados=1` os mostra. */
  showPostados: boolean;
  /** Only meaningful for view 'linha' (Linha editorial): the month being edited, `YYYY-MM`.
   *  The client reuses `filters.filterClientes` (first value only). */
  mes?: string;
  filters: FilterState;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MES_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Serializes the page state into a shareable query string. Defaults are omitted
 * so the URL stays clean ('' for the default kanban/entregas/no-filters state).
 * Multi-value filters use repeated params (etapas=Design&etapas=Copy) so values
 * containing commas survive the round trip.
 */
export function serializeEntregasQuery(state: EntregasViewState): string {
  const p = new URLSearchParams();
  if (state.view !== 'kanban') p.set('view', state.view);
  if (state.mode !== 'entregas') p.set('mode', state.mode);
  if (state.entidade !== 'fluxos') p.set('entidade', state.entidade);
  if (state.view === 'fila' && state.filaMembro != null) p.set('membro', String(state.filaMembro));
  if (state.view === 'linha' && state.mes && MES_RE.test(state.mes)) p.set('mes', state.mes);
  if (state.view === 'list' && state.listGroupBy !== DEFAULT_LIST_GROUP_BY)
    p.set('agrupar', state.listGroupBy);
  if (state.view === 'list' && state.mode === 'publicacoes' && state.showPostados)
    p.set('postados', '1');

  const f = state.filters;
  if (f.filterSearch) p.set('q', f.filterSearch);
  const append = (key: string, values: readonly (string | number)[]) => {
    for (const v of values) p.append(key, String(v));
  };
  append('clientes', f.filterClientes);
  append('membros', f.filterMembros);
  append('resp', f.filterPostResponsaveis);
  append('status', f.filterStatus);
  append('etapas', f.filterEtapas);
  append('templates', f.filterTemplates);
  append('tipos', f.filterTipos);
  append('pstatus', f.filterPostStatus);
  append('material', f.filterMaterial ?? []);
  append('prazo', f.filterPrazo);
  if (f.filterPrazoFrom) p.set('de', f.filterPrazoFrom);
  if (f.filterPrazoTo) p.set('ate', f.filterPrazoTo);
  return p.toString();
}

/** Inverse of serializeEntregasQuery. Unknown/malformed values fall back to defaults. */
export function parseEntregasQuery(p: URLSearchParams): EntregasViewState {
  const rawView = p.get('view') as ActiveView | null;
  const view = rawView && VIEWS.includes(rawView) ? rawView : 'kanban';
  const mode: EntregasMode = p.get('mode') === 'publicacoes' ? 'publicacoes' : 'entregas';

  const rawEntidade = p.get('entidade') as EntidadeFilter | null;
  const entidade: EntidadeFilter =
    rawEntidade && ENTIDADES.includes(rawEntidade) ? rawEntidade : 'fluxos';

  const rawMembro = p.get('membro');
  const parsedMembro = rawMembro ? parseInt(rawMembro, 10) : NaN;
  const filaMembro = view === 'fila' && !isNaN(parsedMembro) ? parsedMembro : null;

  const rawAgrupar = p.get('agrupar') as ListGroupBy | null;
  const listGroupBy: ListGroupBy =
    view === 'list' && rawAgrupar && LIST_GROUP_BYS.includes(rawAgrupar)
      ? rawAgrupar
      : DEFAULT_LIST_GROUP_BY;
  const showPostados = view === 'list' && mode === 'publicacoes' && p.get('postados') === '1';

  const rawMes = p.get('mes') ?? '';
  const mes = view === 'linha' && MES_RE.test(rawMes) ? rawMes : undefined;

  const nums = (key: string) =>
    p
      .getAll(key)
      .map((v) => parseInt(v, 10))
      .filter((n) => !isNaN(n));
  const oneOf = <T extends string>(key: string, valid: readonly T[]): T[] =>
    p.getAll(key).filter((v): v is T => (valid as readonly string[]).includes(v));
  const day = (key: string) => {
    const v = p.get(key) ?? '';
    return DATE_RE.test(v) ? v : '';
  };

  const filters: FilterState = {
    ...EMPTY_FILTERS,
    filterSearch: p.get('q') ?? '',
    filterClientes: nums('clientes'),
    filterMembros: nums('membros'),
    filterPostResponsaveis: nums('resp'),
    filterStatus: oneOf('status', STATUS_VALUES),
    filterEtapas: p.getAll('etapas'),
    filterTemplates: nums('templates'),
    filterTipos: oneOf('tipos', FORMAT_ORDER),
    // Canonical statuses plus 'custom:<uuid>' tokens. Unknown custom ids
    // simply match no post; the filter UI prunes them on the next change.
    filterPostStatus: p.getAll('pstatus').filter(isStatusKeyToken) as StatusKey[],
    filterMaterial: oneOf('material', MATERIAL_KINDS),
    filterPrazo: oneOf('prazo', PRAZO_PRESET_ORDER),
    filterPrazoFrom: day('de'),
    filterPrazoTo: day('ate'),
  };

  return {
    view,
    mode,
    entidade,
    filaMembro,
    listGroupBy,
    showPostados,
    ...(mes ? { mes } : {}),
    filters,
  };
}
