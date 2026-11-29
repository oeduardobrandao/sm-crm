import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, RouterProvider, createMemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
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
} from '../../../api';
import { getHubAccountSession, setHubAccountSession } from '../../../lib/hubSession';
import { createHubQueryClient } from '../../../queries';
import { router } from '../../../router';
import type { HubAccountHub, HubAccountHubs } from '../../../types';
import { EntrarPage } from '../EntrarPage';

const mockedRequest = vi.mocked(requestAccountCode);
const mockedVerify = vi.mocked(verifyAccountCode);
const mockedHubs = vi.mocked(fetchAccountHubs);
const mockedLogout = vi.mocked(logoutHub);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const COMPACT = '11111111222243338444555555555555';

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
  return { person_email: 'marina@clinicavida.com.br', staff, hubs };
}

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <EntrarPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function logIn(email = 'marina@clinicavida.com.br') {
  fireEvent.change(await screen.findByLabelText('E-mail'), { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar código' }));
  const codeInput = await screen.findByLabelText('Código de 6 dígitos');
  fireEvent.change(codeInput, { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
}

describe('EntrarPage', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockedRequest.mockReset().mockResolvedValue(undefined);
    mockedVerify.mockReset();
    mockedHubs.mockReset();
    mockedLogout.mockReset().mockResolvedValue({ ok: true });
  });
  afterEach(() => {
    window.localStorage.clear();
  });

  it('email then code: verify ok stores a login account session and shows the list', async () => {
    mockedVerify.mockResolvedValue('sess-abc');
    mockedHubs.mockResolvedValue(answer([hub()]));
    renderPage();
    await logIn();
    expect(mockedRequest).toHaveBeenCalledWith('marina@clinicavida.com.br');
    expect(mockedVerify).toHaveBeenCalledWith('marina@clinicavida.com.br', '123456');
    expect(await screen.findByText('Clínica Vida')).toBeInTheDocument();
    expect(getHubAccountSession()).toEqual({ token: 'sess-abc', source: 'login' });
  });

  it('verify { ok: false }: shows the invalid code message and stores nothing', async () => {
    mockedVerify.mockResolvedValue(null);
    renderPage();
    await logIn();
    expect(await screen.findByRole('alert')).toHaveTextContent('Código inválido ou expirado.');
    expect(getHubAccountSession()).toBeNull();
    expect(mockedHubs).not.toHaveBeenCalled();
  });

  it('429 on request: shows the too many attempts message', async () => {
    mockedRequest.mockRejectedValue(new HubApiError('Muitas tentativas.', 429));
    renderPage();
    fireEvent.change(await screen.findByLabelText('E-mail'), {
      target: { value: 'marina@clinicavida.com.br' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar código' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Muitas tentativas. Aguarde alguns minutos.',
    );
    expect(screen.queryByLabelText('Código de 6 dígitos')).not.toBeInTheDocument();
  });

  it('with an account session: list rendered without asking for the email', async () => {
    setHubAccountSession({ token: 'sess-abc', source: 'login' });
    mockedHubs.mockResolvedValue(answer([hub()]));
    renderPage();
    expect(await screen.findByText('Clínica Vida')).toBeInTheDocument();
    expect(screen.queryByLabelText('E-mail')).not.toBeInTheDocument();
    expect(mockedRequest).not.toHaveBeenCalled();
  });

  it('app_hubs 401: account session cleared, email step shown', async () => {
    setHubAccountSession({ token: 'sess-old', source: 'login' });
    mockedHubs.mockRejectedValue(new HubApiError('Login necessário.', 401, 'login_required'));
    renderPage();
    expect(await screen.findByLabelText('E-mail')).toBeInTheDocument();
    expect(getHubAccountSession()).toBeNull();
  });

  it('a crm account session is not reused as a login: email step, replaced by the login', async () => {
    setHubAccountSession({ token: 'crm-sess', source: 'crm', crmUserId: 'u1' });
    mockedVerify.mockResolvedValue('sess-new');
    mockedHubs.mockResolvedValue(answer([hub()]));
    renderPage();
    expect(await screen.findByLabelText('E-mail')).toBeInTheDocument();
    expect(mockedHubs).not.toHaveBeenCalled();
    await logIn();
    await screen.findByText('Clínica Vida');
    expect(getHubAccountSession()).toEqual({ token: 'sess-new', source: 'login' });
  });

  it('list: two agencies render two groups; staff entries show the Equipe tag; open entries link to /slug/hub/token', async () => {
    setHubAccountSession({ token: 'sess-abc', source: 'login' });
    mockedHubs.mockResolvedValue(
      answer(
        [
          hub(),
          hub({
            cliente_id: 2,
            client_name: 'Padaria Sol',
            workspace_name: 'Outra Agência',
            workspace_slug: 'outra',
            role: 'staff',
          }),
        ],
        true,
      ),
    );
    renderPage();
    await screen.findByText('Clínica Vida');
    expect(screen.getByRole('heading', { name: 'Studio Aurora' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Outra Agência' })).toBeInTheDocument();
    const staffRow = screen.getByText('Padaria Sol').closest('li') as HTMLElement;
    expect(within(staffRow).getByText('Equipe')).toBeInTheDocument();
    const clientRow = screen.getByText('Clínica Vida').closest('li') as HTMLElement;
    expect(within(clientRow).queryByText('Equipe')).not.toBeInTheDocument();
    expect(within(clientRow).getByRole('link')).toHaveAttribute('href', `/aurora/hub/${COMPACT}`);
  });

  it('list: paused and unavailable entries are not links', async () => {
    setHubAccountSession({ token: 'sess-abc', source: 'login' });
    mockedHubs.mockResolvedValue(
      answer([
        hub({ client_name: 'Pausado', state: 'paused', token: undefined }),
        hub({ cliente_id: 3, client_name: 'Indisponivel', state: 'unavailable', token: undefined }),
      ]),
    );
    renderPage();
    await screen.findByText('Pausado');
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    const row = screen.getByText('Pausado').closest('li') as HTMLElement;
    expect(row.textContent).toMatch(/pausad/i);
  });

  it('empty list and sign out: logs out with the account session, clears it, shows the email step', async () => {
    setHubAccountSession({ token: 'sess-abc', source: 'login' });
    mockedHubs.mockResolvedValue(answer([]));
    renderPage();
    expect(
      await screen.findByText('Nenhum portal disponível para este e-mail.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(await screen.findByLabelText('E-mail')).toBeInTheDocument();
    expect(mockedLogout).toHaveBeenCalledWith('sess-abc');
    expect(getHubAccountSession()).toBeNull();
  });

  it('sign out drops every cached bootstrap and per-link query (a staff view must not be reused under another session)', async () => {
    setHubAccountSession({ token: 'sess-abc', source: 'login' });
    mockedHubs.mockResolvedValue(answer([]));
    const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } });
    client.setQueryData(['hub-bootstrap', 'aurora', TOKEN], {
      viewer: { kind: 'staff', nome: 'Marina' },
    });
    client.setQueryData(['hub-posts', TOKEN], { posts: [] });
    renderPage(client);
    await screen.findByText('Nenhum portal disponível para este e-mail.');
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
    await screen.findByLabelText('E-mail');
    expect(client.getQueryData(['hub-bootstrap', 'aurora', TOKEN])).toBeUndefined();
    expect(client.getQueryData(['hub-posts', TOKEN])).toBeUndefined();
  });

  it('signing in drops a bootstrap cached under the previous session', async () => {
    mockedVerify.mockResolvedValue('sess-new');
    mockedHubs.mockResolvedValue(answer([hub()]));
    const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } });
    client.setQueryData(['hub-bootstrap', 'aurora', TOKEN], {
      viewer: { kind: 'staff', nome: 'Marina' },
    });
    renderPage(client);
    await logIn();
    expect(await screen.findByText('Clínica Vida')).toBeInTheDocument();
    expect(client.getQueryData(['hub-bootstrap', 'aurora', TOKEN])).toBeUndefined();
  });

  it('an app_hubs 401 that clears the session drops the cached bootstraps too', async () => {
    setHubAccountSession({ token: 'sess-abc', source: 'login' });
    mockedHubs.mockRejectedValue(new HubApiError('Login necessário.', 401, 'login_required'));
    const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } });
    client.setQueryData(['hub-bootstrap', 'aurora', TOKEN], {
      viewer: { kind: 'staff', nome: 'Marina' },
    });
    renderPage(client);
    await screen.findByLabelText('E-mail');
    await waitFor(() => expect(getHubAccountSession()).toBeNull());
    expect(client.getQueryData(['hub-bootstrap', 'aurora', TOKEN])).toBeUndefined();
  });

  it('sign out with a hung logout: the session is cleared at once and the email step shown', async () => {
    setHubAccountSession({ token: 'sess-abc', source: 'login' });
    mockedHubs.mockResolvedValue(answer([]));
    mockedLogout.mockImplementation(() => new Promise<never>(() => undefined));
    renderPage();
    await screen.findByText('Nenhum portal disponível para este e-mail.');
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(getHubAccountSession()).toBeNull();
    expect(mockedLogout).toHaveBeenCalledWith('sess-abc');
    expect(await screen.findByLabelText('E-mail')).toBeInTheDocument();
  });

  it('sign out with a failing logout: the same', async () => {
    setHubAccountSession({ token: 'sess-abc', source: 'login' });
    mockedHubs.mockResolvedValue(answer([]));
    mockedLogout.mockRejectedValue(new Error('offline'));
    renderPage();
    await screen.findByText('Nenhum portal disponível para este e-mail.');
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(getHubAccountSession()).toBeNull();
    expect(await screen.findByLabelText('E-mail')).toBeInTheDocument();
  });

  it('a 401 from app_hubs never reaches the per-link handler: a stored link session survives', async () => {
    window.localStorage.setItem('mesaas:hub-session', 'legacy-link-session');
    setHubAccountSession({ token: 'sess-old', source: 'login' });
    mockedHubs.mockRejectedValue(new HubApiError('Login necessário.', 401, 'login_required'));
    render(
      <QueryClientProvider client={createHubQueryClient()}>
        <MemoryRouter>
          <EntrarPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByLabelText('E-mail')).toBeInTheDocument();
    expect(window.localStorage.getItem('mesaas:hub-session')).toBe('legacy-link-session');
  });

  it('router: /hub/entrar renders the page, not the invalid link screen', async () => {
    mockedHubs.mockResolvedValue(answer([]));
    const memory = createMemoryRouter(router.routes, { initialEntries: ['/hub/entrar'] });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={memory} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByLabelText('E-mail')).toBeInTheDocument());
    expect(screen.queryByText('Link inválido.')).not.toBeInTheDocument();
  });
});

