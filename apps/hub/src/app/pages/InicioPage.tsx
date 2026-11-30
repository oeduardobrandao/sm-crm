import { useLocation } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Cell, GroupedList, LargeTitleHeader } from '@mesaas/ios-kit';
import { useHub } from '../../HubContext';
import {
  hubAgendaQuery,
  hubLinhasQuery,
  hubMaterialRequestsQuery,
  hubPostsQuery,
} from '../../queries';
import { ConnectedAccounts } from '../../components/dashboard/ConnectedAccounts';
import { agendaWithin48h, greetingName, homeStats } from '../../lib/homeStats';
import { NeedsYouGroup } from './inicio/NeedsYouGroup';
import { StatTiles } from './inicio/StatTiles';
import { UpcomingGroup } from './inicio/UpcomingGroup';

const noop = () => undefined;

/** The Início tab: what needs the client, the month's numbers and what publishes next. */
export function InicioPage() {
  const { t } = useTranslation('hubApp');
  const { bootstrap, token, person } = useHub();
  const { pathname } = useLocation();
  const base = pathname.replace(/\/$/, '');
  const useLinha = bootstrap.feature_linha_editorial === true;
  const useAgenda = bootstrap.feature_agenda === true;

  const posts = useQuery(hubPostsQuery(token));
  const material = useQuery(hubMaterialRequestsQuery(token));
  const linhas = useQuery({ ...hubLinhasQuery(token), enabled: useLinha });
  const agenda = useInfiniteQuery({ ...hubAgendaQuery(token), enabled: useAgenda });

  const now = new Date();
  const stats = homeStats(posts.data?.posts ?? [], now);
  // Same value as usePendingApprovalsCount: open requests, not undone items.
  const materialItems = material.data?.length ?? 0;
  const linhasSent = (linhas.data?.linhas ?? []).filter((l) => l.status === 'enviada').length;
  const event = useAgenda
    ? (agendaWithin48h(agenda.data?.pages[0]?.itens ?? [], now)[0] ?? null)
    : null;
  const ready =
    posts.data !== undefined &&
    !material.isPending &&
    (!useLinha || !linhas.isPending) &&
    (!useAgenda || !agenda.isPending);

  const name = greetingName(person, bootstrap.cliente_nome ?? '');

  if (posts.isError && posts.data === undefined) {
    return (
      <div>
        <LargeTitleHeader
          title={name ? t('home.greeting', { name }) : t('home.greetingAnon')}
          subtitle={bootstrap.cliente_nome || undefined}
        />
        <GroupedList aria-label={t('home.loadFailed')}>
          <Cell label={t('home.loadFailed')} onClick={() => void posts.refetch()} />
        </GroupedList>
      </div>
    );
  }

  return (
    <div>
      <LargeTitleHeader
        title={name ? t('home.greeting', { name }) : t('home.greetingAnon')}
        subtitle={bootstrap.cliente_nome || undefined}
      />
      <NeedsYouGroup
        base={base}
        posts={stats.pendingCount}
        materialItems={materialItems}
        linhas={linhasSent}
        event={event}
        ready={ready}
      />
      {posts.data !== undefined && (
        <StatTiles thisMonthCount={stats.thisMonthCount} approvalRate={stats.approvalRate} />
      )}
      <UpcomingGroup base={base} posts={stats.upcoming} />
      <ConnectedAccounts onOpenPlatform={noop} className="mb-4" />
    </div>
  );
}
