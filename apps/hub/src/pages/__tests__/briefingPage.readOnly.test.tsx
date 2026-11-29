import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { HubContext } from '../../HubContext';

vi.mock('../../api', () => ({
  fetchBriefing: vi.fn(),
  submitBriefingAnswer: vi.fn(),
  retryBriefingTranscription: vi.fn(),
  deleteBriefingAudio: vi.fn(),
}));
vi.mock('../../services/briefingAudio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/briefingAudio')>()),
  uploadBriefingAudio: vi.fn(),
}));
vi.mock('@mesaas/ui/AudioPlayer', () => ({
  AudioPlayer: () => <div data-testid="audio-player">player</div>,
}));
vi.mock('@mesaas/ui/AudioRecorder', () => ({
  isRecordingSupported: () => true,
  formatDuration: () => '0:00',
  AudioRecorder: () => <button type="button">fake-record</button>,
}));

import {
  deleteBriefingAudio,
  fetchBriefing,
  retryBriefingTranscription,
  submitBriefingAnswer,
} from '../../api';
import { uploadBriefingAudio } from '../../services/briefingAudio';
import { BriefingPage } from '../BriefingPage';

function renderPage(readOnly: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <HubContext.Provider
        value={
          {
            bootstrap: {
              workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
              cliente_nome: 'Clínica',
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
          <BriefingPage />
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(fetchBriefing).mockResolvedValue({
    briefings: [
      {
        id: 'b1',
        title: 'Briefing',
        display_order: 0,
        questions: [
          {
            id: 'q1',
            question: 'Marca?',
            answer: 'Antes.',
            section: null,
            display_order: 0,
            audio: {
              url: 'https://get/x.webm',
              mime: 'audio/webm',
              duration_seconds: 65,
              transcription_status: 'failed',
              recorded_at: '2026-09-03T00:00:00Z',
            },
          },
        ],
      },
    ],
  } as never);
});
afterEach(() => vi.clearAllMocks());

describe('BriefingPage read only', () => {
  it('briefing, read only: inputs are readOnly, typing calls nothing, no record, retry or delete button', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderPage(true);
      await screen.findByText('Marca?');
      const box = screen.getByRole('textbox') as HTMLTextAreaElement;
      expect(box).toHaveAttribute('readonly');
      fireEvent.change(box, { target: { value: 'Depois' } });
      await vi.advanceTimersByTimeAsync(2000);
      expect(box.value).toBe('Antes.');
      expect(submitBriefingAnswer).not.toHaveBeenCalled();
      expect(screen.getByTestId('audio-player')).toBeInTheDocument();
      expect(screen.queryByText('fake-record')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /tentar novamente/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /remover áudio/i })).not.toBeInTheDocument();
      expect(retryBriefingTranscription).not.toHaveBeenCalled();
      expect(deleteBriefingAudio).not.toHaveBeenCalled();
      expect(uploadBriefingAudio).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('briefing, client: editable with record, retry and remove', async () => {
    renderPage(false);
    await screen.findByText('Marca?');
    expect(screen.getByRole('textbox')).not.toHaveAttribute('readonly');
    expect(screen.getByText('fake-record')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /tentar novamente/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /remover áudio/i })).toBeInTheDocument();
  });
});
