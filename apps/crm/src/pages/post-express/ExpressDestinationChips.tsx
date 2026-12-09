import { useTranslation } from 'react-i18next';
import { PLATFORM_DEFS } from '@mesaas/platforms';
import { toggleExpressDestination, type ExpressDestination } from './expressDestinations';

interface ExpressDestinationChipsProps {
  available: ExpressDestination[];
  selected: ExpressDestination[];
  isStory: boolean;
  disabled: boolean;
  variant: 'vidro' | 'classic';
  onChange: (next: ExpressDestination[]) => void;
}

export function ExpressDestinationChips({
  available,
  selected,
  isStory,
  disabled,
  variant,
  onChange,
}: ExpressDestinationChipsProps) {
  const { t } = useTranslation('posts');

  const chips = available.map((d) => {
    const on = selected.includes(d);
    const storiesBlocked = isStory && d === 'tiktok';
    const isLast = on && selected.length === 1;
    const title = storiesBlocked
      ? t('entregas:destinationToggle.storiesTikTok')
      : isLast
        ? t('destinations.lastOne')
        : undefined;
    return {
      d,
      on,
      title,
      isDisabled: disabled || storiesBlocked || isLast,
    };
  });

  if (variant === 'vidro') {
    return (
      <div data-slot="toggle-group" role="group" aria-label={t('destinations.label')}>
        {chips.map(({ d, on, title, isDisabled }) => (
          <button
            key={d}
            type="button"
            aria-pressed={on}
            data-slot="toggle-group-item"
            data-state={on ? 'on' : 'off'}
            disabled={isDisabled}
            title={title}
            onClick={() => onChange(toggleExpressDestination(selected, d, !on))}
          >
            {PLATFORM_DEFS[d].label}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={t('destinations.label')}>
      {chips.map(({ d, on, title, isDisabled }) => (
        <button
          key={d}
          type="button"
          aria-pressed={on}
          disabled={isDisabled}
          title={title}
          onClick={() => onChange(toggleExpressDestination(selected, d, !on))}
          className="px-4 py-2 text-sm font-semibold rounded-full transition-colors"
          style={{
            background: on ? 'var(--cta-bg)' : 'transparent',
            color: on ? 'var(--cta-fg)' : 'var(--text-main)',
            border: `1px solid ${on ? 'var(--cta-bg)' : 'var(--border-color)'}`,
            opacity: isDisabled && !on ? 0.45 : 1,
            cursor: isDisabled ? 'not-allowed' : 'pointer',
          }}
        >
          {PLATFORM_DEFS[d].label}
        </button>
      ))}
    </div>
  );
}
