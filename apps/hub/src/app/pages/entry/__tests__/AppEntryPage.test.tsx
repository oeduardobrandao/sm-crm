import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../../api')>('../../../../api');
  return {
    ...actual,
    requestAccountCode: vi.fn(),
    verifyAccountCode: vi.fn(),
    fetchAccountHubs: vi.fn(),
    logoutHub: vi.fn(),
  };
});

import {
  HubApiError,
  fetchAccountHubs,
  logoutHub,
  requestAccountCode,
  verifyAccountCode,
} from '../../../../api';
import {
  clearAppSession,
  getAppSession,
  resetAppSessionForTests,
  setAppSession,
} from '../../../appSession';
import type { HubAccountHub, HubAccountHubs } from '../../../../types';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../../packages/i18n/locales/pt/hubApp.json';
import { AppEntryPage, resetEntryAutoSkipForTests } from '../AppEntryPage';

const mockedRequest = vi.mocked(requestAccountCode);
const mockedVerify = vi.mocked(verifyAccountCode);
const mockedHubs = vi.mocked(fetchAccountHubs);
const mockedLogout = vi.mocked(logoutHub);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const COMPACT = '11111111222243338444555555555555';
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
    token: TOKEN,
    ...over,
  };
}

function answer(hubs: HubAccountHub[], staff = false): HubAccountHubs {
  return { person_email: EMAIL, staff, hubs };
}

function Probe() {
  const loc = useLocation();
  return (
    <div data-testid="probe">
      {loc.pathname}|{JSON.stringify(loc.state)}
    </div>
  );
}

