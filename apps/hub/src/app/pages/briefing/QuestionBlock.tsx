import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Cell, GroupedList, PhoneConfirmSheet } from '@mesaas/ios-kit';
import { AudioPlayer } from '@mesaas/ui/AudioPlayer';
import { AudioRecorder, formatDuration, isRecordingSupported } from '@mesaas/ui/AudioRecorder';
import { useReadOnly } from '../../../shell/useReadOnly';
import { useBriefingAnswer } from '../../../hooks/useBriefingAnswer';
import { MAX_AUDIO_SECONDS } from '../../../services/briefingAudio';
import { HUB_AUDIO_VARS } from '../../../lib/audioVars';
import type { BriefingQuestion } from '../../../types';

export interface QuestionBlockProps {
  token: string;
  question: BriefingQuestion;
  audioEnabled: boolean;
  onSave: (answer: string, signal: AbortSignal) => Promise<void>;
  onAudioChanged: () => void;
}

/**
 * One briefing question on the app screen: the question as the field's label, a group with the
 * growing answer field and its save line, the recorded audio with its actions, and the recorder.
 * The save and audio logic is the web page's (`useBriefingAnswer`).
 */
export function QuestionBlock({
  token,
  question,
  audioEnabled,
  onSave,
  onAudioChanged,
}: QuestionBlockProps) {
  const { t } = useTranslation('hubBriefing');
  const { t: ta } = useTranslation('hubApp');
  const readOnly = useReadOnly();
  const fieldId = useId();
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const {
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
  } = useBriefingAnswer({
    token,
    question,
    readOnly,
    onSave,
    onAudioChanged,
    messages: {
      saveTextError: t('question.saveTextError', 'Não foi possível salvar o texto. Tente de novo.'),
      uploadFailed: t('errors.uploadFailed', 'Não foi possível enviar o áudio.'),
      transcribeFailed: t('errors.transcribeFailed', 'Não foi possível transcrever.'),
      removeFailed: t('errors.removeFailed', 'Não foi possível remover o áudio.'),
    },
  });

  // Audio errors show inline and as a toast (plan rule 5). `retry` and `remove` never reject,
  // so the toast follows the error state rather than the promises.
  useEffect(() => {
    if (audioError) toast.error(audioError);
  }, [audioError]);

  // Grow with the text; the CSS min-height keeps three lines.
  useLayoutEffect(() => {
    const el = fieldRef.current;
    if (!el) return;
    el.style.height = 'auto';
    if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight}px`;
  }, [answer]);

  const statusText =
    status === 'saving'
      ? t('question.saving', 'Salvando…')
      : status === 'saved'
        ? t('question.saved', '✓ Salvo')
        : status === 'error'
          ? t('question.saveError', 'Não foi possível salvar. Tente de novo.')
          : '';

  const transcriptionLabel =
    transcription === 'done'
      ? t('question.transcriptionDone', 'Transcrição adicionada à resposta.')
      : transcription === 'pending'
        ? t('question.transcriptionPending', 'Transcrição pendente.')
        : transcription === 'failed'
          ? t('question.transcriptionFailed', 'Não foi possível transcrever este áudio.')
          : null;

  const actionsDisabled = busyAction !== null || locked;
  const showRecorder = !readOnly && audioEnabled && isRecordingSupported();

  return (
    <div className="hub-app-briefing__block">
      <label htmlFor={fieldId} className="hub-app-briefing__question">
        {question.question}
      </label>
      <GroupedList>
        <li className="phone-cell hub-app-briefing__field">
          <textarea
            ref={fieldRef}
            id={fieldId}
            aria-describedby={`${fieldId}-status`}
            rows={3}
            className="hub-app-briefing__input"
            value={answer}
            disabled={locked}
            readOnly={readOnly}
            onChange={(e) => change(e.target.value)}
            placeholder={t('question.placeholder', 'Digite sua resposta ou grave um áudio…')}
          />
          <p
            id={`${fieldId}-status`}
            aria-live="polite"
            className={
              status === 'error'
                ? 'hub-app-briefing__status hub-app-briefing__status--error'
                : status === 'saved'
                  ? 'hub-app-briefing__status hub-app-briefing__status--saved'
                  : 'hub-app-briefing__status'
            }
          >
            {statusText}
          </p>
        </li>
        {audio && (
          <li className="phone-cell hub-app-briefing__audio">
            <AudioPlayer
              src={audio.url}
              durationSeconds={audio.duration_seconds}
              label={t('question.audioResponseLabel', 'Resposta em áudio')}
              className="hub-app-briefing__player"
              style={HUB_AUDIO_VARS}
            />
            <p
              className={
                transcription === 'failed'
                  ? 'hub-app-briefing__note hub-app-briefing__note--error'
                  : 'hub-app-briefing__note'
              }
            >
              {transcriptionLabel}
            </p>
          </li>
        )}
        {audio && !readOnly && audioEnabled && audio.transcription_status !== 'done' && (
          <Cell
            label={
              busyAction === 'retry'
                ? t('question.retrying', 'Transcrevendo…')
                : t('question.retry', 'Tentar novamente')
            }
            disabled={actionsDisabled}
            onClick={() => void retry()}
          />
        )}
        {audio && !readOnly && (
          <Cell
            label={
              busyAction === 'remove'
                ? t('question.removing', 'Removendo…')
                : t('question.remove', 'Remover áudio')
            }
            destructive
            disabled={actionsDisabled}
            aria-haspopup="dialog"
            onClick={() => setConfirmRemove(true)}
          />
        )}
        {showRecorder && (
          <li className="phone-cell hub-app-briefing__audio" style={HUB_AUDIO_VARS}>
            <AudioRecorder
              phase={phase}
              disabled={busyAction !== null}
              onRecorded={recorded}
              sendLabel={t('recorder.send', 'Enviar')}
              hint={t('recorder.maxDuration', 'Até {{duration}} por resposta.', {
                duration: formatDuration(MAX_AUDIO_SECONDS),
              })}
              labels={{
                record: t('recorder.record', 'Gravar áudio'),
                uploading: t('recorder.uploading', 'Enviando áudio…'),
                transcribing: t('recorder.transcribing', 'Transcrevendo…'),
                micPermissionDenied: t(
                  'recorder.micPermissionDenied',
                  'Permita o acesso ao microfone no navegador para gravar.',
                ),
                micUnavailable: t(
                  'recorder.micUnavailable',
                  'Não foi possível acessar o microfone.',
                ),
                stop: t('recorder.stop', 'Parar'),
                stopAria: t('recorder.stopAria', 'Parar gravação'),
                progressAria: t('recorder.progressAria', 'Tempo de gravação'),
                remainingWarning: (remaining) =>
                  t(
                    'recorder.remainingWarning',
                    'Restam {{remaining}}. A gravação para sozinha no limite.',
                    { remaining },
                  ),
                previewLabel: t('recorder.previewLabel', 'Prévia'),
                sending: t('recorder.sending', 'Enviando…'),
                discard: t('recorder.discard', 'Descartar'),
              }}
            />
          </li>
        )}
      </GroupedList>
      {audioError && (
        <p role="alert" className="hub-app-briefing__status hub-app-briefing__status--error">
          {audioError}
        </p>
      )}
      {!readOnly && (
        <PhoneConfirmSheet
          open={confirmRemove}
          title={ta('briefing.removeAudioTitle', 'Remover o áudio?')}
          message={ta('briefing.removeAudioBody', 'A gravação desta resposta será apagada.')}
          actions={[
            {
              label: ta('briefing.removeAudioConfirm', 'Remover'),
              destructive: true,
              onSelect: () => {
                setConfirmRemove(false);
                void remove();
              },
            },
          ]}
          onCancel={() => setConfirmRemove(false)}
        />
      )}
    </div>
  );
}
