import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import type { InstagramAutomationTrigger } from '../../../store';
import { triggerMeta } from '../automationTrigger';
import type { PillTone } from './phoneFormat';

/** Small label of the phone automation rows: a keyword (`mono`) or a state badge. */
export function Pill({
  tone = 'neutral',
  mono = false,
  children,
}: {
  tone?: PillTone;
  mono?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'phone-auto-pill',
        mono ? 'phone-auto-pill--keyword' : `phone-auto-pill--${tone}`,
      )}
    >
      {children}
    </span>
  );
}

/** Phone face of `TriggerBadge`: what starts an automation, or where a contact came from. */
export function TriggerPill({ kind }: { kind: InstagramAutomationTrigger | null | undefined }) {
  const { t } = useTranslation('automations');
  const { labelKey, Icon } = triggerMeta(kind);
  return (
    <Pill>
      <Icon aria-hidden="true" />
      {t(labelKey)}
    </Pill>
  );
}
