import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@mesaas/app-lifecycle', () => ({
  useUnsavedWork: () => undefined,
  trackUnsavedWork: <T,>(p: T) => p,
}));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));
const openInNewTab = vi.hoisted(() => vi.fn());
vi.mock('../../../ui/openExternal', () => ({ openInNewTab, downloadFile: vi.fn() }));
vi.mock('../../../ui/HubMediaViewer', () => ({
  HubMediaViewer: ({ items }: { items: { id: number }[] }) => (
    <div data-testid="viewer">{`viewer ${items[0].id}`}</div>
  ),
}));
vi.mock('../../post/PostHistorySheet', () => ({
  PostHistorySheet: ({ open }: { open: boolean }) =>
    open ? <div data-testid="history">history</div> : null,
}));
vi.mock('../../../../services/postReferences', async (orig) => ({
  ...(await orig<typeof import('../../../../services/postReferences')>()),
  uploadPostReference: vi.fn(),
  fetchPostReferences: vi.fn(),
}));
vi.mock('../../../../services/materialRequests', async (orig) => ({
  ...(await orig<typeof import('../../../../services/materialRequests')>()),
  fetchMaterialRequests: vi.fn().mockResolvedValue([]),
  closeMaterialRequest: vi.fn(),
}));
vi.mock('../../../../api', async (orig) => ({
  ...(await orig<typeof import('../../../../api')>()),
  fetchPosts: vi.fn(),
}));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubMaterial from '../../../../../../../packages/i18n/locales/pt/hubMaterial.json';
import ptHubPosts from '../../../../../../../packages/i18n/locales/pt/hubPosts.json';
import { HubContext } from '../../../../HubContext';
import { makeReferenceItem } from '../../../../hooks/__tests__/postReferencesStub';
import { HUB_MATERIAL_KEY, HUB_POSTS_KEY } from '../../../../queries';
import { fetchPostReferences } from '../../../../services/postReferences';
import {
  closeMaterialRequest,
  type HubMaterialRequest,
} from '../../../../services/materialRequests';
import { fetchPosts } from '../../../../api';
import { MaterialRequestAppPage } from '../MaterialRequestAppPage';

const entry: HubMaterialRequest = {
  post_id: 7,
  titulo: 'Novembro Azul',
  tipo: 'carrossel',
  scheduled_at: '2026-11-14T15:00:00.000Z',
  platform: 'instagram',
  client_visible: true,
  files_by_item: {},
  request: {
    id: 1,
    post_id: 7,
    status: 'aberto',
    closed_by: null,
    closed_at: null,
    opened_at: '2026-11-01T10:00:00.000Z',
    items: [
      { id: 10, label: 'Vídeo do Dr. Paulo', detail: null, position: 0, file_count: 2, done: true },
      {
        id: 11,
        label: 'Foto do consultório',
        detail: null,
        position: 1,
        file_count: 0,
        done: false,
      },
    ],
  },
};

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData([HUB_MATERIAL_KEY, 'tok'], [entry]);
  const posts = { posts: [{ id: 7, titulo: 'Novembro Azul' }], postApprovals: [] };
  qc.setQueryData([HUB_POSTS_KEY, 'tok'], posts);
  vi.mocked(fetchPosts).mockResolvedValue(posts as never);
  vi.mocked(fetchPostReferences).mockResolvedValue({
    can_add: true,
    items: [
      makeReferenceItem(5, { name: 'checkup.jpg', material_item_id: 10, can_remove: true }),
      makeReferenceItem(6, {
        name: 'exames.pdf',
        file_kind: 'document',
        mime_type: 'application/pdf',
        url: 'https://r2/get/6',
        material_item_id: 10,
        can_remove: true,
      }),
    ],
  });
  render(
    <QueryClientProvider client={qc}>
      <HubContext.Provider
        value={{ token: 'tok', workspace: 'ws', bootstrap: {}, readOnly: true } as never}
      >
        <MemoryRouter>
          <MaterialRequestAppPage entry={entry} closed={false} onDone={vi.fn()} />
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

describe('MaterialRequestAppPage (staff, read only)', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubMaterial', ptHubMaterial, true, true);
    i18n.addResourceBundle('pt', 'hubPosts', ptHubPosts, true, true);
    await i18n.changeLanguage('pt');
  });

  it('shows the items and files with no Enviar, no inputs and no bar', async () => {
    setup();
    const first = screen.getByRole('list', { name: 'Vídeo do Dr. Paulo' });
    expect(await within(first).findByText('checkup.jpg')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Enviar arquivo para/ })).toBeNull();
    expect(screen.queryByTestId('reference-input-photos')).toBeNull();
    expect(screen.queryByTestId('reference-input-files')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Enviei o que tenho' })).toBeNull();
    expect(screen.queryByText('Fotos e PDFs até 25 MB, vídeos até 200 MB.')).toBeNull();
    expect(closeMaterialRequest).not.toHaveBeenCalled();
    // The progress and the way to the post stay readable.
    expect(screen.getByRole('progressbar', { name: '1 de 2 itens' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver post' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Comentários e histórico' }));
    expect(screen.getByTestId('history')).toBeInTheDocument();
  });

  it('opens files straight from the tap, with no remove or note', async () => {
    setup();
    const first = screen.getByRole('list', { name: 'Vídeo do Dr. Paulo' });
    fireEvent.click(await within(first).findByRole('button', { name: /checkup\.jpg/ }));
    expect(screen.getByTestId('viewer')).toHaveTextContent('viewer 5');
    expect(screen.queryByRole('button', { name: 'Remover' })).toBeNull();
    fireEvent.click(within(first).getByRole('button', { name: /exames\.pdf/ }));
    expect(openInNewTab).toHaveBeenCalledWith('https://r2/get/6');
    expect(screen.queryByRole('button', { name: /Editar nota|Adicionar nota/ })).toBeNull();
  });
});
