import { useTranslation } from 'react-i18next';
import { GroupedList, PickerCell } from '@mesaas/ios-kit';
import type { Briefing } from '../../../types';

export interface BriefingPickerProps {
  briefings: Briefing[];
  /** Index of the active briefing (clamped like `useBriefingGroups` reads it). */
  index: number;
  onChange: (index: number) => void;
}

/**
 * The briefing chooser of the app's Briefing screen: one "Briefing" cell showing the active
 * title, opening a `PickerSheet` (plan ruling 1, not yet confirmed by the owner). Kept alone in
 * this file so moving the chooser elsewhere touches only it.
 */
export function BriefingPicker({ briefings, index, onChange }: BriefingPickerProps) {
  const { t } = useTranslation('hubApp');
  const fallback = t('briefing.pick', 'Briefing');
  const active = Math.min(index, briefings.length - 1);
  return (
    <GroupedList aria-label={t('briefing.pick', 'Briefing')}>
      <PickerCell<number>
        label={t('briefing.pick', 'Briefing')}
        sheetTitle={t('briefing.pickTitle', 'Escolher briefing')}
        options={briefings.map((b, i) => ({ value: i, label: b.title || fallback }))}
        value={active}
        onChange={(v) => {
          if (v !== null && v !== active) onChange(v);
        }}
      />
    </GroupedList>
  );
}
