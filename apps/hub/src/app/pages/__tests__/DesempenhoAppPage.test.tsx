import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '@mesaas/i18n';

vi.mock('../../../api', () => ({ fetchDashboard: vi.fn() }));
vi.mock('../../../components/dashboard/DashboardCharts', () => ({
  default: (props: { platform: string; followerCaption?: string }) => (
    <div data-testid="charts" data-platform={props.platform}>
      {props.followerCaption}
    </div>
  ),
}));
vi.mock('../../ui/openExternal', () => ({ openInNewTab: vi.fn(), downloadFile: vi.fn() }));

import { fetchDashboard } from '../../../api';
import { openInNewTab } from '../../ui/openExternal';
import { HubContext } from '../../../HubContext';
import type { DashboardTopVideo, HubAccountSummary, HubDashboardResponse } from '../../../types';
import { DesempenhoAppPage } from '../DesempenhoAppPage';
import { AccountsGroup } from '../inicio/AccountsGroup';

const dashboard = vi.mocked(fetchDashboard);
const TOKEN = '11111111-2222-4333-8444-555555555555';
const HUB = '/aurora/hub/11111111222243338444555555555555';

const igAccount: HubAccountSummary = {
  platform: 'instagram',
  state: 'connected',
  username: 'clinica',
  followerCount: 1000,
  followersDelta: { value: 12, since: '2026-10-11', fullWindow: true },
  lastSyncedAt: '2026-11-10T10:00:00Z',
  instagram: { reach28d: 4100, impressions28d: 9200, mediaCount: 37 },
};
const ttAccount: HubAccountSummary = {
  platform: 'tiktok',
  state: 'connected',
  username: 'clinica_tt',
  followerCount: 500,
  followersDelta: { value: 5, since: '2026-10-11', fullWindow: true },
  lastSyncedAt: '2026-11-10T10:00:00Z',
  tiktok: { views30d: 7700, likesTotal: 880, videoCount: 14 },
};
const topVideo: DashboardTopVideo = {
  id: 'v1',
  coverUrl: null,
  shareUrl: 'https://www.tiktok.com/@c/video/1',
  postedAt: null,
  durationSeconds: 31,
  views: 100,
  likes: 1,
  comments: 1,
  shares: 3,
  engagementRate: 2,
};

const igBody = (extra: Partial<HubDashboardResponse> = {}): HubDashboardResponse => ({
  topPosts: [
    {
      id: 'p1',
      thumbnailUrl: null,
      mediaType: 'IMAGE',
      permalink: 'https://instagram.com/p/1',
      postedAt: '2026-11-01T00:00:00Z',
      likes: 1,
      comments: 1,
      reach: 1,
      impressions: 1500,
      saved: 4,
      shares: 1,
      engagementRate: 3.5,
    },
  ],
  followerHistory: [{ date: '2026-10-12', followerCount: 900 }],
  reachHistory: [],
  account: {
    followerCount: 1000,
    followingCount: 1,
    mediaCount: 37,
    reach28d: 4100,
    impressions28d: 9200,
    lastSyncedAt: '2026-11-10T10:00:00Z',
  },
  period: 30,
  platform: 'instagram',
  accounts: [igAccount, ttAccount],
  ...extra,
});

const ttBody = (
  history = [{ date: '2026-10-12', followerCount: 400 }],
  extra: Partial<HubDashboardResponse> = {},
): HubDashboardResponse => ({
  topPosts: [],
  followerHistory: [],
  reachHistory: [],
  account: null,
  period: 30,
  platform: 'tiktok',
  accounts: [igAccount, ttAccount],
  tiktok: { topVideos: [topVideo], followerHistory: history, viewsHistory: [] },
  ...extra,
});

function mockApi(opts: { ig?: HubDashboardResponse; tt?: HubDashboardResponse } = {}) {
  dashboard.mockImplementation(async (_t, _p, platform) => {
    if (platform === 'tiktok') return opts.tt ?? ttBody();
    return opts.ig ?? igBody();
  });
}

