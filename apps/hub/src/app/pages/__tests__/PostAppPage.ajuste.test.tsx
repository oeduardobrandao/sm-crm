import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// The real AjusteSheet and the real unsaved-work registry.
vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast };
});
vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return { ...actual, fetchPosts: vi.fn(), fetchPost: vi.fn(), submitApproval: vi.fn() };
});
vi.mock('../../../services/postReferences', async () => {
  const actual = await vi.importActual<typeof import('../../../services/postReferences')>(
    '../../../services/postReferences',
  );
  return { ...actual, fetchPostReferences: vi.fn(async () => ({ can_add: false, items: [] })) };
});

import { hasUnsavedWork } from '@mesaas/app-lifecycle';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import { fetchPosts, submitApproval } from '../../../api';
import { HubContext } from '../../../HubContext';
import type { HubBootstrap, HubPost } from '../../../types';
import { PostAppPage } from '../PostAppPage';

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

const post = (status: string) =>
  ({
    id: 5,
    titulo: 'Post 5',
    tipo: 'feed',
    status,
    scheduled_at: null,
    ig_caption: 'Legenda do post 5',
    media: [],
    platform: 'instagram',
  }) as unknown as HubPost;
const res = (p: HubPost) =>
  ({
    posts: [p],
    postApprovals: [],
    mediaNotes: [],
    propertyValues: [],
    workflowSelectOptions: [],
  }) as never;

describe('PostAppPage with the real ajuste sheet', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  afterEach(() => vi.clearAllMocks());

  it('no longer pending while the sheet has text: the sheet closes and its draft is dropped', async () => {
    vi.mocked(fetchPosts)
      .mockResolvedValueOnce(res(post('enviado_cliente')))
      .mockResolvedValue(res(post('aprovado_cliente')));
    vi.mocked(submitApproval).mockRejectedValue(
      new Error('Post não está mais aguardando aprovação.'),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <HubContext.Provider
          value={{
            bootstrap: { workspace: { name: 'Studio Aurora' } } as unknown as HubBootstrap,
            token: TOKEN,
            workspace: 'aurora',
            theme: 'light',
            toggleTheme: () => undefined,
            person: null,
            signOut: () => undefined,
            viewer: { kind: 'client' },
            readOnly: false,
          }}
        >
          <MemoryRouter initialEntries={[`${BASE}/aprovacoes/5`]}>
            <Routes>
              <Route
                path="/:workspace/hub/:token/aprovacoes/:postId"
                element={<PostAppPage parent="aprovacoes" />}
              />
            </Routes>
          </MemoryRouter>
        </HubContext.Provider>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Pedir ajuste' }));
    const sheet = await screen.findByRole('dialog', { name: 'Pedir ajuste' });
    fireEvent.change(within(sheet).getByRole('textbox'), { target: { value: 'Trocar a foto' } });
    expect(hasUnsavedWork()).toBe(true);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Enviar ajuste' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Pedir ajuste' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Pedir ajuste' })).toBeNull();
    await waitFor(() => expect(hasUnsavedWork()).toBe(false));
  });
});
