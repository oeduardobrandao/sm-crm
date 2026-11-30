import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../../api')>('../../../../api');
  return { ...actual, submitApproval: vi.fn(), fetchPosts: vi.fn() };
});
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: () => undefined }));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../../packages/i18n/locales/pt/hubApp.json';
import { fetchPosts, submitApproval } from '../../../../api';
import { HubContext } from '../../../../HubContext';
import type { HubPost, HubPostsResponse } from '../../../../types';
import { ApprovalCard } from '../ApprovalCard';

const TOKEN = '11111111-2222-4333-8444-555555555555';
const POST = {
  id: 1,
  titulo: 'Post de outubro',
  tipo: 'feed',
  status: 'enviado_cliente',
  scheduled_at: null,
  ig_caption: 'Legenda',
  media: [],
  platform: 'instagram',
} as unknown as HubPost;

describe('ApprovalCard cache patch', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });

  it('writes agendado when the approval scheduled the post', async () => {
    vi.mocked(submitApproval).mockResolvedValue({ scheduled: true } as never);
    vi.mocked(fetchPosts).mockReturnValue(new Promise(() => undefined));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData<HubPostsResponse>(['hub-posts', TOKEN], {
      posts: [POST],
      postApprovals: [],
      propertyValues: [],
      workflowSelectOptions: [],
      instagramProfile: null,
    });
    render(
      <QueryClientProvider client={qc}>
        <HubContext.Provider
          value={
            {
              bootstrap: { workspace: { name: 'Aurora' } },
              token: TOKEN,
              workspace: 'aurora',
              theme: 'light',
              toggleTheme: () => undefined,
              person: null,
              signOut: () => undefined,
              viewer: { kind: 'client' },
              readOnly: false,
            } as never
          }
        >
          <MemoryRouter>
            <ApprovalCard post={POST} href="/x" openNotes={0} />
          </MemoryRouter>
        </HubContext.Provider>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Aprovar' }));
    await waitFor(() =>
      expect(qc.getQueryData<HubPostsResponse>(['hub-posts', TOKEN])?.posts[0].status).toBe(
        'agendado',
      ),
    );
  });
});
