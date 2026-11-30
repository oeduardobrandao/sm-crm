import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn() }),
  Toaster: () => null,
}));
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

import { toast } from 'sonner';
import { handleAppLoginRequired } from '../../../queries';
import {
  HubApiError,
  fetchAccountHubs,
  fetchPushPrefs,
  logoutHub,
  setPushPref,
} from '../../../api';
import { getAppSession, resetAppSessionForTests, setAppSession } from '../../appSession';
import type { HubAccountHub, HubAccountHubs } from '../../../types';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import { AjustesPage } from '../AjustesPage';

const mockedHubs = vi.mocked(fetchAccountHubs);
const mockedPrefs = vi.mocked(fetchPushPrefs);
const mockedSet = vi.mocked(setPushPref);
const mockedLogout = vi.mocked(logoutHub);
const EMAIL = 'marina@clinicavida.com.br';

function hub(over: Partial<HubAccountHub> = {}): HubAccountHub {
  return {
    cliente_id: 1,
    client_name: 'Clínica Vida',
    workspace_name: 'Studio Aurora',
    workspace_slug: 'aurora',
    brand_color: null,
    logo_url: null,
    state: 'open',
    role: 'client',
    token: '11111111-2222-4333-8444-555555555555',
    ...over,
  };
}
const clientAnswer = (): HubAccountHubs => ({ person_email: EMAIL, staff: false, hubs: [hub()] });

function Probe() {
  const loc = useLocation();
  return (
    <div data-testid="probe">
      {loc.pathname}|{JSON.stringify(loc.state)}
    </div>
  );
}

function renderPage(state?: unknown) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const clearSpy = vi.spyOn(client, 'clear');
  const utils = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[{ pathname: '/hub/app/ajustes', state }]}>
        <Routes>
          <Route path="/hub/app/ajustes" element={<AjustesPage />} />
          <Route path="*" element={<Probe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...utils, clearSpy };
}

const sw = (name: string) => screen.getByRole('switch', { name });

