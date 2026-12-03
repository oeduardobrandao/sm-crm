import { useCallback, useEffect, useRef, useState } from 'react';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import type { RecorderPhase } from '@mesaas/ui/AudioRecorder';
import { deleteBriefingAudio, retryBriefingTranscription } from '../api';
import { describeAudioError, uploadBriefingAudio } from '../services/briefingAudio';
import type { BriefingAudio, BriefingAudioResponse, BriefingQuestion } from '../types';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
export type TranscriptionKind = 'done' | 'pending' | 'failed' | null;

export interface BriefingAnswerMessages {
  saveTextError: string;
  uploadFailed: string;
  transcribeFailed: string;
  removeFailed: string;
}

export interface BriefingAnswerArgs {
  token: string;
  question: BriefingQuestion;
  readOnly: boolean;
  onSave: (answer: string, signal: AbortSignal) => Promise<void>;
  onAudioChanged: () => void;
  messages: BriefingAnswerMessages;
}

export interface BriefingAnswer {
  answer: string;
  status: SaveStatus;
  change: (value: string) => void;
  audio: BriefingAudio | null;
  transcription: TranscriptionKind;
  audioError: string | null;
  phase: RecorderPhase;
  busyAction: 'retry' | 'remove' | null;
  locked: boolean;
  /** Rejects when the flush of pending text or the upload fails. */
  recorded: (blob: Blob, mime: string, durationSeconds: number) => Promise<void>;
  retry: () => Promise<void>;
  remove: () => Promise<void>;
}

/**
 * One briefing answer: the debounced text save and the audio actions (record, retry the
 * transcription, remove). Shared by the web Briefing page and the app screen; no markup here.
 * A question that unmounts with a pending debounce still saves it (no cleanup, as the web did).
 */
