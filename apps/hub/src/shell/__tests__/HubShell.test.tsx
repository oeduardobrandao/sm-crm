import { fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom';

vi.mock('../../api', () => ({
  fetchBootstrap: vi.fn(),
}));
const appStore = vi.hoisted(() => ({ url: 'https://apps.apple.com/app/id6700000000' }));
vi.mock('../../lib/appStoreBanner', async (orig) => ({
  ...(await orig<typeof import('../../lib/appStoreBanner')>()),
  get HUB_APP_STORE_URL() {
    return appStore.url;
  },
}));
vi.mock('../HubSidebar', () => ({
  HubSidebar: () => <nav>Hub sidebar</nav>,
}));
vi.mock('../HubMobileNav', () => ({
  HubMobileNav: () => <nav>Hub mobile nav</nav>,
}));

import { fetchBootstrap } from '../../api';
import { HubShell } from '../HubShell';

const mockedFetchBootstrap = vi.mocked(fetchBootstrap);

// HubShell reads bootstrap through React Query; a fresh client per render keeps
// one test's cached bootstrap from answering the next.
function render(ui: ReactElement) {
  const qc = new QueryClient();
  return rtlRender(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe('HubShell', () => {
  beforeEach(() => {
    mockedFetchBootstrap.mockReset();
    document.head.innerHTML = '';
    localStorage.clear();
  });

  it('bootstraps the hub context and renders its children', async () => {
    mockedFetchBootstrap.mockResolvedValue({
      workspace: {
        name: 'Mesaas',
        logo_url: 'https://cdn.mesaas.com/logo.png',
        brand_color: '#0f766e',
      },
      cliente_nome: 'Clínica Aurora',
      is_active: true,
      cliente_id: 14,
      feature_mensagens: true,
    });

    render(
      <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
        <Routes>
          <Route path="/:workspace/hub/:token" element={<HubShell />}>
            <Route index element={<div>Página inicial do hub</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Página inicial do hub')).toBeInTheDocument();
    });

    expect(mockedFetchBootstrap).toHaveBeenCalledWith('mesaas', 'token-publico');
    expect(screen.getByText('Hub sidebar')).toBeInTheDocument();
    expect(screen.getByText('Hub mobile nav')).toBeInTheDocument();
    await waitFor(() => {
      expect(document.querySelector("link[rel='icon']")).toHaveAttribute(
        'href',
        'https://cdn.mesaas.com/logo.png',
      );
    });
  });

  it('accepts a compact token and calls the API with the hyphenated UUID', async () => {
    mockedFetchBootstrap.mockResolvedValue({
      workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
      cliente_nome: 'Clínica Aurora',
      is_active: true,
      cliente_id: 14,
      feature_mensagens: true,
    });

    render(
      <MemoryRouter initialEntries={['/mesaas/hub/b6a359fbaf56470a8f0a7e215a67b9b9']}>
        <Routes>
          <Route path="/:workspace/hub/:token" element={<HubShell />}>
            <Route index element={<div>Página inicial do hub</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Página inicial do hub')).toBeInTheDocument();
    });
    expect(mockedFetchBootstrap).toHaveBeenCalledWith(
      'mesaas',
      'b6a359fb-af56-470a-8f0a-7e215a67b9b9',
    );
  });

  it('rewrites an old hyphenated link to the compact token, keeping the rest of the URL', async () => {
    mockedFetchBootstrap.mockResolvedValue({
      workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
      cliente_nome: 'Clínica Aurora',
      is_active: true,
      cliente_id: 14,
      feature_mensagens: true,
    });
    function ShowLocation() {
      const { pathname, search } = useLocation();
      return <div data-testid="loc">{pathname + search}</div>;
    }

    render(
      <MemoryRouter
        initialEntries={['/mesaas/hub/b6a359fb-af56-470a-8f0a-7e215a67b9b9/briefing?x=1']}
      >
        <Routes>
          <Route path="/:workspace/hub/:token" element={<HubShell />}>
            <Route path="briefing" element={<ShowLocation />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('loc')).toHaveTextContent(
        '/mesaas/hub/b6a359fbaf56470a8f0a7e215a67b9b9/briefing?x=1',
      );
    });
    // Same canonical token either way: the rewrite doesn't refetch bootstrap.
    expect(mockedFetchBootstrap).toHaveBeenCalledTimes(1);
  });

  it('injects resolved --hub-* CSS variables based on workspace brand_color and theme', async () => {
    mockedFetchBootstrap.mockResolvedValue({
      workspace: {
        name: 'Mesaas',
        logo_url: null,
        brand_color: '#0f766e',
      },
      cliente_nome: 'Clínica Aurora',
      is_active: true,
      cliente_id: 14,
      feature_mensagens: true,
    });

    render(
      <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
        <Routes>
          <Route path="/:workspace/hub/:token" element={<HubShell />}>
            <Route index element={<div>Página inicial do hub</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Página inicial do hub')).toBeInTheDocument();
    });

    const styleTag = document.querySelector('style');
    expect(styleTag?.textContent).toContain('--hub-acc:');
    expect(styleTag?.textContent).toContain('--hub-bg:');
  });

  it('renders the invalid link state when bootstrap fails', async () => {
    mockedFetchBootstrap.mockRejectedValue(
      Object.assign(new Error('Link inválido.'), { status: 404 }),
    );

    render(
      <MemoryRouter initialEntries={['/mesaas/hub/token-invalido']}>
        <Routes>
          <Route path="/:workspace/hub/:token" element={<HubShell />}>
            <Route index element={<Outlet />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Link inválido ou expirado.')).toBeInTheDocument();
    });

    expect(screen.getByText('Link inválido.')).toBeInTheDocument();
  });

  it('offers a retry, not the invalid link screen, when the portal failed to load without an answer', async () => {
    mockedFetchBootstrap.mockRejectedValue(new TypeError('Failed to fetch'));

    render(
      <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
        <Routes>
          <Route path="/:workspace/hub/:token" element={<HubShell />}>
            <Route index element={<Outlet />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Não foi possível carregar o portal.')).toBeInTheDocument();
    expect(screen.queryByText('Link inválido ou expirado.')).not.toBeInTheDocument();
    expect(screen.queryByText('Failed to fetch')).not.toBeInTheDocument();
    const calls = mockedFetchBootstrap.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() => expect(mockedFetchBootstrap.mock.calls.length).toBe(calls + 1));
  });

  it.each([500, 429])('treats a %i as a load failure, not an invalid link', async (status) => {
    mockedFetchBootstrap.mockRejectedValue(Object.assign(new Error('Erro'), { status }));

    render(
      <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
        <Routes>
          <Route path="/:workspace/hub/:token" element={<HubShell />}>
            <Route index element={<Outlet />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Não foi possível carregar o portal.')).toBeInTheDocument();
    expect(screen.queryByText('Link inválido ou expirado.')).not.toBeInTheDocument();
  });

  it('renders the disabled state when the hub access is inactive', async () => {
    mockedFetchBootstrap.mockResolvedValue({
      workspace: {
        name: 'Mesaas',
        logo_url: 'https://cdn.mesaas.com/logo.png',
        brand_color: '#0f766e',
      },
      cliente_nome: 'Clínica Aurora',
      is_active: false,
      cliente_id: 14,
      feature_mensagens: true,
    });

    render(
      <MemoryRouter initialEntries={['/mesaas/hub/token-desativado']}>
        <Routes>
          <Route path="/:workspace/hub/:token" element={<HubShell />}>
            <Route index element={<Outlet />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Acesso desativado.')).toBeInTheDocument();
    });

    expect(screen.getByText('Entre em contato com a agência.')).toBeInTheDocument();
  });

  describe('hub_theme customization', () => {
    const CUSTOM_THEME_BASE = {
      customized: true,
      surface: 'neutral' as const,
      font_display: 'fraunces',
      font_body: 'instrument-sans',
      radius: 'soft' as const,
      card_style: 'filled' as const,
      logo_style: 'round' as const,
      logo_dark_url: null,
      hide_branding: false,
      default_appearance: 'light' as const,
    };

    it('sets data-hub-look and loads Assinatura for a non-customized Pauta hub', async () => {
      mockedFetchBootstrap.mockResolvedValue({
        workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
        cliente_nome: 'Clínica Aurora',
        is_active: true,
        cliente_id: 14,
        feature_mensagens: true,
        feature_hub_pauta: true,
        hub_theme: { ...CUSTOM_THEME_BASE, customized: false },
      });
      render(
        <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
          <Routes>
            <Route path="/:workspace/hub/:token" element={<HubShell />}>
              <Route index element={<div>Página inicial do hub</div>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );
      await waitFor(() => expect(screen.getByText('Página inicial do hub')).toBeInTheDocument());
      expect(document.querySelector('.hub-root')?.getAttribute('data-hub-look')).toBe('pauta');
      expect(document.querySelector('main')?.className).not.toContain('hub-noise');
      const link = document.getElementById('hub-custom-fonts') as HTMLLinkElement;
      expect(link.href).toContain('Bricolage+Grotesque');
      expect(link.href).toContain('Figtree');
      expect(document.querySelector('style')?.textContent).toContain('--hub-primary: #0f766e;');
    });

    it('classic: no data-hub-look, hub-noise kept, no font link', async () => {
      mockedFetchBootstrap.mockResolvedValue({
        workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
        cliente_nome: 'Clínica Aurora',
        is_active: true,
        cliente_id: 14,
        feature_mensagens: true,
        hub_theme: { ...CUSTOM_THEME_BASE, customized: false },
      });
      render(
        <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
          <Routes>
            <Route path="/:workspace/hub/:token" element={<HubShell />}>
              <Route index element={<div>Página inicial do hub</div>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );
      await waitFor(() => expect(screen.getByText('Página inicial do hub')).toBeInTheDocument());
      expect(document.querySelector('.hub-root')?.hasAttribute('data-hub-look')).toBe(false);
      expect(document.querySelector('main')?.className).toBe('hub-noise flex-1 md:pl-[240px]');
      expect(document.getElementById('hub-custom-fonts')).toBeNull();
    });

    it('renders with neutral defaults when hub_theme is absent (old-function fallback lock)', async () => {
      mockedFetchBootstrap.mockResolvedValue({
        workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
        cliente_nome: 'Clínica Aurora',
        is_active: true,
        cliente_id: 14,
        feature_mensagens: true,
      });

      render(
        <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
          <Routes>
            <Route path="/:workspace/hub/:token" element={<HubShell />}>
              <Route index element={<div>Página inicial do hub</div>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText('Página inicial do hub')).toBeInTheDocument();
      });

      const styleTag = document.querySelector('style');
      expect(styleTag?.textContent).toContain('--hub-primary: var(--hub-txt);');
      expect(screen.getByText('powered by')).toBeInTheDocument();
      expect(document.getElementById('hub-custom-fonts')).toBeNull();
    });

    it('hides the powered-by mark when hide_branding is true', async () => {
      mockedFetchBootstrap.mockResolvedValue({
        workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
        cliente_nome: 'Clínica Aurora',
        is_active: true,
        cliente_id: 14,
        feature_mensagens: true,
        hub_theme: { ...CUSTOM_THEME_BASE, hide_branding: true },
      });

      render(
        <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
          <Routes>
            <Route path="/:workspace/hub/:token" element={<HubShell />}>
              <Route index element={<div>Página inicial do hub</div>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText('Página inicial do hub')).toBeInTheDocument();
      });

      expect(screen.queryByText('powered by')).not.toBeInTheDocument();
    });

    it('shows the powered-by mark when hide_branding is false', async () => {
      mockedFetchBootstrap.mockResolvedValue({
        workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
        cliente_nome: 'Clínica Aurora',
        is_active: true,
        cliente_id: 14,
        feature_mensagens: true,
        hub_theme: { ...CUSTOM_THEME_BASE, hide_branding: false },
      });

      render(
        <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
          <Routes>
            <Route path="/:workspace/hub/:token" element={<HubShell />}>
              <Route index element={<div>Página inicial do hub</div>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText('Página inicial do hub')).toBeInTheDocument();
      });

      expect(screen.getByText('powered by')).toBeInTheDocument();
    });

    it('applies the dark default appearance on first visit (no stored preference)', async () => {
      localStorage.clear();
      mockedFetchBootstrap.mockResolvedValue({
        workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
        cliente_nome: 'Clínica Aurora',
        is_active: true,
        cliente_id: 14,
        feature_mensagens: true,
        hub_theme: { ...CUSTOM_THEME_BASE, default_appearance: 'dark' },
      });

      render(
        <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
          <Routes>
            <Route path="/:workspace/hub/:token" element={<HubShell />}>
              <Route index element={<div>Página inicial do hub</div>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(document.querySelector('.hub-root')?.getAttribute('data-theme')).toBe('dark');
      });
    });

    it('does NOT override an explicit stored preference with the agency dark default', async () => {
      localStorage.setItem('hub-theme', 'light');
      localStorage.setItem('hub-theme-explicit', '1');
      mockedFetchBootstrap.mockResolvedValue({
        workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
        cliente_nome: 'Clínica Aurora',
        is_active: true,
        cliente_id: 14,
        feature_mensagens: true,
        hub_theme: { ...CUSTOM_THEME_BASE, default_appearance: 'dark' },
      });

      render(
        <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
          <Routes>
            <Route path="/:workspace/hub/:token" element={<HubShell />}>
              <Route index element={<div>Página inicial do hub</div>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText('Página inicial do hub')).toBeInTheDocument();
      });

      expect(document.querySelector('.hub-root')?.getAttribute('data-theme')).toBeNull();
    });

    it('does NOT override an explicit stored dark preference with the agency light default (explicit wins in both directions)', async () => {
      localStorage.setItem('hub-theme', 'dark');
      localStorage.setItem('hub-theme-explicit', '1');
      mockedFetchBootstrap.mockResolvedValue({
        workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
        cliente_nome: 'Clínica Aurora',
        is_active: true,
        cliente_id: 14,
        feature_mensagens: true,
        hub_theme: { ...CUSTOM_THEME_BASE, default_appearance: 'light' },
      });

      render(
        <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
          <Routes>
            <Route path="/:workspace/hub/:token" element={<HubShell />}>
              <Route index element={<div>Página inicial do hub</div>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText('Página inicial do hub')).toBeInTheDocument();
      });

      // Asserted via the resolved --hub-* CSS vars (driven directly by the
      // `theme` react state) rather than the .hub-root DOM attribute: the
      // loading-state and loaded-state renders mount two different root
      // elements (div vs HubContext.Provider), and useTheme's DOM-attribute
      // effect only re-targets the current one when `theme` state actually
      // changes. Since no setTheme call is expected here (explicit marker
      // wins), that effect never reruns post-mount and the DOM attribute
      // check would be a false negative — the resolved theme is still
      // correctly 'dark', just not (yet) reflected on this render's node.
      const styleTag = document.querySelector('style');
      expect(styleTag?.textContent).toContain('--hub-bg: #0E0E0E;');
    });

    it('applies the light default appearance for a non-explicit, never-visited client (nothing stored)', async () => {
      // The two-way default-appearance behavior (a light agency default must
      // reach a client who never chose anything, not just a dark one) is only
      // reachable from a genuinely empty localStorage now: useTheme's legacy
      // migration (see below) means a stored 'dark' with no marker is always
      // treated as an explicit past choice, so it can no longer arrive here as
      // "auto-persisted, still overridable." That's an intentional trade-off of
      // the migration, not a gap — see the migration test's own comment.
      mockedFetchBootstrap.mockResolvedValue({
        workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
        cliente_nome: 'Clínica Aurora',
        is_active: true,
        cliente_id: 14,
        feature_mensagens: true,
        hub_theme: { ...CUSTOM_THEME_BASE, default_appearance: 'light' },
      });

      render(
        <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
          <Routes>
            <Route path="/:workspace/hub/:token" element={<HubShell />}>
              <Route index element={<div>Página inicial do hub</div>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText('Página inicial do hub')).toBeInTheDocument();
      });

      await waitFor(() => {
        expect(document.querySelector('.hub-root')?.getAttribute('data-theme')).toBeNull();
      });
    });

    it('migrates a legacy stored "dark" with no marker into an explicit choice, so the agency light default does NOT override it', async () => {
      // Before the explicit-choice marker existed, the only way 'hub-theme'
      // could ever hold 'dark' was a client's own toggle — useTheme's init now
      // backfills the marker for exactly this case (see useTheme.test.tsx for
      // the hook-level coverage). Confirms the migration is wired all the way
      // through HubShell, not just inside the hook.
      localStorage.setItem('hub-theme', 'dark');
      mockedFetchBootstrap.mockResolvedValue({
        workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
        cliente_nome: 'Clínica Aurora',
        is_active: true,
        cliente_id: 14,
        feature_mensagens: true,
        hub_theme: { ...CUSTOM_THEME_BASE, default_appearance: 'light' },
      });

      render(
        <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
          <Routes>
            <Route path="/:workspace/hub/:token" element={<HubShell />}>
              <Route index element={<div>Página inicial do hub</div>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText('Página inicial do hub')).toBeInTheDocument();
      });

      expect(localStorage.getItem('hub-theme-explicit')).toBe('1');
      // Same caveat as the sibling "explicit stored dark" test above: assert via
      // the resolved --hub-* vars, since no setTheme call (and therefore no DOM
      // attribute update) is expected on this render.
      const styleTag = document.querySelector('style');
      expect(styleTag?.textContent).toContain('--hub-bg: #0E0E0E;');
    });

    it('DOES apply the agency dark default for a returning client with a stored theme value but no explicit-choice marker', async () => {
      // Regression for the auto-persisted-default bug: useTheme's mount effect
      // persists 'hub-theme' on every visit (including the unchosen default
      // 'light'), so a stored value alone must never be read as "the client
      // chose". Only the explicit marker (set by toggleTheme) should suppress
      // the agency's configured dark default.
      localStorage.setItem('hub-theme', 'light');
      mockedFetchBootstrap.mockResolvedValue({
        workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
        cliente_nome: 'Clínica Aurora',
        is_active: true,
        cliente_id: 14,
        feature_mensagens: true,
        hub_theme: { ...CUSTOM_THEME_BASE, default_appearance: 'dark' },
      });

      render(
        <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
          <Routes>
            <Route path="/:workspace/hub/:token" element={<HubShell />}>
              <Route index element={<div>Página inicial do hub</div>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(document.querySelector('.hub-root')?.getAttribute('data-theme')).toBe('dark');
      });
    });

    it('appends a font <link> for non-default fonts', async () => {
      mockedFetchBootstrap.mockResolvedValue({
        workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
        cliente_nome: 'Clínica Aurora',
        is_active: true,
        cliente_id: 14,
        feature_mensagens: true,
        hub_theme: { ...CUSTOM_THEME_BASE, font_display: 'space-grotesk', font_body: 'manrope' },
      });

      render(
        <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
          <Routes>
            <Route path="/:workspace/hub/:token" element={<HubShell />}>
              <Route index element={<div>Página inicial do hub</div>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText('Página inicial do hub')).toBeInTheDocument();
      });

      await waitFor(() => {
        const link = document.getElementById('hub-custom-fonts') as HTMLLinkElement | null;
        expect(link).not.toBeNull();
        expect(link?.href).toContain('Space+Grotesk');
        expect(link?.href).toContain('Manrope');
      });
    });

    it('does not append a font <link> for the default font pairing', async () => {
      mockedFetchBootstrap.mockResolvedValue({
        workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
        cliente_nome: 'Clínica Aurora',
        is_active: true,
        cliente_id: 14,
        feature_mensagens: true,
        hub_theme: CUSTOM_THEME_BASE,
      });

      render(
        <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
          <Routes>
            <Route path="/:workspace/hub/:token" element={<HubShell />}>
              <Route index element={<div>Página inicial do hub</div>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText('Página inicial do hub')).toBeInTheDocument();
      });

      expect(document.getElementById('hub-custom-fonts')).toBeNull();
    });

    it('ignores non-default preset fields when customized is false (client-side defense in depth)', async () => {
      // hub-bootstrap already fails closed server-side, but the client must not
      // trust surface/font_display/font_body/radius/card_style/hide_branding/
      // logo_style/logo_dark_url/default_appearance whenever customized reads
      // false — only customized: true unlocks them. A malformed/stale payload
      // with customized: false alongside contrary values on every one of those
      // fields must still render pixel-identical to the no-hub_theme fallback.
      // 'light' specifically: a stored 'dark' with no marker is now migrated to
      // an explicit choice by useTheme's init (see the legacy-migration tests),
      // which would make this scenario stop exercising the default_appearance
      // gate this test targets. 'light' stays ambiguous/non-explicit, so if the
      // customized:false gate on default_appearance regressed, this stored
      // 'light' would get incorrectly forced to 'dark' and the assertion below
      // would catch it.
      localStorage.setItem('hub-theme', 'light');
      mockedFetchBootstrap.mockResolvedValue({
        workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
        cliente_nome: 'Clínica Aurora',
        is_active: true,
        cliente_id: 14,
        feature_mensagens: true,
        hub_theme: {
          customized: false,
          surface: 'cool',
          font_display: 'space-grotesk',
          font_body: 'manrope',
          radius: 'pill',
          card_style: 'outline',
          logo_style: 'wordmark',
          logo_dark_url: 'https://cdn.mesaas.com/dark.png',
          hide_branding: true,
          default_appearance: 'dark',
        },
      });

      render(
        <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
          <Routes>
            <Route path="/:workspace/hub/:token" element={<HubShell />}>
              <Route index element={<div>Página inicial do hub</div>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText('Página inicial do hub')).toBeInTheDocument();
      });

      // Neutral surface vars, not the 'cool' surface's.
      const styleTag = document.querySelector('style');
      expect(styleTag?.textContent).toContain('--hub-bg: #FAFAFA;');
      expect(styleTag?.textContent).toContain('--hub-primary: var(--hub-txt);');
      // No custom font stylesheet loaded for the (ignored) space-grotesk/manrope pick.
      expect(document.getElementById('hub-custom-fonts')).toBeNull();
      // hide_branding: true is ignored — powered-by mark still shows.
      expect(screen.getByText('powered by')).toBeInTheDocument();
      // default_appearance: 'dark' is ignored (treated as the neutral 'light')
      // — the stored 'light' theme is left alone, not forced to 'dark'.
      await waitFor(() => {
        expect(document.querySelector('.hub-root')?.getAttribute('data-theme')).toBeNull();
      });
    });
  });
});

