import { useId } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Cell, Chip, ChipRow, GroupedList } from '@mesaas/ios-kit';
import { useHub } from '../../HubContext';
import { fetchBriefing, submitBriefingAnswer } from '../../api';
import { useBriefingGroups } from '../../hooks/useBriefingGroups';
import { BriefingPicker } from './briefing/BriefingPicker';
import { QuestionBlock } from './briefing/QuestionBlock';

/**
 * The app's Briefing: a briefing picker (with more than one), the sections as chips (with more
 * than one) and one block per question, saving as the client types. The nav bar title comes
 * from the shell; no large title here.
 */
export function BriefingAppPage() {
  const { token, bootstrap } = useHub();
  const audioEnabled = bootstrap.feature_briefing_audio === true;
  const { t } = useTranslation('hubApp');
  const { t: tb } = useTranslation('hubBriefing');
  const qc = useQueryClient();
  const panelId = useId();
  const { data, isLoading, isError } = useQuery({
    queryKey: ['hub-briefing', token],
    queryFn: () => fetchBriefing(token),
  });

  const briefings = data?.briefings ?? [];
  const {
    briefingIndex,
    setBriefingIndex,
    sectionIndex,
    setSectionIndex,
    sections,
    hasBriefingTabs,
    hasSectionTabs,
    visibleQuestions,
  } = useBriefingGroups(briefings, tb('page.generalSection', 'Geral'));

  const invalidate = () => qc.invalidateQueries({ queryKey: ['hub-briefing', token] });

  function handleSave(questionId: string) {
    return async (answer: string, signal: AbortSignal) => {
      await submitBriefingAnswer(token, questionId, answer, signal);
      void invalidate();
    };
  }

  if (isLoading) return <div aria-busy="true" />;

  if (isError && data === undefined) {
    return (
      <div className="hub-app-briefing">
        <GroupedList aria-label={t('briefing.loadError', 'Não foi possível carregar o briefing.')}>
          <Cell
            label={t('briefing.loadError', 'Não foi possível carregar o briefing.')}
            subtitle={t('briefing.retry', 'Tentar novamente')}
            onClick={() => void qc.refetchQueries({ queryKey: ['hub-briefing', token] })}
          />
        </GroupedList>
      </div>
    );
  }

  if (briefings.length === 0) {
    return (
      <div className="hub-app-briefing">
        <p className="hub-app-briefing__empty">
          {tb('page.noBriefings', 'Nenhum briefing disponível ainda.')}
        </p>
      </div>
    );
  }

  const activeSection = Math.min(sectionIndex, sections.length - 1);

  return (
    <div className="hub-app-briefing">
      {hasBriefingTabs && (
        <BriefingPicker briefings={briefings} index={briefingIndex} onChange={setBriefingIndex} />
      )}
      {hasSectionTabs && (
        <ChipRow
          aria-label={t('briefing.sections', 'Seções')}
          semantics="tablist"
          className="hub-app-briefing__sections"
        >
          {sections.map((s, i) => (
            <Chip
              key={s.name}
              label={s.name}
              selected={i === activeSection}
              controls={panelId}
              onClick={() => setSectionIndex(i)}
            />
          ))}
        </ChipRow>
      )}
      <div
        id={panelId}
        role={hasSectionTabs ? 'tabpanel' : undefined}
        className="hub-app-briefing__questions"
      >
        {visibleQuestions.length === 0 ? (
          <p className="hub-app-briefing__empty">
            {tb('page.noQuestions', 'Nenhuma pergunta neste briefing ainda.')}
          </p>
        ) : (
          visibleQuestions.map((q) => (
            <QuestionBlock
              key={q.id}
              token={token}
              question={q}
              audioEnabled={audioEnabled}
              onSave={handleSave(q.id)}
              onAudioChanged={() => void invalidate()}
            />
          ))
        )}
      </div>
    </div>
  );
}
