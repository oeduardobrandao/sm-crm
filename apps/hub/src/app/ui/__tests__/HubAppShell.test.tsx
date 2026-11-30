import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useLayoutEffect, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return { ...actual, fetchBootstrap: vi.fn(), logoutHub: vi.fn() };
});
vi.mock('../../../queries', async () => {
  const actual = await vi.importActual<typeof import('../../../queries')>('../../../queries');
  return { ...actual, handleAppLoginRequired: vi.fn().mockResolvedValue(undefined) };
});
vi.mock('../../../hooks/usePendingApprovalsCount', () => ({
  usePendingApprovalsCount: vi.fn(() => 3),
}));
vi.mock('../../../hooks/useMensagensUnreadCount', () => ({
  useMensagensUnreadCount: vi.fn(() => 7),
}));
vi.mock('../../../shell/HubSidebar', () => ({ HubSidebar: () => <nav>Hub sidebar</nav> }));
vi.mock('../../../shell/HubMobileNav', () => ({
  HubMobileNav: () => <nav>Hub mobile nav</nav>,
}));
vi.mock('../../../shell/HubLogin', () => ({ HubLogin: () => <div>Hub login</div> }));
vi.mock('../../../components/PoweredByMesaas', () => ({
  PoweredByMesaas: () => <div>Powered by Mesaas</div>,
}));

import { HubApiError, HubPausedError, fetchBootstrap, logoutHub } from '../../../api';
import { handleAppLoginRequired } from '../../../queries';
import { usePendingApprovalsCount } from '../../../hooks/usePendingApprovalsCount';
import { useMensagensUnreadCount } from '../../../hooks/useMensagensUnreadCount';
import { HubShell } from '../../../shell/HubShell';
import { useHub } from '../../../HubContext';
import { isStaffMode, setStaffMode } from '../../../lib/staffMode';
import { setAppNavigator } from '../../mode';
import { getAppSession, resetAppSessionForTests, setAppSession } from '../../appSession';
import type { HubBootstrap } from '../../../types';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';

const mockedBootstrap = vi.mocked(fetchBootstrap);
const mockedLogout = vi.mocked(logoutHub);
const mockedLoginRequired = vi.mocked(handleAppLoginRequired);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const COMPACT = '11111111222243338444555555555555';
const BASE = `/aurora/hub/${COMPACT}`;

function bootstrap(over: Partial<HubBootstrap> = {}): HubBootstrap {
  return {
    workspace: { name: 'Studio Aurora', logo_url: null, brand_color: '#0f766e' },
    cliente_nome: 'Clínica Vida',
    cliente_foto_url: null,
    is_active: true,
    cliente_id: 14,
    feature_mensagens: true,
    hub_theme: {
      customized: true,
      surface: 'warm',
      font_display: 'Playfair Display',
      font_body: 'Lora',
      radius: 'soft',
      card_style: 'flat',
      hide_branding: false,
      logo_style: 'round',
      logo_dark_url: null,
      default_appearance: 'dark',
    } as unknown as HubBootstrap['hub_theme'],
    ...over,
  };
}

function SignOutProbe() {
  const { signOut } = useHub();
  return (
    <button type="button" onClick={signOut}>
      probe-sign-out
    </button>
  );
}

