// /rewind with no agency rewind for the year generates it by itself, once per visit, shows a
// loading state until the player can render, and offers a retry only after a failure.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const listRewinds = vi.fn();
const generateRewind = vi.fn();
const reportRewindOpened = vi.fn();
const auth = {
  workspaceRole: 'owner' as string | null,
  membershipResolved: true,
  membership: null,
};

vi.mock('@/store/rewind', async (orig) => {
  const actual = await orig<typeof import('@/store/rewind')>();
  return {
    ...actual,
    listRewinds: () => listRewinds(),
    generateRewind: (input: unknown) => generateRewind(input),
    reportRewindOpened: (id: string) => reportRewindOpened(id),
  };
});
vi.mock('@/store/workspace', () => ({ getCurrentWorkspace: async () => ({ language: 'pt' }) }));
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('@mesaas/rewind', () => ({ RewindPlayer: () => <div>player</div> }));

import { RewindError, type RewindRow } from '@/store/rewind';
import RewindAgencyPage from '../RewindAgencyPage';

const ROW = {
  id: 'rw-1',
  scope: 'workspace',
  cliente_id: null,
  cliente_nome: null,
  year: 2026,
  hidden_slides: [],
  generated_at: '2026-12-04T12:00:00Z',
  status: 'draft',
  published_at: null,
  has_unpublished_changes: false,
  hub_link_active: null,
  snapshot: { v: 1, data_through: '2026-12-03' },
} as unknown as RewindRow;

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <StrictMode>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/rewind']}>
          <Routes>
            <Route path="/rewind" element={<RewindAgencyPage />} />
            <Route path="/dashboard" element={<p>dashboard</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
}

describe('RewindAgencyPage auto-generation', () => {
  beforeEach(() => {
    listRewinds.mockReset();
    generateRewind.mockReset();
    reportRewindOpened.mockReset();
    auth.workspaceRole = 'owner';
    listRewinds.mockResolvedValue([]);
  });

  it('generates once by itself, never shows the empty state, then plays', async () => {
    let resolve!: (r: RewindRow) => void;
    generateRewind.mockReturnValue(new Promise<RewindRow>((r) => (resolve = r)));
    renderPage();
    expect(await screen.findByRole('status')).toHaveTextContent('crm.generating');
    expect(screen.queryByText('crm.notGenerated')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'crm.generate' })).not.toBeInTheDocument();
    expect(generateRewind).toHaveBeenCalledTimes(1);
    expect(generateRewind).toHaveBeenCalledWith({ scope: 'workspace' });
    listRewinds.mockResolvedValue([ROW]);
    resolve(ROW);
    expect(await screen.findByText('player')).toBeInTheDocument();
    expect(generateRewind).toHaveBeenCalledTimes(1);
    // Reported as opened once per visit, StrictMode's double effect included.
    expect(reportRewindOpened).toHaveBeenCalledTimes(1);
    expect(reportRewindOpened).toHaveBeenCalledWith('rw-1');
  });

  it('a failure shows the error with a retry, and does not fire again by itself', async () => {
    generateRewind.mockRejectedValue(new RewindError('internal', 500));
    renderPage();
    const retry = await screen.findByRole('button', { name: 'crm.retry' });
    expect(generateRewind).toHaveBeenCalledTimes(1);
    expect(reportRewindOpened).not.toHaveBeenCalled();
    generateRewind.mockResolvedValue(ROW);
    fireEvent.click(retry);
    expect(await screen.findByText('player')).toBeInTheDocument();
    expect(generateRewind).toHaveBeenCalledTimes(2);
  });

  it('not enough data shows the copy without a pointless retry', async () => {
    generateRewind.mockRejectedValue(new RewindError('not_enough_data', 422));
    renderPage();
    expect(await screen.findByText('crm.notEnoughData')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'crm.retry' })).not.toBeInTheDocument();
  });

  it('an existing rewind is shown, not regenerated', async () => {
    listRewinds.mockResolvedValue([ROW]);
    const store = await import('@/store/rewind');
    vi.spyOn(store, 'getRewind').mockResolvedValue(ROW);
    renderPage();
    expect(await screen.findByText('player')).toBeInTheDocument();
    expect(generateRewind).not.toHaveBeenCalled();
  });

  it('switched off still redirects, without generating', async () => {
    listRewinds.mockRejectedValue(new RewindError('rewind_disabled', 404));
    renderPage();
    expect(await screen.findByText('dashboard')).toBeInTheDocument();
    expect(generateRewind).not.toHaveBeenCalled();
  });

  it('an agent (no agency access) never triggers generation', async () => {
    auth.workspaceRole = 'agent';
    renderPage();
    expect(await screen.findByText('crm.noAccess')).toBeInTheDocument();
    expect(listRewinds).not.toHaveBeenCalled();
    expect(generateRewind).not.toHaveBeenCalled();
  });
});
