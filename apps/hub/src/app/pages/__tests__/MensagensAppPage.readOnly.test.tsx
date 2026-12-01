import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const unsaved = vi.fn();
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: (v: boolean) => unsaved(v) }));
vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast };
});
vi.mock('../../ui/scroller', () => ({
  getScrollY: vi.fn(() => 0),
  scrollToY: vi.fn(),
  scrollToBottom: vi.fn(),
  scrollHeight: vi.fn(() => 1000),
  viewportHeight: vi.fn(() => 768),
}));
vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return {
    ...actual,
    fetchMensagens: vi.fn(),
    sendHubMensagem: vi.fn(),
    markMensagensSeen: vi.fn(),
    submitApproval: vi.fn(),
    fetchMensagensUnread: vi.fn(),
  };
});

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import { fetchMensagens, fetchMensagensUnread, markMensagensSeen } from '../../../api';
import { HubContext } from '../../../HubContext';
import type { HubBootstrap, MensagemFeedItem } from '../../../types';
import { MensagensAppPage } from '../MensagensAppPage';

const mFetch = vi.mocked(fetchMensagens);
const mUnread = vi.mocked(fetchMensagensUnread);
const mSeen = vi.mocked(markMensagensSeen);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

const ITEMS: MensagemFeedItem[] = [
  {
    source: 'post_feedback',
    item_id: 1,
    cliente_id: 1,
    cliente_nome: 'Clínica Vida',
    post_id: 7,
    workflow_id: null,
    post_titulo: 'Post de julho',
    action: 'mensagem',
    content: 'Sobre o post',
    is_workspace_user: true,
    author_user_id: 'u1',
    author_name: 'Ana',
    author_avatar_url: null,
    created_at: new Date(2026, 10, 30, 10).toISOString(),
  },
];

function renderStaff() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: {
      cliente_nome: 'Clínica Vida',
      workspace: { name: 'Studio Aurora' },
      feature_mensagens: true,
    } as unknown as HubBootstrap,
    token: TOKEN,
    workspace: 'aurora',
    theme: 'light' as const,
    toggleTheme: () => undefined,
    person: null,
    signOut: () => undefined,
    viewer: { kind: 'staff' as const, nome: 'Eq' },
    readOnly: true,
  };
  render(
    <QueryClientProvider client={client}>
      <HubContext.Provider value={value}>
        <MemoryRouter initialEntries={[`${BASE}/mensagens`]}>
          <Routes>
            <Route path="/:workspace/hub/:token">
              <Route path="mensagens" element={<MensagensAppPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
  return { client };
}

describe('MensagensAppPage (staff)', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    unsaved.mockReset();
    mFetch.mockReset().mockResolvedValue({ items: ITEMS, unread: 2 });
    mUnread.mockReset().mockResolvedValue({ unread: 2 });
    mSeen.mockReset().mockResolvedValue({ ok: true });
  });

  it('reads the conversation without a composer, a reply or a seen marker', async () => {
    const { client } = renderStaff();
    expect(await screen.findByText('Sobre o post')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Post de julho' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Enviar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Responder' })).toBeNull();
    expect(document.querySelector('.hub-app-composer')).toBeNull();
    await waitFor(() => expect(mUnread).toHaveBeenCalled());

    // A rising count refreshes the feed, but staff never marks the client's messages seen.
    act(() => {
      client.setQueryData(['hub-mensagens-count', TOKEN], { unread: 5 });
    });
    await waitFor(() => expect(mFetch).toHaveBeenCalledTimes(2));
    expect(mSeen).not.toHaveBeenCalled();
    expect(unsaved).not.toHaveBeenCalledWith(true);
  });
});