describe('AjustesPage', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    window.localStorage.clear();
    resetAppSessionForTests();
    setAppSession('tok');
    mockedHubs.mockReset().mockResolvedValue(clientAnswer());
    mockedPrefs.mockReset().mockResolvedValue({});
    mockedSet.mockReset().mockResolvedValue(undefined);
    mockedLogout.mockReset().mockResolvedValue({ ok: true });
    vi.mocked(toast.error).mockReset();
  });
  afterEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    resetAppSessionForTests();
  });

  it('switches reflect the stored preferences', async () => {
    mockedPrefs.mockResolvedValue({ message: false, agenda_reminder: false });
    renderPage();
    await screen.findByRole('switch', { name: 'Aprovações' });
    expect(sw('Aprovações')).toHaveAttribute('aria-checked', 'true');
    expect(sw('Mensagens')).toHaveAttribute('aria-checked', 'false');
    expect(sw('Agenda')).toHaveAttribute('aria-checked', 'false');
    expect(sw('Pausar todos os avisos')).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Valem só para você, em todos os seus Hubs.')).toBeInTheDocument();
  });

  it('turning Agenda off sets both of its types and updates at once', async () => {
    let release: () => void = () => undefined;
    mockedSet.mockImplementation(() => new Promise<void>((r) => (release = r)));
    renderPage();
    await screen.findByRole('switch', { name: 'Agenda' });
    fireEvent.click(sw('Agenda'));
    // The call is still pending, so this is the optimistic value.
    await waitFor(() => expect(sw('Agenda')).toHaveAttribute('aria-checked', 'false'));
    expect(mockedSet).toHaveBeenCalledWith('agenda_event', false);
    expect(mockedSet).toHaveBeenCalledWith('agenda_reminder', false);
    release();
  });

  it('a failed call reverts the switch and shows one toast', async () => {
    mockedSet.mockRejectedValue(new Error('boom'));
    renderPage();
    await screen.findByRole('switch', { name: 'Agenda' });
    fireEvent.click(sw('Agenda'));
    await waitFor(() => expect(sw('Agenda')).toHaveAttribute('aria-checked', 'true'));
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it('Pausar todos calls __all__ false and disables the six rows', async () => {
    renderPage();
    await screen.findByRole('switch', { name: 'Pausar todos os avisos' });
    fireEvent.click(sw('Pausar todos os avisos'));
    expect(mockedSet).toHaveBeenCalledWith('__all__', false);
    await waitFor(() =>
      expect(sw('Pausar todos os avisos')).toHaveAttribute('aria-checked', 'true'),
    );
    for (const n of [
      'Aprovações',
      'Publicações',
      'Mensagens',
      'Briefing',
      'Agenda',
      'Relatórios',
    ]) {
      expect(sw(n)).toBeDisabled();
    }
  });

  it('a team-only session shows the footer and no switches', async () => {
    mockedHubs.mockResolvedValue({
      person_email: EMAIL,
      staff: true,
      hubs: [hub({ role: 'staff' })],
    });
    renderPage();
    expect(await screen.findByText('A equipe não recebe avisos de clientes.')).toBeInTheDocument();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    expect(mockedPrefs).not.toHaveBeenCalled();
  });

  it('back goes to the path from router state, else to /hub/app', async () => {
    const first = renderPage({ back: '/aurora/hub/abc/mais' });
    fireEvent.click(await screen.findByRole('link', { name: 'Voltar' }));
    expect(await screen.findByTestId('probe')).toHaveTextContent('/aurora/hub/abc/mais');
    first.unmount();
    renderPage();
    fireEvent.click(await screen.findByRole('link', { name: 'Voltar' }));
    expect(await screen.findByTestId('probe')).toHaveTextContent('/hub/app|');
  });

  it('Sair shows the e-mail, ends the session and goes to /hub/app', async () => {
    const { clearSpy } = renderPage();
    expect(await screen.findByText(/marina@clinicavida\.com\.br/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(mockedLogout).toHaveBeenCalledWith('tok');
    expect(getAppSession()).toBeNull();
    expect(clearSpy).toHaveBeenCalled();
    expect(await screen.findByTestId('probe')).toHaveTextContent('/hub/app|');
  });

  it('Excluir meus dados shows the privacy address', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Excluir meus dados' }));
    expect(await screen.findByText('privacidade@mesaas.com.br')).toBeInTheDocument();
  });

  it('the privacy policy row is an https link', async () => {
    renderPage();
    const link = await screen.findByRole('link', { name: /Política de privacidade/ });
    expect(link.getAttribute('href')).toMatch(/^https:\/\//);
  });

  it('without a session only the sign-in hint shows, with no prefs request', async () => {
    resetAppSessionForTests();
    renderPage();
    const link = await screen.findByRole('link', { name: 'Entrar' });
    expect(link).toHaveAttribute('href', '/hub/app');
    expect(mockedPrefs).not.toHaveBeenCalled();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
  });

  it('a login_required from prefs hands over to the app login handler', async () => {
    mockedPrefs.mockRejectedValue(new HubApiError('x', 401, 'login_required'));
    renderPage();
    await waitFor(() => expect(handleAppLoginRequired).toHaveBeenCalled());
  });

  it('a login_required from the Hubs list hands over to the app login handler', async () => {
    mockedHubs.mockRejectedValue(new HubApiError('x', 401, 'login_required'));
    renderPage();
    await waitFor(() => expect(handleAppLoginRequired).toHaveBeenCalled());
  });

  it('another prefs failure keeps the retry row and does not call the handler', async () => {
    vi.mocked(handleAppLoginRequired).mockClear();
    mockedPrefs.mockRejectedValue(new HubApiError('x', 500));
    renderPage();
    expect(await screen.findByText(/Não foi possível carregar os ajustes/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
    expect(handleAppLoginRequired).not.toHaveBeenCalled();
  });

  it('a failed first toggle neither refetches early nor flips the second back', async () => {
    const server: Record<string, boolean> = {};
    mockedPrefs.mockImplementation(async () => ({ ...server }));
    let failFirst: () => void = () => undefined;
    let finishSecond: () => void = () => undefined;
    mockedSet.mockImplementation((type: string, enabled: boolean) => {
      if (type === 'message') {
        return new Promise<void>((_, rej) => (failFirst = () => rej(new Error('boom'))));
      }
      return new Promise<void>((res) => {
        finishSecond = () => {
          server[type] = enabled;
          res();
        };
      });
    });
    renderPage();
    await screen.findByRole('switch', { name: 'Mensagens' });
    fireEvent.click(sw('Mensagens'));
    fireEvent.click(sw('Briefing'));
    mockedPrefs.mockClear();

    failFirst();
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    // The second request is still pending: no refetch yet, its optimistic value stays.
    await new Promise((r) => setTimeout(r, 50));
    expect(mockedPrefs).not.toHaveBeenCalled();
    expect(sw('Briefing')).toHaveAttribute('aria-checked', 'false');

    finishSecond();
    await waitFor(() => expect(mockedPrefs).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(sw('Mensagens')).toHaveAttribute('aria-checked', 'true'));
    expect(sw('Briefing')).toHaveAttribute('aria-checked', 'false');
    await new Promise((r) => setTimeout(r, 50));
    expect(mockedPrefs).toHaveBeenCalledTimes(1);
  });

  it('a partial group failure refetches the preferences', async () => {
    mockedSet.mockImplementation((type: string) =>
      type === 'agenda_reminder' ? Promise.reject(new Error('boom')) : Promise.resolve(),
    );
    renderPage();
    await screen.findByRole('switch', { name: 'Agenda' });
    mockedPrefs.mockClear();
    fireEvent.click(sw('Agenda'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockedPrefs).toHaveBeenCalled());
  });
});
