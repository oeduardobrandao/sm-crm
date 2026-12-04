import { useEffect, useState } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { format } from 'date-fns';
import { useDateFnsLocale } from '@mesaas/i18n';
import { toast } from 'sonner';
import { getDashboardStats, getClientes, type Cliente } from '../../store';
import { useAuth } from '../../context/AuthContext';
import { ImportBanner } from '../../components/import/ImportBanner';
import { isClientScoped } from '@/lib/permissions';
import { TrialNudgeCard } from '../../components/billing/TrialNudgeCard';
import { WhatsAppSupportCard } from '@/components/support/WhatsAppSupportCard';
import { RewindDashboardCard } from '@/components/rewind/RewindDashboardCard';
import { ClientHealthMonitor } from './components/ClientHealthMonitor';
import { AgentPendingSection } from './components/AgentPendingSection';
import { TodayCard } from './components/TodayCard';
import { MinhaFilaCard } from './components/MinhaFilaCard';
import { FinanceKpiStrip } from './components/FinanceKpiStrip';
import { InicioPrazos } from './components/InicioPrazos';
import { InicioHealthTable } from './components/InicioHealthTable';
import { DashboardPhone } from './phone/DashboardPhone';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { usePageToolbar } from '@/components/layout/PageToolbarContext';
import { reportPurchaseConversion } from '@/lib/googleAdsLoader';

export default function DashboardPage() {
  const { role, workspaceRole, canSeeFinancials, membership } = useAuth();
  const clientScoped = isClientScoped(membership);
  // workspaceRole reflects the ACTIVE workspace; profile-level `role` goes
  // stale across workspace switches (a user can be owner in one workspace and
  // agent in another). Fall back to `role` only while membership resolves.
  const isAgent = (workspaceRole ?? role) === 'agent';
  const isPhone = !useIsDesktop(768);

  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  // Stripe returns here after an onboarding checkout. The plan lands via webhook,
  // so re-read a few times rather than trusting the first response — same
  // treatment CobrancaPage gives its own return.
  useEffect(() => {
    const trial = searchParams.get('trial');
    if (!trial) return;
    if (trial === 'started') {
      toast.success('Teste de 30 dias ativado! Atualizando seu plano…');
      reportPurchaseConversion();
      let tries = 0;
      const id = window.setInterval(() => {
        tries += 1;
        queryClient.invalidateQueries({ queryKey: ['billing'] });
        // The entitlements cache is keyed ['workspace-limits', workspaceId]
        // (useWorkspaceLimits) with a 5 minute staleTime. The prefix alone
        // reaches the workspace-scoped entry without needing the id; getting
        // this key wrong leaves ProtectedRoute gating on the old plan for five
        // minutes, so a user who just started a trial to unlock relatórios
        // walks straight into the upgrade paywall.
        queryClient.invalidateQueries({ queryKey: ['workspace-limits'] });
        if (tries >= 5) window.clearInterval(id);
      }, 2000);
      setSearchParams({}, { replace: true });
      return () => window.clearInterval(id);
    }
    setSearchParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const results = useQueries({
    queries: [
      {
        queryKey: ['dashboardStats', canSeeFinancials, clientScoped],
        queryFn: () => getDashboardStats(canSeeFinancials, clientScoped),
        retry: 1,
      },
      { queryKey: ['clientes'], queryFn: getClientes, retry: 1 },
    ],
  });
  const [statsRes, clientesRes] = results;
  const stats = statsRes.data ?? null;
  const clientes: Cliente[] = clientesRes.data ?? [];

  // ---- finance figures ----
  const transacoes = stats?.transacoes ?? [];
  const aReceber = transacoes
    .filter((tx) => tx.tipo === 'entrada' && tx.status === 'agendado')
    .reduce((s, tx) => s + Number(tx.valor), 0);
  const aPagar = transacoes
    .filter((tx) => tx.tipo === 'saida' && tx.status === 'agendado')
    .reduce((s, tx) => s + Number(tx.valor), 0);

  const importBanner = clientesRes.data && (
    <ImportBanner clienteCount={clientes.length} clientScoped={clientScoped} />
  );
  const financeStrip = canSeeFinancials === true && stats && (
    <FinanceKpiStrip
      aReceber={aReceber}
      aPagar={aPagar}
      saldoProjetado={stats.saldo}
      receitaMensal={stats.receitaMensal}
      canSeeFinancials={canSeeFinancials}
    />
  );

  // The Vidro toolbar carries the page title; the desktop dashboard has no in-page header to hide.
  const { t } = useTranslation('dashboard');
  const dateLocale = useDateFnsLocale();
  const today = format(new Date(), t('dateFormat.weekdayDayMonth'), { locale: dateLocale });
  // Vidro "Agência / Só meus": narrows the Prazos list to the user's own items. Agents only
  // ever see their own, so they get no toggle.
  const [onlyMine, setOnlyMine] = useState(false);
  const inToolbar = usePageToolbar({
    title: t('inicio.title'),
    subtitle: today.charAt(0).toUpperCase() + today.slice(1),
    actions: !isAgent && (
      <div data-slot="toggle-group" role="group" aria-label={t('inicio.scope.label')}>
        {([false, true] as const).map((mine) => (
          <button
            key={String(mine)}
            type="button"
            data-slot="toggle-group-item"
            data-state={onlyMine === mine ? 'on' : 'off'}
            aria-pressed={onlyMine === mine}
            onClick={() => setOnlyMine(mine)}
          >
            {mine ? t('inicio.scope.meus') : t('inicio.scope.agencia')}
          </button>
        ))}
      </div>
    ),
  });

  if (isPhone) {
    return (
      <DashboardPhone
        isAgent={isAgent}
        banner={!isAgent && <RewindDashboardCard />}
        cards={
          !isAgent && (
            <>
              <TrialNudgeCard />
              <WhatsAppSupportCard />
            </>
          )
        }
        footer={
          <>
            {importBanner}
            {financeStrip}
          </>
        }
      />
    );
  }

  if (inToolbar) {
    return (
      <div className="inicio-vidro">
        {!isAgent && <RewindDashboardCard />}
        <div className="inicio-vidro__top">
          <InicioPrazos onlyMine={onlyMine} />
          <div className="inicio-vidro__side">
            <MinhaFilaCard />
            {!isAgent && <TrialNudgeCard />}
            {!isAgent && <WhatsAppSupportCard />}
          </div>
        </div>
        {isAgent ? <AgentPendingSection /> : <InicioHealthTable />}
        {importBanner}
        {financeStrip}
      </div>
    );
  }

  return (
    <div>
      {!isAgent && <RewindDashboardCard />}
      <TodayCard />
      <MinhaFilaCard />

      {!isAgent && <TrialNudgeCard />}
      {!isAgent && <WhatsAppSupportCard />}

      {/* Agents see their own pending work where managers see client health. */}
      {isAgent ? <AgentPendingSection /> : <ClientHealthMonitor />}

      {importBanner}

      {financeStrip}
    </div>
  );
}
