import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { HubContext } from '../../HubContext';

vi.mock('../../api', () => ({
  fetchIdeias: vi.fn(),
  createIdeia: vi.fn(),
  updateIdeia: vi.fn(),
  deleteIdeia: vi.fn(),
  deleteIdeiaImage: vi.fn(),
  retryIdeiaTranscription: vi.fn(),
  deleteIdeiaAudio: vi.fn(),
}));
vi.mock('../../services/ideiaAudio', () => ({ uploadIdeiaAudio: vi.fn() }));
vi.mock('../../services/ideiaMedia', () => ({ uploadIdeiaImage: vi.fn() }));
vi.mock('@mesaas/ui/AudioRecorder', () => ({
  isRecordingSupported: () => true,
  formatDuration: () => '0:00',
  AudioRecorder: () => <button type="button">fake-recorder</button>,
}));
vi.mock('@mesaas/ui/AudioPlayer', () => ({
  AudioPlayer: () => <div data-testid="audio-player">player</div>,
}));

import * as api from '../../api';
import { IdeiasPage } from '../IdeiasPage';

const IDEIA = {
  id: 'idea-1',
  titulo: 'Ideia da Aurora',
  descricao: 'Descrição.',
  links: [],
  tipo: 'ideia',
  status: 'nova',
  comentario_agencia: null,
  comentario_autor_id: null,
  comentario_at: null,
  comentario_autor: null,
  created_at: '2026-04-18T10:00:00.000Z',
  updated_at: '2026-04-18T10:00:00.000Z',
  ideia_reactions: [],
  images: [
    {
      id: 1,
      file_id: 5,
      url: 'https://cdn.x/a.png',
      thumbnail_url: null,
      blur_data_url: null,
      width: 10,
      height: 10,
      sort_order: 0,
    },
  ],
  origem: 'cliente',
  audio: {
    url: 'https://get/a.webm',
    mime: 'audio/webm',
    duration_seconds: 4,
    transcription_status: 'failed',
    recorded_at: '2026-04-18T10:00:00Z',
    transcript: null,
  },
};

function renderPage(readOnly: boolean, ideias: unknown[] = [IDEIA]) {
  vi.mocked(api.fetchIdeias).mockResolvedValue({ ideias } as never);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <HubContext.Provider
        value={
          {
            bootstrap: {
              workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
              cliente_nome: 'Aurora',
              is_active: true,
              cliente_id: 14,
              feature_mensagens: true,
              feature_briefing_audio: true,
            },
            token: 'tok',
            workspace: 'mesaas',
            readOnly,
            viewer: readOnly ? { kind: 'staff', nome: 'Marina' } : { kind: 'client' },
          } as never
        }
      >
        <MemoryRouter>
          <IdeiasPage />
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

describe('IdeiasPage read only', () => {
  it('ideias, read only: no new, edit, delete or upload control; the list and the detail still render', async () => {
    const { container } = renderPage(true);
    expect(await screen.findByText('Ideia da Aurora')).toBeInTheDocument();
    expect(screen.getByText('Descrição.')).toBeInTheDocument();
    expect(screen.getByTestId('audio-player')).toBeInTheDocument();
    expect(container.querySelector('img')).not.toBeNull();
    expect(screen.queryByRole('button', { name: /nova ideia/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Excluir' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /adicionar imagem/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /remover imagem/i })).not.toBeInTheDocument();
    expect(container.querySelector('input[type="file"]')).toBeNull();
    expect(screen.queryByText('fake-recorder')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /tentar novamente/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /remover áudio/i })).not.toBeInTheDocument();
    for (const fn of [
      api.createIdeia,
      api.updateIdeia,
      api.deleteIdeia,
      api.deleteIdeiaImage,
      api.deleteIdeiaAudio,
      api.retryIdeiaTranscription,
    ]) {
      expect(fn).not.toHaveBeenCalled();
    }
  });

  it('ideias, read only, empty list: no add button', async () => {
    renderPage(true, []);
    expect(await screen.findByText('Nenhuma ideia ainda')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /adicionar ideia/i })).not.toBeInTheDocument();
  });

  it('ideias, client: new, edit, delete and upload controls present', async () => {
    const { container } = renderPage(false);
    await screen.findByText('Ideia da Aurora');
    expect(screen.getByRole('button', { name: /nova ideia/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Editar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Excluir' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /adicionar imagem/i })).toBeInTheDocument();
    expect(container.querySelector('input[type="file"]')).not.toBeNull();
  });
});
