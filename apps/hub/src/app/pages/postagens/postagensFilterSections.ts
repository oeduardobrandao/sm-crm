import type { TFunction } from 'i18next';
import type { FilterSection } from '@mesaas/ios-kit';
import type { StatusFilter } from '../../../components/StatusFilterChips';
import type { MediaFilter } from '../../../components/MediaFilterDropdown';
import type { MonthFilterOption } from '../../../components/MonthFilterDropdown';
import { ALL_MONTHS } from '../../../lib/postView';
import type { PostFilters } from '../../../lib/postFilters';

type PickedStatus = Exclude<StatusFilter, 'all'>;
type PickedMedia = Exclude<MediaFilter, 'all'>;

const STATUSES: { key: PickedStatus; labelKey: string }[] = [
  { key: 'enviado_cliente', labelKey: 'hubPosts:postagens.status.enviadoCliente' },
  { key: 'aprovado_cliente', labelKey: 'hubPosts:postagens.status.aprovadoCliente' },
  { key: 'correcao_cliente', labelKey: 'hubPosts:postagens.status.correcaoCliente' },
];

const MEDIA: { key: PickedMedia; labelKey: string }[] = [
  { key: 'with', labelKey: 'hubPosts:postagens.mediaFilter.with' },
  { key: 'without', labelKey: 'hubPosts:postagens.mediaFilter.without' },
];

export interface BuildSectionsArgs {
  filters: PostFilters;
  setFilters: (next: PostFilters) => void;
  statusCounts: Record<StatusFilter, number>;
  mediaCounts: { with: number; without: number };
  monthOptions: MonthFilterOption[];
  t: TFunction;
  /** "Novembro de 2026" for `2026-11`, "Sem data" for `none`. */
  monthLabel: (key: string) => string;
}

/**
 * The Postagens filters sheet (ruling 7): Status and Mídia as single-pick chips (tapping the
 * picked chip clears it) and Mês as a drill-in list, hidden with one month or fewer like the
 * web dropdown. Every label carries the cross-faceted count.
 */
export function buildSections({
  filters,
  setFilters,
  statusCounts,
  mediaCounts,
  monthOptions,
  t,
  monthLabel,
}: BuildSectionsArgs): FilterSection[] {
  const withCount = (label: string, count: number) => t('hubApp:posts.chipCount', { label, count });

  const sections: FilterSection[] = [
    {
      type: 'chips',
      key: 'status',
      label: t('hubApp:posts.filterStatus'),
      chips: STATUSES.map(({ key, labelKey }) => ({
        key,
        label: withCount(t(labelKey), statusCounts[key]),
        selected: filters.status === key,
        onToggle: () => setFilters({ ...filters, status: filters.status === key ? 'all' : key }),
      })),
    },
    {
      type: 'chips',
      key: 'media',
      label: t('hubApp:posts.filterMedia'),
      chips: MEDIA.map(({ key, labelKey }) => ({
        key,
        label: withCount(t(labelKey), mediaCounts[key]),
        selected: filters.media === key,
        onToggle: () => setFilters({ ...filters, media: filters.media === key ? 'all' : key }),
      })),
    },
  ];

  if (monthOptions.length > 1) {
    const selected = filters.month === ALL_MONTHS ? [] : [filters.month];
    sections.push({
      type: 'lists',
      key: 'month',
      lists: [
        {
          key: 'month',
          title: t('hubApp:posts.filterMonth'),
          allLabel: t('hubPosts:postagens.monthFilter.all'),
          options: monthOptions.map((o) => ({
            value: o.key,
            label: withCount(monthLabel(o.key), o.count),
          })),
          selected,
          // The drill-in list is a multi-select CheckList: a new tick arrives appended to the
          // current one. Keep only the value that was not picked before; none means all months.
          onChange: (next) => {
            const picked = next.find((v) => !selected.includes(String(v)));
            setFilters({ ...filters, month: picked === undefined ? ALL_MONTHS : String(picked) });
          },
        },
      ],
    });
  }

  return sections;
}
