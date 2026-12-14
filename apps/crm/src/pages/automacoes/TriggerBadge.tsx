import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import type { InstagramAutomationTrigger } from '../../store';
import { triggerMeta } from './automationTrigger';

/** What starts an automation, or where a contact came from: icon plus short label. */
export function TriggerBadge({ kind }: { kind: InstagramAutomationTrigger | null | undefined }) {
  const { t } = useTranslation('automations');
  const { labelKey, Icon } = triggerMeta(kind);
  return (
    <Badge variant="neutral" size="sm">
      <Icon aria-hidden="true" />
      {t(labelKey)}
    </Badge>
  );
}
