import { useTranslation } from 'react-i18next';
import { PLATFORM_DEFS } from '@mesaas/platforms';
import type { ExpressDestination } from './expressDestinations';
import type { DestinationProgress } from './expressPublish';
import './expressPublishProgress.css';

interface ExpressPublishProgressProps {
  rows: { destination: ExpressDestination; progress: DestinationProgress }[];
}

export function ExpressPublishProgress({ rows }: ExpressPublishProgressProps) {
  const { t } = useTranslation('posts');
  return (
    <div role="status">
      <ul className="express-progress">
        {rows.map(({ destination, progress }) => (
          <li key={destination} className="express-progress__row" data-progress={progress}>
            <span className="express-progress__name">{PLATFORM_DEFS[destination].label}</span>
            <span className="express-progress__bar" aria-hidden="true">
              <span className="express-progress__fill" />
            </span>
            <span className="express-progress__status">{t(`progress.${progress}`)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
