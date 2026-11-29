import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HubContext } from '../../HubContext';
import { submitEditSuggestion } from '../../api';
import type { HubPost } from '../../types';
import { resetEditSuggestionFailuresForTests, useEditSuggestion } from '../useEditSuggestion';

vi.mock('../../api', () => ({ submitEditSuggestion: vi.fn() }));
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: () => undefined }));

const mockedSubmit = vi.mocked(submitEditSuggestion);

const post = {
  id: 5103,
  titulo: 'Roteiro',
  tipo: 'reels',
  status: 'enviado_cliente',
  ordem: 1,
  conteudo: { type: 'doc', content: [] },
  conteudo_plain: 'original',
  ig_caption: 'legenda original',
  scheduled_at: '2026-04-28T10:00:00.000Z',
  workflow_id: 42,
  workflow_titulo: 'Editorial',
  media: [],
  cover_media: null,
} as unknown as HubPost;

const touch = { fields: ['legenda'], bases: { ig_caption: 'legenda original' } } as never;

function wrapperFor(readOnly: boolean) {
  return ({ children }: { children: ReactNode }) => (
    <HubContext.Provider value={{ readOnly } as never}>{children}</HubContext.Provider>
  );
}

describe('useEditSuggestion in read-only mode', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockedSubmit.mockReset();
    resetEditSuggestionFailuresForTests();
  });
  afterEach(() => vi.useRealTimers());

  it('is not editable and never calls the API even when the setter is invoked', async () => {
    const { result } = renderHook(() => useEditSuggestion({ token: 't', post, onSaved: vi.fn() }), {
      wrapper: wrapperFor(true),
    });
    expect(result.current.isEditable).toBe(false);
    act(() => {
      result.current.saveSuggestion(null, 'novo', 'legenda nova', touch);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(mockedSubmit).not.toHaveBeenCalled();
    expect(result.current.dirty).toBe(false);
    expect(result.current.saveState).toBe('idle');
  });

  it("keeps today's behaviour for the client (editable, saves after the debounce)", async () => {
    mockedSubmit.mockResolvedValue({ pending_suggestion: null } as never);
    const { result } = renderHook(() => useEditSuggestion({ token: 't', post, onSaved: vi.fn() }), {
      wrapper: wrapperFor(false),
    });
    expect(result.current.isEditable).toBe(true);
    act(() => {
      result.current.saveSuggestion(null, 'novo', 'legenda nova', touch);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(mockedSubmit).toHaveBeenCalledTimes(1);
  });
});
