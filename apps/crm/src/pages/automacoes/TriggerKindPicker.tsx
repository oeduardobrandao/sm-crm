import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { LucideIcon } from 'lucide-react';
import type { InstagramAutomationTrigger } from '../../store';
import { triggerMeta } from './automationTrigger';

/** The two triggers, in display order. The phone form renders them as check rows. */
export const TRIGGER_OPTIONS: {
  value: InstagramAutomationTrigger;
  labelKey: string;
  hintKey: string;
  Icon: LucideIcon;
}[] = [
  {
    value: 'comment',
    labelKey: 'form.trigger.comment',
    hintKey: 'form.trigger.commentHint',
    Icon: triggerMeta('comment').Icon,
  },
  {
    value: 'story_reply',
    labelKey: 'form.trigger.storyReply',
    hintKey: 'form.trigger.storyReplyHint',
    Icon: triggerMeta('story_reply').Icon,
  },
];

/**
 * "Quando alguém…": what starts the automation, as two cards. Each card is the label of
 * a visually hidden native radio, so arrow keys, focus and `disabled` come for free.
 * Disabled while editing: the database rejects changing the trigger of a saved row.
 */
export function TriggerKindPicker({
  value,
  onChange,
  disabled,
}: {
  value: InstagramAutomationTrigger;
  onChange: (value: InstagramAutomationTrigger) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation('automations');
  const baseId = useId();

  return (
    <div>
      <span id={`${baseId}-label`} className="text-sm font-medium">
        {t('form.trigger.label')}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={`${baseId}-label`}
        className="grid gap-2 sm:grid-cols-2"
        style={{ marginTop: 6 }}
      >
        {TRIGGER_OPTIONS.map(({ value: option, labelKey, hintKey, Icon }) => {
          const selected = option === value;
          return (
            <label
              key={option}
              className="relative flex items-start gap-3 rounded-lg has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--text-main)]"
              style={{
                padding: '0.75rem',
                border: `1px solid ${selected ? 'var(--text-main)' : 'var(--border-color)'}`,
                // A second pixel without moving the content.
                boxShadow: selected ? 'inset 0 0 0 1px var(--text-main)' : undefined,
                background: selected ? 'var(--surface-hover)' : 'transparent',
                color: 'var(--text-main)',
                cursor: disabled ? 'not-allowed' : 'pointer',
                opacity: disabled ? 0.6 : 1,
              }}
            >
              <input
                type="radio"
                className="sr-only"
                name={`${baseId}-trigger`}
                value={option}
                checked={selected}
                disabled={disabled}
                onChange={() => onChange(option)}
                aria-labelledby={`${baseId}-${option}`}
                aria-describedby={`${baseId}-${option}-hint`}
              />
              <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span style={{ minWidth: 0 }}>
                <span id={`${baseId}-${option}`} className="block text-sm font-semibold">
                  {t(labelKey)}
                </span>
                <span
                  id={`${baseId}-${option}-hint`}
                  className="block"
                  style={{ color: 'var(--text-muted)', fontSize: '0.75rem', marginTop: 2 }}
                >
                  {t(hintKey)}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
