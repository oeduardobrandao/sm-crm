import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../api', () => ({
  retryBriefingTranscription: vi.fn(),
  deleteBriefingAudio: vi.fn(),
}));
vi.mock('../../services/briefingAudio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/briefingAudio')>()),
  uploadBriefingAudio: vi.fn(),
}));
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: vi.fn() }));

import { useUnsavedWork } from '@mesaas/app-lifecycle';
import { deleteBriefingAudio, retryBriefingTranscription } from '../../api';
import { uploadBriefingAudio } from '../../services/briefingAudio';
import type { BriefingAudio, BriefingQuestion } from '../../types';
import { useBriefingAnswer } from '../useBriefingAnswer';

const messages = {
  saveTextError: 'save-text-error',
  uploadFailed: 'upload-failed',
  transcribeFailed: 'transcribe-failed',
  removeFailed: 'remove-failed',
};

const audio: BriefingAudio = {
  url: 'https://x/a.webm',
  mime: 'audio/webm',
  duration_seconds: 4,
  transcription_status: 'failed',
  recorded_at: null,
};

function question(over: Partial<BriefingQuestion> = {}): BriefingQuestion {
  return {
    id: 'q1',
    question: 'Marca?',
    answer: '',
    section: null,
    display_order: 0,
    audio: null,
    ...over,
  };
}

function deferred<T = void>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type Props = {
  q: BriefingQuestion;
  readOnly?: boolean;
  onSave: (answer: string, signal: AbortSignal) => Promise<void>;
  onAudioChanged?: () => void;
};

function setup(props: Props) {
  return renderHook(
    (p: Props) =>
      useBriefingAnswer({
        token: 'tok',
        question: p.q,
        readOnly: p.readOnly ?? false,
        onSave: p.onSave,
        onAudioChanged: p.onAudioChanged ?? (() => {}),
        messages,
      }),
    { initialProps: props },
  );
}

