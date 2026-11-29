import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { MensagensPage } from '../MensagensPage';
import { HubContext } from '../../HubContext';
import type { HubBootstrap } from '../../types';

const { mockFetchMensagens, mockSend, mockSeen, mockSubmitApproval } = vi.hoisted(() => ({
  mockFetchMensagens: vi.fn(),
  mockSend: vi.fn().mockResolvedValue({ ok: true }),
  mockSeen: vi.fn().mockResolvedValue({ ok: true }),
  mockSubmitApproval: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock('../../api', () => ({
  fetchMensagens: mockFetchMensagens,
  sendHubMensagem: mockSend,
  markMensagensSeen: mockSeen,
  submitApproval: mockSubmitApproval,
  fetchPosts: vi.fn().mockResolvedValue({ posts: [] }),
}));

const BOOTSTRAP: HubBootstrap = {
  workspace: { name: 'Café', logo_url: null, brand_color: '#171717' },
  cliente_nome: 'Débora',
  is_active: true,
  cliente_id: 1,
  feature_mensagens: true,
};

const ITEMS = [
  {
    source: 'post_feedback',
    item_id: 1,
    cliente_id: 14,
    cliente_nome: 'ACME',
    post_id: 7,
    workflow_id: 3,
    post_titulo: 'Post de julho',
    action: 'mensagem',
    content: 'Podemos ajustar o CTA?',
    is_workspace_user: false,
    author_user_id: null,
    author_name: null,
    author_avatar_url: null,
    created_at: '2026-07-30T10:00:00.000Z',
  },
];

function renderPage(readOnly: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <HubContext.Provider
        value={{
          bootstrap: BOOTSTRAP,
          token: 'tok',
          workspace: 'ws',
          theme: 'light',
          toggleTheme: vi.fn(),
          person: null,
          signOut: vi.fn(),
          viewer: readOnly ? { kind: 'staff', nome: 'Marina' } : { kind: 'client' },
          readOnly,
        }}
      >
        <MemoryRouter>
          <MensagensPage />
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

describe('MensagensPage read only', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchMensagens.mockResolvedValue({ items: ITEMS, unread: 0 });
    mockSeen.mockResolvedValue({ ok: true });
  });

  it('mensagens, read only: no composer, markMensagensSeen never called', async () => {
    renderPage(true);
    expect(await screen.findByText('Podemos ajustar o CTA?')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/enviar mensagem/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Responder' })).not.toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 30));
    expect(mockSeen).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
    expect(mockSubmitApproval).not.toHaveBeenCalled();
  });

  it('mensagens, client: composer present and markMensagensSeen called as today', async () => {
    renderPage(false);
    expect(await screen.findByPlaceholderText(/enviar mensagem/i)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Responder' })).toBeInTheDocument();
    await waitFor(() => expect(mockSeen).toHaveBeenCalledWith('tok'));
  });
});
