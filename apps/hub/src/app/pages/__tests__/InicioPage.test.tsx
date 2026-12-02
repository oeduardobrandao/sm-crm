import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return { ...actual, fetchPosts: vi.fn(), fetchLinhas: vi.fn(), fetchAgenda: vi.fn() };
});
vi.mock('../../../services/materialRequests', () => ({ fetchMaterialRequests: vi.fn() }));
vi.mock('../inicio/AccountsGroup', () => ({
  AccountsGroup: ({ base }: { base: string }) => <div data-testid="accounts">{base}</div>,
}));

import { fetchAgenda, fetchLinhas, fetchPosts } from '../../../api';
import { fetchMaterialRequests } from '../../../services/materialRequests';
import { HubContext } from '../../../HubContext';
import { resetAppSessionForTests, setAppSession } from '../../appSession';
import type { HubBootstrap, HubPost } from '../../../types';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import { InicioPage } from '../InicioPage';

const mPosts = vi.mocked(fetchPosts);
const mLinhas = vi.mocked(fetchLinhas);
const mAgenda = vi.mocked(fetchAgenda);
const mMaterial = vi.mocked(fetchMaterialRequests);
const BASE = '/aurora/hub/11111111222243338444555555555555';
const NOW = new Date('2026-11-15T12:00:00Z');

function post(id: number, status: HubPost['status'], scheduled: string | null): HubPost {
  return {
    id,
    titulo: `Post ${id}`,
    tipo: 'feed',
    status,
    scheduled_at: scheduled,
    media: [],
    cover_media: null,
  } as unknown as HubPost;
}
const postsRes = (posts: HubPost[]) =>
  ({ posts, postApprovals: [], propertyValues: [], workflowSelectOptions: [] }) as never;

function event(id: number, hoursAhead: number) {
  const inicio = new Date(NOW.getTime() + hoursAhead * 3600_000).toISOString();
  return {
    ocorrencia_id: id,
    sequencia: 1,
    inicio,
    fim: new Date(NOW.getTime() + (hoursAhead + 1) * 3600_000).toISOString(),
    dia_inteiro: false,
    data_inicio_local: inicio.slice(0, 10),
    data_fim_local: inicio.slice(0, 10),
    tz: 'America/Sao_Paulo',
    titulo: `Reunião ${id}`,
    descricao: null,
    local: null,
    link_reuniao: null,
    resposta: null,
    remarcacao: null,
  };
}

function renderInicio(opts: {
  person?: { nome: string } | null;
  bootstrap?: Partial<HubBootstrap>;
  readOnly?: boolean;
}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: { cliente_nome: 'Clínica Vida', ...opts.bootstrap } as unknown as HubBootstrap,
    token: '11111111-2222-4333-8444-555555555555',
    workspace: 'aurora',
    theme: 'light' as const,
    toggleTheme: () => undefined,
    person: (opts.person ?? null) as never,
    signOut: () => undefined,
    viewer: opts.readOnly ? { kind: 'staff' as const, nome: 'Eq' } : { kind: 'client' as const },
    readOnly: opts.readOnly ?? false,
  };
  const view = render(
    <QueryClientProvider client={client}>
      <HubContext.Provider value={value as never}>
        <MemoryRouter initialEntries={[BASE]}>
          <Routes>
            <Route path="/:workspace/hub/:token" element={<InicioPage />} />
          </Routes>
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
  return { ...view, client };
}