const lastUnsaved = () => vi.mocked(useUnsavedWork).mock.calls.at(-1)?.[0];

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('useBriefingAnswer: text saves', () => {
  it('debounces the save by 800 ms and goes saving, saved, idle', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const r = setup({ q: question(), onSave });
    act(() => r.result.current.change('Olá'));
    expect(r.result.current.answer).toBe('Olá');
    expect(r.result.current.status).toBe('saving');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(799);
    });
    expect(onSave).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(onSave).toHaveBeenCalledWith('Olá', expect.any(AbortSignal));
    expect(r.result.current.status).toBe('saved');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(r.result.current.status).toBe('idle');
  });

  it('a failed save shows the error status', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('x'));
    const r = setup({ q: question(), onSave });
    act(() => r.result.current.change('Olá'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(r.result.current.status).toBe('error');
  });

  it('read-only ignores change', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const r = setup({ q: question({ answer: 'orig' }), onSave, readOnly: true });
    act(() => r.result.current.change('novo'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(r.result.current.answer).toBe('orig');
    expect(r.result.current.status).toBe('idle');
    expect(onSave).not.toHaveBeenCalled();
  });

  // Review Focus 2.
  it('a slow save superseded by a newer edit is aborted and never overwrites status or text', async () => {
    const first = deferred();
    const second = deferred();
    const onSave = vi
      .fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);
    const r = setup({ q: question(), onSave });

    act(() => r.result.current.change('a'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    const firstSignal = onSave.mock.calls[0][1] as AbortSignal;
    act(() => r.result.current.change('ab'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(firstSignal.aborted).toBe(true);
    expect(onSave).toHaveBeenLastCalledWith('ab', expect.any(AbortSignal));

    await act(async () => {
      second.reject(new Error('net'));
    });
    expect(r.result.current.status).toBe('error');
    await act(async () => {
      first.resolve();
    });
    expect(r.result.current.status).toBe('error');
    expect(r.result.current.answer).toBe('ab');
  });

  // Review Focus 4: the web has no unmount cleanup, so the pending debounce still fires.
  it('unmounting with a pending debounce still saves the latest text', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const r = setup({ q: question(), onSave });
    act(() => r.result.current.change('a'));
    act(() => r.result.current.change('ab'));
    r.unmount();
    expect(onSave).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith('ab', expect.any(AbortSignal));
  });
});

describe('useBriefingAnswer: pending text before an audio action (Review Focus 1)', () => {
  it('recording flushes the pending text before uploading', async () => {
    const order: string[] = [];
    const onSave = vi.fn(async (value: string) => {
      order.push(`save:${value}`);
    });
    vi.mocked(uploadBriefingAudio).mockImplementation(async () => {
      order.push('upload');
      return { ok: true, answer: 'typed + transcript', transcript: 't', audio };
    });
    const onAudioChanged = vi.fn();
    const r = setup({ q: question(), onSave, onAudioChanged });
    act(() => r.result.current.change('typed'));
    await act(async () => {
      await r.result.current.recorded(new Blob(['x']), 'audio/webm', 3);
    });
    expect(order).toEqual(['save:typed', 'upload']);
    expect(r.result.current.answer).toBe('typed + transcript');
    expect(r.result.current.audio).toEqual(audio);
    expect(onAudioChanged).toHaveBeenCalled();
    // The flushed debounce never fires a second save.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('a failed flush stops the recording, shows saveTextError and rejects', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('x'));
    const r = setup({ q: question(), onSave });
    act(() => r.result.current.change('typed'));
    let error: unknown;
    await act(async () => {
      await r.result.current.recorded(new Blob(['x']), 'audio/webm', 3).catch((e) => {
        error = e;
      });
    });
    expect((error as Error).message).toBe('save-text-error');
    expect(uploadBriefingAudio).not.toHaveBeenCalled();
    expect(r.result.current.audioError).toBe('save-text-error');
    expect(r.result.current.status).toBe('error');
    expect(r.result.current.phase).toBe('idle');
    expect(r.result.current.locked).toBe(false);
  });

  it('a failed flush stops the retry and shows saveTextError', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('x'));
    const r = setup({ q: question({ audio }), onSave });
    act(() => r.result.current.change('typed'));
    await act(async () => {
      await r.result.current.retry();
    });
    expect(retryBriefingTranscription).not.toHaveBeenCalled();
    expect(r.result.current.audioError).toBe('save-text-error');
    expect(r.result.current.busyAction).toBeNull();
  });

  it('retry flushes the pending text before transcribing', async () => {
    const order: string[] = [];
    const onSave = vi.fn(async (value: string) => {
      order.push(`save:${value}`);
    });
    vi.mocked(retryBriefingTranscription).mockImplementation(async () => {
      order.push('retry');
      return {
        ok: true,
        answer: 'typed Novo',
        transcript: 'Novo',
        audio: { ...audio, transcription_status: 'done' },
      };
    });
    const r = setup({ q: question({ audio }), onSave });
    act(() => r.result.current.change('typed'));
    await act(async () => {
      await r.result.current.retry();
    });
    expect(order).toEqual(['save:typed', 'retry']);
    expect(r.result.current.answer).toBe('typed Novo');
    expect(r.result.current.transcription).toBe('done');
  });
});

describe('useBriefingAnswer: server refetches (Review Focus 3)', () => {
  it('a refetch while typing does not replace the field', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const r = setup({ q: question({ answer: 'old' }), onSave });
    act(() => r.result.current.change('typing'));
    r.rerender({ q: question({ answer: 'server' }), onSave });
    expect(r.result.current.answer).toBe('typing');
  });

  it('a refetch after a failed upload that landed brings the server text and audio', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onAudioChanged = vi.fn();
    vi.mocked(uploadBriefingAudio).mockRejectedValue(new Error('network'));
    const r = setup({ q: question({ answer: 'old' }), onSave, onAudioChanged });
    await act(async () => {
      await r.result.current.recorded(new Blob(['x']), 'audio/webm', 3).catch(() => {});
    });
    expect(onAudioChanged).toHaveBeenCalled();
    expect(r.result.current.audioError).toBe('upload-failed');
    r.rerender({
      q: question({ answer: 'old transcript', audio: { ...audio, transcription_status: 'done' } }),
      onSave,
      onAudioChanged,
    });
    expect(r.result.current.answer).toBe('old transcript');
    expect(r.result.current.transcription).toBe('done');
  });
});

