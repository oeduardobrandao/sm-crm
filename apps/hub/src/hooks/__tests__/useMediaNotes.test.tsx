import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubMediaNote, HubPost } from '../../types';

vi.mock('../../services/mediaNotes', () => ({
  createMediaNote: vi.fn(),
  replyMediaNote: vi.fn(),
}));

import { createMediaNote, replyMediaNote } from '../../services/mediaNotes';
import { useMediaNotes } from '../useMediaNotes';

const post = {
  id: 7,
  status: 'enviado_cliente',
  em_producao: null,
  media: [],
} as unknown as HubPost;
const notes = [
  { id: 1, post_id: 7, status: 'open' },
  { id: 2, post_id: 7, status: 'resolved' },
  { id: 3, post_id: 8, status: 'open' },
] as HubMediaNote[];

function setup(over: { readOnly?: boolean; post?: HubPost } = {}) {
  const onChanged = vi.fn();
  const hook = renderHook(() =>
    useMediaNotes({
      token: 'tok',
      post: over.post ?? post,
      allNotes: notes,
      readOnly: over.readOnly ?? false,
      onChanged,
    }),
  );
  return { ...hook, onChanged };
}

describe('useMediaNotes', () => {
  beforeEach(() => vi.clearAllMocks());

  it('filters notes to the post and counts the open ones', () => {
    const { result } = setup();
    expect(result.current.notes.map((n) => n.id)).toEqual([1, 2]);
    expect(result.current.openCount).toBe(1);
  });

  it('is writable unless staff or the status blocks it', () => {
    expect(setup().result.current.writable).toBe(true);
    expect(setup({ readOnly: true }).result.current.writable).toBe(false);
    const draft = { ...post, status: 'rascunho' } as HubPost;
    expect(setup({ post: draft }).result.current.writable).toBe(false);
  });

  it('write sends post_id and calls onChanged after it resolves', async () => {
    vi.mocked(createMediaNote).mockResolvedValue({ ok: true, note_id: 1 });
    const { result, onChanged } = setup();
    await act(() => result.current.write({ link_id: 10, body: 'oi', x: 0.1, y: 0.2 }));
    expect(createMediaNote).toHaveBeenCalledWith('tok', {
      post_id: 7,
      link_id: 10,
      body: 'oi',
      x: 0.1,
      y: 0.2,
    });
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('write rejection propagates without calling onChanged', async () => {
    vi.mocked(createMediaNote).mockRejectedValue(new Error('boom'));
    const { result, onChanged } = setup();
    await expect(act(() => result.current.write({ link_id: 10, body: 'x' }))).rejects.toThrow(
      'boom',
    );
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('reply calls the service then onChanged', async () => {
    vi.mocked(replyMediaNote).mockResolvedValue({ ok: true, reply_id: 1 });
    const { result, onChanged } = setup();
    await act(() => result.current.reply(1, 'resposta'));
    expect(replyMediaNote).toHaveBeenCalledWith('tok', 1, 'resposta');
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('reply rejection propagates without calling onChanged', async () => {
    vi.mocked(replyMediaNote).mockRejectedValue(new Error('nope'));
    const { result, onChanged } = setup();
    await expect(act(() => result.current.reply(1, 'x'))).rejects.toThrow('nope');
    expect(onChanged).not.toHaveBeenCalled();
  });
});
