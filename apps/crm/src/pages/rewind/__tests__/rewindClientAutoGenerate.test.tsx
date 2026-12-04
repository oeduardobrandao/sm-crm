// /rewind/cliente/:id with no rewind for the client generates it by itself, once per visit,
// shows a loading state until the review can render, and offers a retry only after a failure.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const listRewinds = vi.fn();
const generateRewind = vi.fn();
const getCliente = vi.fn();

vi.mock('@/store/rewind', async (orig) => {
  const actual = await orig<typeof import('@/store/rewind')>();
  return {
    ...actual,
    listRewinds: () => listRewinds(),
    generateRewind: (input: unknown) => generateRewind(input),
  };
});
vi.mock('@/store/workspace', () => ({ getCurrentWorkspace: async () => ({ language: 'pt' }) }));
vi.mock('@/store/clients', () => ({ getCliente: (id: number) => getCliente(id) }));
vi.mock('@/store/hub', () => ({
  getHubToken: async () => null,
  getWorkspaceSlug: async () => 'ws',
}));
vi.mock('../../cliente-detalhe/hub/HubRoleGate', () => ({ useHubPortalDataEnabled: () => true }));
vi.mock('@mesaas/rewind', async (orig) => ({
  ...(await orig<typeof import('@mesaas/rewind')>()),
  RewindPlayer: () => <div>player</div>,
}));

import cliente from '../../../../../../packages/rewind/fixtures/cliente.json';
import { RewindError, type RewindRow } from '@/store/rewind';
import RewindClientReviewPage from '../RewindClientReviewPage';

const ROW = {
  id: 'rw-c',
  scope: 'cliente',
  cliente_id: 27,
  cliente_nome: 'Clínica',
  year: 2026,
  hidden_slides: [],
  generated_at: '2026-12-04T12:00:00Z',
  status: 'draft',
  published_at: null,
  has_unpublished_changes: false,
  hub_link_active: true,
  snapshot: cliente,
} as unknown as RewindRow;

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <StrictMode>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/rewind/cliente/27']}>
          <Routes>
            <Route path="/rewind/cliente/:id" element={<RewindClientReviewPage />} />
            <Route path="/clientes/:id" element={<p>cliente detalhe</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
}

describe('RewindClientReviewPage auto-generation', () => {
  beforeEach(() => {
    listRewinds.mockReset();
    generateRewind.mockReset();
    getCliente.mockReset();
    listRewinds.mockResolvedValue([]);
    getCliente.mockResolvedValue({ id: 27, nome: 'Clínica' });
  });

  it('generates once by itself, with a loading state, then shows the review', async () => {
    let resolve!: (r: RewindRow) => void;
    generateRewind.mockReturnValue(new Promise<RewindRow>((r) => (resolve = r)));
    renderPage();
    expect(await screen.findByText('crm.generating')).toBeInTheDocument();
    expect(screen.queryByText('crm.notGenerated')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'crm.generateCta' })).not.toBeInTheDocument();
    expect(generateRewind).toHaveBeenCalledTimes(1);
    expect(generateRewind).toHaveBeenCalledWith({ scope: 'cliente', cliente_id: 27 });
    listRewinds.mockResolvedValue([ROW]);
    resolve(ROW);
    expect(await screen.findByText('player')).toBeInTheDocument();
    expect(generateRewind).toHaveBeenCalledTimes(1);
  });

  it('a failure shows the error with a retry, and does not fire again by itself', async () => {
    generateRewind.mockRejectedValue(new RewindError('internal', 500));
    renderPage();
    const retry = await screen.findByRole('button', { name: 'crm.retry' });
    expect(generateRewind).toHaveBeenCalledTimes(1);
    generateRewind.mockResolvedValue(ROW);
    fireEvent.click(retry);
    expect(await screen.findByText('player')).toBeInTheDocument();
    expect(generateRewind).toHaveBeenCalledTimes(2);
  });

  it('not enough data shows the copy without a retry', async () => {
    generateRewind.mockRejectedValue(new RewindError('not_enough_data', 422));
    renderPage();
    expect(await screen.findByText('crm.notEnoughData')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'crm.retry' })).not.toBeInTheDocument();
  });

  it('someone who cannot open the client never triggers generation', async () => {
    getCliente.mockRejectedValue(new Error('not found'));
    renderPage();
    expect(await screen.findByText('crm.notGenerated')).toBeInTheDocument();
    expect(screen.queryByText('crm.generating')).not.toBeInTheDocument();
    expect(generateRewind).not.toHaveBeenCalled();
  });

  it('switched off still redirects, without generating', async () => {
    listRewinds.mockRejectedValue(new RewindError('rewind_disabled', 404));
    renderPage();
    expect(await screen.findByText('cliente detalhe')).toBeInTheDocument();
    expect(generateRewind).not.toHaveBeenCalled();
  });
});
