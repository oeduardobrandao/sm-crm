import { describe, expect, it } from 'vitest';
import type { HubMediaNote, HubPost } from '../../types';
import { firstOpenNoteIndex, slideNoteAbility } from '../mediaNotes';

function post(over: Partial<HubPost> = {}, media: Array<Record<string, unknown>> = []): HubPost {
  return {
    id: 1,
    status: 'enviado_cliente',
    em_producao: null,
    media: media.length
      ? media
      : [
          { id: 10, kind: 'image', media_lost_at: null },
          { id: 11, kind: 'video', media_lost_at: null },
        ],
    ...over,
  } as unknown as HubPost;
}

function note(over: Partial<HubMediaNote>): HubMediaNote {
  return {
    id: 1,
    post_id: 1,
    media_kind: 'image',
    link_id: 10,
    slide_index: 0,
    is_previous_version: false,
    status: 'open',
    ...over,
  } as HubMediaNote;
}

describe('slideNoteAbility', () => {
  it('allows a pin on an image slide and a moment on a video slide', () => {
    expect(slideNoteAbility(post(), 0, false)).toEqual({ pin: true, moment: false });
    expect(slideNoteAbility(post(), 1, false)).toEqual({ pin: false, moment: true });
  });

  it('allows nothing for a lost file', () => {
    const p = post({}, [{ id: 10, kind: 'image', media_lost_at: '2026-01-01' }]);
    expect(slideNoteAbility(p, 0, false)).toEqual({ pin: false, moment: false });
  });

  it('allows nothing for staff', () => {
    expect(slideNoteAbility(post(), 0, true)).toEqual({ pin: false, moment: false });
    expect(slideNoteAbility(post(), 1, true)).toEqual({ pin: false, moment: false });
  });

  it('allows nothing in a non-writable status', () => {
    expect(slideNoteAbility(post({ status: 'rascunho' }), 0, false)).toEqual({
      pin: false,
      moment: false,
    });
  });

  it('allows nothing while the post is em_producao', () => {
    const p = post({ em_producao: 'internal' as HubPost['em_producao'] });
    expect(slideNoteAbility(p, 0, false)).toEqual({ pin: false, moment: false });
  });

  it('allows nothing for an out-of-range slide', () => {
    expect(slideNoteAbility(post(), 5, false)).toEqual({ pin: false, moment: false });
  });
});

describe('firstOpenNoteIndex', () => {
  it('returns 0 with no notes', () => {
    expect(firstOpenNoteIndex(post(), [])).toBe(0);
  });

  it('returns the first slide that has an open note', () => {
    expect(firstOpenNoteIndex(post(), [note({ link_id: 11 })])).toBe(1);
  });

  it('ignores resolved, previous-version and other-post notes', () => {
    const notes = [
      note({ id: 1, link_id: 11, status: 'resolved' }),
      note({ id: 2, link_id: null, is_previous_version: true }),
      note({ id: 3, link_id: 11, post_id: 99 }),
    ];
    expect(firstOpenNoteIndex(post(), notes)).toBe(0);
  });

  it('picks the lowest slide index among several open notes', () => {
    const notes = [note({ id: 1, link_id: 11 }), note({ id: 2, link_id: 10 })];
    expect(firstOpenNoteIndex(post(), notes)).toBe(0);
    expect(firstOpenNoteIndex(post(), [note({ id: 1, link_id: 11 })])).toBe(1);
  });
});
