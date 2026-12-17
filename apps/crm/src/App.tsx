import { lazy, Suspense, type ComponentType } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider, MutationCache } from '@tanstack/react-query';
import { handleEntitlementMutationError } from './lib/entitlement-toast';
import { getCachedProfile } from './lib/supabase';
import * as Sentry from '@sentry/react';
import { Analytics } from '@vercel/analytics/react';
import { AuthProvider } from './context/AuthContext';
import { BuildPrefetch } from './components/BuildPrefetch';
import CookieConsent from './components/consent/CookieConsent';
import UsCookieNotice from './components/consent/UsCookieNotice';
import { Toaster } from '@/components/ui/sonner';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { loadLazyNamespaces } from '@mesaas/i18n';
import { SavedLanguageSync } from './boot/SavedLanguageSync';
import type { SiteLocale } from './content/siteLocale';
import { EnglishPage } from './pages/en/EnglishPage';
import { isNativeApp } from './native/platform';
import { useNativePathGuard } from './native/useNativePathGuard';

// The authenticated shell stays out of the entry chunk the public landing page downloads.
// ProtectedRoute imports AppLayout (isLayoutGuardedPath), so both must be lazy for the shell
// (Sidebar, MobileNav, nav data, guide content, stores) to leave the entry. ProtectedRoute
// wraps every authenticated route, so its chunk also waits for the lazy i18n namespaces:
// nothing behind it then suspends on a missing bundle, and once they're in i18next's `ns`
// list a language switch fetches the other language's bundles before it applies.
const ProtectedRoute = lazy(() =>
  Promise.all([import('./components/layout/ProtectedRoute'), loadLazyNamespaces()]).then(
    ([mod]) => mod,
  ),
);
const AppLayout = lazy(() => import('./components/layout/AppLayout'));

// A stored Supabase session means this visit is headed for the app: fetch the shell chunk now,
// in parallel with auth hydration, instead of after it. Only the module is warmed (the lazy()
// above reuses it); the namespaces wait for the route, since initI18n has not run yet when this
// module evaluates. Only on the app shell (app.html, the one page served with a noindex robots
// meta; prerendered public pages carry index, follow): the chunk brings the shell CSS and the
// Phosphor icons, which a signed-in visitor reading the landing or the blog must not download.
try {
  const isAppShell = document.querySelector('meta[name="robots"][content*="noindex"]') !== null;
  // Inside the iOS app the session sits in the Keychain (native/authStorage.ts), so there is
  // no sb-* key to find; the app only ever shows the CRM, so warm the shell there too.
  let hasSession = isAppShell && isNativeApp();
  for (let i = 0; isAppShell && !hasSession && i < localStorage.length; i++) {
    hasSession = /^sb-[a-z0-9]+-auth-token$/.test(localStorage.key(i) ?? '');
  }
  if (hasSession) void import('./components/layout/ProtectedRoute').catch(() => {});
} catch {
  // Storage blocked: the shell loads when its route renders.
}

