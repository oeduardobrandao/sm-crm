import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isRecordingSupported, type RecorderPhase } from '@mesaas/ui/AudioRecorder';
import { describeAudioError } from '@mesaas/ui/audio/validation';
import { deleteIdeiaAudio, retryIdeiaTranscription } from '../api';
import { uploadIdeiaAudio } from '../services/ideiaAudio';
import type { HubIdeia } from '../types';

/** The audio recording of a saved idea: record (or replace), retry the transcription, remove. */
export function useIdeiaAudio(a: {
  token: string;
  ideia: HubIdeia;
  canWrite: boolean;
  audioEnabled: boolean;
  onChanged: () => void;
}): {
  audio: HubIdeia['audio'];
  phase: RecorderPhase;
  busy: boolean;
  error: string | null;
  recording: boolean;
  setRecording: (v: boolean) => void;
  showRecorder: boolean;
  canRetry: boolean;
  canRemove: boolean;
  recorded: (blob: Blob, mime: string, seconds: number) => Promise<void>;
  retry: () => Promise<void>;
  remove: () => Promise<void>;
} {
  const { token, ideia, canWrite, audioEnabled, onChanged } = a;
  const { t } = useTranslation('hubIdeas');
  const [phase, setPhase] = useState<RecorderPhase>('idle');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const audio = ideia.audio;
  const showRecorder = canWrite && audioEnabled && isRecordingSupported();
  const canRemove = canWrite && !!audio;
  const canRetry = audio?.transcription_status === 'failed' && audioEnabled && canWrite;

  /** Rejects on failure (the recorder keeps the take), after setting `error`. */
  async function recorded(blob: Blob, mime: string, seconds: number) {
    setError(null);
    try {
      await uploadIdeiaAudio({
        token,
        ideiaId: ideia.id,
        blob,
        mime,
        durationSeconds: seconds,
        onPhase: setPhase,
      });
      setRecording(false);
      onChanged();
    } catch (e) {
      setError(
        describeAudioError(e, t('audio.uploadError', 'O envio do áudio falhou. Tente de novo.')),
      );
      throw e;
    } finally {
      setPhase('idle');
    }
  }

  async function retry() {
    setError(null);
    setBusy(true);
    try {
      await retryIdeiaTranscription(token, ideia.id);
      onChanged();
    } catch (e) {
      setError(describeAudioError(e, t('audio.retryError', 'Não foi possível transcrever agora.')));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setError(null);
    setBusy(true);
    try {
      await deleteIdeiaAudio(token, ideia.id);
      onChanged();
    } catch (e) {
      setError(describeAudioError(e, t('audio.removeError', 'Não foi possível remover o áudio.')));
    } finally {
      setBusy(false);
    }
  }

  return {
    audio,
    phase,
    busy,
    error,
    recording,
    setRecording,
    showRecorder,
    canRetry,
    canRemove,
    recorded,
    retry,
    remove,
  };
}
