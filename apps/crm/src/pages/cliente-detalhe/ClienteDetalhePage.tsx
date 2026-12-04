import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { UserX, AlertTriangle } from 'lucide-react';
import { DetailSkeleton } from '@/components/ui/skeletons';
import { Button } from '@/components/ui/button';
import { getCliente, getInitials } from '../../store';
import { useAuth } from '../../context/AuthContext';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { usePageToolbar } from '@/components/layout/PageToolbarContext';
import { ClientePhoneSectionShell, useClienteSectionBack } from './phone/ClientePhoneChrome';
import {
  ClienteAvatar,
  ClienteBackButton,
  ClienteBadges,
  ClienteDetalheHeader,
  ClienteEditButton,
} from './ClienteDetalheHeader';
import { RewindClientButton } from '@/components/rewind/RewindClientButton';
import { ClienteDetalheNav } from './ClienteDetalheNav';
import { ClienteEditDialog } from './ClienteEditDialog';
import {
  CLIENTE_TABS,
  clienteTabGuardOutcome,
  financeiroTabGuardOutcome,
  type ClienteDetalheOutletContext,
} from './clienteTabs.model';

/**
 * Shell for /clientes/:id/*: loads the client, renders the header + tab nav,
 * and hands `{ clienteId, cliente }` to whichever tab route matched via
 * `<Outlet context>`. Mirrors ConfiguracaoLayout's gating order (loading ->
 * membershipResolved branches -> per-tab access check) rather than inventing
 * new logic — see clienteTabs.model.ts for the tab list and access rules.
 */
