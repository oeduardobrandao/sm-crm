import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '@mesaas/i18n';
import { HubContext } from '../../HubContext';
import type { HubAccountSummary, HubDashboardResponse } from '../../types';

vi.mock('../../api', () => ({ fetchDashboard: vi.fn() }));
vi.mock('../dashboard/DashboardCharts', () => ({ default: () => <div /> }));

import { fetchDashboard } from '../../api';
import { DashboardSection } from '../dashboard/DashboardSection';

const acc = (lastSyncedAt: string | null): HubAccountSummary => ({
  platform: 'instagram',
  state: 'needs_reconnect',
  username: 'clinica',
  followerCount: 1,
  followersDelta: null,
  lastSyncedAt,
});
const body = (a: HubAccountSummary) =>
  ({
    topPosts: [],
    followerHistory: [],
    reachHistory: [],
    account: { followerCount: 1 },
    period: 30,
    platform: 'instagram',
    accounts: [a],
  }) as unknown as HubDashboardResponse;

function renderWith(a: HubAccountSummary) {
  vi.mocked(fetchDashboard).mockResolvedValue(body(a));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <HubContext.Provider value={{ token: 'tok', bootstrap: {}, workspace: 'w' } as never}>
        <DashboardSection />
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

describe('DashboardSection account line, reconnect', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('pt');
  });
  afterEach(cleanup);

  it('an unparsable sync string still prints the "last" line', async () => {
    renderWith(acc('not-a-date'));
    expect(await screen.findByText(/Última atualização em/)).toBeTruthy();
  });

  it('no sync at all prints no line', async () => {
    renderWith(acc(null));
    await screen.findByText('@clinica');
    expect(screen.queryByText(/Última atualização/)).toBeNull();
  });
});