describe('EntrarPage review fixes', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockedRequest.mockReset().mockResolvedValue(undefined);
    mockedVerify.mockReset();
    mockedHubs.mockReset();
    mockedLogout.mockReset().mockResolvedValue({ ok: true });
  });
  afterEach(() => window.localStorage.clear());

  it('app_hubs 401 with a newer session stored by another tab: that session is kept', async () => {
    setHubAccountSession({ token: 'sess-old', source: 'login' });
    mockedHubs.mockImplementationOnce(async () => {
      window.localStorage.setItem(
        'mesaas:hub-account-session',
        JSON.stringify({ token: 'sess-newer', source: 'login' }),
      );
      throw new HubApiError('Login necessário.', 401, 'login_required');
    });
    mockedHubs.mockResolvedValue(answer([hub()]));
    renderPage();
    await waitFor(() => expect(mockedHubs).toHaveBeenCalled());
    expect(await screen.findByText('Clínica Vida')).toBeInTheDocument();
    expect(getHubAccountSession()?.token).toBe('sess-newer');
  });

  it('after a successful login the list heading takes focus', async () => {
    mockedVerify.mockResolvedValue('sess-abc');
    mockedHubs.mockResolvedValue(answer([hub()]));
    renderPage();
    await logIn();
    const heading = await screen.findByRole('heading', { level: 1, name: 'Seus portais' });
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it('two agencies with the same name stay separate (grouped by slug)', async () => {
    setHubAccountSession({ token: 'sess-abc', source: 'login' });
    mockedHubs.mockResolvedValue(
      answer([
        hub({ cliente_id: 1, workspace_name: 'Studio', workspace_slug: 'a' }),
        hub({ cliente_id: 2, client_name: 'Outra', workspace_name: 'Studio', workspace_slug: 'b' }),
      ]),
    );
    renderPage();
    await screen.findByText('Outra');
    expect(screen.getAllByRole('heading', { level: 2, name: 'Studio' })).toHaveLength(2);
  });
});
