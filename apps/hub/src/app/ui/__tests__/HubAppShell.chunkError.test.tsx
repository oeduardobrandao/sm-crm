import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return { ...actual, fetchBootstrap: vi.fn() };
});
// A chunk that fails to load (a deploy replaced it, the network dropped).
vi.mock('../HubAppShell', () => {
  throw new Error('Failed to fetch dynamically imported module');
});

import { fetchBootstrap } from '../../../api';
import { HubShell } from '../../../shell/HubShell';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';

describe('HubShell in app mode, lazy chunk failure', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    window.matchMedia = vi.fn(() => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('shows the app fallback with a reload, not the web error page', async () => {
    vi.mocked(fetchBootstrap).mockResolvedValue({
      workspace: { name: 'Studio Aurora', logo_url: null, brand_color: '#0f766e' },
      cliente_nome: 'Clínica Vida',
      cliente_foto_url: null,
      is_active: true,
      cliente_id: 14,
      feature_mensagens: true,
    });
    const reload = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, reload },
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/aurora/hub/11111111222243338444555555555555']}>
          <Routes>
            <Route
              path="/:workspace/hub/:token"
              element={<HubShell />}
              errorElement={<div>Web error page</div>}
            >
              <Route index element={<div>Página inicial</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const button = await screen.findByRole('button', { name: 'Tentar novamente' });
    expect(screen.getByText('Não foi possível carregar o Hub.')).toBeInTheDocument();
    expect(screen.queryByText('Web error page')).toBeNull();
    button.click();
    expect(reload).toHaveBeenCalled();
    // The boundary logs what it caught instead of swallowing it.
    expect(console.error).toHaveBeenCalledWith('[hub-app] render error', expect.any(Error));
  });
});
