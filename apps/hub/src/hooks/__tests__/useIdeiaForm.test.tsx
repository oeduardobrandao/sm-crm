import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubIdeia } from '../../types';

const support = vi.hoisted(() => ({ value: true }));

vi.mock('../../api', () => ({
  fetchIdeias: vi.fn(),
  createIdeia: vi.fn(),
  updateIdeia: vi.fn(),
}));
vi.mock('../../services/ideiaAudio', () => ({ uploadIdeiaAudio: vi.fn() }));
vi.mock('../../services/ideiaMedia', () => ({ uploadIdeiaImage: vi.fn() }));
vi.mock('@mesaas/ui/AudioRecorder', () => ({
  isRecordingSupported: () => support.value,
}));

import { createIdeia, fetchIdeias, updateIdeia } from '../../api';
import { uploadIdeiaAudio } from '../../services/ideiaAudio';
import { uploadIdeiaImage } from '../../services/ideiaMedia';
import { useIdeiaForm } from '../useIdeiaForm';

const mockedFetch = vi.mocked(fetchIdeias);
const mockedCreate = vi.mocked(createIdeia);
const mockedUpdate = vi.mocked(updateIdeia);
const mockedAudio = vi.mocked(uploadIdeiaAudio);
const mockedImage = vi.mocked(uploadIdeiaImage);

const AUDIO_FAILED = { withText: 'audio-falhou-com-texto', noContent: 'audio-falhou-sem-conteudo' };

function ideia(over: Partial<HubIdeia> = {}): HubIdeia {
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
    audio: null,
    ...over,
  };
}

function file(name: string): File {
  return new File(['x'], name, { type: 'image/png' });
}

function setup(over: { editing?: HubIdeia | null; audioEnabled?: boolean } = {}) {
  const onListChanged = vi.fn();
  const onCreated = vi.fn();
  const report = vi.fn();
  const hook = renderHook(() =>
    useIdeiaForm({
      token: 'tok',
      editing: over.editing ?? null,
      audioEnabled: over.audioEnabled ?? true,
      onListChanged,
      onCreated,
      report,
      audioFailed: AUDIO_FAILED,
    }),
  );
  return { hook, onListChanged, onCreated, report };
}

type Hook = ReturnType<typeof setup>['hook'];

function fill(hook: Hook, titulo: string, descricao: string) {
  act(() => {
    hook.result.current.setTitulo(titulo);
    hook.result.current.setDescricao(descricao);
  });
}

async function save(hook: Hook) {
  let outcome: string | undefined;
  await act(async () => {
    outcome = await hook.result.current.save();
  });
  return outcome;
}

