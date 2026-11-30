import { useTranslation } from 'react-i18next';
import { CalendarDays, CheckCircle2, ImagePlus, ListChecks, Send } from 'lucide-react';
import { Cell, GroupedList } from '@mesaas/ios-kit';
import type { HubAgendaItem } from '../../../types';
import { localeDe } from '../../../pages/agenda/AgendaCard';
import { quando } from '../../../pages/agenda/formatar';

interface Props {
  base: string;
  posts: number;
  materialItems: number;
  linhas: number;
  event: HubAgendaItem | null;
  /** False while any source is still loading: the empty state must not flash. */
  ready: boolean;
}

/** Rows come from the same sources as the Aprovações badge, plus the next shared event. */
export function NeedsYouGroup({ base, posts, materialItems, linhas, event, ready }: Props) {
  const { t, i18n } = useTranslation('hubApp');
  const empty = posts + materialItems + linhas === 0 && !event;
  if (empty && !ready) return null;

  if (empty) {
    return (
      <GroupedList header={t('home.needsYou')} aria-label={t('home.needsYou')}>
        <Cell label={t('home.allCaughtUp')} icon={<CheckCircle2 size={18} />} />
      </GroupedList>
    );
  }

  const when = event ? quando(event, localeDe(i18n.language)) : null;
  return (
    <GroupedList header={t('home.needsYou')} aria-label={t('home.needsYou')}>
      {posts > 0 && (
        <Cell
          label={t('home.rows.posts', { count: posts })}
          icon={<Send size={18} />}
          to={`${base}/aprovacoes`}
        />
      )}
      {materialItems > 0 && (
        <Cell
          label={t('home.rows.material', { count: materialItems })}
          icon={<ImagePlus size={18} />}
          to={`${base}/aprovacoes?aba=material`}
        />
      )}
      {linhas > 0 && (
        <Cell
          label={t('home.rows.linhas', { count: linhas })}
          icon={<ListChecks size={18} />}
          to={`${base}/aprovacoes?aba=linha`}
        />
      )}
      {event && when && (
        <Cell
          label={event.titulo}
          subtitle={[when.dia, when.horaInicio].filter(Boolean).join(', ')}
          icon={<CalendarDays size={18} />}
          to={`${base}/agenda?ocorrencia=${event.ocorrencia_id}`}
        />
      )}
    </GroupedList>
  );
}