// Public pages
const LoginPage = lazy(() => import('./pages/login/LoginPage'));
const ConectarPage = lazy(() => import('./pages/conectar/ConectarPage'));
const DescadastrarPage = lazy(() => import('./pages/descadastrar/DescadastrarPage'));
const CancelarAvisosPage = lazy(() => import('./pages/cancelar-avisos/CancelarAvisosPage'));
const ConfigurarSenhaPage = lazy(() => import('./pages/configurar-senha/ConfigurarSenhaPage'));
const WorkspaceSetupPage = lazy(() => import('./pages/workspace-setup/WorkspaceSetupPage'));
const ComecarPage = lazy(() => import('./pages/comecar/ComecarPage'));
const ConsentPage = lazy(() => import('./pages/oauth/ConsentPage'));
const PoliticaPage = lazy(() => import('./pages/politica-privacidade/PoliticaPage'));
const TermosPage = lazy(() => import('./pages/termos-de-uso/TermosPage'));
const PrivacyPageEn = lazy(() => import('./pages/en/PrivacyPageEn'));
const TermsPageEn = lazy(() => import('./pages/en/TermsPageEn'));
const LgpdPage = lazy(() => import('./pages/lgpd/LgpdPage'));
const ImersaoPage = lazy(() => import('./pages/imersao-ia/ImersaoPage'));
const ImersaoObrigadoPage = lazy(() => import('./pages/imersao-ia/ImersaoObrigadoPage'));
const LandingPageLazy = lazy(() => import('./pages/landing/LandingPage'));
// Set by preloadLanding() before the first render on `/` and `/en`, so the hero paints in the same frame
// as the rest of the shell. A plain lazy() always suspends once: the cookie banner (entry chunk)
// painted first and the hero one async step later, which made the banner the mobile LCP element.
let LandingPageReady: ComponentType<{ locale?: SiteLocale }> | null = null;
export function preloadLanding(): Promise<void> {
  return import('./pages/landing/LandingPage').then((mod) => {
    LandingPageReady = mod.default;
  });
}
function LandingPage({ locale }: { locale?: SiteLocale }) {
  return LandingPageReady ? (
    <LandingPageReady locale={locale} />
  ) : (
    <LandingPageLazy locale={locale} />
  );
}
const NovidadesPage = lazy(() => import('./pages/novidades/NovidadesPage'));
const BlogIndexPage = lazy(() => import('./pages/blog/BlogIndexPage'));
const BlogPostPage = lazy(() => import('./pages/blog/BlogPostPage'));
const PrecosPage = lazy(() => import('./pages/precos/PrecosPage'));
// The marketing subpages' copy loads with their route, not with the entry.
const MarketingRoute = lazy(async () => {
  const [{ marketingPageBySlug }, { default: MarketingPage }] = await Promise.all([
    import('@/content/paginas'),
    import('./pages/marketing/MarketingPage'),
  ]);
  function MarketingRoute({ slug }: { slug: string }) {
    const page = marketingPageBySlug(slug);
    if (!page) return <Navigate to="/" replace />;
    return <MarketingPage page={page} />;
  }
  return { default: MarketingRoute };
});
const AfiliadosPage = lazy(() => import('./pages/afiliados/AfiliadosPage'));
const AfiliadoPainelPage = lazy(() => import('./pages/afiliados/AfiliadoPainelPage'));
const AfiliadoEntrarPage = lazy(() => import('./pages/afiliados/AfiliadoEntrarPage'));
const ReelsPromoPage = lazy(() => import('./pages/reels/ReelsPromoPage'));

