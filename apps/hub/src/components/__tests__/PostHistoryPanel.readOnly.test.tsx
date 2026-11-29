import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PostHistoryPanel } from '../PostHistoryPanel';
import { HubContext } from '../../HubContext';
import { fetchPostHistory, submitApproval } from '../../api';
import type { HubPost } from '../../types';

vi.mock('../../api', () => ({
  fetchPostHistory: vi.fn(),
  submitApproval: vi.fn(),
}));

const post = {
  id: 7,
  titulo: 'Campanha',
  tipo: 'feed',
  status: 'correcao_cliente',
  ordem: 1,
  conteudo: null,
  conteudo_plain: 'texto',
  scheduled_at: null,
  ig_caption: 'legenda',
  workflow_id: 1,
  workflow_titulo: 'Editorial',
  media: [],
  cover_media: null,
  pending_suggestion: null,
  suggestion_rejected_at: null,
} as unknown as HubPost;

function renderPanel(readOnly: boolean) {
  return render(
    <HubContext.Provider value={{ readOnly } as never}>
      <PostHistoryPanel post={post} token="tok" approvals={[]} embedded />
    </HubContext.Provider>,
  );
}

const PLACEHOLDER = 'Escreva um comentário sobre este post';

describe('PostHistoryPanel in read-only mode', () => {
  beforeEach(() => {
    vi.mocked(fetchPostHistory).mockReset();
    vi.mocked(submitApproval).mockReset();
    vi.mocked(fetchPostHistory).mockResolvedValue({ events: [], approvals: [] });
  });

  it('reads the history but offers no comment composer', async () => {
    renderPanel(true);
    await waitFor(() => expect(fetchPostHistory).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole('tab', { name: 'Comentários' }));
    expect(screen.queryByPlaceholderText(PLACEHOLDER)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar' })).not.toBeInTheDocument();
    expect(submitApproval).not.toHaveBeenCalled();
  });

  it('keeps the composer for the client', async () => {
    renderPanel(false);
    await waitFor(() => expect(fetchPostHistory).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole('tab', { name: 'Comentários' }));
    expect(await screen.findByPlaceholderText(PLACEHOLDER)).toBeInTheDocument();
  });
});
