import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MediaNotesList } from '../MediaNotesList';
import { HubContext } from '../../../../HubContext';
import type { HubMediaNote } from '../../../../types';

const note: HubMediaNote = {
  id: 1,
  post_id: 10,
  media_kind: 'image',
  link_id: 100,
  slide_index: 2,
  is_previous_version: false,
  t_seconds: null,
  x: 0.4,
  y: 0.4,
  author: 'client',
  author_name: null,
  body: 'Trocar a cor',
  status: 'open',
  resolved_at: null,
  created_at: '2026-10-23T00:00:00Z',
  replies: [],
};

function renderList(readOnly: boolean) {
  const onReply = vi.fn().mockResolvedValue(undefined);
  render(
    <HubContext.Provider value={{ readOnly } as never}>
      <MediaNotesList notes={[note]} canReply onJump={vi.fn()} onReply={onReply} />
    </HubContext.Provider>,
  );
  return { onReply };
}

describe('MediaNotesList in read-only mode', () => {
  it('shows the existing notes but no reply field', () => {
    const { onReply } = renderList(true);
    expect(screen.getByText('Trocar a cor')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(onReply).not.toHaveBeenCalled();
  });

  it('keeps the reply field for the client', () => {
    renderList(false);
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });
});
