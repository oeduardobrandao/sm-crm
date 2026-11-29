import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import i18n from 'i18next';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import ptHubMaterial from '../../../../../../packages/i18n/locales/pt/hubMaterial.json';
import enHubMaterial from '../../../../../../packages/i18n/locales/en/hubMaterial.json';
import { HubContext } from '../../../HubContext';
import type { HubMaterialRequest } from '../../../services/materialRequests';

vi.mock('../../../services/postReferences', async (orig) => ({
  ...(await orig<typeof import('../../../services/postReferences')>()),
  uploadPostReference: vi.fn(),
  removePostReference: vi.fn(),
  addPostReferenceLink: vi.fn(),
  fetchPostReferences: vi.fn(),
}));
vi.mock('../../../services/materialRequests', async (orig) => ({
  ...(await orig<typeof import('../../../services/materialRequests')>()),
  fetchMaterialRequests: vi.fn(),
  closeMaterialRequest: vi.fn(),
}));
vi.mock('../../../api', () => ({
  fetchPosts: vi.fn(),
  fetchPostHistory: vi.fn().mockResolvedValue({ events: [], approvals: [] }),
  submitApproval: vi.fn(),
}));

import {
  fetchPostReferences,
  uploadPostReference,
  addPostReferenceLink,
  removePostReference,
} from '../../../services/postReferences';
import { closeMaterialRequest } from '../../../services/materialRequests';
import { MaterialRequestDialog } from '../MaterialRequestDialog';

const entry: HubMaterialRequest = {
  post_id: 7,
  titulo: 'Novembro Azul',
  tipo: 'carrossel',
  scheduled_at: '2026-11-14T15:00:00.000Z',
  platform: 'instagram',
  client_visible: false,
  files_by_item: {},
  request: {
    id: 1,
    post_id: 7,
    status: 'aberto',
    closed_by: null,
    closed_at: null,
    opened_at: '2026-11-01T10:00:00.000Z',
    items: [
      { id: 10, label: 'Vídeo do Dr. Paulo', detail: null, position: 0, file_count: 1, done: true },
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

function renderDialog(readOnly: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(fetchPostReferences).mockResolvedValue({ can_add: true, items: [] });
  return render(
    <QueryClientProvider client={qc}>
      <HubContext.Provider
        value={{ readOnly, token: 'tok', workspace: 'ws', bootstrap: {} } as never}
      >
        <MemoryRouter>
          <MaterialRequestDialog token="tok" entry={entry} open onOpenChange={vi.fn()} />
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

describe('MaterialRequestDialog in read-only mode', () => {
  beforeAll(() => {
    i18n.addResourceBundle('pt', 'hubMaterial', ptHubMaterial, true, true);
    i18n.addResourceBundle('en', 'hubMaterial', enHubMaterial, true, true);
  });
  beforeEach(() => {
    vi.mocked(uploadPostReference).mockReset();
    vi.mocked(addPostReferenceLink).mockReset();
    vi.mocked(removePostReference).mockReset();
    vi.mocked(closeMaterialRequest).mockReset();
  });

  it('lists the requested items but offers no upload, no send and no close request', async () => {
    renderDialog(true);
    await waitFor(() => expect(fetchPostReferences).toHaveBeenCalled());
    expect(screen.getByText('Vídeo do Dr. Paulo')).toBeInTheDocument();
    expect(screen.getByText('Foto do consultório')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Enviar/ })).toBeNull();
    expect(screen.queryByTestId('reference-file-input-item-11')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Enviei o que tenho' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Fechar' })).toBeInTheDocument();
    expect(uploadPostReference).not.toHaveBeenCalled();
    expect(closeMaterialRequest).not.toHaveBeenCalled();
  });

  it('keeps the upload and send controls for the client', async () => {
    renderDialog(false);
    await waitFor(() => expect(fetchPostReferences).toHaveBeenCalled());
    expect(screen.getAllByRole('button', { name: /Enviar/ }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Enviei o que tenho' })).toBeInTheDocument();
  });
});