describe('useBriefingAnswer: audio state', () => {
  it('is locked during the upload', async () => {
    const upload = deferred<never>();
    vi.mocked(uploadBriefingAudio).mockImplementation(() => upload.promise);
    const r = setup({ q: question(), onSave: vi.fn().mockResolvedValue(undefined) });
    let pending!: Promise<void>;
    await act(async () => {
      pending = r.result.current.recorded(new Blob(['x']), 'audio/webm', 3);
    });
    expect(r.result.current.phase).toBe('uploading');
    expect(r.result.current.locked).toBe(true);
    expect(lastUnsaved()).toBe(true);
    await act(async () => {
      upload.resolve({ ok: true, answer: null, transcript: null, audio } as never);
      await pending;
    });
    expect(r.result.current.locked).toBe(false);
    expect(r.result.current.phase).toBe('idle');
  });

  it('is locked during the retry', async () => {
    const res = deferred<never>();
    vi.mocked(retryBriefingTranscription).mockImplementation(() => res.promise);
    const r = setup({ q: question({ audio }), onSave: vi.fn() });
    let pending!: Promise<void>;
    await act(async () => {
      pending = r.result.current.retry();
    });
    expect(r.result.current.busyAction).toBe('retry');
    expect(r.result.current.locked).toBe(true);
    await act(async () => {
      res.reject(new Error('x'));
      await pending;
    });
    expect(r.result.current.audioError).toBe('transcribe-failed');
    expect(r.result.current.locked).toBe(false);
  });

  it('remove clears the audio and calls onAudioChanged', async () => {
    vi.mocked(deleteBriefingAudio).mockResolvedValue({ ok: true } as never);
    const onAudioChanged = vi.fn();
    const r = setup({ q: question({ audio }), onSave: vi.fn(), onAudioChanged });
    expect(r.result.current.transcription).toBe('failed');
    await act(async () => {
      await r.result.current.remove();
    });
    expect(deleteBriefingAudio).toHaveBeenCalledWith('tok', 'q1');
    expect(r.result.current.audio).toBeNull();
    expect(r.result.current.transcription).toBeNull();
    expect(onAudioChanged).toHaveBeenCalled();
    expect(r.result.current.busyAction).toBeNull();
  });

  it('a failed remove keeps the audio and shows removeFailed', async () => {
    vi.mocked(deleteBriefingAudio).mockRejectedValue(new Error('x'));
    const r = setup({ q: question({ audio }), onSave: vi.fn() });
    await act(async () => {
      await r.result.current.remove();
    });
    expect(r.result.current.audio).toEqual(audio);
    expect(r.result.current.audioError).toBe('remove-failed');
  });

  it('maps a pending transcription', () => {
    const r = setup({
      q: question({ audio: { ...audio, transcription_status: 'pending' } }),
      onSave: vi.fn(),
    });
    expect(r.result.current.transcription).toBe('pending');
  });
});

describe('useBriefingAnswer: unsaved work', () => {
  it('a pending save alone keeps unsaved work true, even with the text back to the server value', async () => {
    const save = deferred();
    const onSave = vi.fn(() => save.promise);
    const r = setup({ q: question({ answer: 'orig' }), onSave });
    act(() => r.result.current.change('orig x'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    act(() => r.result.current.change('orig'));
    expect(r.result.current.answer).toBe('orig');
    expect(r.result.current.status).toBe('saving');
    expect(lastUnsaved()).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    // The second save is still pending: the first was superseded, the second never resolved.
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(lastUnsaved()).toBe(true);
    await act(async () => {
      save.resolve();
    });
    expect(r.result.current.status).toBe('saved');
    expect(lastUnsaved()).toBe(false);
  });

  it('reports true while dirty or saving, false once the server text matches', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const r = setup({ q: question({ answer: '' }), onSave });
    expect(lastUnsaved()).toBe(false);
    act(() => r.result.current.change('x'));
    expect(lastUnsaved()).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    // Saved, but the question still holds the old answer until the refetch.
    expect(lastUnsaved()).toBe(true);
    r.rerender({ q: question({ answer: 'x' }), onSave });
    expect(lastUnsaved()).toBe(false);
  });
});