describe('InicioPage', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    resetAppSessionForTests();
    setAppSession('tok');
    mPosts.mockReset().mockResolvedValue(postsRes([]));
    mLinhas.mockReset().mockResolvedValue({ linhas: [] } as never);
    mAgenda.mockReset().mockResolvedValue({ itens: [], proximo: null });
    mMaterial.mockReset().mockResolvedValue([]);
  });
  afterEach(() => {
    vi.useRealTimers();
    window.sessionStorage.clear();
    resetAppSessionForTests();
  });

  it('greets by the person first name with the client name under it', async () => {
    renderInicio({ person: { nome: 'Ana Souza' } });
    expect(await screen.findByRole('heading', { name: 'Olá, Ana' })).toBeInTheDocument();
    expect(screen.getByText('Clínica Vida')).toBeInTheDocument();
  });

  it('falls back to the client first name for staff', async () => {
    renderInicio({ person: null, readOnly: true });
    expect(await screen.findByRole('heading', { name: 'Olá, Clínica' })).toBeInTheDocument();
  });

  it('shows only rows with something and links each to its tab', async () => {
    mPosts.mockResolvedValue(postsRes([post(1, 'enviado_cliente', null)]));
    mMaterial.mockResolvedValue([{ request: { items: [{ done: false }] } }] as never);
    mLinhas.mockResolvedValue({ linhas: [{ id: 'l1', status: 'enviada' }] } as never);
    mAgenda.mockResolvedValue({ itens: [event(9, 5)], proximo: null });
    renderInicio({
      person: { nome: 'Ana' },
      bootstrap: { feature_agenda: true, feature_linha_editorial: true },
    });
    const group = await screen.findByRole('list', { name: 'Precisa de você' });
    const hrefs = within(group)
      .getAllByRole('link')
      .map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual([
      `${BASE}/aprovacoes`,
      `${BASE}/aprovacoes?aba=material`,
      `${BASE}/aprovacoes?aba=linha`,
      `${BASE}/agenda?ocorrencia=9`,
    ]);
    expect(screen.queryByText('Tudo em dia')).not.toBeInTheDocument();
  });

  it('shows Tudo em dia when nothing needs the client', async () => {
    renderInicio({ person: { nome: 'Ana' } });
    expect(await screen.findByText('Tudo em dia')).toBeInTheDocument();
  });

  it('does not show Tudo em dia while loading', () => {
    mPosts.mockReturnValue(new Promise(() => undefined));
    renderInicio({ person: { nome: 'Ana' } });
    expect(screen.queryByText('Tudo em dia')).not.toBeInTheDocument();
  });

  it('shows the two stat tiles, with a dash when nobody decided yet', async () => {
    mPosts.mockResolvedValue(
      postsRes([
        post(1, 'aprovado_cliente', '2026-11-20T12:00:00Z'),
        post(2, 'correcao_cliente', '2026-11-21T12:00:00Z'),
        post(3, 'aprovado_cliente', '2026-11-22T12:00:00Z'),
      ]),
    );
    const view = renderInicio({ person: { nome: 'Ana' } });
    expect(await screen.findByText('67%')).toBeInTheDocument();
    expect(screen.getByText('Posts este mês')).toBeInTheDocument();
    expect(screen.getByText('Taxa de aprovação')).toBeInTheDocument();
    view.unmount();
    mPosts.mockResolvedValue(postsRes([post(1, 'agendado', '2026-11-20T12:00:00Z')]));
    renderInicio({ person: { nome: 'Ana' } });
    expect(await screen.findByText('—')).toBeInTheDocument();
  });

  it('lists at most five upcoming posts linking to postagens/<id>', async () => {
    mPosts.mockResolvedValue(
      postsRes(
        [1, 2, 3, 4, 5, 6, 7].map((i) => post(i, 'agendado', `2026-11-${16 + i}T12:00:00Z`)),
      ),
    );
    renderInicio({ person: { nome: 'Ana' } });
    const group = await screen.findByRole('list', { name: 'Próximas publicações' });
    const links = within(group).getAllByRole('link');
    expect(links).toHaveLength(5);
    expect(links[0]).toHaveAttribute('href', `${BASE}/postagens/1`);
  });

  it('counts an event at 47 h but not at 49 h', async () => {
    mAgenda.mockResolvedValue({ itens: [event(1, 47), event(2, 49)], proximo: null });
    renderInicio({ person: { nome: 'Ana' }, bootstrap: { feature_agenda: true } });
    await waitFor(() =>
      expect(screen.getByRole('link', { name: /Reunião 1/ })).toHaveAttribute(
        'href',
        `${BASE}/agenda?ocorrencia=1`,
      ),
    );
    expect(screen.queryByRole('link', { name: /Reunião 2/ })).not.toBeInTheDocument();
  });

  it('never queries the agenda without the feature', async () => {
    renderInicio({ person: { nome: 'Ana' } });
    await screen.findByText('Tudo em dia');
    expect(mAgenda).not.toHaveBeenCalled();
    expect(mLinhas).not.toHaveBeenCalled();
  });

  it('counts open requests even when every item is done', async () => {
    mMaterial.mockResolvedValue([{ request: { items: [{ done: true }] } }] as never);
    renderInicio({ person: { nome: 'Ana' } });
    expect(await screen.findByText('1 pedido de material aberto')).toBeInTheDocument();
    expect(screen.queryByText('Tudo em dia')).not.toBeInTheDocument();
  });

  it('counts two requests as two', async () => {
    mMaterial.mockResolvedValue([
      { request: { items: [{ done: true }] } },
      { request: { items: [{ done: false }, { done: false }] } },
    ] as never);
    renderInicio({ person: { nome: 'Ana' } });
    expect(await screen.findByText('2 pedidos de material abertos')).toBeInTheDocument();
  });

  it('offers a retry when posts fail, never Tudo em dia', async () => {
    mPosts.mockRejectedValueOnce(new Error('x'));
    renderInicio({ person: { nome: 'Ana' } });
    const retry = await screen.findByText('Não foi possível carregar. Tentar novamente');
    expect(screen.queryByText('Tudo em dia')).not.toBeInTheDocument();
    fireEvent.click(retry);
    expect(await screen.findByText('Tudo em dia')).toBeInTheDocument();
    expect(mPosts).toHaveBeenCalledTimes(2);
  });

  it('does not show Tudo em dia while the agenda is pending', async () => {
    mAgenda.mockReturnValue(new Promise(() => undefined));
    renderInicio({ person: { nome: 'Ana' }, bootstrap: { feature_agenda: true } });
    await waitFor(() => expect(mAgenda).toHaveBeenCalled());
    await screen.findByText('Posts este mês');
    expect(screen.queryByText('Tudo em dia')).not.toBeInTheDocument();
  });

  it('renders a clean title with no name at all', async () => {
    renderInicio({ person: null, bootstrap: { cliente_nome: '' } });
    const h = await screen.findByRole('heading', { level: 1 });
    expect(h.textContent).toBe('Olá');
  });

  it('keeps the content when a background refetch fails', async () => {
    mPosts.mockResolvedValue(postsRes([post(1, 'enviado_cliente', null)]));
    const { client } = renderInicio({ person: { nome: 'Ana' } });
    await screen.findByText('1 post aguardando aprovação');
    mPosts.mockRejectedValue(new Error('x'));
    await act(async () => {
      await client.refetchQueries({ queryKey: ['hub-posts'] });
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(mPosts).toHaveBeenCalledTimes(2);
    expect(
      client.getQueryState(['hub-posts', '11111111-2222-4333-8444-555555555555'])?.status,
    ).toBe('error');
    expect(screen.getByText('1 post aguardando aprovação')).toBeInTheDocument();
    expect(screen.queryByText('Não foi possível carregar. Tentar novamente')).toBeNull();
  });

  it('shows type and status on each upcoming row', async () => {
    mPosts.mockResolvedValue(
      postsRes([{ ...post(1, 'agendado', '2026-11-20T12:00:00Z'), tipo: 'reels' } as HubPost]),
    );
    renderInicio({ person: { nome: 'Ana' } });
    const group = await screen.findByRole('list', { name: 'Próximas publicações' });
    expect(within(group).getByText(/Vídeo vertical/)).toBeInTheDocument();
    expect(within(group).getByText('Agendado')).toBeInTheDocument();
  });

  it('places the native connected accounts after the upcoming posts, under the Hub base', async () => {
    mPosts.mockResolvedValue(postsRes([post(1, 'agendado', '2026-11-20T12:00:00Z')]));
    renderInicio({ person: { nome: 'Ana' } });
    const group = await screen.findByRole('list', { name: 'Próximas publicações' });
    const accounts = screen.getByTestId('accounts');
    expect(accounts).toHaveTextContent(BASE);
    expect(group.compareDocumentPosition(accounts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