describe('HubShell app store banner', () => {
  const BOOT = {
    workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
    cliente_nome: 'Clínica Aurora',
    is_active: true,
    cliente_id: 14,
    feature_mensagens: false,
  };

  function mountShell() {
    render(
      <MemoryRouter initialEntries={['/mesaas/hub/token-publico']}>
        <Routes>
          <Route path="/:workspace/hub/:token" element={<HubShell />}>
            <Route index element={<div>Página inicial do hub</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
  }

  beforeEach(() => {
    mockedFetchBootstrap.mockReset();
    document.head.innerHTML = '';
    localStorage.clear();
    appStore.url = 'https://apps.apple.com/app/id6700000000';
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('a signed-in client on an iPhone sees the banner before the page content', async () => {
    mockedFetchBootstrap.mockResolvedValue({
      ...BOOT,
      person: { nome: 'Ana Lima', email: 'ana@clinica.com' },
    });
    mountShell();
    const page = await screen.findByText('Página inicial do hub');
    const banner = screen.getByRole('region', { name: 'Baixe o app Mesaas Hub' });
    expect(banner.compareDocumentPosition(page) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('no person: no banner', async () => {
    mockedFetchBootstrap.mockResolvedValue(BOOT);
    mountShell();
    await screen.findByText('Página inicial do hub');
    expect(screen.queryByRole('region', { name: 'Baixe o app Mesaas Hub' })).toBeNull();
  });

  it('with the shipped empty URL constant: no banner', async () => {
    appStore.url = '';
    mockedFetchBootstrap.mockResolvedValue({
      ...BOOT,
      person: { nome: 'Ana Lima', email: 'ana@clinica.com' },
    });
    mountShell();
    await screen.findByText('Página inicial do hub');
    expect(screen.queryByRole('region', { name: 'Baixe o app Mesaas Hub' })).toBeNull();
  });
});
