import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { InstagramGridPreview } from '../InstagramGridPreview';
import { HubContext } from '../../HubContext';
import { reorderPostSchedules } from '../../api';
import type { HubPost, InstagramFeedProfile } from '../../types';

vi.mock('../../api', () => ({
  fetchInstagramFeed: vi.fn(),
  reorderPostSchedules: vi.fn().mockResolvedValue({ ok: true, updated: 2 }),
}));

const mockedReorder = vi.mocked(reorderPostSchedules);

function makePost(overrides: Partial<HubPost> = {}): HubPost {
  return {
    id: 7,
    titulo: 'Post Teste',
    tipo: 'feed',
    status: 'enviado_cliente',
    ordem: 1,
    conteudo_plain: 'Legenda',
    scheduled_at: '2026-04-22T10:00:00.000Z',
    workflow_id: 42,
    workflow_titulo: 'Editorial',
    media: [],
    cover_media: null,
    ...overrides,
  };
}

const profile: InstagramFeedProfile = {
  username: 'studio_marca',
  profilePictureUrl: null,
  followerCount: 1,
  followingCount: 1,
  mediaCount: 1,
};

function renderGrid(readOnly: boolean) {
  return render(
    <HubContext.Provider value={{ readOnly } as never}>
      <InstagramGridPreview
        selectedPosts={[
          makePost({ id: 1, scheduled_at: '2026-05-02T10:00:00.000Z' }),
          makePost({ id: 2, scheduled_at: '2026-05-01T10:00:00.000Z' }),
        ]}
        feedProfile={profile}
        livePosts={[]}
        token="tok"
        onClose={vi.fn()}
      />
    </HubContext.Provider>,
  );
}

function swapFirstTwo() {
  const cells = document.body.querySelectorAll('[data-grid-idx]');
  fireEvent.dragStart(cells[0]);
  fireEvent.dragOver(cells[1]);
  fireEvent.drop(cells[1]);
}

describe('InstagramGridPreview in read-only mode', () => {
  it('reads like the client grid but does not let a team member drag to reschedule', () => {
    mockedReorder.mockClear();
    renderGrid(true);
    const cells = document.body.querySelectorAll('[data-grid-idx]');
    expect(cells.length).toBeGreaterThanOrEqual(2);
    expect(cells[0].getAttribute('draggable')).toBe('false');
    // Reads like the client's grid: scheduled-date badge, no lock on a movable tile.
    expect(cells[0].querySelector('.igp-date')).not.toBeNull();
    expect(cells[0].querySelector('.igp-lock')).toBeNull();
    swapFirstTwo();
    expect(screen.queryByRole('button', { name: /salvar agendamento/i })).not.toBeInTheDocument();
    expect(mockedReorder).not.toHaveBeenCalled();
  });

  it('still lets the client drag (movable tiles are draggable)', () => {
    renderGrid(false);
    const cells = document.body.querySelectorAll('[data-grid-idx]');
    expect(cells[0].getAttribute('draggable')).toBe('true');
  });
});
