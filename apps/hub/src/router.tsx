import { createBrowserRouter } from 'react-router-dom';
import { HubShell } from './shell/HubShell';
import { RouteErrorPage } from './components/RouteErrorPage';

export const router = createBrowserRouter([
  {
    path: '/:workspace/hub/:token',
    element: <HubShell />,
    errorElement: <RouteErrorPage />,
    children: [
      {
        index: true,
        lazy: async () => ({ Component: (await import('./pages/HomePage')).HomePage }),
      },
      {
        path: 'aprovacoes/:postId?',
        lazy: async () => ({ Component: (await import('./pages/AprovacoesPage')).AprovacoesPage }),
      },
      {
        path: 'postagens/:postId?',
        lazy: async () => ({ Component: (await import('./pages/PostagensPage')).PostagensPage }),
      },
      {
        path: 'agenda',
        lazy: async () => ({ Component: (await import('./pages/AgendaPage')).AgendaPage }),
      },
      {
        path: 'marca',
        lazy: async () => ({ Component: (await import('./pages/MarcaPage')).MarcaPage }),
      },
      {
        path: 'paginas',
        lazy: async () => ({ Component: (await import('./pages/PaginasPage')).PaginasPage }),
      },
      {
        path: 'paginas/:pageId',
        lazy: async () => ({ Component: (await import('./pages/PaginaPage')).PaginaPage }),
      },
      {
        path: 'briefing',
        lazy: async () => ({ Component: (await import('./pages/BriefingPage')).BriefingPage }),
      },
      {
        path: 'ideias',
        lazy: async () => ({ Component: (await import('./pages/IdeiasPage')).IdeiasPage }),
      },
      {
        path: 'relatorios',
        lazy: async () => ({ Component: (await import('./pages/Relatorios')).RelatoriosPage }),
      },
      {
        path: 'relatorios/doc/:docId',
        lazy: async () => ({
          Component: (await import('./pages/RelatorioDocPage')).RelatorioDocPage,
        }),
      },
      {
        path: 'relatorios/:month',
        lazy: async () => ({
          Component: (await import('./pages/RelatorioView')).RelatorioViewPage,
        }),
      },
      {
        path: 'mensagens',
        lazy: async () => ({ Component: (await import('./pages/MensagensPage')).MensagensPage }),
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
    path: '*',
    element: (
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
    ),
  },
]);
