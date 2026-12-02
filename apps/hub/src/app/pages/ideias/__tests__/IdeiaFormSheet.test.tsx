import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const support = vi.hoisted(() => ({ value: true }));
const unsaved = vi.fn();
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: (v: boolean) => unsaved(v) }));
vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast };
});
vi.mock('../../../../api', () => ({
  fetchIdeias: vi.fn(),
  createIdeia: vi.fn(),
  updateIdeia: vi.fn(),
  deleteIdeia: vi.fn(),
  retryIdeiaTranscription: vi.fn(),
  deleteIdeiaAudio: vi.fn(),
}));
vi.mock('../../../../services/ideiaAudio', () => ({ uploadIdeiaAudio: vi.fn() }));
vi.mock('../../../../services/ideiaMedia', () => ({ uploadIdeiaImage: vi.fn() }));
vi.mock('@mesaas/ui/AudioRecorder', () => ({
  isRecordingSupported: () => support.value,
  formatDuration: (seconds: number) => {
    const s = Math.max(0, Math.floor(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  },
  AudioRecorder: ({
    onRecorded,
    sendLabel,
  }: {
    onRecorded: (b: Blob, m: string, s: number) => Promise<void>;
    sendLabel?: string;
  }) => (
    <button
      type="button"
      onClick={() => void onRecorded(new Blob(['abc'], { type: 'audio/webm' }), 'audio/webm', 4)}
    >
      {`fake-recorder:${sendLabel ?? 'Enviar'}`}
    </button>
  ),
}));
vi.mock('@mesaas/ui/AudioPlayer', () => ({
  AudioPlayer: ({ src }: { src: string }) => <div data-testid="audio-player">{src}</div>,
}));

import { toast } from 'sonner';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubIdeas from '../../../../../../../packages/i18n/locales/pt/hubIdeas.json';
import ptCommon from '../../../../../../../packages/i18n/locales/pt/common.json';
import { createIdeia, fetchIdeias, updateIdeia } from '../../../../api';
import { uploadIdeiaAudio } from '../../../../services/ideiaAudio';
import { uploadIdeiaImage } from '../../../../services/ideiaMedia';
import { HubContext } from '../../../../HubContext';
import type { HubBootstrap, HubIdeia, IdeiaImage } from '../../../../types';
import { IdeiaFormSheet } from '../IdeiaFormSheet';

const mCreate = vi.mocked(createIdeia);
const mUpdate = vi.mocked(updateIdeia);
const mFetch = vi.mocked(fetchIdeias);
const mImage = vi.mocked(uploadIdeiaImage);
const mAudio = vi.mocked(uploadIdeiaAudio);
const mToast = vi.mocked(toast);
const TOKEN = 'tok';
const DISCARD = 'Descartar o que você escreveu?';

function ideia(over: Partial<HubIdeia> = {}): HubIdeia {
  return {
    id: 'i1',
    titulo: 'Bastidores',
    descricao: 'Mostrar a equipe',
    links: ['https://example.com'],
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

function png(name: string): File {
  return new File(['x'], name, { type: 'image/png' });
}

/** A parent that owns `open` and `editing`, as the list and the Ideia screen will. */
function Harness({ initialEditing }: { initialEditing: HubIdeia | null }) {
  const [open, setOpen] = useState(true);
  const [editing, setEditing] = useState<HubIdeia | null>(initialEditing);
  return (
    <>
      <span data-testid="open">{String(open)}</span>
      <button type="button" onClick={() => setOpen(true)}>
        abrir-de-novo
      </button>
      <button
        type="button"
        onClick={() => {
          setEditing(ideia({ id: 'i9', titulo: 'Outra ideia', descricao: 'Outra descrição' }));
          setOpen(true);
        }}
      >
        abrir-outra
      </button>
      <IdeiaFormSheet open={open} onOpenChange={setOpen} editing={editing} />
    </>
  );
}

function renderSheet(opts: { editing?: HubIdeia | null; audio?: boolean } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const value = {
    bootstrap: {
      workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
      cliente_nome: 'Aurora',
      is_active: true,
      cliente_id: 1,
      feature_briefing_audio: opts.audio ?? true,
    } as unknown as HubBootstrap,
    token: TOKEN,
    workspace: 'aurora',
    theme: 'light' as const,
    toggleTheme: () => {},
    person: null,
    signOut: () => {},
    viewer: { kind: 'client' as const },
    readOnly: false,
  };
  render(
    <QueryClientProvider client={client}>
      <HubContext.Provider value={value}>
        <MemoryRouter>
          <Harness initialEditing={opts.editing ?? null} />
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
  return { invalidate };
}

/** The form sheet (the discard confirm is a second dialog, found by its name). */
const sheet = () =>
  screen.getAllByRole('dialog').find((d) => !d.textContent?.startsWith(DISCARD)) as HTMLElement;
const isOpen = () => screen.getByTestId('open').textContent === 'true';
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(within(sheet()).getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(within(sheet()).getByRole('button', { name }));
const pickImages = (files: File[]) =>
  fireEvent.change(sheet().querySelector('input[type="file"]') as HTMLInputElement, {
    target: { files },
  });
const removeImageButtons = () =>
  within(sheet()).queryAllByRole('button', { name: 'Remover imagem' });
const fill = (titulo: string, descricao: string) => {
  type('Título', titulo);
  type(/^Descrição/, descricao);
};
function listInvalidations(spy: { mock: { calls: unknown[][] } }): number {
  return spy.mock.calls.filter(
    (c) => JSON.stringify((c[0] as { queryKey?: unknown }).queryKey) === '["hub-ideias","tok"]',
  ).length;
}

beforeAll(async () => {
  i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
  i18n.addResourceBundle('pt', 'hubIdeas', ptHubIdeas, true, true);
  i18n.addResourceBundle('pt', 'common', ptCommon, true, true);
  await i18n.changeLanguage('pt');
});

beforeEach(() => {
  vi.clearAllMocks();
  support.value = true;
  URL.createObjectURL = vi.fn(() => 'blob:mock');
  URL.revokeObjectURL = vi.fn();
  mCreate.mockResolvedValue({ ideia: ideia({ id: 'new-1' }) });
  mUpdate.mockResolvedValue({ ideia: ideia() });
  mImage.mockResolvedValue({} as never);
  mAudio.mockResolvedValue({} as never);
  mFetch.mockResolvedValue({ ideias: [] });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('IdeiaFormSheet, create', () => {
  it('Tipo switches the title and the placeholders', () => {
    renderSheet();
    expect(within(sheet()).getByRole('heading', { name: 'Nova ideia' })).toBeInTheDocument();
    expect(within(sheet()).getByLabelText('Título')).toHaveAttribute(
      'placeholder',
      'Ex: Reel mostrando os bastidores...',
    );
    expect(
      within(sheet()).getByText(
        'Ideia: sugestão de conteúdo. Solicitação: pedido para a agência executar.',
      ),
    ).toBeInTheDocument();

    fireEvent.click(within(sheet()).getByRole('radio', { name: 'Solicitação' }));
    expect(within(sheet()).getByRole('heading', { name: 'Nova solicitação' })).toBeInTheDocument();
    expect(within(sheet()).getByLabelText('Título')).toHaveAttribute(
      'placeholder',
      'Ex: Atualizar a foto de capa do perfil...',
    );
    expect(within(sheet()).getByLabelText(/^Descrição/)).toHaveAttribute(
      'placeholder',
      'Descreva o que você precisa e, se houver, o prazo. Ex: trocar a bio do Instagram até sexta...',
    );
  });

  it('Enviar with empty fields shows both errors inline and calls nothing', async () => {
    renderSheet();
    click('Enviar');
    expect(await within(sheet()).findByText('Título obrigatório')).toBeInTheDocument();
    expect(
      within(sheet()).getByText('Adicione uma descrição ou grave um áudio.'),
    ).toBeInTheDocument();
    expect(mCreate).not.toHaveBeenCalled();
    expect(mToast.error).not.toHaveBeenCalled();
    expect(isOpen()).toBe(true);
  });

  it('a successful create toasts "Ideia enviada." once and closes', async () => {
    renderSheet();
    fill('  Bastidores ', 'Mostrar a equipe');
    type('Links de referência 1', 'https://a.test');
    click('Enviar');
    await waitFor(() => expect(isOpen()).toBe(false));
    expect(mCreate).toHaveBeenCalledWith(TOKEN, {
      titulo: 'Bastidores',
      descricao: 'Mostrar a equipe',
      links: ['https://a.test'],
      tipo: 'ideia',
    });
    expect(mToast.success).toHaveBeenCalledTimes(1);
    expect(mToast.success).toHaveBeenCalledWith('Ideia enviada.');
  });

  it('a save error toasts and keeps the sheet open', async () => {
    mCreate.mockRejectedValue(new Error('Falhou no servidor'));
    renderSheet();
    fill('T', 'D');
    click('Enviar');
    await waitFor(() => expect(mToast.error).toHaveBeenCalledWith('Falhou no servidor'));
    expect(isOpen()).toBe(true);
    expect(mToast.success).not.toHaveBeenCalled();
  });

  it('links: "Adicionar link" adds a row; the remove accessory shows only with more than one', () => {
    renderSheet();
    expect(within(sheet()).queryByRole('button', { name: 'Remover link' })).toBeNull();
    click('Adicionar link');
    expect(within(sheet()).getByLabelText('Links de referência 2')).toBeInTheDocument();
    expect(within(sheet()).getAllByRole('button', { name: 'Remover link' })).toHaveLength(2);
    fireEvent.click(within(sheet()).getAllByRole('button', { name: 'Remover link' })[1]);
    expect(within(sheet()).queryByLabelText('Links de referência 2')).toBeNull();
  });

  it('Review Focus 1: a partial image failure keeps the sheet and retries only the failed files', async () => {
    mImage.mockImplementation(async (args) => {
      if (args.file.name !== 'a.png') throw new Error('falhou');
      return {} as never;
    });
    renderSheet();
    fill('T', 'D');
    pickImages([png('a.png'), png('b.png'), png('c.png')]);
    click('Enviar');

    const msg = '2 imagens não foram enviadas. Salve novamente para tentar de novo.';
    expect(await within(sheet()).findByRole('alert')).toHaveTextContent(msg);
    await waitFor(() => expect(mToast.error).toHaveBeenCalledWith(msg));
    expect(mToast.error).toHaveBeenCalledTimes(1);
    expect(mToast.success).not.toHaveBeenCalled();
    expect(isOpen()).toBe(true);
    expect(within(sheet()).getByRole('heading', { name: 'Editar ideia' })).toBeInTheDocument();
    expect(within(sheet()).getByRole('button', { name: 'Concluir' })).toBeInTheDocument();
    expect(removeImageButtons()).toHaveLength(2);

    mImage.mockReset();
    mImage.mockResolvedValue({} as never);
    mUpdate.mockResolvedValue({ ideia: ideia({ id: 'new-1' }) });
    click('Salvar');
    await waitFor(() => expect(isOpen()).toBe(false));
    expect(mCreate).toHaveBeenCalledTimes(1);
    expect(mUpdate).toHaveBeenCalledWith(TOKEN, 'new-1', expect.any(Object));
    expect(mImage.mock.calls.map((c) => c[0].file.name)).toEqual(['b.png', 'c.png']);
    expect(mToast.success).toHaveBeenCalledWith('Alterações salvas.');
  });

  it('"Concluir" after a partial failure closes without the discard confirm and invalidates the list', async () => {
    mImage.mockRejectedValue(new Error('falhou'));
    const { invalidate } = renderSheet();
    fill('T', 'D');
    pickImages([png('a.png')]);
    click('Enviar');
    await within(sheet()).findByRole('alert');
    const before = listInvalidations(invalidate);

    click('Concluir');
    await waitFor(() => expect(isOpen()).toBe(false));
    expect(screen.queryByText(DISCARD)).toBeNull();
    expect(listInvalidations(invalidate)).toBeGreaterThan(before);
  });

  it('after a partial failure, new typing makes "Concluir" ask', async () => {
    mImage.mockRejectedValue(new Error('falhou'));
    renderSheet();
    fill('T', 'D');
    pickImages([png('a.png')]);
    click('Enviar');
    await within(sheet()).findByRole('alert');
    type('Título', 'T novo');
    click('Concluir');
    expect(await screen.findByText(DISCARD)).toBeInTheDocument();
    expect(isOpen()).toBe(true);
  });

  it('after a partial failure, picking a new image makes "Concluir" ask', async () => {
    mImage.mockRejectedValue(new Error('falhou'));
    renderSheet();
    fill('T', 'D');
    pickImages([png('a.png')]);
    click('Enviar');
    await within(sheet()).findByRole('alert');
    pickImages([png('b.png')]);
    expect(removeImageButtons()).toHaveLength(2);
    click('Concluir');
    expect(await screen.findByText(DISCARD)).toBeInTheDocument();
    expect(isOpen()).toBe(true);
  });

  it('after a partial failure, removing a pending image makes "Concluir" ask', async () => {
    mImage.mockRejectedValue(new Error('falhou'));
    renderSheet();
    fill('T', 'D');
    pickImages([png('a.png'), png('b.png')]);
    click('Enviar');
    await within(sheet()).findByRole('alert');
    fireEvent.click(removeImageButtons()[0]);
    expect(removeImageButtons()).toHaveLength(1);
    click('Concluir');
    expect(await screen.findByText(DISCARD)).toBeInTheDocument();
    expect(isOpen()).toBe(true);
  });

  it('Review Focus 5: pending thumbnails stop at 10 and "Adicionar imagem" goes away', () => {
    renderSheet();
    expect(within(sheet()).getByRole('button', { name: 'Adicionar imagem' })).toBeInTheDocument();
    pickImages(Array.from({ length: 7 }, (_, i) => png(`a${i}.png`)));
    expect(removeImageButtons()).toHaveLength(7);
    pickImages(Array.from({ length: 5 }, (_, i) => png(`b${i}.png`)));
    expect(removeImageButtons()).toHaveLength(10);
    expect(within(sheet()).queryByRole('button', { name: 'Adicionar imagem' })).toBeNull();

    // A pending image is removed at once (not uploaded yet, nothing to confirm).
    fireEvent.click(removeImageButtons()[0]);
    expect(screen.queryByText(DISCARD)).toBeNull();
    expect(removeImageButtons()).toHaveLength(9);
    expect(within(sheet()).getByRole('button', { name: 'Adicionar imagem' })).toBeInTheDocument();
  });

  it('after a partial create, the images that did upload count toward the cap of 10', async () => {
    mImage.mockImplementation(async (args) => {
      if (args.file.name !== 'a.png') throw new Error('falhou');
      return {} as never;
    });
    renderSheet();
    fill('T', 'D');
    pickImages([png('a.png'), png('b.png'), png('c.png')]);
    click('Enviar');
    await within(sheet()).findByRole('alert');
    // 1 uploaded + 2 failed (still pending): 7 more fit.
    expect(removeImageButtons()).toHaveLength(2);
    pickImages(Array.from({ length: 9 }, (_, i) => png(`n${i}.png`)));
    expect(removeImageButtons()).toHaveLength(9);
    expect(within(sheet()).queryByRole('button', { name: 'Adicionar imagem' })).toBeNull();
  });

  it('editing counts the saved images toward the cap of 10', () => {
    const images: IdeiaImage[] = Array.from({ length: 8 }, (_, i) => ({
      id: i,
      file_id: i,
      url: `https://cdn.test/${i}.png`,
      thumbnail_url: null,
      blur_data_url: null,
      width: null,
      height: null,
      sort_order: i,
    }));
    renderSheet({ editing: ideia({ images }) });
    pickImages([png('a.png'), png('b.png'), png('c.png')]);
    expect(removeImageButtons()).toHaveLength(2);
    expect(within(sheet()).queryByRole('button', { name: 'Adicionar imagem' })).toBeNull();
  });

  it('a recorded audio shows the preview with "Gravar novamente" and "Descartar"', () => {
    renderSheet();
    click('fake-recorder:Usar este áudio');
    expect(within(sheet()).getByTestId('audio-player')).toHaveTextContent('blob:mock');
    click('Gravar novamente');
    expect(within(sheet()).queryByTestId('audio-player')).toBeNull();
    click('fake-recorder:Usar este áudio');
    click('Descartar');
    expect(within(sheet()).queryByTestId('audio-player')).toBeNull();
    expect(
      within(sheet()).getByRole('button', { name: 'fake-recorder:Usar este áudio' }),
    ).toBeInTheDocument();
  });

  it('an audio failure after create toasts the app wording and the save continues', async () => {
    mAudio.mockRejectedValue(new Error(''));
    renderSheet();
    type('Título', 'T');
    click('fake-recorder:Usar este áudio');
    click('Enviar');
    await waitFor(() => expect(isOpen()).toBe(false));
    expect(mToast.error).toHaveBeenCalledWith(
      'Ideia enviada sem conteúdo: o áudio falhou e não há descrição. Grave de novo ou escreva uma descrição na ideia.',
    );
    expect(mToast.success).toHaveBeenCalledWith('Ideia enviada.');
  });

  it('Review Focus 6: without recording support there is no recorder and descrição is required', async () => {
    support.value = false;
    renderSheet();
    expect(within(sheet()).queryByText(/fake-recorder/)).toBeNull();
    type('Título', 'T');
    click('Enviar');
    expect(await within(sheet()).findByText('Descrição obrigatória')).toBeInTheDocument();
    expect(mCreate).not.toHaveBeenCalled();
  });

  it('with the audio feature off there is no recorder either', () => {
    renderSheet({ audio: false });
    expect(within(sheet()).queryByText(/fake-recorder/)).toBeNull();
  });
});

describe('IdeiaFormSheet, closing and sessions', () => {
  it('closing a dirty form asks; Cancelar keeps the text; Descartar closes', async () => {
    renderSheet();
    type('Título', 'Rascunho');
    click('Cancelar');
    const confirm = await screen.findByRole('dialog', { name: DISCARD });
    expect(isOpen()).toBe(true);

    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByText(DISCARD)).toBeNull());
    expect(isOpen()).toBe(true);
    expect(within(sheet()).getByLabelText('Título')).toHaveValue('Rascunho');

    click('Cancelar');
    const again = await screen.findByRole('dialog', { name: DISCARD });
    fireEvent.click(within(again).getByRole('button', { name: 'Descartar' }));
    await waitFor(() => expect(isOpen()).toBe(false));
  });

  it('a clean form closes at once', async () => {
    renderSheet();
    click('Cancelar');
    await waitFor(() => expect(isOpen()).toBe(false));
    expect(screen.queryByText(DISCARD)).toBeNull();
  });

  it('useUnsavedWork gets true while dirty or saving, false once closed', async () => {
    let resolve!: (v: { ideia: HubIdeia }) => void;
    mCreate.mockImplementation(() => new Promise((r) => (resolve = r)));
    renderSheet();
    expect(unsaved).toHaveBeenLastCalledWith(false);
    type('Título', 'T');
    expect(unsaved).toHaveBeenLastCalledWith(true);
    type(/^Descrição/, 'D');
    click('Enviar');
    await waitFor(() =>
      expect(within(sheet()).getByRole('button', { name: 'Enviar' })).toBeDisabled(),
    );
    expect(unsaved).toHaveBeenLastCalledWith(true);
    // A save in flight keeps the sheet open.
    click('Cancelar');
    expect(isOpen()).toBe(true);
    expect(screen.queryByText(DISCARD)).toBeNull();
    await act(async () => resolve({ ideia: ideia({ id: 'new-1' }) }));
    await waitFor(() => expect(isOpen()).toBe(false));
    expect(unsaved).toHaveBeenLastCalledWith(false);
  });

  it('reopening starts clean, and a new create after a partial failure is not an edit', async () => {
    mImage.mockRejectedValue(new Error('falhou'));
    renderSheet();
    fill('Primeira', 'D');
    pickImages([png('a.png')]);
    click('Enviar');
    await within(sheet()).findByRole('alert');
    click('Concluir');
    await waitFor(() => expect(isOpen()).toBe(false));

    fireEvent.click(screen.getByRole('button', { name: 'abrir-de-novo' }));
    expect(within(sheet()).getByRole('heading', { name: 'Nova ideia' })).toBeInTheDocument();
    expect(within(sheet()).getByLabelText('Título')).toHaveValue('');
    expect(within(sheet()).queryByRole('alert')).toBeNull();
    expect(removeImageButtons()).toHaveLength(0);

    mImage.mockResolvedValue({} as never);
    fill('Segunda', 'D2');
    click('Enviar');
    await waitFor(() => expect(isOpen()).toBe(false));
    expect(mCreate).toHaveBeenCalledTimes(2);
    expect(mUpdate).not.toHaveBeenCalled();
  });

  it('a create, then another open, never updates the first idea', async () => {
    renderSheet();
    fill('Primeira', 'D');
    click('Enviar');
    await waitFor(() => expect(isOpen()).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'abrir-de-novo' }));
    fill('Segunda', 'D2');
    click('Enviar');
    await waitFor(() => expect(isOpen()).toBe(false));
    expect(mCreate).toHaveBeenCalledTimes(2);
    expect(mUpdate).not.toHaveBeenCalled();
  });

  it('opening with a different idea shows that idea, not the previous values', async () => {
    renderSheet({ editing: ideia() });
    expect(within(sheet()).getByLabelText('Título')).toHaveValue('Bastidores');
    click('Concluir');
    await waitFor(() => expect(isOpen()).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'abrir-outra' }));
    expect(within(sheet()).getByLabelText('Título')).toHaveValue('Outra ideia');
    expect(within(sheet()).getByLabelText(/^Descrição/)).toHaveValue('Outra descrição');
  });
});

describe('IdeiaFormSheet, edit', () => {
  it('opens with the values, has no audio group, and a save closes with "Alterações salvas."', async () => {
    renderSheet({ editing: ideia() });
    expect(within(sheet()).getByRole('heading', { name: 'Editar ideia' })).toBeInTheDocument();
    expect(within(sheet()).getByLabelText('Título')).toHaveValue('Bastidores');
    expect(within(sheet()).getByLabelText(/^Descrição/)).toHaveValue('Mostrar a equipe');
    expect(within(sheet()).getByLabelText('Links de referência 1')).toHaveValue(
      'https://example.com',
    );
    expect(within(sheet()).queryByText(/fake-recorder/)).toBeNull();
    expect(within(sheet()).queryByText(/^Áudio/)).toBeNull();
    expect(within(sheet()).getByRole('button', { name: 'Concluir' })).toBeInTheDocument();

    type('Título', 'Bastidores 2');
    click('Salvar');
    await waitFor(() => expect(isOpen()).toBe(false));
    expect(mUpdate).toHaveBeenCalledWith(TOKEN, 'i1', {
      titulo: 'Bastidores 2',
      descricao: 'Mostrar a equipe',
      links: ['https://example.com'],
      tipo: 'ideia',
    });
    expect(mCreate).not.toHaveBeenCalled();
    expect(mToast.success).toHaveBeenCalledWith('Alterações salvas.');
  });

  it('useUnsavedWork gets true for a save in flight even with nothing typed', async () => {
    let resolve!: (v: { ideia: HubIdeia }) => void;
    mUpdate.mockImplementation(() => new Promise((r) => (resolve = r)));
    renderSheet({ editing: ideia() });
    expect(unsaved).toHaveBeenLastCalledWith(false);
    click('Salvar');
    await waitFor(() =>
      expect(within(sheet()).getByRole('button', { name: 'Salvar' })).toBeDisabled(),
    );
    expect(unsaved).toHaveBeenLastCalledWith(true);
    await act(async () => resolve({ ideia: ideia() }));
    await waitFor(() => expect(isOpen()).toBe(false));
    expect(unsaved).toHaveBeenLastCalledWith(false);
  });

  it('typing in edit mode makes "Concluir" ask', async () => {
    renderSheet({ editing: ideia() });
    type('Título', 'Mudou');
    click('Concluir');
    expect(await screen.findByText(DISCARD)).toBeInTheDocument();
    expect(isOpen()).toBe(true);
  });
});
