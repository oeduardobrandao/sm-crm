import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigationType,
  useSearchParams,
} from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const support = vi.hoisted(() => ({ value: true }));
const unsaved = vi.fn();
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: (v: boolean) => unsaved(v) }));
vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast };
});
vi.mock('../../../api', () => ({
  fetchIdeias: vi.fn(),
  createIdeia: vi.fn(),
  updateIdeia: vi.fn(),
  deleteIdeia: vi.fn(),
  deleteIdeiaImage: vi.fn(),
  deleteIdeiaAudio: vi.fn(),
  retryIdeiaTranscription: vi.fn(),
}));
vi.mock('../../../services/ideiaAudio', () => ({ uploadIdeiaAudio: vi.fn() }));
vi.mock('../../../services/ideiaMedia', () => ({ uploadIdeiaImage: vi.fn() }));
vi.mock('@mesaas/ui/AudioRecorder', () => ({
  isRecordingSupported: () => support.value,
  formatDuration: (seconds: number) => `${Math.floor(seconds / 60)}:00`,
  AudioRecorder: () => <div data-testid="recorder" />,
}));
vi.mock('@mesaas/ui/AudioPlayer', () => ({
  AudioPlayer: ({ src }: { src: string }) => <div data-testid="audio-player">{src}</div>,
}));
vi.mock('../../ui/HubImageViewer', () => ({
  HubImageViewer: ({ src, open }: { src: string; open: boolean }) =>
    open ? <div data-testid="viewer">{src}</div> : null,
}));
vi.mock('../../ui/scroller', () => ({ getScrollY: vi.fn(() => 0), scrollToY: vi.fn() }));

import { toast } from 'sonner';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubIdeas from '../../../../../../packages/i18n/locales/pt/hubIdeas.json';
import ptCommon from '../../../../../../packages/i18n/locales/pt/common.json';
import {
  deleteIdeia,
  deleteIdeiaAudio,
  deleteIdeiaImage,
  fetchIdeias,
  retryIdeiaTranscription,
} from '../../../api';
import { HubContext } from '../../../HubContext';
import { scrollToY } from '../../ui/scroller';
import { AppChromeProvider, useAppChromeState } from '../../ui/AppChromeContext';
import type { HubBootstrap, HubIdeia, IdeiaImage } from '../../../types';
import { IdeiaAppPage } from '../IdeiaAppPage';

const mFetch = vi.mocked(fetchIdeias);
const mDelete = vi.mocked(deleteIdeia);
const mDeleteImage = vi.mocked(deleteIdeiaImage);
const mDeleteAudio = vi.mocked(deleteIdeiaAudio);
const mRetry = vi.mocked(retryIdeiaTranscription);
const mToast = vi.mocked(toast);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';
const LIST = `${BASE}/ideias`;

function img(n: number): IdeiaImage {
  return {
    id: n,
    file_id: 100 + n,
    url: `https://cdn.test/full-${n}.jpg`,
    thumbnail_url: `https://cdn.test/thumb-${n}.jpg`,
    blur_data_url: null,
    width: 800,
    height: 600,
    sort_order: n,
  };
}

function ideia(over: Partial<HubIdeia> = {}): HubIdeia {
  return {
    id: 'i1',
    titulo: 'Bastidores',
    descricao: 'Mostrar a equipe trabalhando',
    links: ['https://example.com/ref'],
    tipo: 'ideia',
    status: 'nova',
    comentario_agencia: null,
    comentario_autor_id: null,
    comentario_at: null,
    comentario_autor: null,
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
    ideia_reactions: [],
    images: [img(1), img(2)],
    origem: 'cliente',
    audio: {
      url: 'https://cdn.test/audio.webm',
      mime: 'audio/webm',
      duration_seconds: 12,
      transcription_status: 'done',
      recorded_at: '2026-11-01T00:00:00.000Z',
      transcript: 'Olá, esta é a ideia',
    },
    ...over,
  };
}

const LOCKED: Partial<HubIdeia> = {
  status: 'em_analise',
  comentario_agencia: 'Gostamos muito, vamos produzir.',
  comentario_autor: { nome: 'Marina' },
  ideia_reactions: [
    { id: 'r1', membro_id: 1, emoji: '👍', membros: { nome: 'Ana' } },
    { id: 'r2', membro_id: 2, emoji: '👍', membros: { nome: 'Bruno' } },
    { id: 'r3', membro_id: 3, emoji: '❤️', membros: { nome: 'Carla' } },
  ],
};

