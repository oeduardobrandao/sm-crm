import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { recordingSupported } = vi.hoisted(() => ({ recordingSupported: vi.fn(() => true) }));

vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: vi.fn() }));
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
  isRecordingSupported: () => recordingSupported(),
  formatDuration: (seconds: number) => {
    const s = Math.max(0, Math.floor(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  },
  AudioRecorder: ({
    onRecorded,
    phase,
  }: {
    onRecorded: (b: Blob, m: string, s: number) => Promise<void>;
    phase: string;
  }) => (
    <button
      type="button"
      data-phase={phase}
      onClick={() => {
        onRecorded(new Blob(['abc']), 'audio/webm', 3).catch(() => {});
      }}
    >
      fake-record
    </button>
  ),
}));

import { i18n } from '@mesaas/i18n';
import { toast } from 'sonner';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import {
  deleteBriefingAudio,
  fetchBriefing,
  retryBriefingTranscription,
  submitBriefingAnswer,
} from '../../../api';
import { uploadBriefingAudio } from '../../../services/briefingAudio';
import { HubContext } from '../../../HubContext';
import type { Briefing, BriefingAudio, HubBootstrap } from '../../../types';
import { BriefingAppPage } from '../BriefingAppPage';

const mFetch = vi.mocked(fetchBriefing);
const mSubmit = vi.mocked(submitBriefingAnswer);
const mRetry = vi.mocked(retryBriefingTranscription);
const mDelete = vi.mocked(deleteBriefingAudio);
const mUpload = vi.mocked(uploadBriefingAudio);
const mToast = vi.mocked(toast);

const TOKEN = 'token-publico';

const AUDIO: BriefingAudio = {
  url: 'https://get/x.webm',
  mime: 'audio/webm',
  duration_seconds: 65,
  transcription_status: 'failed',
  recorded_at: '2026-09-03T00:00:00Z',
};

function q(
  id: string,
  question: string,
  section: string | null = null,
  audio: BriefingAudio | null = null,
) {
  return { id, question, answer: null, section, display_order: 0, audio };
}

function briefing(id: string, title: string, questions: ReturnType<typeof q>[]): Briefing {
  return { id, title, display_order: 0, questions };
}

const ONE = { briefings: [briefing('b1', 'Inicial', [q('q1', 'Marca?'), q('q2', 'Público?')])] };