beforeEach(() => {
  vi.clearAllMocks();
  support.value = true;
  URL.createObjectURL = vi.fn(() => 'blob:mock');
  URL.revokeObjectURL = vi.fn();
  mockedCreate.mockResolvedValue({ ideia: ideia({ id: 'new-1' }) });
  mockedUpdate.mockResolvedValue({ ideia: ideia() });
  mockedImage.mockResolvedValue({} as never);
  mockedAudio.mockResolvedValue({} as never);
  mockedFetch.mockResolvedValue({ ideias: [] });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useIdeiaForm, validation', () => {
  it('requires titulo and descrição-or-audio when audio is supported', async () => {
    const { hook } = setup();
    expect(await save(hook)).toBe('invalid');
    expect(hook.result.current.errors).toEqual({
      titulo: 'Título obrigatório',
      descricao: 'Adicione uma descrição ou grave um áudio.',
    });
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it('requires a descrição without audio support', async () => {
    const { hook } = setup({ audioEnabled: false });
    act(() => hook.result.current.setTitulo('T'));
    expect(await save(hook)).toBe('invalid');
    expect(hook.result.current.errors).toEqual({ descricao: 'Descrição obrigatória' });
  });

  it('a pending recording stands in for the descrição', async () => {
    const { hook } = setup();
    act(() => {
      hook.result.current.setTitulo('T');
      hook.result.current.keepRecording(new Blob(['a']), 'audio/webm', 4);
    });
    expect(await save(hook)).toBe('created');
  });

  it('an old pending blob does not count as audio while re-recording', async () => {
    const { hook } = setup();
    act(() => {
      hook.result.current.setTitulo('T');
      hook.result.current.keepRecording(new Blob(['a']), 'audio/webm', 4);
    });
    act(() => hook.result.current.setRerecord(true));
    expect(await save(hook)).toBe('invalid');
    expect(hook.result.current.errors.descricao).toBe('Adicione uma descrição ou grave um áudio.');
    expect(mockedCreate).not.toHaveBeenCalled();
  });
});

describe('useIdeiaForm, create', () => {
  it('sends a trimmed payload with descricao null and clean links', async () => {
    const { hook, onCreated, onListChanged } = setup();
    act(() => {
      hook.result.current.setTitulo('  Campanha  ');
      hook.result.current.setLink(0, '  https://a.b  ');
      hook.result.current.addLink();
      hook.result.current.keepRecording(new Blob(['a']), 'audio/webm', 4);
    });
    expect(hook.result.current.links).toEqual(['  https://a.b  ', '']);
    expect(await save(hook)).toBe('created');
    expect(mockedCreate).toHaveBeenCalledWith('tok', {
      titulo: 'Campanha',
      descricao: null,
      links: ['https://a.b'],
      tipo: 'ideia',
    });
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(onListChanged).toHaveBeenCalledTimes(1);
  });

  it('uploads the audio, then the images, after the create', async () => {
    const order: string[] = [];
    mockedCreate.mockImplementation(async () => {
      order.push('create');
      return { ideia: ideia({ id: 'new-1' }) };
    });
    mockedAudio.mockImplementation(async () => {
      order.push('audio');
      return {} as never;
    });
    mockedImage.mockImplementation(async (args) => {
      order.push(`image:${args.file.name}:${args.sortOrder}`);
      return {} as never;
    });
    const { hook } = setup();
    fill(hook, 'T', 'D');
    act(() => {
      hook.result.current.keepRecording(new Blob(['a']), 'audio/webm', 4);
      hook.result.current.addPendingFiles([file('a.png'), file('b.png')]);
    });
    expect(await save(hook)).toBe('created');
    expect(order).toEqual(['create', 'audio', 'image:a.png:0', 'image:b.png:1']);
    expect(mockedAudio).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'tok', ideiaId: 'new-1', durationSeconds: 4 }),
    );
  });

  it('an audio failure after create reports audioFailed.withText and the save continues', async () => {
    mockedAudio.mockRejectedValue(new Error('boom'));
    const { hook, report, onCreated } = setup();
    fill(hook, 'T', 'D');
    act(() => {
      hook.result.current.keepRecording(new Blob(['a']), 'audio/webm', 4);
      hook.result.current.addPendingFiles([file('a.png')]);
    });
    // 'boom' is not a code describeAudioError maps, so the fallback passed in is what is reported.
    expect(await save(hook)).toBe('created');
    expect(report).toHaveBeenCalledWith(AUDIO_FAILED.withText);
    expect(mockedImage).toHaveBeenCalledTimes(1);
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(hook.result.current.audioPhase).toBe('idle');
  });

  it('an audio failure without descrição reports audioFailed.noContent', async () => {
    mockedAudio.mockRejectedValue(new Error('boom'));
    const { hook, report } = setup();
    act(() => {
      hook.result.current.setTitulo('T');
      hook.result.current.keepRecording(new Blob(['a']), 'audio/webm', 4);
    });
    expect(await save(hook)).toBe('created');
    expect(report).toHaveBeenCalledWith(AUDIO_FAILED.noContent);
  });

  it('a failed image upload switches to the created idea and retries only what is left', async () => {
    mockedImage.mockImplementation(async (args) => {
      if (args.file.name !== 'a.png') throw new Error('falhou');
      return {} as never;
    });
    const { hook, onCreated, onListChanged } = setup();
    fill(hook, 'T', 'D');
    act(() => hook.result.current.addPendingFiles([file('a.png'), file('b.png'), file('c.png')]));

    expect(await save(hook)).toBe('partial');
    expect(onCreated).not.toHaveBeenCalled();
    expect(hook.result.current.current?.id).toBe('new-1');
    expect(hook.result.current.showAudio).toBe(false);
    expect(hook.result.current.pendingFiles.map((f) => f.name)).toEqual(['b.png', 'c.png']);
    expect(hook.result.current.uploadErr).toBe(
      '2 imagens não foram enviadas. Salve novamente para tentar de novo.',
    );
    // Once directly and once through refreshCurrent, which (current still null) never reads the list.
    expect(onListChanged).toHaveBeenCalledTimes(2);
    expect(mockedFetch).not.toHaveBeenCalled();
    expect(hook.result.current.dirty).toBe(true);

    mockedImage.mockClear();
    mockedImage.mockResolvedValue({} as never);
    mockedUpdate.mockResolvedValue({ ideia: ideia({ id: 'new-1' }) });
    expect(await save(hook)).toBe('updated');
    expect(mockedUpdate).toHaveBeenCalledWith('tok', 'new-1', {
      titulo: 'T',
      descricao: 'D',
      links: [],
      tipo: 'ideia',
    });
    expect(mockedCreate).toHaveBeenCalledTimes(1);
    expect(mockedImage.mock.calls.map((c) => c[0].file.name)).toEqual(['b.png', 'c.png']);
    // Sort orders restart at 0: `current.images` is still the empty list set after the create.
    // Known pre-existing web behaviour (IdeiasPage did the same before the extraction), pinned, not a fix.
    expect(mockedImage.mock.calls.map((c) => c[0].sortOrder)).toEqual([0, 1]);
    expect(hook.result.current.pendingFiles).toEqual([]);
    expect(hook.result.current.uploadErr).toBeNull();
    expect(mockedFetch).toHaveBeenCalledWith('tok');
    expect(hook.result.current.dirty).toBe(false);
  });

  it('one failed image uses the singular message', async () => {
    mockedImage.mockRejectedValue(new Error('falhou'));
    const { hook } = setup();
    fill(hook, 'T', 'D');
    act(() => hook.result.current.addPendingFiles([file('a.png')]));
    expect(await save(hook)).toBe('partial');
    expect(hook.result.current.uploadErr).toBe(
      '1 imagem não foi enviada. Salve novamente para tentar de novo.',
    );
  });

  it('a create error reports the message and resolves failed', async () => {
    mockedCreate.mockRejectedValue(new Error('Sem permissão.'));
    const { hook, report } = setup();
    fill(hook, 'T', 'D');
    expect(await save(hook)).toBe('failed');
    expect(report).toHaveBeenCalledWith('Sem permissão.');
    expect(hook.result.current.saving).toBe(false);
  });
});