export function useBriefingAnswer({
  token,
  question,
  readOnly,
  onSave,
  onAudioChanged,
  messages,
}: BriefingAnswerArgs): BriefingAnswer {
  const [answer, setAnswer] = useState(question.answer ?? '');
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [phase, setPhase] = useState<RecorderPhase>('idle');
  const [audio, setAudio] = useState<BriefingAudio | null>(question.audio);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'retry' | 'remove' | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Tracks the most recently typed value and whether a debounced save for it
  // hasn't landed yet. An audio action (record, retry) that starts while this
  // is dirty must flush it first — the server computes the "done" transcript
  // append from the DB row's current `answer`, so a cancelled debounce would
  // let the server overwrite the user's unsaved edit with a stale value.
  const pendingRef = useRef<{ value: string; dirty: boolean }>({ value: answer, dirty: false });
  // One controller per outstanding save. A new save aborts the previous one so
  // that a save still waiting out a 429 backoff (see api.ts) never replays its
  // now-stale text over the newer edit. The aborted save is "superseded", not
  // failed: its outcome is ignored and the newer save drives `status`.
  const saveAbortRef = useRef<AbortController | null>(null);

  function beginSave(): AbortController {
    saveAbortRef.current?.abort();
    const controller = new AbortController();
    saveAbortRef.current = controller;
    return controller;
  }
  const locked = phase !== 'idle' || busyAction !== null;
  // Typed text not yet saved, a save in flight, or an audio upload / transcription in
  // progress: a silent version swap must wait.
  useUnsavedWork(answer !== (question.answer ?? '') || status === 'saving' || locked);

  // The server is the source of truth for audio: a background refetch (e.g.
  // triggered by onAudioChanged after another tab removed it, or after this
  // question's upload failed) must replace the local audio state.
  //
  // It's also the source of truth for the answer text once it diverges from
  // what's shown locally — this covers an upload that failed on the client
  // (network drop) but actually finished server-side, appending the
  // transcript to `answer` before the response was lost; the refetch that
  // follows (onAudioChanged) brings back a fresher `question.answer` than
  // local state. We only take it over when nothing local is in flight or
  // unsaved: never while the user is actively typing (a dirty pending save)
  // or while a save/audio action is being flushed to the server.
  useEffect(() => {
    setAudio(question.audio);
    if (
      question.answer != null &&
      question.answer !== answer &&
      !pendingRef.current.dirty &&
      status !== 'saving' &&
      phase === 'idle' &&
      busyAction === null
    ) {
      setAnswer(question.answer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question.audio, question.answer]);

  const change = useCallback(
    (value: string) => {
      if (readOnly) return;
      setAnswer(value);
      setStatus('saving');
      pendingRef.current = { value, dirty: true };
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(async () => {
        const { signal } = beginSave();
        try {
          await onSave(value, signal);
          if (signal.aborted) return;
          pendingRef.current = { value, dirty: false };
          setStatus('saved');
          setTimeout(() => setStatus('idle'), 2000);
        } catch {
          if (signal.aborted) return;
          setStatus('error');
        }
      }, 800);
    },
    [onSave, readOnly],
  );

  // Flushes a pending debounced save synchronously instead of letting
  // recorded/retry cancel it outright. Throws (after surfacing the failure
  // via `status`) when the save itself fails, so callers can abort the audio
  // action rather than proceed against a stale answer.
  async function flushPendingSave(): Promise<void> {
    if (!pendingRef.current.dirty) return;
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const value = pendingRef.current.value;
    const { signal } = beginSave();
    try {
      await onSave(value, signal);
      pendingRef.current = { value, dirty: false };
      setStatus('saved');
      setTimeout(() => setStatus('idle'), 2000);
    } catch {
      setStatus('error');
      throw new Error('flush-pending-save-failed');
    }
  }

  function applyResponse(res: BriefingAudioResponse) {
    if (res.answer !== null) setAnswer(res.answer);
    setAudio(res.audio);
    onAudioChanged();
  }

  async function recorded(blob: Blob, mime: string, durationSeconds: number) {
    // Locks the textarea and the recorder for the whole operation, including
    // the flush below — otherwise a second click on "Enviar" during that
    // network round-trip (busy was only set after the flush resolved) could
    // fire a second presign/upload/finalize before this one lands.
    setPhase('uploading');
    try {
      await flushPendingSave();
    } catch {
      const message = messages.saveTextError;
      setAudioError(message);
      setPhase('idle');
      throw new Error(message);
    }
    setAudioError(null);
    try {
      const res = await uploadBriefingAudio({
        token,
        questionId: question.id,
        blob,
        mime,
        durationSeconds,
        onPhase: setPhase,
      });
      applyResponse(res);
    } catch (e) {
      setAudioError(describeAudioError(e, messages.uploadFailed));
      // O servidor pode ter gravado o áudio antes da falha de rede (ex: o
      // upload/finalize terminou no servidor, mas a resposta não chegou) —
      // refaz a busca em vez de confiar só no estado local.
      onAudioChanged();
      throw e;
    } finally {
      setPhase('idle');
    }
  }

  async function retry() {
    // Locks the recorder/answer for the whole operation, including the flush
    // below — otherwise a second click on "Tentar novamente" during that
    // network round-trip (busyAction was only set after the flush resolved)
    // could fire a second transcription request before this one lands.
    setBusyAction('retry');
    try {
      await flushPendingSave();
    } catch {
      setAudioError(messages.saveTextError);
      setBusyAction(null);
      return;
    }
    setAudioError(null);
    try {
      applyResponse(await retryBriefingTranscription(token, question.id));
    } catch (e) {
      setAudioError(describeAudioError(e, messages.transcribeFailed));
    } finally {
      setBusyAction(null);
    }
  }

  async function remove() {
    setBusyAction('remove');
    setAudioError(null);
    try {
      await deleteBriefingAudio(token, question.id);
      setAudio(null);
      onAudioChanged();
    } catch (e) {
      setAudioError(describeAudioError(e, messages.removeFailed));
    } finally {
      setBusyAction(null);
    }
  }

  const transcription: TranscriptionKind =
    audio?.transcription_status === 'done'
      ? 'done'
      : audio?.transcription_status === 'pending'
        ? 'pending'
        : audio
          ? 'failed'
          : null;

  return {
    answer,
    status,
    change,
    audio,
    transcription,
    audioError,
    phase,
    busyAction,
    locked,
    recorded,
    retry,
    remove,
  };
}
