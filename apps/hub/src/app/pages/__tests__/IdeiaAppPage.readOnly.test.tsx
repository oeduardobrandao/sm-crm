import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: () => undefined }));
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
  isRecordingSupported: () => true,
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

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubIdeas from '../../../../../../packages/i18n/locales/pt/hubIdeas.json';
import ptCommon from '../../../../../../packages/i18n/locales/pt/common.json';
import * as api from '../../../api';
import { uploadIdeiaAudio } from '../../../services/ideiaAudio';
import { uploadIdeiaImage } from '../../../services/ideiaMedia';
import { HubContext } from '../../../HubContext';
import { AppChromeProvider, useAppChromeState } from '../../ui/AppChromeContext';
import type { HubBootstrap, HubIdeia } from '../../../types';
import { IdeiaAppPage } from '../IdeiaAppPage';

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

const IDEIA: HubIdeia = {
  id: 'i1',
  titulo: 'Bastidores',
  descricao: 'Mostrar a equipe',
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
  images: [
    {
      id: 1,
      file_id: 101,
      url: 'https://cdn.test/full-1.jpg',
      thumbnail_url: 'https://cdn.test/thumb-1.jpg',
      blur_data_url: null,
      width: 800,
      height: 600,
      sort_order: 0,
    },
  ],
  origem: 'cliente',
  audio: {
    url: 'https://cdn.test/audio.webm',
    mime: 'audio/webm',
    duration_seconds: 12,
    transcription_status: 'failed',
    recorded_at: '2026-11-01T00:00:00.000Z',
    transcript: null,
  },
};

function ChromeProbe() {
  const chrome = useAppChromeState();
  return <div data-testid="chrome">{chrome.trailing}</div>;
}

describe('IdeiaAppPage (staff, read only)', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubIdeas', ptHubIdeas, true, true);
    i18n.addResourceBundle('pt', 'common', ptCommon, true, true);
    await i18n.changeLanguage('pt');
  });

  it('a client idea with images and audio: no write control, viewer and player still work (Review Focus 8)', async () => {
    vi.mocked(api.fetchIdeias).mockResolvedValue({ ideias: [IDEIA] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const value = {
      bootstrap: {
        workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
        cliente_nome: 'Aurora',
        is_active: true,
        cliente_id: 1,
        feature_briefing_audio: true,
      } as unknown as HubBootstrap,
      token: TOKEN,
      workspace: 'aurora',
      theme: 'light' as const,
      toggleTheme: () => undefined,
      person: null,
      signOut: () => undefined,
      viewer: { kind: 'staff' as const, nome: 'Eq' },
      readOnly: true,
    };
    render(
      <QueryClientProvider client={client}>
        <HubContext.Provider value={value}>
          <AppChromeProvider>
            <ChromeProbe />
            <MemoryRouter initialEntries={[`${BASE}/ideias?ideia=i1`]}>
              <Routes>
                <Route path="/:workspace/hub/:token">
                  <Route path="ideias" element={<IdeiaAppPage ideiaId="i1" />} />
                </Route>
              </Routes>
            </MemoryRouter>
          </AppChromeProvider>
        </HubContext.Provider>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Bastidores' })).toBeInTheDocument();
    expect(within(screen.getByTestId('chrome')).queryByRole('button')).toBeNull();
    for (const name of [
      'Editar',
      'Excluir',
      'Adicionar imagem',
      'Remover imagem',
      'Remover áudio',
      'Gravar novamente',
      'Tentar novamente',
    ]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.queryByTestId('recorder')).toBeNull();
    expect(document.querySelector('input[type="file"]')).toBeNull();

    expect(screen.getByTestId('audio-player')).toHaveTextContent('https://cdn.test/audio.webm');
    fireEvent.click(screen.getByRole('button', { name: 'Abrir imagem 1' }));
    expect(screen.getByTestId('viewer')).toHaveTextContent('https://cdn.test/full-1.jpg');

    for (const fn of [
      api.createIdeia,
      api.updateIdeia,
      api.deleteIdeia,
      api.deleteIdeiaImage,
      api.deleteIdeiaAudio,
      api.retryIdeiaTranscription,
      uploadIdeiaAudio,
      uploadIdeiaImage,
    ]) {
      expect(vi.mocked(fn)).not.toHaveBeenCalled();
    }
  });
});