function ChromeProbe() {
  const chrome = useAppChromeState();
  return (
    <div data-testid="chrome" data-title={chrome.title ?? ''} data-back={chrome.backTo ?? ''}>
      {chrome.trailing}
    </div>
  );
}

/** Stands in for Task 3's IdeiasRoute: the screen for `?ideia=`, a marker for the list. */
function RouteStub() {
  const [params] = useSearchParams();
  const loc = useLocation();
  const nav = useNavigationType();
  const id = params.get('ideia');
  return (
    <>
      <span data-testid="loc" data-path={loc.pathname + loc.search} data-nav={nav} />
      {id ? <IdeiaAppPage ideiaId={id} /> : <p>lista-de-ideias</p>}
    </>
  );
}

function renderIdeia(id: string, opts: { audio?: boolean } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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
    toggleTheme: () => undefined,
    person: null,
    signOut: () => undefined,
    viewer: { kind: 'client' as const },
    readOnly: false,
  };
  render(
    <QueryClientProvider client={client}>
      <HubContext.Provider value={value}>
        <AppChromeProvider>
          <ChromeProbe />
          <MemoryRouter initialEntries={[LIST, `${LIST}?ideia=${id}`]} initialIndex={1}>
            <Routes>
              <Route path="/:workspace/hub/:token">
                <Route path="ideias" element={<RouteStub />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AppChromeProvider>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
  return client;
}

const chrome = () => screen.getByTestId('chrome');
const editButton = () => within(chrome()).queryByRole('button', { name: 'Editar' });
const dialogByName = (name: string) => screen.getByRole('dialog', { name });

describe('IdeiaAppPage', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubIdeas', ptHubIdeas, true, true);
    i18n.addResourceBundle('pt', 'common', ptCommon, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    support.value = true;
    mFetch.mockReset();
    mDelete.mockReset();
    mDeleteImage.mockReset();
    mDeleteAudio.mockReset();
    mRetry.mockReset();
    unsaved.mockReset();
    mToast.success.mockReset();
    mToast.error.mockReset();
    vi.mocked(scrollToY).mockReset();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders title, tags, description and links, and sets the chrome', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    mFetch.mockResolvedValue({
      ideias: [
        ideia({ tipo: 'solicitacao', links: ['https://example.com/ref', 'javascript:alert(1)'] }),
      ],
    });
    renderIdeia('i1');
    expect(await screen.findByRole('heading', { name: 'Bastidores' })).toBeInTheDocument();
    expect(screen.getByText('Nova')).toBeInTheDocument();
    expect(screen.getAllByText('Solicitação').length).toBeGreaterThan(0);
    expect(screen.getByText('Mostrar a equipe trabalhando')).toBeInTheDocument();
    expect(chrome()).toHaveAttribute('data-title', 'Solicitação');
    expect(chrome()).toHaveAttribute('data-back', LIST);
    expect(vi.mocked(scrollToY)).toHaveBeenCalledWith(0);

    fireEvent.click(screen.getByRole('button', { name: /example\.com\/ref/ }));
    expect(open).toHaveBeenCalledWith('https://example.com/ref', '_blank', 'noopener,noreferrer');

    const bad = screen.getByRole('button', { name: /javascript:alert/ });
    expect(bad).toBeDisabled();
    fireEvent.click(bad);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('an agency idea carries the agency tag and no write controls (Review Focus 3)', async () => {
    mFetch.mockResolvedValue({ ideias: [ideia({ origem: 'agencia' })] });
    renderIdeia('i1');
    expect(await screen.findByText('Sugestão da agência')).toBeInTheDocument();
    expect(editButton()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Excluir' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Adicionar imagem' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remover imagem' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remover áudio' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Gravar novamente' })).toBeNull();
    expect(screen.queryByTestId('recorder')).toBeNull();
    // Media still shows: the player and a tappable thumbnail.
    expect(screen.getByTestId('audio-player')).toHaveTextContent('https://cdn.test/audio.webm');
    fireEvent.click(screen.getByRole('button', { name: 'Abrir imagem 1' }));
    expect(screen.getByTestId('viewer')).toHaveTextContent('https://cdn.test/full-1.jpg');
  });

  it('a thumbnail opens the single viewer with that image', async () => {
    mFetch.mockResolvedValue({ ideias: [ideia()] });
    renderIdeia('i1');
    await screen.findByRole('heading', { name: 'Bastidores' });
    expect(screen.queryByTestId('viewer')).toBeNull();
    const thumbs = screen.getAllByRole('button', { name: /^Abrir imagem/ });
    expect(thumbs).toHaveLength(2);
    expect(thumbs[1].querySelector('img')).toHaveAttribute('src', 'https://cdn.test/thumb-2.jpg');
    fireEvent.click(thumbs[1]);
    expect(screen.getByTestId('viewer')).toHaveTextContent('https://cdn.test/full-2.jpg');
  });

  it('the audio group shows player, status and transcript; retry only when failed with the feature', async () => {
    mRetry.mockResolvedValue({ ok: true } as never);
    mFetch.mockResolvedValue({
      ideias: [ideia({ audio: { ...ideia().audio!, transcription_status: 'failed' } })],
    });
    renderIdeia('i1');
    expect(await screen.findByTestId('audio-player')).toHaveTextContent(
      'https://cdn.test/audio.webm',
    );
    expect(screen.getByText('Falha na transcrição')).toBeInTheDocument();
    expect(screen.getByText('Olá, esta é a ideia')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() => expect(mRetry).toHaveBeenCalledWith(TOKEN, 'i1'));
    await waitFor(() => expect(mFetch).toHaveBeenCalledTimes(2));
  });

  it('no retry when the transcription is done', async () => {
    mFetch.mockResolvedValue({ ideias: [ideia()] });
    renderIdeia('i1');
    expect(await screen.findByText('Transcrito')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull();
  });

  it('no retry when the audio feature is off, even if failed', async () => {
    mFetch.mockResolvedValue({
      ideias: [ideia({ audio: { ...ideia().audio!, transcription_status: 'failed' } })],
    });
    renderIdeia('i1', { audio: false });
    expect(await screen.findByText('Falha na transcrição')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull();
  });

  it('a locked client idea: agency comment, reactions sheet, media but no Editar/Excluir (Review Focus 4)', async () => {
    mFetch.mockResolvedValue({ ideias: [ideia(LOCKED)] });
    renderIdeia('i1');
    expect(await screen.findByText('Gostamos muito, vamos produzir.')).toBeInTheDocument();
    expect(screen.getByText('Resposta da agência')).toBeInTheDocument();
    expect(screen.getByText('Marina')).toBeInTheDocument();
    expect(editButton()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Excluir' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Adicionar imagem' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Remover imagem' })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Gravar novamente' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remover áudio' })).toBeInTheDocument();

    const reactionsCell = screen.getByRole('button', { name: /Reações/ });
    // The summary is one element per emoji (spacing is CSS), not a joined string.
    expect(within(reactionsCell).getByText('👍 2')).toBeInTheDocument();
    expect(within(reactionsCell).getByText('❤️ 1')).toBeInTheDocument();
    fireEvent.click(reactionsCell);
    const sheet = dialogByName('Reações');
    expect(within(sheet).getByText('Ana')).toBeInTheDocument();
    expect(within(sheet).getByText('Bruno')).toBeInTheDocument();
    expect(within(sheet).getByText('Carla')).toBeInTheDocument();
    expect(within(sheet).getByText('👍 2')).toBeInTheDocument();
    expect(within(sheet).getByText('❤️ 1')).toBeInTheDocument();
  });

  it('a mutable idea has no reactions cell', async () => {
    mFetch.mockResolvedValue({ ideias: [ideia()] });
    renderIdeia('i1');
    await screen.findByRole('heading', { name: 'Bastidores' });
    expect(screen.queryByRole('button', { name: /Reações/ })).toBeNull();
  });

  it('Excluir asks; Cancelar calls nothing; confirm deletes, toasts and replaces to the list (Review Focus 2)', async () => {
    mFetch.mockResolvedValue({ ideias: [ideia()] });
    mDelete.mockResolvedValue({ ok: true });
    renderIdeia('i1');
    await screen.findByRole('heading', { name: 'Bastidores' });

    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    const confirm = dialogByName('Excluir esta ideia?');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mDelete).not.toHaveBeenCalled();

    mFetch.mockResolvedValue({ ideias: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    fireEvent.click(
      within(dialogByName('Excluir esta ideia?')).getByRole('button', { name: 'Excluir' }),
    );
    expect(await screen.findByText('lista-de-ideias')).toBeInTheDocument();
    expect(mDelete).toHaveBeenCalledWith(TOKEN, 'i1');
    expect(mToast.success).toHaveBeenCalledWith('Ideia excluída.');
    expect(screen.getByTestId('loc')).toHaveAttribute('data-path', LIST);
    expect(screen.getByTestId('loc')).toHaveAttribute('data-nav', 'REPLACE');
    await waitFor(() => expect(mFetch).toHaveBeenCalledTimes(2));
  });

  it('after a delete the list cache drops the idea by the time the list shows (no stale row)', async () => {
    mFetch.mockResolvedValue({ ideias: [ideia(), ideia({ id: 'i2', titulo: 'Outra' })] });
    mDelete.mockResolvedValue({ ok: true });
    const client = renderIdeia('i1');
    await screen.findByRole('heading', { name: 'Bastidores' });

    // The refetch never lands: only the page itself can drop the row.
    mFetch.mockReturnValue(new Promise(() => undefined));
    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    fireEvent.click(
      within(dialogByName('Excluir esta ideia?')).getByRole('button', { name: 'Excluir' }),
    );
    expect(await screen.findByText('lista-de-ideias')).toBeInTheDocument();
    const cached = client.getQueryData<{ ideias: HubIdeia[] }>(['hub-ideias', TOKEN]);
    expect(cached?.ideias.map((x) => x.id)).toEqual(['i2']);
  });

  it('a failed delete toasts and stays on the screen', async () => {
    mFetch.mockResolvedValue({ ideias: [ideia()] });
    mDelete.mockRejectedValue(new Error('Sem conexão'));
    renderIdeia('i1');
    await screen.findByRole('heading', { name: 'Bastidores' });
    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    fireEvent.click(
      within(dialogByName('Excluir esta ideia?')).getByRole('button', { name: 'Excluir' }),
    );
    await waitFor(() => expect(mToast.error).toHaveBeenCalledWith('Sem conexão'));
    expect(mToast.success).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Bastidores' })).toBeInTheDocument();
    expect(screen.getByTestId('loc')).toHaveAttribute('data-path', `${LIST}?ideia=i1`);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Excluir' })).toBeEnabled());
  });

  it('Editar opens the sheet with the idea values', async () => {
    mFetch.mockResolvedValue({ ideias: [ideia()] });
    renderIdeia('i1');
    await screen.findByRole('heading', { name: 'Bastidores' });
    fireEvent.click(editButton()!);
    const sheet = dialogByName('Editar ideia');
    expect(within(sheet).getByLabelText('Título')).toHaveValue('Bastidores');
    expect(within(sheet).getByLabelText('Descrição')).toHaveValue('Mostrar a equipe trabalhando');
  });

  it('removing an uploaded image asks first (ruling 5)', async () => {
    mFetch.mockResolvedValue({ ideias: [ideia()] });
    mDeleteImage.mockResolvedValue({ ok: true } as never);
    renderIdeia('i1');
    await screen.findByRole('heading', { name: 'Bastidores' });

    fireEvent.click(screen.getAllByRole('button', { name: 'Remover imagem' })[1]);
    const confirm = dialogByName('Remover esta imagem?');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mDeleteImage).not.toHaveBeenCalled();

    // A second confirm with the same title must open again.
    fireEvent.click(screen.getAllByRole('button', { name: 'Remover imagem' })[1]);
    fireEvent.click(
      within(dialogByName('Remover esta imagem?')).getByRole('button', {
        name: 'Remover imagem',
      }),
    );
    await waitFor(() => expect(mDeleteImage).toHaveBeenCalledWith(TOKEN, 'i1', 102));
    await waitFor(() => expect(mFetch).toHaveBeenCalledTimes(2));
  });

  it('removing the audio asks first (ruling 5)', async () => {
    mFetch.mockResolvedValue({ ideias: [ideia()] });
    mDeleteAudio.mockResolvedValue({ ok: true } as never);
    renderIdeia('i1');
    await screen.findByRole('heading', { name: 'Bastidores' });

    fireEvent.click(screen.getByRole('button', { name: 'Remover áudio' }));
    const confirm = dialogByName('Remover o áudio?');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mDeleteAudio).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Remover áudio' }));
    fireEvent.click(
      within(dialogByName('Remover o áudio?')).getByRole('button', { name: 'Remover áudio' }),
    );
    await waitFor(() => expect(mDeleteAudio).toHaveBeenCalledWith(TOKEN, 'i1'));
    await waitFor(() => expect(mFetch).toHaveBeenCalledTimes(2));
  });

  it('a failed image removal toasts and stays inline', async () => {
    mFetch.mockResolvedValue({ ideias: [ideia()] });
    mDeleteImage.mockRejectedValue(new Error('Falhou a remoção'));
    renderIdeia('i1');
    await screen.findByRole('heading', { name: 'Bastidores' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Remover imagem' })[0]);
    fireEvent.click(
      within(dialogByName('Remover esta imagem?')).getByRole('button', {
        name: 'Remover imagem',
      }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Falhou a remoção');
    expect(mToast.error).toHaveBeenCalledWith('Falhou a remoção');
  });

  it('a client idea without audio offers the recorder', async () => {
    mFetch.mockResolvedValue({ ideias: [ideia({ audio: null })] });
    renderIdeia('i1');
    await screen.findByRole('heading', { name: 'Bastidores' });
    expect(screen.getByTestId('recorder')).toBeInTheDocument();
  });

  it('recording unsupported: no recorder, the audio plays and can be removed (Review Focus 6)', async () => {
    support.value = false;
    mFetch.mockResolvedValue({ ideias: [ideia()] });
    renderIdeia('i1');
    expect(await screen.findByTestId('audio-player')).toBeInTheDocument();
    expect(screen.queryByTestId('recorder')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Gravar novamente' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remover áudio' })).toBeInTheDocument();
  });

  it('recording unsupported and no audio: no audio group at all', async () => {
    support.value = false;
    mFetch.mockResolvedValue({ ideias: [ideia({ audio: null })] });
    renderIdeia('i1');
    await screen.findByRole('heading', { name: 'Bastidores' });
    expect(screen.queryByTestId('recorder')).toBeNull();
    expect(screen.queryByText('Áudio')).toBeNull();
  });

  it('an id missing from the list shows the unavailable state with a way back (Review Focus 7)', async () => {
    mFetch.mockResolvedValue({ ideias: [ideia()] });
    renderIdeia('nope');
    expect(await screen.findByText('Esta ideia não está mais disponível.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver as ideias' })).toHaveAttribute('href', LIST);
    expect(editButton()).toBeNull();
  });

  it('loading, then a failed list shows the error with retry', async () => {
    // A 4xx: useHubIdeias never retries it, so the error shows at once.
    mFetch.mockRejectedValueOnce(new Error('HTTP 404'));
    renderIdeia('i1');
    expect(screen.getByRole('status')).toHaveTextContent('Carregando…');
    expect(await screen.findByText('Erro ao carregar ideias')).toBeInTheDocument();
    mFetch.mockResolvedValue({ ideias: [ideia()] });
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('heading', { name: 'Bastidores' })).toBeInTheDocument();
  });

  it('an idea dropped by a refetch while the edit sheet is open stays until the sheet closes (Review Focus 7)', async () => {
    mFetch.mockResolvedValue({ ideias: [ideia()] });
    const client = renderIdeia('i1');
    await screen.findByRole('heading', { name: 'Bastidores' });
    fireEvent.click(editButton()!);
    expect(dialogByName('Editar ideia')).toBeInTheDocument();

    mFetch.mockResolvedValue({ ideias: [] });
    await client.invalidateQueries({ queryKey: ['hub-ideias', TOKEN] });
    await waitFor(() => expect(mFetch).toHaveBeenCalledTimes(2));
    // The open sheet hides the page from the accessibility tree, so look it up as hidden.
    expect(screen.getByRole('heading', { name: 'Bastidores', hidden: true })).toBeInTheDocument();
    expect(within(dialogByName('Editar ideia')).getByLabelText('Título')).toHaveValue('Bastidores');

    fireEvent.click(within(dialogByName('Editar ideia')).getByRole('button', { name: 'Concluir' }));
    expect(await screen.findByText('Esta ideia não está mais disponível.')).toBeInTheDocument();
  });
});
