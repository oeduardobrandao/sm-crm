// The pilot switch is per workspace and only the `rewind` function knows it: a direct visit to
// a Rewind route of a workspace that gets 404 rewind_disabled leaves silently, no empty state.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const listRewinds = vi.fn();

vi.mock('@/store/rewind', async (orig) => {
  const actual = await orig<typeof import('@/store/rewind')>();
  return { ...actual, listRewinds: () => listRewinds() };
});
vi.mock('@/store/workspace', () => ({ getCurrentWorkspace: async () => ({ language: 'pt' }) }));
vi.mock('@/store/clients', () => ({ getCliente: async () => ({ id: 27, nome: 'Cliente' }) }));
vi.mock('@/store/hub', () => ({
  getHubToken: async () => null,
  getWorkspaceSlug: async () => 'ws',
}));
vi.mock('../../cliente-detalhe/hub/HubRoleGate', () => ({ useHubPortalDataEnabled: () => true }));
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ workspaceRole: 'owner', membershipResolved: true, membership: null }),
}));

import { RewindError } from '@/store/rewind';
import RewindAgencyPage from '../RewindAgencyPage';
import RewindClientReviewPage from '../RewindClientReviewPage';

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/rewind" element={<RewindAgencyPage />} />
          <Route path="/rewind/cliente/:id" element={<RewindClientReviewPage />} />
          <Route path="/dashboard" element={<p>dashboard</p>} />
          <Route path="/clientes/:id" element={<p>cliente detalhe</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Rewind routes with the switch off for this workspace', () => {
  beforeEach(() => {
    listRewinds.mockReset();
    listRewinds.mockRejectedValue(new RewindError('rewind_disabled', 404));
  });

  it('/rewind goes back to the dashboard', async () => {
    renderAt('/rewind');
    expect(await screen.findByText('dashboard')).toBeInTheDocument();
  });

  it('/rewind/cliente/:id goes back to the client', async () => {
    renderAt('/rewind/cliente/27');
    expect(await screen.findByText('cliente detalhe')).toBeInTheDocument();
  });

  it('any other failure keeps the page with a retry', async () => {
    listRewinds.mockRejectedValue(new RewindError('internal', 500));
    renderAt('/rewind');
    expect(await screen.findByRole('button', { name: /tentar|retry/i })).toBeInTheDocument();
    expect(screen.queryByText('dashboard')).not.toBeInTheDocument();
  });
});