// Protected pages
const DashboardPage = lazy(() => import('./pages/dashboard/DashboardPage'));
const ClientesPage = lazy(() => import('./pages/clientes/ClientesPage'));
const ClienteDetalhePage = lazy(() => import('./pages/cliente-detalhe/ClienteDetalhePage'));
const ClienteDetalheIndexRedirect = lazy(
  () => import('./pages/cliente-detalhe/ClienteDetalheIndexRedirect'),
);
const ClienteVisaoGeralTab = lazy(() => import('./pages/cliente-detalhe/tabs/VisaoGeralTab'));
const ClienteEntregasTab = lazy(() => import('./pages/cliente-detalhe/tabs/EntregasTab'));
const ClienteRedesSociaisTab = lazy(() => import('./pages/cliente-detalhe/tabs/RedesSociaisTab'));
const ClienteRelatoriosTab = lazy(() => import('./pages/cliente-detalhe/tabs/RelatoriosTab'));
const ClienteHubAcesso = lazy(() => import('./pages/cliente-detalhe/hub/AcessoPage'));
const ClienteHubBriefing = lazy(() => import('./pages/cliente-detalhe/hub/BriefingPage'));
const ClienteHubMarca = lazy(() => import('./pages/cliente-detalhe/hub/MarcaPage'));
const ClienteHubPaginas = lazy(() => import('./pages/cliente-detalhe/hub/PaginasPage'));
const ClienteHubIdeias = lazy(() => import('./pages/cliente-detalhe/hub/IdeiasPage'));
const ClienteArquivosTab = lazy(() => import('./pages/cliente-detalhe/tabs/ArquivosTab'));
const ClienteFinanceiroTab = lazy(() => import('./pages/cliente-detalhe/tabs/FinanceiroTab'));
const FinanceiroPage = lazy(() => import('./pages/financeiro/FinanceiroPage'));
const FinanceiroGate = lazy(() => import('./pages/financeiro/v2/FinanceiroGate'));
const RentabilidadePage = lazy(() => import('./pages/financeiro/v2/RentabilidadePage'));
const CustosEquipePage = lazy(() => import('./pages/financeiro/v2/CustosEquipePage'));
const AtribuicaoPage = lazy(() => import('./pages/financeiro/v2/AtribuicaoPage'));
const ContratosPage = lazy(() => import('./pages/contratos/ContratosPage'));
const LeadsPage = lazy(() => import('./pages/leads/LeadsPage'));
const EquipePage = lazy(() => import('./pages/equipe/EquipePage'));
const MembroDetalhePage = lazy(() => import('./pages/membro-detalhe/MembroDetalhePage'));
const ConfiguracaoLayout = lazy(() => import('./pages/configuracao/ConfiguracaoLayout'));
const ConfiguracaoIndex = lazy(() => import('./pages/configuracao/ConfiguracaoIndex'));
const PerfilTab = lazy(() => import('./pages/configuracao/tabs/PerfilTab'));
const NotificacoesTab = lazy(() => import('./pages/configuracao/tabs/NotificacoesTab'));
const WorkspaceTab = lazy(() => import('./pages/configuracao/tabs/WorkspaceTab'));
const MembrosTab = lazy(() => import('./pages/configuracao/tabs/MembrosTab'));
const PapeisTab = lazy(() => import('./pages/configuracao/tabs/PapeisTab'));
const RelatoriosTab = lazy(() => import('./pages/configuracao/tabs/RelatoriosTab'));
const StatusTab = lazy(() => import('./pages/configuracao/tabs/StatusTab'));
const HubTab = lazy(() => import('./pages/configuracao/tabs/HubTab'));
const ContasConectadasTab = lazy(() => import('./pages/configuracao/tabs/ContasConectadasTab'));
const ArmazenamentoTab = lazy(() => import('./pages/configuracao/tabs/ArmazenamentoTab'));
const CobrancaPage = lazy(() => import('./pages/configuracao/cobranca/CobrancaPage'));
const IntegracoesClaudePage = lazy(() => import('./pages/configuracao/mcp/IntegracoesClaudePage'));
const CalendarioPage = lazy(() => import('./pages/calendario/CalendarioPage'));
const EntregasPage = lazy(() => import('./pages/entregas/EntregasPage'));
const TarefasPage = lazy(() => import('./pages/tarefas/TarefasPage'));
const ExpressPostPage = lazy(() => import('./pages/post-express/ExpressPostPage'));
const RewindAgencyPage = lazy(() => import('./pages/rewind/RewindAgencyPage'));
const RewindClientReviewPage = lazy(() => import('./pages/rewind/RewindClientReviewPage'));
const AnalyticsPage = lazy(() => import('./pages/analytics/AnalyticsPage'));
const TikTokOverviewPage = lazy(() => import('./pages/analytics-tiktok/TikTokOverviewPage'));
const YouTubeOverviewPage = lazy(() => import('./pages/analytics-youtube/YouTubeOverviewPage'));
const GoogleOverviewPage = lazy(() => import('./pages/analytics-google/GoogleOverviewPage'));
const AnalyticsClientShell = lazy(() => import('./pages/analytics-conta/AnalyticsClientShell'));
const AnalyticsFluxosPage = lazy(() => import('./pages/analytics-fluxos/AnalyticsFluxosPage'));
const RelatorioEditorPage = lazy(() => import('./pages/relatorio-editor/RelatorioEditorPage'));
const ModeloEditorPage = lazy(() => import('./pages/relatorio-editor/ModeloEditorPage'));
const ModeloPadraoPage = lazy(() => import('./pages/relatorio-editor/ModeloPadraoPage'));
const IdeiasPage = lazy(() => import('./pages/ideias/IdeiasPage'));
const MensagensPage = lazy(() => import('./pages/mensagens/MensagensPage'));
const ArquivosPage = lazy(() => import('./pages/arquivos/ArquivosPage'));
const AutomacoesPage = lazy(() => import('./pages/automacoes/AutomacoesPage'));
const ImportarPage = lazy(() => import('./pages/importar/ImportarPage'));
const AjudaPage = lazy(() => import('./pages/ajuda/AjudaPage'));
const SecaoPage = lazy(() => import('./pages/ajuda/SecaoPage'));
const ArtigoPage = lazy(() => import('./pages/ajuda/ArtigoPage'));
const VideoPage = lazy(() => import('./pages/ajuda/VideoPage'));
const NotFoundPage = lazy(() => import('./pages/not-found/NotFoundPage'));

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 30_000 },
  },
  mutationCache: new MutationCache({
    onError: (error) => {
      // Entitlement errors get a universal upgrade toast; everything else falls
      // through to each mutation's own onError. Also reports feature denials to
      // the paywall_hit marketing trigger — see entitlement-toast.tsx.
      handleEntitlementMutationError(error, getCachedProfile()?.conta_id ?? null);
    },
  }),
});

