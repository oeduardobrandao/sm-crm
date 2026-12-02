import { useTranslation } from 'react-i18next';
import { BottomSheet, Cell, GroupedList } from '@mesaas/ios-kit';

/** Who reacted with what on an idea (ruling 13): one group per emoji, its names as cells. */
export function ReactionsSheet({
  open,
  onOpenChange,
  groups,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: { emoji: string; names: string[] }[];
}) {
  const { t } = useTranslation('hubApp');
  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title={t('ideias.reactions', 'Reações')}>
      {groups.map(({ emoji, names }) => (
        <GroupedList key={emoji} header={`${emoji} ${names.length}`}>
          {names.map((name, i) => (
            <Cell key={`${name}-${i}`} label={name} />
          ))}
        </GroupedList>
      ))}
    </BottomSheet>
  );
}
