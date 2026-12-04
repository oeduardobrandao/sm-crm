import { Navigate, createBrowserRouter } from 'react-router-dom';
import { HUB_APP_ENTRY_PATH, isHubAppMode } from './app/mode';
import { AppLoader } from './app/AppLoader';
import { HubShell } from './shell/HubShell';
import { RouteErrorPage } from './components/RouteErrorPage';

// App mode never shows the web "Link inválido": a lost route goes back to the app entry.
function NotFound() {
  if (isHubAppMode()) return <Navigate to={HUB_APP_ENTRY_PATH} replace />;
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100vh',
      }}
    >
      <p style={{ fontFamily: 'sans-serif', color: '#666' }}>Link inválido.</p>
    </div>
  );
}

export const router = createBrowserRouter([
  {
    path: '/:workspace/hub/:token',
    element: <HubShell />,
    errorElement: <RouteErrorPage />,
    children: [
      {
        index: true,
        lazy: async () =>
          isHubAppMode()
            ? { Component: (await import('./app/pages/InicioPage')).InicioPage }
            : { Component: (await import('./pages/HomePage')).HomePage },
      },
      {
        path: 'aprovacoes/:postId?',
        lazy: async () =>
          isHubAppMode()
            ? { Component: (await import('./app/pages/AprovacoesRoute')).AprovacoesRoute }
            : { Component: (await import('./pages/AprovacoesPage')).AprovacoesPage },
      },
      {
        path: 'postagens/:postId?',
        lazy: async () =>
          isHubAppMode()
            ? { Component: (await import('./app/pages/PostagensRoute')).PostagensRoute }
            : { Component: (await import('./pages/PostagensPage')).PostagensPage },
      },
      {
        path: 'agenda',
        lazy: async () =>
          isHubAppMode()
            ? { Component: (await import('./app/pages/AgendaRoute')).AgendaRoute }
            : { Component: (await import('./pages/AgendaPage')).AgendaPage },
      },
      {
        path: 'marca',
        lazy: async () =>
          isHubAppMode()
            ? { Component: (await import('./app/pages/MarcaAppPage')).MarcaAppPage }
            : { Component: (await import('./pages/MarcaPage')).MarcaPage },
      },
      {
        path: 'paginas',
        lazy: async () =>
          isHubAppMode()
            ? { Component: (await import('./app/pages/PaginasAppPage')).PaginasAppPage }
            : { Component: (await import('./pages/PaginasPage')).PaginasPage },
      },
      {
        path: 'paginas/:pageId',
        lazy: async () =>
          isHubAppMode()
            ? { Component: (await import('./app/pages/PaginaAppPage')).PaginaAppPage }
            : { Component: (await import('./pages/PaginaPage')).PaginaPage },
      },
      {
        path: 'briefing',
        lazy: async () =>
          isHubAppMode()
            ? { Component: (await import('./app/pages/BriefingAppPage')).BriefingAppPage }
            : { Component: (await import('./pages/BriefingPage')).BriefingPage },
      },
      {
        path: 'ideias',
        lazy: async () =>
          isHubAppMode()
            ? { Component: (await import('./app/pages/IdeiasRoute')).IdeiasRoute }
            : { Component: (await import('./pages/IdeiasPage')).IdeiasPage },
      },
      {
        path: 'relatorios',
        lazy: async () =>
          isHubAppMode()
            ? { Component: (await import('./app/pages/RelatoriosAppPage')).RelatoriosAppPage }
            : { Component: (await import('./pages/Relatorios')).RelatoriosPage },
      },
      {
        path: 'relatorios/doc/:docId',
        lazy: async () =>
          isHubAppMode()
            ? { Component: (await import('./app/pages/RelatorioDocAppPage')).RelatorioDocAppPage }
            : { Component: (await import('./pages/RelatorioDocPage')).RelatorioDocPage },
      },
      {
        path: 'relatorios/:month',
        lazy: async () =>
          isHubAppMode()
            ? {
                Component: (await import('./app/pages/RelatorioLegacyAppPage'))
                  .RelatorioLegacyAppPage,
              }
            : { Component: (await import('./pages/RelatorioView')).RelatorioViewPage },
      },
      {
        path: 'mensagens',
        lazy: async () =>
          isHubAppMode()
            ? { Component: (await import('./app/pages/MensagensAppPage')).MensagensAppPage }
            : { Component: (await import('./pages/MensagensPage')).MensagensPage },
      },
      {
        // The published client rewind (Mesaas Rewind), full screen over the shell.
        path: 'rewind',
        lazy: async () =>
          isHubAppMode()
            ? { Component: (await import('./app/pages/RewindAppPage')).RewindAppPage }
            : { Component: (await import('./pages/RewindPage')).RewindPage },
      },
      {
        // App only: outside app mode the page redirects to the Hub home.
        path: 'mais',
        lazy: async () => ({ Component: (await import('./app/pages/MaisPage')).MaisPage }),
      },
      {
        // App only, like mais: outside app mode the page redirects to the Hub home.
        path: 'desempenho',
        lazy: async () => ({
          Component: (await import('./app/pages/DesempenhoAppPage')).DesempenhoAppPage,
        }),
      },
    ],
  },
  {
    path: '/relatorios/print/:docId',
    lazy: async () => ({
      Component: (await import('./pages/RelatorioPrintPage')).RelatorioPrintPage,
    }),
  },
  {
    // Public guest invite (agenda-convite): its own token, no portal shell.
    path: '/convite/:token',
    lazy: async () => ({ Component: (await import('./pages/ConvitePage')).ConvitePage }),
  },
  {
    // Link-less login: e-mail code, then the list of Hubs this person can open. Two segments, so
    // a workspace whose slug is "hub" (three segments) never collides.
    path: '/hub/entrar',
    lazy: async () => ({ Component: (await import('./pages/entrar/EntrarPage')).EntrarPage }),
  },
  {
    path: HUB_APP_ENTRY_PATH,
    // Shown while the entry chunk downloads, so the app never opens on a blank page.
    HydrateFallback: AppLoader,
    lazy: async () => ({
      Component: (await import('./app/pages/entry/AppEntryPage')).AppEntryPage,
    }),
  },
  {
    path: '/hub/app/ajustes',
    lazy: async () => ({ Component: (await import('./app/pages/AjustesPage')).AjustesPage }),
  },
  {
    path: '*',
    element: <NotFound />,
  },
]);