// Inside the iOS app, sends pricing, sign-up, billing and marketing paths to /dashboard. An
// effect, so the hydrated landing's first render is untouched. Its own component so only it,
// not the whole provider tree in App, subscribes to the location.
function NativePathGuard() {
  useNativePathGuard();
  return null;
}

const PageFallback = (
  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '60vh' }}>
    <Spinner size="lg" />
  </div>
);

export default function App() {
  return (
    <Sentry.ErrorBoundary
      fallback={
        <div className="flex items-center justify-center h-screen text-center p-8">
          <div>
            <h1 className="text-xl font-bold mb-2">Algo deu errado</h1>
            <p className="text-muted-foreground mb-4">Recarregue a página para tentar novamente.</p>
            <Button onClick={() => window.location.reload()}>Recarregar página</Button>
          </div>
        </div>
      }
    >
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <SavedLanguageSync />
          <NativePathGuard />
          <BuildPrefetch />
          <Toaster />
          <Suspense fallback={PageFallback}>
            <Routes>
              {/* Public routes */}
              <Route path="/" element={<LandingPage />} />
              <Route path="/precos" element={<PrecosPage />} />
              <Route
                path="/en"
                element={
                  <EnglishPage>
                    <LandingPage locale="en" />
                  </EnglishPage>
                }
              />
              <Route
                path="/en/pricing"
                element={
                  <EnglishPage>
                    <PrecosPage locale="en" />
                  </EnglishPage>
                }
              />
              <Route
                path="/en/privacy"
                element={
                  <EnglishPage>
                    <PrivacyPageEn />
                  </EnglishPage>
                }
              />
              <Route
                path="/en/terms"
                element={
                  <EnglishPage>
                    <TermsPageEn />
                  </EnglishPage>
                }
              />
              <Route path="/sobre" element={<MarketingRoute slug="sobre" />} />
              <Route
                path="/aprovacao-de-post"
                element={<MarketingRoute slug="aprovacao-de-post" />}
              />
              <Route
                path="/portal-do-cliente"
                element={<MarketingRoute slug="portal-do-cliente" />}
              />
              <Route
                path="/agente-de-conteudo-ia"
                element={<MarketingRoute slug="agente-de-conteudo-ia" />}
              />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/conectar/:token" element={<ConectarPage />} />
              <Route path="/descadastrar/:token" element={<DescadastrarPage />} />
              <Route path="/cancelar-avisos/:token" element={<CancelarAvisosPage />} />
              <Route path="/afiliados" element={<AfiliadosPage />} />
              <Route path="/afiliados/entrar" element={<AfiliadoEntrarPage />} />
              <Route path="/afiliados/painel" element={<AfiliadoPainelPage />} />
              {/* Legado: links de acesso de 180 dias enviados antes do link mágico. */}
              <Route path="/afiliados/painel/:token" element={<AfiliadoPainelPage />} />
              <Route path="/reels" element={<ReelsPromoPage />} />
              <Route path="/configurar-senha" element={<ConfigurarSenhaPage />} />
              <Route path="/politica-de-privacidade" element={<PoliticaPage />} />
              <Route path="/termos-de-uso" element={<TermosPage />} />
              <Route path="/lgpd" element={<LgpdPage />} />
              <Route path="/imersao-ia" element={<ImersaoPage />} />
              <Route path="/imersao-ia/obrigado" element={<ImersaoObrigadoPage />} />
              <Route path="/novidades" element={<NovidadesPage />} />
              <Route path="/blog" element={<BlogIndexPage />} />
              <Route path="/blog/:slug" element={<BlogPostPage />} />

              {/* Protected routes without sidebar layout */}
              <Route
                path="/workspace-setup"
                element={
                  <ProtectedRoute>
                    <WorkspaceSetupPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/comecar"
                element={
                  <ProtectedRoute>
                    <ComecarPage />
                  </ProtectedRoute>
                }
              />
              {/* OAuth 2.1 consent — Supabase's Authorization Path redirects here during authorize */}
              <Route
                path="/oauth/consent"
                element={
                  <ProtectedRoute>
                    <ConsentPage />
                  </ProtectedRoute>
                }
              />

              {/* Protected routes with sidebar layout */}
              <Route
                element={
                  <ProtectedRoute>
                    <AppLayout />
                  </ProtectedRoute>
                }
              >
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/rewind" element={<RewindAgencyPage />} />
                <Route path="/rewind/cliente/:id" element={<RewindClientReviewPage />} />
                <Route path="/clientes" element={<ClientesPage />} />
                <Route path="/clientes/:id" element={<ClienteDetalhePage />}>
                  <Route index element={<ClienteDetalheIndexRedirect />} />
                  <Route path="visao-geral" element={<ClienteVisaoGeralTab />} />
                  <Route path="entregas" element={<ClienteEntregasTab />} />
                  <Route path="redes-sociais" element={<ClienteRedesSociaisTab />} />
                  <Route path="relatorios" element={<ClienteRelatoriosTab />} />
                  <Route path="hub">
                    <Route index element={<Navigate to="acesso" replace />} />
                    <Route path="acesso" element={<ClienteHubAcesso />} />
                    <Route path="briefing" element={<ClienteHubBriefing />} />
                    <Route path="marca" element={<ClienteHubMarca />} />
                    <Route path="paginas" element={<ClienteHubPaginas />} />
                    <Route path="ideias" element={<ClienteHubIdeias />} />
                  </Route>
                  <Route path="arquivos" element={<ClienteArquivosTab />} />
                  <Route path="financeiro" element={<ClienteFinanceiroTab />} />
                  {/* Unregistered sub-path: ClienteDetalhePage's own guard parses the
                      pathname and redirects to visao-geral before this Outlet child
                      would ever render — this route only exists so React Router
                      matches the /clientes/:id branch at all instead of falling
                      through to the top-level "*" 404 route. */}
                  <Route path="*" element={null} />
                </Route>
                {/* FinanceiroGate owns the index (ledger with the flag off, redirect to
                    rentabilidade with it on); children only exist with the flag on. */}
                <Route path="/financeiro" element={<FinanceiroGate />}>
                  <Route path="rentabilidade" element={<RentabilidadePage />} />
                  <Route path="equipe" element={<CustosEquipePage />} />
                  <Route path="atribuicao" element={<AtribuicaoPage />} />
                  <Route path="lancamentos" element={<FinanceiroPage />} />
                </Route>
                <Route path="/contratos" element={<ContratosPage />} />
                <Route path="/leads" element={<LeadsPage />} />
                <Route path="/equipe" element={<EquipePage />} />
                <Route path="/equipe/:id" element={<MembroDetalhePage />} />
                <Route path="/configuracao" element={<ConfiguracaoLayout />}>
                  {/* Desktop: redirects to perfil. Phones: the Settings list. */}
                  <Route index element={<ConfiguracaoIndex />} />
                  <Route path="perfil" element={<PerfilTab />} />
                  <Route path="notificacoes" element={<NotificacoesTab />} />
                  <Route path="workspace" element={<WorkspaceTab />} />
                  <Route path="membros" element={<MembrosTab />} />
                  <Route path="papeis" element={<PapeisTab />} />
                  <Route path="relatorios" element={<RelatoriosTab />} />
                  <Route path="status" element={<StatusTab />} />
                  <Route path="hub" element={<HubTab />} />
                  <Route path="contas-conectadas" element={<ContasConectadasTab />} />
                  <Route path="armazenamento" element={<ArmazenamentoTab />} />
                  <Route path="mcp" element={<IntegracoesClaudePage />} />
                  <Route path="cobranca" element={<CobrancaPage />} />
                </Route>
                <Route path="/calendario" element={<CalendarioPage />} />
                <Route path="/entregas" element={<EntregasPage />} />
                <Route path="/tarefas" element={<TarefasPage />} />
                <Route path="/post-express" element={<ExpressPostPage />} />
                <Route path="/arquivos" element={<ArquivosPage />} />
                <Route path="/analytics" element={<AnalyticsPage />} />
                <Route path="/analytics/tiktok" element={<TikTokOverviewPage />} />
                <Route path="/analytics/youtube" element={<YouTubeOverviewPage />} />
                <Route path="/analytics/google" element={<GoogleOverviewPage />} />
                <Route path="/analytics/:id/:tab?" element={<AnalyticsClientShell />} />
                <Route path="/relatorios/modelos/padrao" element={<ModeloPadraoPage />} />
                <Route path="/relatorios/modelos/:id" element={<ModeloEditorPage />} />
                <Route path="/relatorios/:id" element={<RelatorioEditorPage />} />
                <Route path="/analytics-fluxos" element={<AnalyticsFluxosPage />} />
                <Route path="/ideias" element={<IdeiasPage />} />
                <Route path="/mensagens" element={<MensagensPage />} />
                <Route path="/mensagens/equipe/:conversaId" element={<MensagensPage />} />
                <Route path="/mensagens/:clienteId" element={<MensagensPage />} />
                <Route path="/automacoes" element={<AutomacoesPage />} />
                <Route path="/importar" element={<ImportarPage />} />
                <Route path="/ajuda" element={<AjudaPage />} />
                <Route path="/ajuda/secao/:category" element={<SecaoPage />} />
                <Route path="/ajuda/secao" element={<Navigate to="/ajuda" replace />} />
                <Route path="/ajuda/video/:slug" element={<VideoPage />} />
                <Route path="/ajuda/video" element={<Navigate to="/ajuda" replace />} />
                <Route path="/ajuda/:slug" element={<ArtigoPage />} />
              </Route>

              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
          <CookieConsent />
          <UsCookieNotice />
          <Analytics />
        </AuthProvider>
      </QueryClientProvider>
    </Sentry.ErrorBoundary>
  );
}
