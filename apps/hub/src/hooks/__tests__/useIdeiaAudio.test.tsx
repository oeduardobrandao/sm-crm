import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubIdeia } from '../../types';

const support = vi.hoisted(() => ({ value: true }));

vi.mock('../../api', () => ({
  retryIdeiaTranscription: vi.fn(),
  deleteIdeiaAudio: vi.fn(),
}));
vi.mock('../../services/ideiaAudio', () => ({ uploadIdeiaAudio: vi.fn() }));
vi.mock('@mesaas/ui/AudioRecorder', () => ({
  isRecordingSupported: () => support.value,
}));

import { deleteIdeiaAudio, retryIdeiaTranscription } from '../../api';
import { uploadIdeiaAudio } from '../../services/ideiaAudio';
import { useIdeiaAudio } from '../useIdeiaAudio';

const mockedUpload = vi.mocked(uploadIdeiaAudio);
const mockedRetry = vi.mocked(retryIdeiaTranscription);
const mockedDelete = vi.mocked(deleteIdeiaAudio);

function ideia(audio: HubIdeia['audio'] = null): HubIdeia {
  return {
    id: 'i1',
    titulo: 'T',
    descricao: 'D',
    links: [],
    tipo: 'ideia',
    status: 'nova',
    comentario_agencia: null,
    comentario_autor_id: null,
    comentario_at: null,
    comentario_autor: null,
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
    ideia_reactions: [],
    images: [],
    origem: 'cliente',
    audio,
  };
}

function audio(status: 'pending' | 'done' | 'failed' | null): HubIdeia['audio'] {
  return {
    url: 'https://get/a.webm',
    mime: 'audio/webm',
    duration_seconds: 4,
    transcription_status: status,
    transcript: null,
  } as HubIdeia['audio'];
}

function setup(over: { ideia?: HubIdeia; canWrite?: boolean; audioEnabled?: boolean } = {}) {
  const onChanged = vi.fn();
  const hook = renderHook(() =>
    useIdeiaAudio({
      token: 'tok',
      ideia: over.ideia ?? ideia(),
      canWrite: over.canWrite ?? true,
      audioEnabled: over.audioEnabled ?? true,
      onChanged,
    }),
  );
  return { hook, onChanged };
}

beforeEach(() => {
  vi.clearAllMocks();
  support.value = true;
  mockedRetry.mockResolvedValue({ ok: true } as never);
  mockedDelete.mockResolvedValue({ ok: true } as never);
});

describe('useIdeiaAudio, flags', () => {
  it('showRecorder needs write, feature and browser support', () => {
    expect(setup().hook.result.current.showRecorder).toBe(true);
    expect(setup({ canWrite: false }).hook.result.current.showRecorder).toBe(false);
    expect(setup({ audioEnabled: false }).hook.result.current.showRecorder).toBe(false);
    support.value = false;
    expect(setup().hook.result.current.showRecorder).toBe(false);
  });

  it('canRetry only for a failed transcription (with write and feature)', () => {
    expect(setup({ ideia: ideia(audio('failed')) }).hook.result.current.canRetry).toBe(true);
    expect(setup({ ideia: ideia(audio('pending')) }).hook.result.current.canRetry).toBe(false);
    expect(setup({ ideia: ideia(audio('done')) }).hook.result.current.canRetry).toBe(false);
    expect(
      setup({ ideia: ideia(audio('failed')), audioEnabled: false }).hook.result.current.canRetry,
    ).toBe(false);
    expect(
      setup({ ideia: ideia(audio('failed')), canWrite: false }).hook.result.current.canRetry,
    ).toBe(false);
  });

  it('canRemove needs write and an audio, regardless of the feature', () => {
    expect(
      setup({ ideia: ideia(audio('done')), audioEnabled: false }).hook.result.current.canRemove,
    ).toBe(true);
    expect(setup().hook.result.current.canRemove).toBe(false);
    expect(
      setup({ ideia: ideia(audio('done')), canWrite: false }).hook.result.current.canRemove,
    ).toBe(false);
  });
});

describe('useIdeiaAudio, actions', () => {
  it('recorded uploads, stops recording and calls onChanged', async () => {
    mockedUpload.mockResolvedValue({ ok: true, transcript: null, audio: null } as never);
    const { hook, onChanged } = setup({ ideia: ideia(audio('done')) });
    act(() => hook.result.current.setRecording(true));
    expect(hook.result.current.recording).toBe(true);

    await act(async () => {
      await hook.result.current.recorded(new Blob(['a']), 'audio/webm', 4);
    });

    expect(mockedUpload).toHaveBeenCalledWith(
      expect.objectContaining({
        token: 'tok',
        ideiaId: 'i1',
        mime: 'audio/webm',
        durationSeconds: 4,
      }),
    );
    expect(hook.result.current.recording).toBe(false);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(hook.result.current.phase).toBe('idle');
  });

  it('recorded rejects on failure, with the described message in error and phase reset', async () => {
    // An English code describeAudioError does not map: the fallback (audio.uploadError) is used.
    const boom = new Error('boom');
    mockedUpload.mockImplementation(async (args) => {
      args.onPhase?.('uploading');
      throw boom;
    });
    const { hook, onChanged } = setup();

    let caught: unknown;
    await act(async () => {
      await hook.result.current.recorded(new Blob(['a']), 'audio/webm', 4).catch((e) => {
        caught = e;
      });
    });

    expect(caught).toBe(boom);
    expect(hook.result.current.error).toBe('O envio do áudio falhou. Tente de novo.');
    expect(hook.result.current.phase).toBe('idle');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('recorded maps a known code through describeAudioError', async () => {
    mockedUpload.mockRejectedValue(new Error('unsupported file type'));
    const { hook } = setup();
    await act(async () => {
      await hook.result.current.recorded(new Blob(['a']), 'audio/webm', 4).catch(() => {});
    });
    expect(hook.result.current.error).toBe('Formato de áudio não suportado neste navegador.');
  });

  it('retry calls retryIdeiaTranscription and onChanged', async () => {
    const { hook, onChanged } = setup({ ideia: ideia(audio('failed')) });
    await act(async () => {
      await hook.result.current.retry();
    });
    expect(mockedRetry).toHaveBeenCalledWith('tok', 'i1');
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(hook.result.current.busy).toBe(false);
  });

  it('remove calls deleteIdeiaAudio and onChanged', async () => {
    const { hook, onChanged } = setup({ ideia: ideia(audio('done')) });
    await act(async () => {
      await hook.result.current.remove();
    });
    expect(mockedDelete).toHaveBeenCalledWith('tok', 'i1');
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('a retry failure sets the described fallback and keeps onChanged uncalled', async () => {
    mockedRetry.mockRejectedValue(new Error('boom'));
    const { hook, onChanged } = setup({ ideia: ideia(audio('failed')) });
    await act(async () => {
      await hook.result.current.retry();
    });
    expect(hook.result.current.error).toBe('Não foi possível transcrever agora.');
    expect(onChanged).not.toHaveBeenCalled();
  });
});
