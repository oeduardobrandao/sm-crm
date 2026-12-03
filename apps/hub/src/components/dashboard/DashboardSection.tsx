import { lazy, Suspense, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useHub } from '../../HubContext';
import { formatDayMonth } from '../../lib/dashboardFormat';
import { accountSync } from '../../lib/accountSummary';
import { useDashboardView } from '../../hooks/useDashboardView';
import type { DashboardPlatform, HubAccountSummary } from '../../types';
import { PeriodSelector } from './PeriodSelector';
import { TopPostsRow } from './TopPostsRow';
import { TopVideosRow } from './TopVideosRow';
import { PlatformSwitch } from './PlatformSwitch';
import { AccountStatusPill } from './AccountStatusPill';
import { DASHBOARD_SECTION_ID } from './useDashboardPlatform';
import { SectionHeader } from '../SectionHeader';

const loadCharts = () => import('./DashboardCharts');
const DashboardCharts = lazy(loadCharts);

const chartSkeleton = (
  <>
    <div className="h-[280px] rounded-2xl hub-bg-soft animate-pulse" />
    <div className="h-[280px] rounded-2xl hub-bg-soft animate-pulse" />
  </>
);

function AccountLine({ account, locale }: { account: HubAccountSummary; locale: string }) {
  const { t } = useTranslation('hubHome');
  const day = (iso: string) => formatDayMonth(iso, locale);
  // The web line keeps its reconnect rule: any stored sync string prints, even an unparsable one.
  const line =
    account.state === 'needs_reconnect'
      ? account.lastSyncedAt
        ? ({ kind: 'last', iso: account.lastSyncedAt } as const)
        : null
      : accountSync(account, new Date());
  let sync: string | null = null;
  if (line?.kind === 'last') {
    sync = t('accounts.sync.last', 'Última atualização em {{date}}', { date: day(line.iso) });
  } else if (line?.kind === 'minutes') {
    sync = t('accounts.sync.minutes', 'Atualizado há {{n}} min', { n: line.n });
  } else if (line?.kind === 'hours') {
    sync = t('accounts.sync.hours', 'Atualizado há {{n}} h', { n: line.n });
  } else if (line?.kind === 'date') {
    sync = t('accounts.sync.date', 'Atualizado em {{date}}', { date: day(line.iso) });
  } else if (line?.kind === 'never') {
    sync = t('accounts.sync.never', 'Aguardando a primeira atualização');
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mb-5">
      {account.username && (
        <span className="min-w-0 truncate text-[13px] font-medium hub-tx2">
          @{account.username}
        </span>
      )}
      <AccountStatusPill state={account.state} />
      {sync && <span className="ml-auto text-[12.5px] hub-tx3">{sync}</span>}
    </div>
  );
}

const bodySkeleton = (
  <>
    <div className="flex gap-3 mb-6">
      {Array.from({ length: 5 }).map((_, i) => (
        <div
          key={i}
          className="min-w-[160px] h-[220px] rounded-2xl hub-bg-soft animate-pulse flex-shrink-0"
        />
      ))}
    </div>
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">{chartSkeleton}</div>
  </>
);

export function DashboardSection({
  sectionNumber,
  selectedPlatform = null,
  onSelectPlatform,
}: {
  sectionNumber?: number;
  selectedPlatform?: DashboardPlatform | null;
  onSelectPlatform?: (p: DashboardPlatform | null) => void;
} = {}) {
  const { t, i18n } = useTranslation('hubHome');
  const locale = i18n.language === 'en' ? 'en-US' : 'pt-BR';
  const { token } = useHub();
  // Download the chart chunk alongside the dashboard request rather than after it.
  useEffect(() => {
    loadCharts().catch(() => {});
  }, []);

  const {
    period,
    setPeriod,
    loading,
    pending,
    view,
    accounts,
    account,
    switchValue,
    historySince,
  } = useDashboardView({ token, selectedPlatform, onSelectPlatform });

  if (loading) {
    return (
      <div id={DASHBOARD_SECTION_ID} className="mb-12 scroll-mt-24 md:scroll-mt-6">
        <div className="flex justify-between items-center mb-5">
          <div className="h-7 w-36 rounded-lg hub-bg-soft animate-pulse" />
          <div className="h-8 w-32 rounded-lg hub-bg-soft animate-pulse" />
        </div>
        {bodySkeleton}
      </div>
    );
  }

  if (!view) return null;
  const { data, platform } = view;

  if (platform !== 'tiktok' && !data.account) {
    return (
      <div
        id={DASHBOARD_SECTION_ID}
        className="mb-12 scroll-mt-24 md:scroll-mt-6 hub-card p-8 text-center"
      >
        <p className="text-sm hub-tx3">
          {t('dashboard.connectInstagram', 'Conecte o Instagram para ver métricas de desempenho.')}
        </p>
      </div>
    );
  }

  const controls = (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {accounts.length === 2 && (
        <PlatformSwitch value={switchValue} onChange={(p) => onSelectPlatform?.(p)} />
      )}
      <PeriodSelector value={period} onChange={setPeriod} />
    </div>
  );

  const followerCaption = historySince
    ? t('followerChart.historySince', 'Histórico disponível desde {{date}}.', {
        date: formatDayMonth(historySince, locale),
      })
    : undefined;

  return (
    <div id={DASHBOARD_SECTION_ID} className="mb-12 scroll-mt-24 md:scroll-mt-6">
      {sectionNumber !== undefined ? (
        <SectionHeader
          number={sectionNumber}
          label={t('home.pauta.section.results', 'Resultados')}
          title={t('dashboard.title', 'Desempenho')}
          action={controls}
        />
      ) : (
        <div className="flex flex-wrap justify-between items-center gap-3 mb-5">
          <h2 className="font-display text-xl font-semibold tracking-tight hub-txt">
            {t('dashboard.title', 'Desempenho')}
          </h2>
          {controls}
        </div>
      )}

      {pending ? (
        <div aria-busy="true">{bodySkeleton}</div>
      ) : (
        <>
          {account && <AccountLine account={account} locale={locale} />}

          {platform === 'tiktok' && data.tiktok ? (
            <>
              <div className="mb-6">
                <h3 className="text-[13px] font-semibold hub-tx2 mb-3">
                  {t('dashboard.topVideosTitle', 'Melhores vídeos')}
                </h3>
                <TopVideosRow videos={data.tiktok.topVideos} />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Suspense fallback={chartSkeleton}>
                  <DashboardCharts
                    platform="tiktok"
                    followerHistory={data.tiktok.followerHistory}
                    viewsHistory={data.tiktok.viewsHistory}
                    followerCaption={followerCaption}
                  />
                </Suspense>
              </div>
            </>
          ) : (
            <>
              <div className="mb-6">
                <h3 className="text-[13px] font-semibold hub-tx2 mb-3">
                  {t('dashboard.topPostsTitle', 'Melhores Posts')}
                </h3>
                <TopPostsRow posts={data.topPosts} />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Suspense fallback={chartSkeleton}>
                  <DashboardCharts
                    platform="instagram"
                    followerHistory={data.followerHistory}
                    reachHistory={data.reachHistory}
                  />
                </Suspense>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