function renderShell(path = BASE) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/:workspace/hub/:token" element={<HubShell />}>
            <Route
              index
              element={
                <div>
                  Página inicial
                  <SignOutProbe />
                </div>
              }
            />
            <Route path="aprovacoes/:postId?" element={<div>Página aprovações</div>} />
            <Route path="agenda" element={<div>Página agenda</div>} />
            <Route path="mais" element={<div>Página mais</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function mockMatchMedia(matches: boolean) {
  window.matchMedia = vi.fn().mockImplementation(() => ({
    matches,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

const navigateSpy = vi.fn();

describe('HubShell in app mode', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    window.localStorage.clear();
    document.head.innerHTML = '';
    resetAppSessionForTests();
    mockMatchMedia(false);
    mockedBootstrap.mockReset();
    mockedLogout.mockReset().mockResolvedValue({ ok: true });
    mockedLoginRequired.mockClear();
    navigateSpy.mockReset();
    setAppNavigator(navigateSpy);
  });
  afterEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    resetAppSessionForTests();
    setAppNavigator(null);
    setStaffMode(false);
    vi.restoreAllMocks();
  });

  it('renders the app shell and none of the web chrome', async () => {
    mockedBootstrap.mockResolvedValue(bootstrap());
    renderShell();
    expect(await screen.findByText('Página inicial')).toBeInTheDocument();
    expect(screen.queryByText('Hub sidebar')).not.toBeInTheDocument();
    expect(screen.queryByText('Hub mobile nav')).not.toBeInTheDocument();
    expect(screen.queryByText('Powered by Mesaas')).not.toBeInTheDocument();
    expect(screen.queryByText('Hub login')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /tema|theme|escuro|claro/i })).toBeNull();
    // Tab root header: the agency name.
    expect(screen.getByText('Studio Aurora')).toBeInTheDocument();
    expect(document.querySelector('.hub-root.phone-kit.hub-app-shell')).not.toBeNull();
  });

  it('shows five tabs with mensagens and four without', async () => {
    mockedBootstrap.mockResolvedValue(bootstrap());
    const { unmount } = renderShell();
    const nav = await screen.findByRole('navigation', { name: 'Navegação principal' });
    expect(within(nav).getAllByRole('link')).toHaveLength(5);
    expect(nav.style.getPropertyValue('--tab-count')).toBe('5');
    unmount();

    mockedBootstrap.mockResolvedValue(bootstrap({ feature_mensagens: false }));
    renderShell();
    const nav4 = await screen.findByRole('navigation', { name: 'Navegação principal' });
    const links = within(nav4).getAllByRole('link');
    expect(links).toHaveLength(4);
    expect(links.map((l) => l.textContent)).not.toContain('Mensagens');
    expect(nav4.style.getPropertyValue('--tab-count')).toBe('4');
  });

  it('links each tab inside the Hub with the compact token', async () => {
    mockedBootstrap.mockResolvedValue(bootstrap());
    renderShell();
    const nav = await screen.findByRole('navigation', { name: 'Navegação principal' });
    const hrefs = within(nav)
      .getAllByRole('link')
      .map((l) => l.getAttribute('href'));
    expect(hrefs).toEqual([
      BASE,
      `${BASE}/aprovacoes`,
      `${BASE}/postagens`,
      `${BASE}/mensagens`,
      `${BASE}/mais`,
    ]);
  });

  it('shows the badges from the two count hooks', async () => {
    mockedBootstrap.mockResolvedValue(bootstrap({ feature_linha_editorial: true }));
    renderShell();
    const nav = await screen.findByRole('navigation', { name: 'Navegação principal' });
    const aprov = within(nav).getByRole('link', { name: /Aprovações/ });
    const msgs = within(nav).getByRole('link', { name: /Mensagens/ });
    expect(aprov.querySelector('.hub-app-tabbar__badge')).toHaveTextContent('3');
    expect(msgs.querySelector('.hub-app-tabbar__badge')).toHaveTextContent('7');
    expect(vi.mocked(usePendingApprovalsCount)).toHaveBeenCalledWith(TOKEN, true);
    expect(vi.mocked(useMensagensUnreadCount)).toHaveBeenCalledWith(TOKEN, true);
  });

  it('marks the active tab from the route', async () => {
    mockedBootstrap.mockResolvedValue(bootstrap());
    const { unmount } = renderShell(`${BASE}/aprovacoes/42`);
    let nav = await screen.findByRole('navigation', { name: 'Navegação principal' });
    expect(within(nav).getByRole('link', { name: /Aprovações/ })).toHaveClass(
      'hub-app-tabbar__item--active',
    );
    expect(within(nav).getByRole('link', { name: /Início/ })).not.toHaveClass(
      'hub-app-tabbar__item--active',
    );
    unmount();

    renderShell(`${BASE}/agenda`);
    nav = await screen.findByRole('navigation', { name: 'Navegação principal' });
    const active = within(nav).getByRole('link', { name: /Mais/ });
    expect(active).toHaveClass('hub-app-tabbar__item--active');
    expect(active).toHaveAttribute('aria-current', 'page');
  });

  it('on agenda shows a nav bar with a back button to mais and the section title', async () => {
    mockedBootstrap.mockResolvedValue(bootstrap());
    renderShell(`${BASE}/agenda`);
    expect(await screen.findByText('Página agenda')).toBeInTheDocument();
    const back = screen.getByRole('link', { name: 'Voltar' });
    expect(back).toHaveAttribute('href', `${BASE}/mais`);
    expect(screen.getByRole('heading', { name: 'Agenda' })).toBeInTheDocument();
  });

  it('shows the read-only banner with the member name for staff, and keeps the write guard on', async () => {
    mockedBootstrap.mockResolvedValue(
      bootstrap({ viewer: { kind: 'staff', nome: 'Marina Costa' } }),
    );
    renderShell();
    const banner = await screen.findByRole('status', { name: /equipe/i });
    expect(banner).toHaveTextContent('Você está vendo este Hub como equipe. Somente leitura.');
    expect(banner).toHaveTextContent('Marina Costa');
    expect(isStaffMode()).toBe(true);
  });

  it('shows no banner for a client', async () => {
    mockedBootstrap.mockResolvedValue(bootstrap());
    renderShell();
    await screen.findByText('Página inicial');
    expect(screen.queryByText(/como equipe/)).toBeNull();
    expect(isStaffMode()).toBe(false);
  });

  it('a paused bootstrap shows Portal pausado and Trocar de Hub goes to the entry', async () => {
    mockedBootstrap.mockRejectedValue(
      new HubPausedError('paused', { error: 'hub_paused', agency_name: 'Studio Aurora' }),
    );
    renderShell();
    expect(await screen.findByText('Portal pausado')).toBeInTheDocument();
    expect(screen.getByText(/Studio Aurora/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Trocar de Hub' }));
    expect(navigateSpy).toHaveBeenCalledWith('/hub/app', { fromHub: true });
  });

  it('an invalid link goes to the entry', async () => {
    mockedBootstrap.mockRejectedValue(new HubApiError('not found', 404, 'not_found'));
    renderShell();
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith('/hub/app', { fromHub: true }));
    expect(screen.queryByText(/Link inválido/)).toBeNull();
  });

  it('an inactive client goes to the entry', async () => {
    mockedBootstrap.mockResolvedValue(bootstrap({ is_active: false }));
    renderShell();
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith('/hub/app', { fromHub: true }));
    expect(screen.queryByText('Página inicial')).toBeNull();
  });

  it('a load failure offers a retry', async () => {
    mockedBootstrap.mockRejectedValueOnce(new HubApiError('boom', 500, 'internal'));
    renderShell();
    const retry = await screen.findByRole('button', { name: 'Tentar novamente' });
    mockedBootstrap.mockResolvedValue(bootstrap());
    fireEvent.click(retry);
    expect(await screen.findByText('Página inicial')).toBeInTheDocument();
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('login_required never renders HubLogin and calls handleAppLoginRequired', async () => {
    const err = new HubApiError('login', 401, 'login_required', {
      error: 'login_required',
      login: {
        workspace: { name: 'Studio Aurora', logo_url: null, brand_color: '#0f766e' },
        hub_theme: undefined,
      },
    });
    mockedBootstrap.mockRejectedValue(err);
    renderShell();
    await waitFor(() => expect(mockedLoginRequired).toHaveBeenCalled());
    expect(mockedLoginRequired.mock.calls[0][1]).toBe(err);
    expect(screen.queryByText('Hub login')).toBeNull();
  });

  it('renders no --hub-* style block, never touches the web theme keys and loads no custom fonts', async () => {
    const getSpy = vi.spyOn(Storage.prototype, 'getItem');
    const setSpy = vi.spyOn(Storage.prototype, 'setItem');
    const themeKey = (k: unknown) => k === 'hub-theme' || k === 'hub-theme-explicit';

    mockedBootstrap.mockResolvedValue(bootstrap());
    const ok = renderShell();
    await screen.findByText('Página inicial');
    const styles = Array.from(document.querySelectorAll('style')).map((s) => s.textContent ?? '');
    expect(styles.some((s) => s.includes('--hub-'))).toBe(false);
    expect(document.getElementById('hub-custom-fonts')).toBeNull();
    ok.unmount();

    for (const rejection of [
      new HubPausedError('paused', { error: 'hub_paused' }),
      new HubApiError('login', 401, 'login_required', { error: 'login_required' }),
      new HubApiError('nf', 404, 'not_found'),
      new HubApiError('boom', 500, 'internal'),
    ]) {
      mockedBootstrap.mockReset().mockRejectedValue(rejection);
      const r = renderShell();
      await waitFor(() => expect(mockedBootstrap).toHaveBeenCalled());
      await new Promise((res) => setTimeout(res, 0));
      r.unmount();
    }
    mockedBootstrap.mockReset().mockResolvedValue(bootstrap({ is_active: false }));
    renderShell();
    await waitFor(() => expect(navigateSpy).toHaveBeenCalled());

    expect(getSpy.mock.calls.some(([k]) => themeKey(k))).toBe(false);
    expect(setSpy.mock.calls.some(([k]) => themeKey(k))).toBe(false);
    expect(document.getElementById('hub-custom-fonts')).toBeNull();
  });

  it('signOut ends the app session, clears it and goes to the entry', async () => {
    setAppSession('app-session-token');
    mockedBootstrap.mockResolvedValue(bootstrap());
    renderShell();
    fireEvent.click(await screen.findByRole('button', { name: 'probe-sign-out' }));
    expect(mockedLogout).toHaveBeenCalledWith('app-session-token');
    expect(getAppSession()).toBeNull();
    expect(navigateSpy).toHaveBeenCalledWith('/hub/app', undefined);
  });
});

