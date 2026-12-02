import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const unsaved = vi.fn();
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: (v: boolean) => unsaved(v) }));
vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast };
});
vi.mock('../../../api', () => ({
  fetchBriefing: vi.fn(),
  submitBriefingAnswer: vi.fn(),
  presignBriefingAudio: vi.fn(),
  finalizeBriefingAudio: vi.fn(),
  retryBriefingTranscription: vi.fn(),
  deleteBriefingAudio: vi.fn(),
}));
vi.mock('../../../services/briefingAudio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/briefingAudio')>()),
  uploadBriefingAudio: vi.fn(),
}));
vi.mock('@mesaas/ui/AudioPlayer', () => ({
  AudioPlayer: ({ durationSeconds }: { durationSeconds?: number | null }) => (
    <div data-testid="audio-player">{`player ${durationSeconds ?? 0}s`}</div>
  ),
}));
vi.mock('@mesaas/ui/AudioRecorder', () => ({
  isRecordingSupported: () => true,
  formatDuration: () => '5:00',
  AudioRecorder: () => <button type="button">fake-record</button>,
}));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import { fetchBriefing, submitBriefingAnswer } from '../../../api';
import { HubContext } from '../../../HubContext';
import type { HubBootstrap } from '../../../types';
import { BriefingAppPage } from '../BriefingAppPage';

const TOKEN = 'token-publico';

function renderStaff() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: {
      cliente_nome: 'Clínica Vida',
      workspace: { name: 'Studio Aurora' },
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
        <MemoryRouter>
          <BriefingAppPage />
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

describe('BriefingAppPage (staff)', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });

  it('reads the answers without editing, recording, retrying or removing', async () => {
    vi.mocked(fetchBriefing).mockResolvedValue({
      briefings: [
        {
          id: 'b1',
          title: 'Inicial',
          display_order: 0,
          questions: [
            {
              id: 'q1',
              question: 'Marca?',
              answer: 'Resposta do cliente',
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
    });
    renderStaff();
    expect(await screen.findByText('player 65s')).toBeInTheDocument();
    const field = screen.getByLabelText('Marca?');
    expect(field).toHaveValue('Resposta do cliente');
    expect(field).toHaveAttribute('readonly');
    expect(screen.queryByText('fake-record')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remover áudio' })).toBeNull();

    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.change(field, { target: { value: 'Outro texto' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    vi.useRealTimers();
    expect(submitBriefingAnswer).not.toHaveBeenCalled();
    expect(unsaved).not.toHaveBeenCalledWith(true);
  });
});