describe('useIdeiaForm, edit', () => {
  it('updates without touching uploadErr or reading the list when nothing is queued', async () => {
    const { hook, onListChanged, onCreated } = setup({ editing: ideia({ links: ['https://x'] }) });
    expect(hook.result.current.links).toEqual(['https://x']);
    act(() => hook.result.current.setTitulo('Novo'));
    expect(await save(hook)).toBe('updated');
    expect(mockedUpdate).toHaveBeenCalledWith('tok', 'i1', {
      titulo: 'Novo',
      descricao: 'D',
      links: ['https://x'],
      tipo: 'ideia',
    });
    expect(onListChanged).toHaveBeenCalledTimes(1);
    expect(mockedFetch).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('refreshCurrent replaces current with the fresh copy from the list', async () => {
    const fresh = ideia({ titulo: 'Fresh', images: [{ file_id: 9 } as never] });
    mockedFetch.mockResolvedValue({ ideias: [fresh] });
    const { hook, onListChanged } = setup({ editing: ideia() });
    await act(async () => {
      hook.result.current.refreshCurrent();
    });
    expect(onListChanged).toHaveBeenCalledTimes(1);
    expect(hook.result.current.current).toBe(fresh);
  });
});

describe('useIdeiaForm, pending queue and dirty', () => {
  it('caps the pending queue at 10 and removes by index', () => {
    const { hook } = setup();
    act(() =>
      hook.result.current.addPendingFiles(Array.from({ length: 8 }, (_, i) => file(`${i}.png`))),
    );
    act(() =>
      hook.result.current.addPendingFiles(Array.from({ length: 5 }, (_, i) => file(`x${i}.png`))),
    );
    expect(hook.result.current.pendingFiles).toHaveLength(10);
    expect(hook.result.current.pendingPreviews).toHaveLength(10);
    act(() => hook.result.current.removePendingFile(0));
    expect(hook.result.current.pendingFiles[0].name).toBe('1.png');
  });

  it('dirty: false on open, true after typing, false after a successful save', async () => {
    const { hook } = setup({ editing: ideia() });
    expect(hook.result.current.dirty).toBe(false);
    act(() => hook.result.current.setDescricao('Outra'));
    expect(hook.result.current.dirty).toBe(true);
    expect(await save(hook)).toBe('updated');
    expect(hook.result.current.dirty).toBe(false);
  });

  it('dirty: true after picking an image or recording, false after a created save', async () => {
    const { hook } = setup();
    expect(hook.result.current.dirty).toBe(false);
    act(() => hook.result.current.addPendingFiles([file('a.png')]));
    expect(hook.result.current.dirty).toBe(true);
    act(() => hook.result.current.removePendingFile(0));
    expect(hook.result.current.dirty).toBe(false);
    act(() => hook.result.current.keepRecording(new Blob(['a']), 'audio/webm', 4));
    expect(hook.result.current.dirty).toBe(true);
    act(() => hook.result.current.setTitulo('T'));
    expect(await save(hook)).toBe('created');
    expect(hook.result.current.dirty).toBe(false);
  });

  it('discardPendingAudio revokes the preview URL and clears re-record', () => {
    const { hook } = setup();
    act(() => hook.result.current.keepRecording(new Blob(['a']), 'audio/webm', 4));
    act(() => hook.result.current.setRerecord(true));
    act(() => hook.result.current.discardPendingAudio());
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock');
    expect(hook.result.current.pendingAudio).toBeNull();
    expect(hook.result.current.rerecord).toBe(false);
  });
});