export default function ClienteDetalhePage() {
  const { id: idParam } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { user, workspaceRole, membershipResolved, canSeeFinancials, can, loading } = useAuth();
  const { t } = useTranslation('clients');
  const { t: tc } = useTranslation();
  const [editOpen, setEditOpen] = useState(false);

  const clienteId = parseInt(idParam ?? '', 10);
  const validId = !isNaN(clienteId);
  // Phones (PLAN F3.1): no header + pill strip; the index route is a sections list and
  // every section renders under one nav bar. Tablet and desktop keep the layout below.
  const isPhone = !useIsDesktop(768);
  const sectionBack = useClienteSectionBack(clienteId);

  useEffect(() => {
    if (!loading && !user) navigate('/login');
  }, [loading, user, navigate]);

  // Hooks must run unconditionally regardless of the guards below, so this
  // query is declared before any early return; `enabled` just no-ops it for
  // an invalid id.
  const { data: cliente, isLoading: loadingCliente } = useQuery({
    queryKey: ['cliente', clienteId],
    queryFn: () => getCliente(clienteId),
    enabled: validId,
  });

  // Shared by the photo-upload trigger and the header's "Editar" button
  // (which opens ClienteEditDialog below) -- a custom role with only
  // `clientes:ver` must not reach either mutation surface, even though it
  // can view this page (Task 14, revisão externa round 4, P2).
  const canEditClient = can('clientes', 'editar') === true;

  // Desktop Vidro toolbar: this layout route registers for every tab under it (the
  // tabs never register). Null until the session, the membership and the client are
  // all in, so no state below (skeleton, access cards, not-found) shows a name.
  const inToolbar = usePageToolbar(
    !loading && user && workspaceRole !== null && !loadingCliente && cliente
      ? {
          leading: (
            <>
              <ClienteBackButton onBack={() => navigate('/clientes')} />
              <ClienteAvatar
                clienteId={clienteId}
                nome={cliente.nome}
                initials={getInitials(cliente.nome)}
                cor={cliente.cor}
                imageUrl={cliente.foto_url}
                canEditPhoto={canEditClient}
              />
            </>
          ),
          title: cliente.nome,
          subtitle: <ClienteBadges plano={cliente.plano} status={cliente.status} />,
          primary: (
            <>
              <RewindClientButton clienteId={clienteId} />
              {canEditClient ? <ClienteEditButton onEdit={() => setEditOpen(true)} /> : null}
            </>
          ),
        }
      : null,
  );

  if (!validId) {
    return <Navigate to="/clientes" replace />;
  }

  // Wait for the session/profile before deciding anything: rendering the
  // shell early would flash the agent-sized tab set at an owner, and the
  // guard below would bounce them off a tab they are allowed to see.
  if (loading || !user) {
    return <DetailSkeleton />;
  }

  // `workspaceRole` is null here in two DIFFERENT real cases, and
  // `membershipResolved` is what tells them apart — see AuthContext.tsx and
  // ConfiguracaoLayout.tsx, which this mirrors exactly.
  if (workspaceRole === null && membershipResolved === true) {
    return (
      <div className="page-content">
        <div className="card" style={{ maxWidth: 480, margin: '3rem auto', textAlign: 'center' }}>
          <UserX size={40} style={{ color: 'var(--text-muted)', marginBottom: '1rem' }} />
          <h3 style={{ marginBottom: '0.75rem' }}>{t('detail.access.noAccessTitle')}</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            {t('detail.access.noAccessText')}
          </p>
        </div>
      </div>
    );
  }

  if (workspaceRole === null) {
    return (
      <div className="page-content">
        <div className="card" style={{ maxWidth: 480, margin: '3rem auto', textAlign: 'center' }}>
          <AlertTriangle size={40} style={{ color: 'var(--warning)', marginBottom: '1rem' }} />
          <h3 style={{ marginBottom: '0.75rem' }}>{t('detail.access.checkFailedTitle')}</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '1rem' }}>
            {t('detail.access.checkFailedText')}
          </p>
          <button className="btn-secondary" onClick={() => window.location.reload()}>
            {t('detail.access.retry')}
          </button>
        </div>
      </div>
    );
  }

  // Validate the ENTIRE remaining path, not just its first segment: a known
  // tab prefix with a bogus nested segment (e.g. /clientes/42/relatorios/x)
  // must redirect too, or it falls through to App.tsx's catch-all `*` route
  // under /clientes/:id and renders a blank content pane.
  const current = pathname.replace(/^\/clientes\/[^/]+\/?/, '').replace(/\/+$/, '');

  // `hub` deixou de ser aba própria (virou o grupo do nav, cf. clienteTabs.model),
  // então cai na checagem de segmento desconhecido abaixo e iria para visao-geral.
  // A rota `index` de App.tsx não salva: o guard resolve ANTES do Outlet montar.
  if (current === 'hub') {
    return <Navigate to={`/clientes/${clienteId}/hub/acesso`} replace />;
  }

  // Unknown segment: not one of the eleven registered tabs (and not the empty
  // index segment, which has its own route/component).
  if (current && !CLIENTE_TABS.some((tab) => tab.key === current)) {
    return <Navigate to={`/clientes/${clienteId}/visao-geral`} replace />;
  }

  if (current === 'financeiro') {
    // Three-state guard, resolved BEFORE the Outlet (and therefore
    // FinanceiroTab) mounts in this same render — never mount-then-redirect
    // via an effect, which would let a financial query fire first.
    const outcome = financeiroTabGuardOutcome(canSeeFinancials);
    if (outcome === 'loading') return <DetailSkeleton />;
    if (outcome === 'denied') {
      return <Navigate to={`/clientes/${clienteId}/visao-geral`} replace />;
    }
  } else if (current) {
    // Same three-state principle as financeiro above, generalized to every
    // other permission-gated tab (the five `hub/*` portal routes and
    // `relatorios`): 'unknown' must render a skeleton, not bounce someone who
    // is actually authorized just because their membership hasn't resolved
    // yet. Resolved BEFORE the Outlet mounts, same reasoning as financeiro.
    const outcome = clienteTabGuardOutcome(current, can);
    if (outcome === 'loading') return <DetailSkeleton />;
    if (outcome === 'denied') {
      return <Navigate to={`/clientes/${clienteId}/visao-geral`} replace />;
    }
  }

  if (loadingCliente) {
    return <DetailSkeleton />;
  }

  if (!cliente) {
    return (
      <div className="card" style={{ margin: '2rem', textAlign: 'center', padding: '3rem' }}>
        <h2>{t('detail.notFound')}</h2>
        <Button onClick={() => navigate('/clientes')} style={{ marginTop: 16 }}>
          {tc('actions.back')}
        </Button>
      </div>
    );
  }

  const outletContext = {
    clienteId,
    cliente,
    onEditCliente: canEditClient ? () => setEditOpen(true) : undefined,
  } satisfies ClienteDetalheOutletContext;

  if (isPhone) {
    const tab = CLIENTE_TABS.find((candidate) => candidate.key === current);
    return (
      <div className="phone-cli-page">
        {tab ? (
          <ClientePhoneSectionShell
            clienteNome={cliente.nome}
            tabLabel={t(tab.labelKey)}
            onBack={sectionBack.onBack}
            backToClient={sectionBack.toIndex}
          >
            <Outlet context={outletContext} />
          </ClientePhoneSectionShell>
        ) : (
          <Outlet context={outletContext} />
        )}
        <ClienteEditDialog cliente={cliente} open={editOpen} onOpenChange={setEditOpen} />
      </div>
    );
  }

  return (
    <div className="cliente-detalhe-page">
      {!inToolbar && (
        <ClienteDetalheHeader
          clienteId={clienteId}
          nome={cliente.nome}
          initials={getInitials(cliente.nome)}
          cor={cliente.cor}
          plano={cliente.plano}
          status={cliente.status}
          imageUrl={cliente.foto_url}
          canEditPhoto={canEditClient}
          canEdit={canEditClient}
          onBack={() => navigate('/clientes')}
          onEdit={() => setEditOpen(true)}
          actions={<RewindClientButton clienteId={clienteId} />}
        />
      )}

      <div className="cliente-tabs-shell">
        <ClienteDetalheNav clienteId={clienteId} cliente={cliente} />
        <div className="cliente-tabs-content">
          <Outlet context={outletContext} />
        </div>
      </div>

      <ClienteEditDialog cliente={cliente} open={editOpen} onOpenChange={setEditOpen} />
    </div>
  );
}
