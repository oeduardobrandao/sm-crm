import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePostApproval } from '../usePostApproval';
import { submitApproval } from '../../api';
import type { HubPost } from '../../types';

vi.mock('../../api', () => ({
  submitApproval: vi.fn(),
}));

const mockedSubmit = vi.mocked(submitApproval);

function makePost(overrides: Partial<HubPost> = {}): HubPost {
  return {
    id: 42,
    titulo: 'Post',
    tipo: 'feed',
    status: 'enviado_cliente',
    ordem: 1,
    conteudo: null,
    conteudo_plain: 'corpo',
    ig_caption: 'legenda',
    scheduled_at: null,
    workflow_id: null,
    workflow_titulo: null,
    media: [],
    cover_media: null,
    pending_suggestion: null,
    suggestion_rejected_at: null,
    ...overrides,
  } as HubPost;
}

function setup(confirm: (m: string) => boolean = () => true) {
  const calls: string[] = [];
  const refs = { refresh: vi.fn(() => calls.push('refresh')) };
  const onConfirmed = vi.fn(() => calls.push('confirmed'));
  const onNoLongerPending = vi.fn(() => calls.push('noLongerPending'));
  const confirmSpy = vi.fn(confirm);
  const post = makePost();
  const hook = renderHook(() =>
    usePostApproval({
      token: 'tok',
      post,
      refs,
      onConfirmed,
      onNoLongerPending,
      confirm: confirmSpy,
    }),
  );
  return { hook, calls, refs, onConfirmed, onNoLongerPending, confirmSpy, post };
}

describe('usePostApproval', () => {
  beforeEach(() => {
    mockedSubmit.mockReset();
  });

  it('approves: submitApproval, then refs.refresh, then onConfirmed with the flash', async () => {
    const { hook, calls, onConfirmed, post } = setup();
    mockedSubmit.mockImplementation(async () => {
      calls.push('submit');
      return {};
    });
    let ok: boolean | undefined;
    await act(async () => {
      ok = await hook.result.current.submit('aprovado', '', null);
    });
    expect(ok).toBe(true);
    expect(mockedSubmit).toHaveBeenCalledWith('tok', 42, 'aprovado', undefined);
    expect(calls).toEqual(['submit', 'refresh', 'confirmed']);
    expect(onConfirmed).toHaveBeenCalledWith(post, 'approved');
    expect(hook.result.current.submitting).toBe(false);
    expect(hook.result.current.error).toBeNull();
  });

  it('reports a scheduled approval', async () => {
    const { hook, onConfirmed, post } = setup();
    mockedSubmit.mockResolvedValue({ scheduled: true });
    await act(async () => {
      await hook.result.current.submit('aprovado', '', null);
    });
    expect(onConfirmed).toHaveBeenCalledWith(post, 'approvedScheduled');
  });

  it('sends a correction with reason and reference ids', async () => {
    const { hook, onConfirmed, post } = setup();
    mockedSubmit.mockResolvedValue({});
    await act(async () => {
      await hook.result.current.submit('correcao', 'mude a cor', 'visual' as never, [7, 8]);
    });
    expect(mockedSubmit).toHaveBeenCalledWith(
      'tok',
      42,
      'correcao',
      'mude a cor',
      'visual',
      [7, 8],
    );
    expect(onConfirmed).toHaveBeenCalledWith(post, 'correctionSent');
  });

  it('keeps the old five-argument shape when no reference is staged', async () => {
    const { hook } = setup();
    mockedSubmit.mockResolvedValue({});
    await act(async () => {
      await hook.result.current.submit('correcao', 'texto', null);
    });
    expect(mockedSubmit.mock.calls[0]).toEqual(['tok', 42, 'correcao', 'texto', undefined]);
  });

  it('no longer pending: sets the server message and calls onNoLongerPending', async () => {
    const { hook, onConfirmed, onNoLongerPending, refs } = setup();
    mockedSubmit.mockRejectedValue(new Error('Post não está mais aguardando aprovação.'));
    let ok: boolean | undefined;
    await act(async () => {
      ok = await hook.result.current.submit('aprovado', '', null);
    });
    expect(ok).toBe(false);
    expect(onNoLongerPending).toHaveBeenCalledTimes(1);
    expect(onConfirmed).not.toHaveBeenCalled();
    expect(refs.refresh).not.toHaveBeenCalled();
    expect(hook.result.current.error).toBe('Post não está mais aguardando aprovação.');
  });

  it('other failures: generic error, no onNoLongerPending', async () => {
    const { hook, onNoLongerPending } = setup();
    mockedSubmit.mockRejectedValue(new Error('boom'));
    await act(async () => {
      await hook.result.current.submit('aprovado', '', null);
    });
    expect(onNoLongerPending).not.toHaveBeenCalled();
    expect(hook.result.current.error).toBe('Não foi possível enviar. Tente novamente.');
  });

  it('confirm false sends nothing', async () => {
    const { hook, confirmSpy, onConfirmed } = setup(() => false);
    let ok: boolean | undefined;
    await act(async () => {
      ok = await hook.result.current.submit('aprovado', '', null);
    });
    expect(ok).toBe(false);
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy.mock.calls[0][0]).toEqual(expect.any(String));
    expect(mockedSubmit).not.toHaveBeenCalled();
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('asks confirm synchronously, before the request', () => {
    const order: string[] = [];
    const { hook } = setup(() => {
      order.push('confirm');
      return true;
    });
    mockedSubmit.mockImplementation(async () => {
      order.push('submit');
      return {};
    });
    let p: Promise<boolean> | undefined;
    act(() => {
      p = hook.result.current.submit('aprovado', '', null);
    });
    // Both ran before any await resolved.
    expect(order).toEqual(['confirm', 'submit']);
    return act(async () => {
      await p;
    });
  });

  it('is submitting while the request is in flight and ignores a second submit', async () => {
    const { hook } = setup();
    let resolve!: (v: { scheduled?: boolean }) => void;
    mockedSubmit.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    let first: Promise<boolean> | undefined;
    act(() => {
      first = hook.result.current.submit('aprovado', '', null);
    });
    expect(hook.result.current.submitting).toBe(true);
    let second: boolean | undefined;
    await act(async () => {
      second = await hook.result.current.submit('aprovado', '', null);
    });
    expect(second).toBe(false);
    expect(mockedSubmit).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve({});
      await first;
    });
    expect(hook.result.current.submitting).toBe(false);
  });
});
