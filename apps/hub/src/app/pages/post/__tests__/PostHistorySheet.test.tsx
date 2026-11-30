import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const unsaved = vi.fn();
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: (v: boolean) => unsaved(v) }));
vi.mock('../../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../../api')>('../../../../api');
  return { ...actual, fetchPostHistory: vi.fn(), submitApproval: vi.fn() };
});

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../../packages/i18n/locales/pt/hubApp.json';
import { fetchPostHistory, submitApproval } from '../../../../api';
import { HubContext } from '../../../../HubContext';
import type { HubBootstrap, HubPost, PostHistoryResponse } from '../../../../types';
import { PostHistorySheet } from '../PostHistorySheet';

const mHistory = vi.mocked(fetchPostHistory);
const mSubmit = vi.mocked(submitApproval);
const TOKEN = '11111111-2222-4333-8444-555555555555';

const POST = { id: 9, status: 'enviado_cliente', media: [], tipo: 'feed' } as unknown as HubPost;

const HISTORY: PostHistoryResponse = {
  events: [
    {
      id: 1,
      to_status: 'enviado_cliente',
      source: 'team',
      created_at: '2026-11-10T12:00:00Z',
      post_approval_id: null,
      snapshot: { conteudo_plain: null, ig_caption: 'Legenda v1' },
    },
  ],
  approvals: [
    {
      id: 20,
      action: 'correcao',
      comentario: 'Trocar a foto',
      motivo: 'midia',
      is_workspace_user: false,
      created_at: '2026-11-11T12:00:00Z',
    },
    {
      id: 21,
      action: 'mensagem',
      comentario: 'Pode ser amanhã?',
      motivo: null,
      is_workspace_user: false,
      created_at: '2026-11-12T12:00:00Z',
      hub_person_nome: 'Ana',
      is_mine: false,
    },
  ],
};

function renderSheet(opts: { readOnly?: boolean; post?: HubPost } = {}) {
  const value = {
    bootstrap: {} as HubBootstrap,
    token: TOKEN,
    workspace: 'aurora',
    theme: 'light' as const,
    toggleTheme: () => undefined,
    person: null,
    signOut: () => undefined,
    viewer: opts.readOnly ? { kind: 'staff' as const, nome: 'Eq' } : { kind: 'client' as const },
    readOnly: opts.readOnly ?? false,
  };
  return render(
    <HubContext.Provider value={value}>
      <MemoryRouter>
        <PostHistorySheet
          open
          onOpenChange={() => undefined}
          post={opts.post ?? POST}
          token={TOKEN}
        />
      </MemoryRouter>
    </HubContext.Provider>,
  );
}

describe('PostHistorySheet', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    unsaved.mockReset();
    mHistory.mockReset().mockResolvedValue(HISTORY);
    mSubmit.mockReset();
  });
  afterEach(() => vi.clearAllMocks());

  it('lists the history items', async () => {
    renderSheet();
    expect(await screen.findByText(/v1: enviado para aprovação/)).toBeInTheDocument();
    expect(screen.getByText('Correção solicitada')).toBeInTheDocument();
    expect(screen.getByText(/Trocar a foto/)).toBeInTheDocument();
    expect(mHistory).toHaveBeenCalledWith(TOKEN, 9);
  });

  it('lists the comments with the author', async () => {
    renderSheet();
    fireEvent.click(await screen.findByRole('radio', { name: 'Comentários' }));
    expect(screen.getByText('Pode ser amanhã?')).toBeInTheDocument();
    expect(screen.getByText('Ana')).toBeInTheDocument();
  });

  it('the composer sends a mensagem and clears on success', async () => {
    mSubmit.mockResolvedValue({} as never);
    renderSheet();
    fireEvent.click(await screen.findByRole('radio', { name: 'Comentários' }));
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: '  Ótimo  ' } });
    expect(unsaved).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(mSubmit).toHaveBeenCalledWith(TOKEN, 9, 'mensagem', 'Ótimo'));
    await waitFor(() => expect(box).toHaveValue(''));
    expect(unsaved).toHaveBeenLastCalledWith(false);
  });

  it('keeps the text when sending fails', async () => {
    mSubmit.mockRejectedValue(new Error('x'));
    renderSheet();
    fireEvent.click(await screen.findByRole('radio', { name: 'Comentários' }));
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: 'Oi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(await screen.findByText('Não foi possível enviar o comentário.')).toBeInTheDocument();
    expect(box).toHaveValue('Oi');
    expect(unsaved).toHaveBeenLastCalledWith(true);
  });

  it('staff sees no composer', async () => {
    renderSheet({ readOnly: true });
    fireEvent.click(await screen.findByRole('radio', { name: 'Comentários' }));
    expect(screen.getByText('Pode ser amanhã?')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(mSubmit).not.toHaveBeenCalled();
  });
});
