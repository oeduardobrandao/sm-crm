import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useHub } from '../HubContext';
import { useReadOnly } from '../shell/useReadOnly';
import { fetchBriefing, submitBriefingAnswer } from '../api';
import { AudioPlayer } from '@mesaas/ui/AudioPlayer';
import { AudioRecorder, formatDuration, isRecordingSupported } from '@mesaas/ui/AudioRecorder';
import { MAX_AUDIO_SECONDS } from '../services/briefingAudio';
import { HUB_AUDIO_VARS } from '../lib/audioVars';
import { PageHeader } from '../components/PageHeader';
import { ScrollableTabs } from '../components/ScrollableTabs';
import type { BriefingQuestion } from '../types';
import { DocSkeleton } from '../components/Skeleton';
import { useBriefingGroups } from '../hooks/useBriefingGroups';
import { useBriefingAnswer } from '../hooks/useBriefingAnswer';

export function BriefingPage() {
  const { token, bootstrap } = useHub();
  // Gate de plano (Pro/Max). Ausente num bootstrap antigo = desligado; o
  // hub-briefing recusa a escrita de qualquer forma, isto só evita oferecer
  // um botão que responderia 403.
  const audioEnabled = bootstrap.feature_briefing_audio === true;
  const { t } = useTranslation('hubBriefing');
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['hub-briefing', token],
    queryFn: () => fetchBriefing(token),
  });

  const briefings = data?.briefings ?? [];
  const {
    briefingIndex: briefingTab,
    setBriefingIndex,
    sectionIndex: sectionTab,
    setSectionIndex: setSectionTab,
    activeBriefing,
    sections,
    hasBriefingTabs,
    hasSectionTabs,
    visibleQuestions,
  } = useBriefingGroups(briefings, t('page.generalSection', 'Geral'));

  function handleSave(questionId: string) {
    return async (answer: string, signal: AbortSignal) => {
      await submitBriefingAnswer(token, questionId, answer, signal);
      qc.invalidateQueries({ queryKey: ['hub-briefing', token] });
    };
  }

  return (
    <div className="max-w-5xl mx-auto hub-fade-up">
      <PageHeader
        title={t('common:nav.briefing', 'Briefing')}
        description={t(
          'page.description',
          'As informações que orientam a estratégia do seu projeto.',
        )}
      />
      {activeBriefing?.title && (
        <p className="-mt-6 mb-8 text-[15px] font-medium hub-tx3">{activeBriefing.title}</p>
      )}

      {isLoading ? (
        <DocSkeleton title={false} />
      ) : briefings.length === 0 ? (
        <div className="py-8 hub-tx3 text-sm">
          {t('page.noBriefings', 'Nenhum briefing disponível ainda.')}
        </div>
      ) : (
        <>
          {hasBriefingTabs && (
            <ScrollableTabs
              label={t('tabs.briefingsLabel', 'Briefings')}
              activeKey={briefingTab}
              className="mb-6"
            >
              {briefings.map((b, i) => (
                <button
                  key={b.id}
                  role="tab"
                  aria-selected={briefingTab === i}
                  data-active={briefingTab === i}
                  onClick={() => setBriefingIndex(i)}
                  className={`relative px-4 py-3 text-[13px] font-semibold whitespace-nowrap transition-colors ${
                    briefingTab === i ? 'hub-txt' : 'hub-tab-btn hub-tx3'
                  }`}
                >
                  {b.title || t('common:nav.briefing', 'Briefing')}
                  {briefingTab === i && (
                    <span className="absolute left-3 right-3 -bottom-[1px] h-[2px] rounded-full bg-[var(--hub-txt)]" />
                  )}
                </button>
              ))}
            </ScrollableTabs>
          )}

          {hasSectionTabs && (
            <ScrollableTabs
              label={t('tabs.sectionsLabel', 'Seções do briefing')}
              activeKey={sectionTab}
              className="mb-8"
            >
              {sections.map((s, i) => (
                <button
                  key={s.name}
                  role="tab"
                  aria-selected={sectionTab === i}
                  data-active={sectionTab === i}
                  onClick={() => setSectionTab(i)}
                  className={`relative px-4 py-3 text-[13px] font-medium whitespace-nowrap transition-colors ${
                    sectionTab === i ? 'hub-txt' : 'hub-tab-btn hub-tx3'
                  }`}
                >
                  {s.name}
                  {sectionTab === i && (
                    <span className="absolute left-3 right-3 -bottom-[1px] h-[2px] rounded-full bg-[var(--hub-bd2)]" />
                  )}
                </button>
              ))}
            </ScrollableTabs>
          )}

          {visibleQuestions.length === 0 ? (
            <div className="py-8 hub-tx3 text-sm">
              {t('page.noQuestions', 'Nenhuma pergunta neste briefing ainda.')}
            </div>
          ) : (
            <div className="space-y-4">
              {visibleQuestions.map((q) => (
                <QuestionItem
                  key={q.id}
                  token={token}
                  question={q}
                  onSave={handleSave(q.id)}
                  audioEnabled={audioEnabled}
                  onAudioChanged={() => qc.invalidateQueries({ queryKey: ['hub-briefing', token] })}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function QuestionItem({
  token,
  question,
  onSave,
  audioEnabled,
  onAudioChanged,
}: {
  token: string;
  question: BriefingQuestion;
  onSave: (answer: string, signal: AbortSignal) => Promise<void>;
  audioEnabled: boolean;
  onAudioChanged: () => void;
}) {
  const { t } = useTranslation('hubBriefing');
  const readOnly = useReadOnly();
  const {
    answer,
    status,
    change: handleChange,
    audio,
    transcription,
    audioError,
    phase,
    busyAction,
    locked,
    recorded: handleRecorded,
    retry: handleRetry,
    remove: handleRemove,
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

  const transcriptionLabel =
    transcription === 'done'
      ? t('question.transcriptionDone', 'Transcrição adicionada à resposta.')
      : transcription === 'pending'
        ? t('question.transcriptionPending', 'Transcrição pendente.')
        : transcription === 'failed'
          ? t('question.transcriptionFailed', 'Não foi possível transcrever este áudio.')
          : null;

  return (
    <div className="hub-card p-5 sm:p-6 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[14px] font-semibold hub-txt leading-snug">{question.question}</p>
        <span className="shrink-0 text-[12px] font-medium min-w-[56px] text-right">
          {status === 'saving' && (
            <span className="hub-tx3">{t('question.saving', 'Salvando…')}</span>
          )}
          {status === 'saved' && (
            <span className="text-emerald-600">{t('question.saved', '✓ Salvo')}</span>
          )}
          {status === 'error' && (
            <span className="text-red-500">
              {t('question.saveError', 'Não foi possível salvar. Tente de novo.')}
            </span>
          )}
        </span>
      </div>
      <textarea
        aria-label={t('question.placeholder', 'Digite sua resposta ou grave um áudio…')}
        className="hub-focus-accent w-full border hub-border rounded-lg px-3.5 py-3 text-[14px] resize-none min-h-[112px] bg-[color-mix(in_srgb,var(--hub-soft)_40%,transparent)] hub-txt placeholder:text-[var(--hub-tx3)] focus:outline-none focus:bg-[var(--hub-card)] focus:border-[var(--hub-bd2)] focus:ring-4 transition-all disabled:opacity-60"
        value={answer}
        disabled={locked}
        readOnly={readOnly}
        onChange={(e) => handleChange(e.target.value)}
        placeholder={t('question.placeholder', 'Digite sua resposta ou grave um áudio…')}
      />

      {audio && (
        <div className="space-y-2 rounded-lg border hub-border p-3">
          <AudioPlayer
            src={audio.url}
            durationSeconds={audio.duration_seconds}
            label={t('question.audioResponseLabel', 'Resposta em áudio')}
            className="hub-txt w-full max-w-[420px]"
            style={HUB_AUDIO_VARS}
          />
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className={audio.transcription_status === 'failed' ? 'text-red-500' : 'hub-tx3'}>
              {transcriptionLabel}
            </span>
            {!readOnly && audioEnabled && audio.transcription_status !== 'done' && (
              <button
                type="button"
                className="font-semibold underline hub-txt disabled:opacity-50"
                disabled={busyAction !== null || locked}
                onClick={() => void handleRetry()}
              >
                {busyAction === 'retry'
                  ? t('question.retrying', 'Transcrevendo…')
                  : t('question.retry', 'Tentar novamente')}
              </button>
            )}
            {!readOnly && (
              <button
                type="button"
                className="font-semibold underline hub-tx3 disabled:opacity-50"
                disabled={busyAction !== null || locked}
                onClick={() => void handleRemove()}
              >
                {busyAction === 'remove'
                  ? t('question.removing', 'Removendo…')
                  : t('question.remove', 'Remover áudio')}
              </button>
            )}
          </div>
        </div>
      )}

      {!readOnly && audioEnabled && isRecordingSupported() && (
        <div style={HUB_AUDIO_VARS}>
          <AudioRecorder
            phase={phase}
            disabled={busyAction !== null}
            onRecorded={handleRecorded}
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
              micUnavailable: t('recorder.micUnavailable', 'Não foi possível acessar o microfone.'),
              stop: t('recorder.stop', 'Parar'),
              stopAria: t('recorder.stopAria', 'Parar gravação'),
              progressAria: t('recorder.progressAria', 'Tempo de gravação'),
              remainingWarning: (remaining) =>
                t(
                  'recorder.remainingWarning',
                  'Restam {{remaining}}. A gravação para sozinha no limite.',
                  {
                    remaining,
                  },
                ),
              previewLabel: t('recorder.previewLabel', 'Prévia'),
              sending: t('recorder.sending', 'Enviando…'),
              discard: t('recorder.discard', 'Descartar'),
            }}
          />
        </div>
      )}
      {audioError && <p className="text-xs text-red-500">{audioError}</p>}
    </div>
  );
}