function renderPage(state?: unknown) {
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[{ pathname: '/hub/app', state }]}>
        <Routes>
          <Route path="/hub/app" element={<AppEntryPage />} />
          <Route path="*" element={<Probe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function paste(el: HTMLElement, text: string) {
  fireEvent.paste(el, { clipboardData: { getData: () => text } });
}

async function toCodeStep() {
  fireEvent.change(await screen.findByLabelText('E-mail'), { target: { value: EMAIL } });
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  return screen.findByLabelText('Dígito 1');
}

describe('AppEntryPage', () => {
  beforeAll(async () => {
    // The hubApp namespace is registered by main.tsx, which tests never load.
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    window.localStorage.clear();
    resetAppSessionForTests();
    resetEntryAutoSkipForTests();
    mockedRequest.mockReset().mockResolvedValue(undefined);
    mockedVerify.mockReset();
    mockedHubs.mockReset();
    mockedLogout.mockReset().mockResolvedValue({ ok: true });
  });
  afterEach(() => {
    vi.useRealTimers();
    window.sessionStorage.clear();
    window.localStorage.clear();
    resetAppSessionForTests();
  });

  it('without a session shows Entrar with one e-mail field and Continuar', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeInTheDocument();
  });

  it('the entry has no nav bar, so its page wrapper clears the status bar', async () => {
    renderPage();
    const heading = await screen.findByRole('heading', { name: 'Entrar' });
    expect(heading.closest('.hub-app-page')).toHaveClass('hub-app-page--top');
  });

  it('Entrar shows the app mark', async () => {
    renderPage();
    expect(await screen.findByRole('img', { name: 'Mesaas Hub' })).toBeInTheDocument();
  });

  it('typing in a filled box replaces its digit and does not spill into the next box', async () => {
    mockedVerify.mockResolvedValue(null);
    renderPage();
    await toCodeStep();
    ['1', '2', '3'].forEach((d, i) =>
      fireEvent.change(screen.getByLabelText(`Dígito ${i + 1}`), { target: { value: d } }),
    );
    // The browser reports the old digit plus the new one.
    fireEvent.change(screen.getByLabelText('Dígito 1'), { target: { value: '19' } });
    expect(
      [1, 2, 3].map((n) => (screen.getByLabelText(`Dígito ${n}`) as HTMLInputElement).value),
    ).toEqual(['9', '2', '3']);
    expect(mockedVerify).not.toHaveBeenCalled();
    ['4', '5', '6'].forEach((d, i) =>
      fireEvent.change(screen.getByLabelText(`Dígito ${i + 4}`), { target: { value: d } }),
    );
    await waitFor(() => expect(mockedVerify).toHaveBeenCalledTimes(1));
    expect(mockedVerify).toHaveBeenCalledWith(EMAIL, '923456');
  });

  it('a valid e-mail requests the code once and shows Código', async () => {
    renderPage();
    await toCodeStep();
    expect(mockedRequest).toHaveBeenCalledTimes(1);
    expect(mockedRequest).toHaveBeenCalledWith(EMAIL);
    expect(screen.getByRole('heading', { name: 'Código' })).toBeInTheDocument();
  });

  it('six digits verify once, with no button', async () => {
    mockedVerify.mockResolvedValue(null);
    renderPage();
    await toCodeStep();
    expect(screen.queryByRole('button', { name: /entrar|verificar/i })).not.toBeInTheDocument();
    for (let i = 0; i < 6; i++) {
      fireEvent.change(screen.getByLabelText(`Dígito ${i + 1}`), {
        target: { value: String(i + 1) },
      });
    }
    await waitFor(() => expect(mockedVerify).toHaveBeenCalledTimes(1));
    expect(mockedVerify).toHaveBeenCalledWith(EMAIL, '123456');
  });

  it('pasting "12 34 56" submits 123456', async () => {
    mockedVerify.mockResolvedValue(null);
    renderPage();
    const first = await toCodeStep();
    paste(first, '12 34 56');
    await waitFor(() => expect(mockedVerify).toHaveBeenCalledWith(EMAIL, '123456'));
  });

  it('a seventh character does not submit twice', async () => {
    let release: (v: string | null) => void = () => undefined;
    mockedVerify.mockImplementation(() => new Promise((r) => (release = r)));
    renderPage();
    const first = await toCodeStep();
    paste(first, '123456');
    await waitFor(() => expect(mockedVerify).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText('Dígito 6'), { target: { value: '67' } });
    expect(mockedVerify).toHaveBeenCalledTimes(1);
    await act(async () => release(null));
    expect(mockedVerify).toHaveBeenCalledTimes(1);
  });

  it('a null answer shows one error and clears the boxes', async () => {
    mockedVerify.mockResolvedValue(null);
    renderPage();
    const first = await toCodeStep();
    paste(first, '123456');
    expect(await screen.findAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent('Código inválido ou expirado.');
    for (let i = 1; i <= 6; i++) {
      expect(screen.getByLabelText(`Dígito ${i}`)).toHaveValue('');
    }
  });

  it('after a wrong code the first box is enabled and focused again', async () => {
    mockedVerify.mockResolvedValue(null);
    renderPage();
    const first = await toCodeStep();
    // A disabled input drops focus in a real browser, so record whether it was enabled at focus time.
    const enabledAtFocus: boolean[] = [];
    const realFocus = HTMLInputElement.prototype.focus;
    const spy = vi.spyOn(HTMLInputElement.prototype, 'focus').mockImplementation(function (
      this: HTMLInputElement,
    ) {
      if (this.getAttribute('aria-label') === 'Dígito 1') enabledAtFocus.push(!this.disabled);
      realFocus.call(this);
    });
    paste(first, '123456');
    await screen.findByRole('alert');
    await waitFor(() => expect(screen.getByLabelText('Dígito 1')).toHaveFocus());
    expect(enabledAtFocus.length).toBeGreaterThan(0);
    expect(enabledAtFocus.at(-1)).toBe(true);
    spy.mockRestore();
  });

  it('the resend control counts down 60 s and is enabled after it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderPage();
    await toCodeStep();
    expect(screen.getByText('Reenviar código em 1:00')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reenviar código' })).not.toBeInTheDocument();
    // The countdown re-arms a timer per tick, so React must render between seconds.
    for (let i = 0; i < 61; i++) {
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
    }
    const resend = screen.getByRole('button', { name: 'Reenviar código' });
    expect(resend).toBeEnabled();
    fireEvent.click(resend);
    await waitFor(() => expect(mockedRequest).toHaveBeenCalledTimes(2));
  });

  it('success stores the app session and shows Seus Hubs', async () => {
    mockedVerify.mockResolvedValue('sess-abc');
    mockedHubs.mockResolvedValue(
      answer([hub(), hub({ cliente_id: 2, client_name: 'Café Aurora', token: 'x' })]),
    );
    renderPage();
    const first = await toCodeStep();
    paste(first, '123456');
    expect(await screen.findByRole('heading', { name: 'Seus Hubs' })).toBeInTheDocument();
    expect(getAppSession()).toBe('sess-abc');
    expect(screen.getByText('Clínica Vida')).toBeInTheDocument();
  });

  it('exactly one open Hub navigates to it once; fromHub shows the list instead', async () => {
    setAppSession('sess');
    mockedHubs.mockResolvedValue(answer([hub()]));
    const first = renderPage();
    await waitFor(() =>
      expect(screen.getByTestId('probe')).toHaveTextContent(`/aurora/hub/${COMPACT}`),
    );
    first.unmount();
    // Same app run: it does not fire again, and coming back from a Hub shows the list.
    renderPage({ fromHub: true });
    expect(await screen.findByRole('heading', { name: 'Seus Hubs' })).toBeInTheDocument();
  });

  it('fromHub shows the list even on the first visit', async () => {
    setAppSession('sess');
    mockedHubs.mockResolvedValue(answer([hub()]));
    renderPage({ fromHub: true });
    expect(await screen.findByRole('heading', { name: 'Seus Hubs' })).toBeInTheDocument();
    expect(screen.queryByTestId('probe')).not.toBeInTheDocument();
  });

  it('paused and unavailable rows go to a disabled "Indisponível" group', async () => {
    setAppSession('sess');
    mockedHubs.mockResolvedValue(
      answer([
        hub(),
        hub({ cliente_id: 2, client_name: 'Café Aurora', state: 'paused', token: undefined }),
        hub({ cliente_id: 3, client_name: 'Padaria Sol', state: 'unavailable', token: undefined }),
      ]),
    );
    renderPage({ fromHub: true });
    expect(await screen.findByRole('heading', { name: 'Indisponível' })).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Indisponível' });
    expect(list).toHaveTextContent('Café Aurora');
    expect(list).toHaveTextContent('Padaria Sol');
    expect(list.querySelector('a')).toBeNull();
    expect(list.querySelectorAll('[aria-disabled="true"]')).toHaveLength(2);
    // The open one is a link.
    expect(screen.getByRole('link', { name: /Clínica Vida/ })).toHaveAttribute(
      'href',
      `/aurora/hub/${COMPACT}`,
    );
  });

  it('staff rows carry the Equipe tag', async () => {
    setAppSession('sess');
    mockedHubs.mockResolvedValue(
      answer(
        [hub({ role: 'staff' }), hub({ cliente_id: 2, client_name: 'Outro', role: 'client' })],
        true,
      ),
    );
    renderPage({ fromHub: true });
    const link = await screen.findByRole('link', { name: /Clínica Vida/ });
    expect(link).toHaveTextContent('Equipe');
    expect(screen.getByRole('link', { name: /Outro/ })).not.toHaveTextContent('Equipe');
  });

  it('more than eight entries show a search that filters by client and agency', async () => {
    setAppSession('sess');
    const many = Array.from({ length: 9 }, (_, i) =>
      hub({
        cliente_id: i + 1,
        client_name: `Cliente ${i + 1}`,
        workspace_name: i === 8 ? 'Agência Zeta' : 'Studio Aurora',
        workspace_slug: i === 8 ? 'zeta' : 'aurora',
      }),
    );
    mockedHubs.mockResolvedValue(answer(many));
    renderPage({ fromHub: true });
    const search = await screen.findByLabelText('Buscar');
    fireEvent.change(search, { target: { value: 'cliente 3' } });
    expect(screen.getByText('Cliente 3')).toBeInTheDocument();
    expect(screen.queryByText('Cliente 4')).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'zeta' } });
    expect(screen.getByText('Cliente 9')).toBeInTheDocument();
    expect(screen.queryByText('Cliente 3')).not.toBeInTheDocument();
  });

  it('eight entries or fewer show no search', async () => {
    setAppSession('sess');
    mockedHubs.mockResolvedValue(answer([hub(), hub({ cliente_id: 2, client_name: 'B' })]));
    renderPage({ fromHub: true });
    await screen.findByRole('heading', { name: 'Seus Hubs' });
    expect(screen.queryByLabelText('Buscar')).not.toBeInTheDocument();
  });

  it('an empty list shows the removed screen and Sair logs out then clears', async () => {
    setAppSession('sess');
    mockedHubs.mockResolvedValue(answer([]));
    renderPage();
    expect(
      await screen.findByRole('heading', { name: 'Seu acesso foi removido' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(mockedLogout).toHaveBeenCalledWith('sess');
    expect(getAppSession()).toBeNull();
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
  });

  it('a 401 from app_hubs clears the session and shows Entrar', async () => {
    setAppSession('stale');
    mockedHubs.mockRejectedValue(new HubApiError('Login necessário.', 401, 'login_required'));
    renderPage();
    expect(await screen.findByLabelText('E-mail')).toBeInTheDocument();
    expect(getAppSession()).toBeNull();
    clearAppSession();
  });

  it('the gear opens /hub/app/ajustes with back state', async () => {
    setAppSession('sess');
    mockedHubs.mockResolvedValue(answer([hub(), hub({ cliente_id: 2, client_name: 'B' })]));
    renderPage({ fromHub: true });
    fireEvent.click(await screen.findByRole('button', { name: 'Ajustes' }));
    expect(screen.getByTestId('probe')).toHaveTextContent('/hub/app/ajustes|{"back":"/hub/app"}');
  });
});
