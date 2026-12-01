import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_POST_FILTERS } from '../../../../lib/postFilters';
import { clearPostagensViews, readPostagensView, savePostagensView } from '../viewState';

describe('postagens viewState', () => {
  beforeEach(() => clearPostagensViews());

  it('returns null for a token that never saved', () => {
    expect(readPostagensView('a')).toBeNull();
  });

  it('round-trips a view per token', () => {
    const view = {
      filters: { status: 'aprovado_cliente' as const, month: '2026-10', media: 'with' as const },
      scrollY: 480,
      startedCursor: 'c|0',
    };
    savePostagensView('a', view);
    expect(readPostagensView('a')).toEqual(view);
  });

  it('does not leak between tokens and the last save wins', () => {
    savePostagensView('a', { filters: DEFAULT_POST_FILTERS, scrollY: 10, startedCursor: null });
    savePostagensView('b', {
      filters: { ...DEFAULT_POST_FILTERS, media: 'without' },
      scrollY: 99,
      startedCursor: 'x',
    });
    savePostagensView('a', { filters: DEFAULT_POST_FILTERS, scrollY: 20, startedCursor: null });
    expect(readPostagensView('a')?.scrollY).toBe(20);
    expect(readPostagensView('b')).toEqual({
      filters: { ...DEFAULT_POST_FILTERS, media: 'without' },
      scrollY: 99,
      startedCursor: 'x',
    });
  });

  it('stores a copy, so mutating the saved object does not change the store', () => {
    const filters = { ...DEFAULT_POST_FILTERS };
    savePostagensView('a', { filters, scrollY: 0, startedCursor: null });
    filters.status = 'aprovado_cliente';
    expect(readPostagensView('a')?.filters.status).toBe('all');
  });

  it('clearPostagensViews empties every token', () => {
    savePostagensView('a', { filters: DEFAULT_POST_FILTERS, scrollY: 1, startedCursor: null });
    clearPostagensViews();
    expect(readPostagensView('a')).toBeNull();
  });
});
