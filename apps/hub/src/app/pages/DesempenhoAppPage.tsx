import { lazy, Suspense, useCallback, useEffect } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Cell, GroupedList, PickerCell, SegmentedControl } from '@mesaas/ios-kit';
import { useHub } from '../../HubContext';
import { useDashboardView } from '../../hooks/useDashboardView';
import { accountStats, followersDelta } from '../../lib/accountSummary';
import { formatCompact, formatCount, formatDayMonth } from '../../lib/dashboardFormat';
import type { DashboardPlatform, HubAccountSummary } from '../../types';
import { isHubAppMode } from '../mode';
import { TopRow } from './desempenho/TopRow';
import { accountTexts, deltaText, platformLabel } from '../../lib/accountText';

const loadCharts = () => import('../../components/dashboard/DashboardCharts');
const DashboardCharts = lazy(loadCharts);

const PERIODS = [30, 60, 90] as const;

function parsePlatform(raw: string | null): DashboardPlatform | null {
  return raw === 'instagram' || raw === 'tiktok' ? raw : null;
}

/** Desempenho (`desempenho?plataforma=`): app mode only; outside it, back to the Hub home. */
export function DesempenhoAppPage() {
  if (!isHubAppMode()) return <Navigate to=".." replace />;
  return <DesempenhoContent />;
}

function AccountGroup({ account, locale }: { account: HubAccountSummary; locale: string }) {
  const { t } = useTranslation('hubHome');
  const { sync, footer, status, platformName } = accountTexts(t, account, locale, new Date());
  return (
    <GroupedList header={platformName} footer={footer ?? undefined}>
      <Cell
        label={account.username ? `@${account.username}` : platformName}
        value={status}
        subtitle={sync ?? undefined}
      />
    </GroupedList>
  );
}

function Tiles({ account, locale }: { account: HubAccountSummary; locale: string }) {
  const { t } = useTranslation('hubHome');
  const { t: tApp } = useTranslation('hubApp');
  const delta = deltaText(t, account, locale);
  const tone = followersDelta(account)?.positive ? 'positive' : 'negative';
  return (
    <div className="hub-app-tiles hub-app-desempenho__tiles">
      <div className="hub-app-tile">
        <span className="hub-app-tile__value">{formatCount(account.followerCount, locale)}</span>
        <span className="hub-app-tile__label">{tApp('dashboard.followers', 'Seguidores')}</span>
        {delta && (
          <span className="hub-app-desempenho__delta" data-tone={tone}>
            {delta}
          </span>
        )}
      </div>
      {accountStats(account).map((s) => (
        <div key={s.key} className="hub-app-tile">
          <span className="hub-app-tile__value">{formatCompact(s.value, locale)}</span>
          <span className="hub-app-tile__label">{t(s.labelKey, s.defaultLabel)}</span>
        </div>
      ))}
    </div>
  );
}

function DesempenhoContent() {
  const { t, i18n } = useTranslation('hubHome');
  const { t: tApp } = useTranslation('hubApp');
  const locale = i18n.language === 'en' ? 'en-US' : 'pt-BR';
  const { token } = useHub();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedPlatform = parsePlatform(searchParams.get('plataforma'));

  // Stable: useDashboardView lists it in its effects.
  const onSelectPlatform = useCallback(
    (p: DashboardPlatform | null) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (p) next.set('plataforma', p);
          else next.delete('plataforma');
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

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

  if (loading) return <div className="hub-app-desempenho" aria-busy="true" />;

  if (!view) {
    return (
      <div className="hub-app-desempenho">
        <GroupedList aria-label={tApp('home.loadFailed')}>
          <Cell
            label={tApp('home.loadFailed')}
            onClick={() =>
              void queryClient.invalidateQueries({ queryKey: ['hub-dashboard', token] })
            }
          />
        </GroupedList>
      </div>
    );
  }

  const { data, platform } = view;

  if (platform !== 'tiktok' && !data.account) {
    return (
      <div className="hub-app-desempenho">
        <GroupedList aria-label={t('dashboard.title', 'Desempenho')}>
          <Cell
            label={t(
              'dashboard.connectInstagram',
              'Conecte o Instagram para ver métricas de desempenho.',
            )}
          />
        </GroupedList>
      </div>
    );
  }

  const followerCaption = historySince
    ? t('followerChart.historySince', 'Histórico disponível desde {{date}}.', {
        date: formatDayMonth(historySince, locale),
      })
    : undefined;

  const showAccount = account !== undefined && (!pending || platform === switchValue);

  const topTitle =
    platform === 'tiktok'
      ? t('dashboard.topVideosTitle', 'Melhores vídeos')
      : t('dashboard.topPostsTitle', 'Melhores Posts');

  return (
    <div className="hub-app-desempenho">
      {accounts.length === 2 && (
        <SegmentedControl<DashboardPlatform>
          aria-label={t('dashboard.platformLabel', 'Plataforma')}
          options={accounts.map((a) => ({
            value: a.platform,
            label: platformLabel(t, a.platform),
          }))}
          value={switchValue}
          onChange={(p) => onSelectPlatform(p)}
        />
      )}

      <GroupedList aria-label={tApp('dashboard.period', 'Período')}>
        <PickerCell<number>
          label={tApp('dashboard.period', 'Período')}
          options={PERIODS.map((p) => ({
            value: p,
            label: tApp('dashboard.periodDays', '{{count}} dias', { count: p }),
          }))}
          value={period}
          onChange={(p) => {
            if (p !== null && p !== period) setPeriod(p);
          }}
        />
      </GroupedList>

      {/* The placeholder answer keeps these valid while a period loads, so they stay mounted;
          a platform switch hides them, since the placeholder is the other platform's account. */}
      {showAccount && <AccountGroup account={account} locale={locale} />}
      {showAccount && <Tiles account={account} locale={locale} />}

      {pending ? (
        <div aria-busy="true" />
      ) : (
        <>
          <GroupedList aria-label={t('dashboard.title', 'Desempenho')}>
            <li className="hub-app-desempenho__chart">
              <Suspense fallback={null}>
                {platform === 'tiktok' && data.tiktok ? (
                  <DashboardCharts
                    platform="tiktok"
                    followerHistory={data.tiktok.followerHistory}
                    viewsHistory={data.tiktok.viewsHistory}
                    followerCaption={followerCaption}
                  />
                ) : (
                  <DashboardCharts
                    platform="instagram"
                    followerHistory={data.followerHistory}
                    reachHistory={data.reachHistory}
                  />
                )}
              </Suspense>
            </li>
          </GroupedList>

          <section className="phone-kit phone-group" aria-label={topTitle}>
            <h2 className="phone-group__header">{topTitle}</h2>
            {platform === 'tiktok' ? (
              <TopRow platform="tiktok" videos={data.tiktok?.topVideos ?? []} />
            ) : (
              <TopRow platform="instagram" posts={data.topPosts} />
            )}
          </section>
        </>
      )}
    </div>
  );
}
