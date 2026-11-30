import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// sonner is deliberately not mocked: the page itself must mount the Toaster that renders the toast.
vi.mock('../../../queries', async () => {
  const actual = await vi.importActual<typeof import('../../../queries')>('../../../queries');
  return { ...actual, handleAppLoginRequired: vi.fn().mockResolvedValue(undefined) };
});
vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return {
    ...actual,
    fetchAccountHubs: vi.fn(),
    fetchPushPrefs: vi.fn(),
    setPushPref: vi.fn(),
    logoutHub: vi.fn(),
  };
});

import { fetchAccountHubs, fetchPushPrefs, setPushPref } from '../../../api';
import { resetAppSessionForTests, setAppSession } from '../../appSession';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import { AjustesPage } from '../AjustesPage';

describe('AjustesPage failure toast', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    resetAppSessionForTests();
    setAppSession('tok');
    vi.mocked(fetchAccountHubs).mockResolvedValue({
      person_email: 'a@b.co',
      staff: false,
      hubs: [
        {
          cliente_id: 1,
          client_name: 'Clínica Vida',
          workspace_name: 'Studio Aurora',
          workspace_slug: 'aurora',
          brand_color: null,
          logo_url: null,
          state: 'open',
          role: 'client',
          token: '11111111-2222-4333-8444-555555555555',
        },
      ],
    });
    vi.mocked(fetchPushPrefs).mockResolvedValue({});
    vi.mocked(setPushPref).mockRejectedValue(new Error('boom'));
  });
  afterEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    resetAppSessionForTests();
  });

  it('shows the save failure message on screen', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/hub/app/ajustes']}>
          <Routes>
            <Route path="/hub/app/ajustes" element={<AjustesPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('switch', { name: 'Agenda' }));
    await waitFor(() => expect(screen.getByText(ptHubApp.settings.saveFailed)).toBeInTheDocument());
  });
});