// Review round 1: a real navigator (the app's is router.navigate), so a leave unmounts the shell.
function NavRegistrar() {
  const navigate = useNavigate();
  useLayoutEffect(() => {
    setAppNavigator((to, state) => {
      navigateSpy(to, state);
      navigate(to, { state, replace: true });
    });
    return () => setAppNavigator(null);
  }, [navigate]);
  return null;
}

function renderRouted(index: ReactNode = <div>Página inicial</div>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const utils = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[BASE]}>
        <NavRegistrar />
        <Routes>
          <Route path="/hub/app" element={<Link to={BASE}>Reabrir Hub</Link>} />
          <Route path="/:workspace/hub/:token" element={<HubShell />}>
            <Route index element={index} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client, ...utils };
}

function staleLoginError() {
  const err = new HubApiError('login', 401, 'login_required', { error: 'login_required' });
  (err as unknown as { staleSession: boolean }).staleSession = true;
  return err;
}

const KEY = ['hub-bootstrap', 'aurora', TOKEN];

describe('HubShell in app mode, review round 1', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    window.localStorage.clear();
    resetAppSessionForTests();
    mockMatchMedia(false);
    mockedBootstrap.mockReset();
    mockedLoginRequired.mockClear();
    navigateSpy.mockReset();
  });
  afterEach(() => {
    window.sessionStorage.clear();
    resetAppSessionForTests();
    setAppNavigator(null);
    setStaffMode(false);
  });

  async function reopen(client: QueryClient) {
    await screen.findByText('Reabrir Hub');
    expect(client.getQueryCache().find({ queryKey: KEY, exact: true })).toBeUndefined();
    mockedBootstrap.mockResolvedValue(bootstrap());
    fireEvent.click(screen.getByText('Reabrir Hub'));
    expect(await screen.findByText('Página inicial')).toBeInTheDocument();
    expect(mockedBootstrap).toHaveBeenCalledTimes(2);
  }

  it('paused, then Trocar de Hub: the cached answer is dropped and a re-open fetches again', async () => {
    mockedBootstrap.mockRejectedValue(new HubPausedError('paused', { error: 'hub_paused' }));
    const { client } = renderRouted();
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar de Hub' }));
    await reopen(client);
  });

  it('invalid link: the cached answer is dropped and a re-open fetches again', async () => {
    mockedBootstrap.mockRejectedValue(new HubApiError('nf', 404, 'not_found'));
    const { client } = renderRouted();
    await reopen(client);
  });

  it('inactive client: the cached answer is dropped and a re-open fetches again', async () => {
    mockedBootstrap.mockResolvedValue(bootstrap({ is_active: false }));
    const { client } = renderRouted();
    await reopen(client);
  });

  it('a stale-session login_required refetches once and renders the shell when it succeeds', async () => {
    mockedBootstrap.mockRejectedValueOnce(staleLoginError()).mockResolvedValue(bootstrap());
    renderRouted();
    expect(await screen.findByText('Página inicial')).toBeInTheDocument();
    expect(mockedBootstrap).toHaveBeenCalledTimes(2);
  });

  it('a stale-session login_required that keeps failing retries once, then shows the retry screen', async () => {
    mockedBootstrap.mockImplementation(() => Promise.reject(staleLoginError()));
    renderRouted();
    const retry = await screen.findByRole('button', { name: 'Tentar novamente' });
    await new Promise((r) => setTimeout(r, 20));
    expect(mockedBootstrap).toHaveBeenCalledTimes(2);
    // Each tap is one more request, never a loop.
    fireEvent.click(retry);
    await screen.findByRole('button', { name: 'Tentar novamente' });
    await new Promise((r) => setTimeout(r, 20));
    expect(mockedBootstrap).toHaveBeenCalledTimes(3);
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('the context theme follows the system theme live', async () => {
    type L = (e: { matches: boolean }) => void;
    const listeners = new Set<L>();
    const mql = {
      matches: false,
      addEventListener: (_: string, l: L) => listeners.add(l),
      removeEventListener: (_: string, l: L) => listeners.delete(l),
    };
    window.matchMedia = vi.fn(() => mql) as unknown as typeof window.matchMedia;
    function ThemeProbe() {
      return <div data-testid="theme">{useHub().theme}</div>;
    }
    mockedBootstrap.mockResolvedValue(bootstrap());
    renderRouted(<ThemeProbe />);
    expect(await screen.findByTestId('theme')).toHaveTextContent('light');
    act(() => {
      mql.matches = true;
      listeners.forEach((l) => l({ matches: true }));
    });
    expect(screen.getByTestId('theme')).toHaveTextContent('dark');
  });
});