function Probe() {
  const loc = useLocation();
  return <output data-testid="loc">{loc.pathname + loc.search}</output>;
}

function renderPage(entry = `${HUB}/desempenho`, opts: { withAccounts?: boolean } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <HubContext.Provider value={{ token: TOKEN, bootstrap: {}, workspace: 'aurora' } as never}>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/:workspace/hub/:token">
              <Route index element={<div data-testid="home" />} />
              <Route
                path="desempenho"
                element={
                  <>
                    {opts.withAccounts && <AccountsGroup base={HUB} />}
                    <DesempenhoAppPage />
                  </>
                }
              />
            </Route>
          </Routes>
          <Probe />
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
  return qc;
}

const loc = () => screen.getByTestId('loc').textContent;

describe('DesempenhoAppPage', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 10, 12));
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    dashboard.mockReset();
    vi.mocked(openInNewTab).mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
    window.sessionStorage.clear();
    cleanup();
  });

  it('redirects to the Hub home outside app mode', async () => {
    window.sessionStorage.clear();
    mockApi();
    renderPage();
    expect(await screen.findByTestId('home')).toBeInTheDocument();
    expect(dashboard).not.toHaveBeenCalled();
  });

  it('Instagram: tiles with the accounts.stats labels, the top posts row and the charts', async () => {
    mockApi({ ig: igBody({ accounts: [igAccount] }) });
    renderPage();
    expect((await screen.findByTestId('charts')).dataset.platform).toBe('instagram');
    expect(screen.queryByRole('radiogroup', { name: 'Plataforma' })).toBeNull();
    for (const label of [
      'Seguidores',
      'Alcance, 28 dias',
      'Visualizações, 28 dias',
      'Publicações',
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText('+12 em 30 dias')).toHaveAttribute('data-tone', 'positive');
    expect(screen.getByText('@clinica')).toBeInTheDocument();
    expect(screen.getByText('Conectada')).toBeInTheDocument();
    const top = screen.getByRole('region', { name: 'Melhores Posts' });
    fireEvent.click(within(top).getByRole('button'));
    expect(openInNewTab).toHaveBeenCalledWith('https://instagram.com/p/1');
    expect(dashboard).toHaveBeenCalledTimes(1);
  });

  it('two accounts: the segmented control; picking TikTok requests it and writes the param', async () => {
    mockApi();
    renderPage();
    const group = await screen.findByRole('radiogroup', { name: 'Plataforma' });
    expect(within(group).getByRole('radio', { name: 'Instagram' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    fireEvent.click(within(group).getByRole('radio', { name: 'TikTok' }));
    await waitFor(() => expect(loc()).toBe(`${HUB}/desempenho?plataforma=tiktok`));
    expect(dashboard).toHaveBeenCalledWith(TOKEN, 30, 'tiktok');
    expect(await screen.findByRole('region', { name: 'Melhores vídeos' })).toBeInTheDocument();
    expect((await screen.findByTestId('charts')).dataset.platform).toBe('tiktok');
    expect(screen.getByText('Visualizações, 30 dias')).toBeInTheDocument();
  });

  it('reads ?plataforma=tiktok on entry; an invalid value means the default', async () => {
    mockApi();
    renderPage(`${HUB}/desempenho?plataforma=tiktok`);
    expect((await screen.findByTestId('charts')).dataset.platform).toBe('tiktok');
    cleanup();
    dashboard.mockClear();
    renderPage(`${HUB}/desempenho?plataforma=youtube`);
    expect((await screen.findByTestId('charts')).dataset.platform).toBe('instagram');
    expect(dashboard).toHaveBeenCalledTimes(1);
    expect(dashboard).toHaveBeenCalledWith(TOKEN, 30, undefined);
  });

  it('the period picker refetches with the same platform', async () => {
    mockApi();
    renderPage(`${HUB}/desempenho?plataforma=tiktok`);
    await screen.findByRole('region', { name: 'Melhores vídeos' });
    fireEvent.click(screen.getByRole('button', { name: /Período/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Período' });
    expect(within(sheet).getByRole('button', { name: '30 dias' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(within(sheet).getByRole('button', { name: '60 dias' }));
    await waitFor(() => expect(dashboard).toHaveBeenCalledWith(TOKEN, 60, 'tiktok'));
    expect(await screen.findByRole('button', { name: /Período/ })).toHaveTextContent('60 dias');
    expect(loc()).toBe(`${HUB}/desempenho?plataforma=tiktok`);
  });

  it('a period change keeps the account group and the tiles while the new period loads', async () => {
    mockApi({ ig: igBody({ accounts: [igAccount] }) });
    renderPage();
    await screen.findByTestId('charts');
    expect(screen.getByText('@clinica')).toBeInTheDocument();
    const followers = screen.getByText('Seguidores');
    dashboard.mockImplementation(() => new Promise(() => undefined));
    fireEvent.click(screen.getByRole('button', { name: /Período/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Período' });
    fireEvent.click(within(sheet).getByRole('button', { name: '60 dias' }));
    await waitFor(() => expect(dashboard).toHaveBeenCalledWith(TOKEN, 60, undefined));
    await waitFor(() => expect(screen.queryByTestId('charts')).toBeNull());
    expect(screen.getByText('@clinica')).toBeInTheDocument();
    expect(screen.getByText('Seguidores')).toBe(followers);
  });

  it('a platform switch hides the previous account while the other platform loads', async () => {
    mockApi();
    renderPage();
    await screen.findByTestId('charts');
    expect(screen.getByText('@clinica')).toBeInTheDocument();
    dashboard.mockImplementation(() => new Promise(() => undefined));
    const group = screen.getByRole('radiogroup', { name: 'Plataforma' });
    fireEvent.click(within(group).getByRole('radio', { name: 'TikTok' }));
    await waitFor(() => expect(dashboard).toHaveBeenCalledWith(TOKEN, 30, 'tiktok'));
    await waitFor(() => expect(screen.queryByText('@clinica')).toBeNull());
  });

  it('a TikTok-only client: one plain request, no switch, TikTok tiles, videos, charts and caption', async () => {
    mockApi({
      ig: ttBody([{ date: '2026-11-01', followerCount: 400 }], { accounts: [ttAccount] }),
    });
    renderPage();
    const charts = await screen.findByTestId('charts');
    expect(charts.dataset.platform).toBe('tiktok');
    expect(charts).toHaveTextContent('Histórico disponível desde');
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.getByRole('region', { name: 'Melhores vídeos' })).toBeInTheDocument();
    for (const label of ['Visualizações, 30 dias', 'Curtidas no total', 'Vídeos']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(dashboard).toHaveBeenCalledTimes(1);
    expect(dashboard).toHaveBeenCalledWith(TOKEN, 30, undefined);
  });

  it('an account that needs reconnection: footer, last update, last numbers, no delta', async () => {
    const stale: HubAccountSummary = {
      ...igAccount,
      state: 'needs_reconnect',
      lastSyncedAt: '2026-10-20T10:00:00Z',
    };
    mockApi({ ig: igBody({ accounts: [stale] }) });
    renderPage();
    await screen.findByTestId('charts');
    expect(screen.getByText('Reconexão necessária')).toBeInTheDocument();
    expect(screen.getByText(/Última atualização em/)).toBeInTheDocument();
    expect(screen.getByText(/Os números pararam de atualizar em/)).toBeInTheDocument();
    expect(screen.getByText('4,1 mil')).toBeInTheDocument();
    expect(screen.queryByText(/em 30 dias/)).toBeNull();
  });

  it('a reconnection with no sync uses the never footer', async () => {
    const stale: HubAccountSummary = { ...igAccount, state: 'needs_reconnect', lastSyncedAt: null };
    mockApi({ ig: igBody({ accounts: [stale] }) });
    renderPage();
    await screen.findByTestId('charts');
    expect(screen.getByText(/Os números não estão sendo atualizados/)).toBeInTheDocument();
    expect(screen.queryByText(/Última atualização em/)).toBeNull();
  });

  it('with no Instagram account shows the connect note', async () => {
    mockApi({ ig: igBody({ account: null, accounts: [] }) });
    renderPage();
    expect(
      await screen.findByText('Conecte o Instagram para ver métricas de desempenho.'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('charts')).toBeNull();
  });

  it('a failed explicit request falls back to the default and drops the param', async () => {
    dashboard.mockImplementation(async (_t, _p, platform) => {
      if (platform === 'tiktok') throw new Error('boom');
      return igBody();
    });
    renderPage(`${HUB}/desempenho?plataforma=tiktok`);
    await waitFor(() => expect(loc()).toBe(`${HUB}/desempenho`));
    expect((await screen.findByTestId('charts')).dataset.platform).toBe('instagram');
    expect(screen.getByRole('radio', { name: 'Instagram' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });
});

describe('AccountsGroup', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 10, 12));
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    dashboard.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
    window.sessionStorage.clear();
    cleanup();
  });

  function renderGroup() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <HubContext.Provider value={{ token: TOKEN, bootstrap: {}, workspace: 'aurora' } as never}>
          <MemoryRouter initialEntries={[HUB]}>
            <div data-testid="wrap">
              <AccountsGroup base={HUB} />
            </div>
          </MemoryRouter>
        </HubContext.Provider>
      </QueryClientProvider>,
    );
    return qc;
  }

  const settled = (qc: QueryClient) =>
    waitFor(() => {
      const state = qc.getQueryState(['hub-dashboard', TOKEN, 30, 'default']);
      expect(state?.status === 'success' || state?.status === 'error').toBe(true);
    });

  it('renders nothing with no accounts', async () => {
    mockApi({ ig: igBody({ account: null, accounts: [] }) });
    await settled(renderGroup());
    expect(screen.getByTestId('wrap')).toBeEmptyDOMElement();
  });

  it('renders nothing when the request fails', async () => {
    dashboard.mockRejectedValue(new Error('boom'));
    await settled(renderGroup());
    expect(screen.getByTestId('wrap')).toBeEmptyDOMElement();
  });

  it('one cell per account, linking to Desempenho on that platform', async () => {
    mockApi();
    renderGroup();
    const list = await screen.findByRole('list', { name: 'Contas conectadas' });
    const links = within(list).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      `${HUB}/desempenho?plataforma=instagram`,
      `${HUB}/desempenho?plataforma=tiktok`,
    ]);
    expect(links[1]).toHaveTextContent('TikTok');
    expect(links[1]).toHaveTextContent('@clinica_tt');
  });

  it('a reconnect shows the status in the subtitle', async () => {
    mockApi({
      ig: igBody({
        accounts: [
          { ...igAccount, state: 'needs_reconnect', lastSyncedAt: '2026-10-20T10:00:00Z' },
        ],
      }),
    });
    renderGroup();
    const link = await screen.findByRole('link', { name: /Instagram/ });
    expect(link).toHaveTextContent('Reconexão necessária');
    expect(link).toHaveTextContent(/Última atualização em/);
  });

  it('one request when it and the page share a client', async () => {
    mockApi();
    renderPage(`${HUB}/desempenho`, { withAccounts: true });
    await screen.findByTestId('charts');
    await screen.findByRole('list', { name: 'Contas conectadas' });
    expect(dashboard).toHaveBeenCalledTimes(1);
    expect(dashboard).toHaveBeenCalledWith(TOKEN, 30, undefined);
  });
});