function renderPage(bootstrap: Partial<HubBootstrap> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: {
      cliente_nome: 'Clínica Vida',
      workspace: { name: 'Studio Aurora' },
      feature_briefing_audio: true,
      ...bootstrap,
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
        <MemoryRouter>
          <BriefingAppPage />
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
  return { client };
}

describe('BriefingAppPage', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    recordingSupported.mockReturnValue(true);
    mFetch.mockResolvedValue(ONE);
    mSubmit.mockResolvedValue({ ok: true } as never);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  describe('briefing picker', () => {
    it('is hidden with one briefing', async () => {
      renderPage();
      await screen.findByText('Marca?');
      expect(screen.queryByRole('button', { name: /^Briefing/ })).toBeNull();
    });

    it('shows the active title, lists every briefing and switches, resetting the section', async () => {
      mFetch.mockResolvedValue({
        briefings: [
          briefing('b1', 'Inicial', [q('q1', 'Marca?', 'Marca'), q('q2', 'Tom?', 'Voz')]),
          briefing('b2', 'Campanha', [q('q3', 'Objetivo?', 'Meta'), q('q4', 'Prazo?', 'Datas')]),
        ],
      });
      renderPage();
      await screen.findByText('Marca?');
      // Move to the second section of the first briefing.
      fireEvent.click(screen.getByRole('tab', { name: 'Voz' }));
      expect(screen.getByText('Tom?')).toBeInTheDocument();

      const cell = screen.getByRole('button', { name: /^Briefing/ });
      expect(cell).toHaveTextContent('Inicial');
      fireEvent.click(cell);
      const sheet = await screen.findByRole('dialog', { name: 'Escolher briefing' });
      expect(within(sheet).getByText('Inicial')).toBeInTheDocument();
      fireEvent.click(within(sheet).getByText('Campanha'));

      expect(await screen.findByText('Objetivo?')).toBeInTheDocument();
      expect(screen.queryByText('Prazo?')).toBeNull();
      expect(screen.getByRole('tab', { name: 'Meta' })).toHaveAttribute('aria-selected', 'true');
      await waitFor(() =>
        expect(screen.getByRole('button', { name: /^Briefing/ })).toHaveTextContent('Campanha'),
      );
    });
  });

  describe('sections', () => {
    it('are hidden with one section', async () => {
      renderPage();
      await screen.findByText('Marca?');
      expect(screen.queryByRole('tablist')).toBeNull();
      expect(screen.getByText('Público?')).toBeInTheDocument();
    });

    it('are chips, and a chip shows only its questions', async () => {
      mFetch.mockResolvedValue({
        briefings: [
          briefing('b1', 'Inicial', [q('q1', 'Marca?', 'Marca'), q('q2', 'Público?', null)]),
        ],
      });
      renderPage();
      await screen.findByText('Marca?');
      const row = screen.getByRole('tablist', { name: 'Seções' });
      expect(
        within(row)
          .getAllByRole('tab')
          .map((t) => t.textContent),
      ).toEqual(['Marca', 'Geral']);
      expect(screen.queryByText('Público?')).toBeNull();
      fireEvent.click(within(row).getByRole('tab', { name: 'Geral' }));
      expect(screen.getByText('Público?')).toBeInTheDocument();
      expect(screen.queryByText('Marca?')).toBeNull();
    });
  });

  describe('answer', () => {
    it('saves the latest text after 800 ms: saving, then saved', async () => {
      renderPage();
      await screen.findByText('Marca?');
      vi.useFakeTimers();
      const field = screen.getByLabelText('Marca?');
      fireEvent.change(field, { target: { value: 'Pri' } });
      fireEvent.change(field, { target: { value: 'Primeira' } });
      expect(screen.getByText('Salvando…')).toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(700);
      });
      expect(mSubmit).not.toHaveBeenCalled();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(mSubmit).toHaveBeenCalledTimes(1);
      expect(mSubmit).toHaveBeenCalledWith(TOKEN, 'q1', 'Primeira', expect.any(AbortSignal));
      expect(screen.getByText('✓ Salvo')).toBeInTheDocument();
      expect(screen.getByText('✓ Salvo')).toHaveAttribute('aria-live', 'polite');
      expect(field).toHaveAccessibleDescription('✓ Salvo');
    });

    it('a failed save shows the error inline only', async () => {
      mSubmit.mockRejectedValue(new Error('HTTP 500'));
      renderPage();
      await screen.findByText('Marca?');
      vi.useFakeTimers();
      fireEvent.change(screen.getByLabelText('Marca?'), { target: { value: 'Novo' } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(900);
      });
      const line = screen.getByText('Não foi possível salvar. Tente de novo.');
      expect(line).toHaveClass('hub-app-briefing__status--error');
      expect(mToast.error).not.toHaveBeenCalled();
    });
  });

  describe('audio', () => {
    function withAudio(audio: BriefingAudio | null) {
      mFetch.mockResolvedValue({
        briefings: [briefing('b1', 'Inicial', [q('q1', 'Marca?', null, audio)])],
      });
    }

    it('failed: player, status and Tentar novamente', async () => {
      withAudio(AUDIO);
      mRetry.mockResolvedValue({
        ok: true,
        answer: 'Novo',
        transcript: 'Novo',
        audio: { ...AUDIO, transcription_status: 'done' },
      });
      renderPage();
      expect(await screen.findByText('player 65s')).toBeInTheDocument();
      expect(screen.getByText('Não foi possível transcrever este áudio.')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
      await waitFor(() => expect(mRetry).toHaveBeenCalledWith(TOKEN, 'q1'));
      await waitFor(() => expect(screen.getByLabelText('Marca?')).toHaveValue('Novo'));
      expect(screen.getByText('Transcrição adicionada à resposta.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull();
    });

    it('pending: status and Tentar novamente', async () => {
      withAudio({ ...AUDIO, transcription_status: 'pending' });
      renderPage();
      expect(await screen.findByText('Transcrição pendente.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();
    });

    it('done: status, no Tentar novamente', async () => {
      withAudio({ ...AUDIO, transcription_status: 'done' });
      renderPage();
      expect(await screen.findByText('Transcrição adicionada à resposta.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Remover áudio' })).toBeInTheDocument();
    });

    it('no Tentar novamente and no recorder with the feature off', async () => {
      withAudio(AUDIO);
      renderPage({ feature_briefing_audio: false });
      await screen.findByText('player 65s');
      expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull();
      expect(screen.queryByText('fake-record')).toBeNull();
      expect(screen.getByRole('button', { name: 'Remover áudio' })).toBeInTheDocument();
    });

    it('Remover áudio asks first: cancel calls nothing', async () => {
      withAudio(AUDIO);
      renderPage();
      fireEvent.click(await screen.findByRole('button', { name: 'Remover áudio' }));
      const sheet = await screen.findByRole('dialog');
      expect(within(sheet).getByText('Remover o áudio?')).toBeInTheDocument();
      expect(
        within(sheet).getByText('A gravação desta resposta será apagada.'),
      ).toBeInTheDocument();
      fireEvent.click(within(sheet).getByRole('button', { name: 'Cancelar' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(mDelete).not.toHaveBeenCalled();
    });

    it('Remover áudio: confirm removes', async () => {
      withAudio(AUDIO);
      mDelete.mockResolvedValue({ ok: true } as never);
      renderPage();
      fireEvent.click(await screen.findByRole('button', { name: 'Remover áudio' }));
      const sheet = await screen.findByRole('dialog');
      fireEvent.click(within(sheet).getByRole('button', { name: 'Remover' }));
      await waitFor(() => expect(mDelete).toHaveBeenCalledWith(TOKEN, 'q1'));
      await waitFor(() => expect(screen.queryByText('player 65s')).toBeNull());
    });

    it('a failed removal shows inline and toasts', async () => {
      withAudio(AUDIO);
      mDelete.mockRejectedValue(new Error('boom'));
      renderPage();
      fireEvent.click(await screen.findByRole('button', { name: 'Remover áudio' }));
      const sheet = await screen.findByRole('dialog');
      fireEvent.click(within(sheet).getByRole('button', { name: 'Remover' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Não foi possível remover o áudio.',
      );
      expect(mToast.error).toHaveBeenCalledWith('Não foi possível remover o áudio.');
    });

    it('the recorder needs the feature and recording support', async () => {
      recordingSupported.mockReturnValue(false);
      renderPage();
      await screen.findByText('Marca?');
      expect(screen.queryByText('fake-record')).toBeNull();
    });

    it('a recorded blob runs the upload', async () => {
      withAudio(null);
      mUpload.mockResolvedValue({
        ok: true,
        answer: 'Transcrito.',
        transcript: 'Transcrito.',
        audio: { ...AUDIO, transcription_status: 'done' },
      } as never);
      renderPage();
      fireEvent.click(await screen.findByText('fake-record'));
      await waitFor(() =>
        expect(mUpload).toHaveBeenCalledWith(
          expect.objectContaining({ token: TOKEN, questionId: 'q1', mime: 'audio/webm' }),
        ),
      );
      await waitFor(() => expect(screen.getByLabelText('Marca?')).toHaveValue('Transcrito.'));
      expect(screen.getByText('player 65s')).toBeInTheDocument();
    });

    it('a failed upload shows inline and toasts', async () => {
      withAudio(null);
      mUpload.mockRejectedValue(new Error('Áudio maior que 15 MB. Grave um trecho mais curto.'));
      renderPage();
      fireEvent.click(await screen.findByText('fake-record'));
      expect(await screen.findByRole('alert')).toHaveTextContent('Áudio maior que 15 MB.');
      expect(mToast.error).toHaveBeenCalledWith(
        'Áudio maior que 15 MB. Grave um trecho mais curto.',
      );
    });
  });

  describe('states', () => {
    it('loading renders no error', () => {
      mFetch.mockReturnValue(new Promise(() => {}));
      renderPage();
      expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
      expect(screen.queryByText('Não foi possível carregar o briefing.')).toBeNull();
    });

    it('a failed load shows the error cell, and retry refetches', async () => {
      mFetch.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(ONE);
      renderPage();
      const cell = await screen.findByRole('button', {
        name: /Não foi possível carregar o briefing/,
      });
      expect(cell).toHaveTextContent('Tentar novamente');
      fireEvent.click(cell);
      expect(await screen.findByText('Marca?')).toBeInTheDocument();
      expect(mFetch).toHaveBeenCalledTimes(2);
    });

    it('no briefings', async () => {
      mFetch.mockResolvedValue({ briefings: [] });
      renderPage();
      expect(await screen.findByText('Nenhum briefing disponível ainda.')).toBeInTheDocument();
    });

    it('an empty briefing shows no questions', async () => {
      mFetch.mockResolvedValue({ briefings: [briefing('b1', 'Inicial', [])] });
      renderPage();
      expect(await screen.findByText('Nenhuma pergunta neste briefing ainda.')).toBeInTheDocument();
    });
  });
});
