import { useTranslation } from 'react-i18next';
import { appNavigate, HUB_APP_ENTRY_PATH } from '../mode';
import { AppProviders } from './AppProviders';

type Kind = 'paused' | 'unavailable' | 'failed';

/** Full-screen state of a Hub that cannot open in the app (paused, unavailable, failed to load). */
export default function AppStateScreen({
  kind,
  agencyName,
  onRetry,
  onSwitchHub,
}: {
  kind: Kind;
  agencyName?: string | null;
  onRetry?: () => void;
  /** Leaves for the Hubs list; the shell passes one that also drops this Hub's cached answer. */
  onSwitchHub?: () => void;
}) {
  const { t } = useTranslation('hubApp');
  let title: string;
  let body: string;
  if (kind === 'paused') {
    title = t('paused.title');
    body = agencyName ? t('paused.bodyAgency', { agency: agencyName }) : t('paused.body');
  } else if (kind === 'unavailable') {
    title = t('state.unavailableTitle');
    body = t('state.unavailableBody');
  } else {
    title = t('state.failedTitle');
    body = t('state.failedBody');
  }
  return (
    <AppProviders>
      <div
        className="hub-root phone-kit hub-app-shell"
        style={{ alignItems: 'center', justifyContent: 'center', paddingBottom: 0 }}
      >
        <div
          className="hub-app-content flex flex-col items-center gap-3 px-6 text-center"
          style={{ flex: 'none' }}
        >
          <h1 className="text-xl font-semibold">{title}</h1>
          <p className="text-sm" style={{ color: 'var(--phone-label-secondary)' }}>
            {body}
          </p>
          <div className="mt-3 flex w-full max-w-xs flex-col gap-2">
            {kind === 'failed' && onRetry && (
              <button type="button" className="hub-app-button" onClick={onRetry}>
                {t('state.retry')}
              </button>
            )}
            <button
              type="button"
              className={kind === 'failed' && onRetry ? 'hub-app-link' : 'hub-app-button'}
              onClick={onSwitchHub ?? (() => appNavigate(HUB_APP_ENTRY_PATH, { fromHub: true }))}
            >
              {t('paused.switchHub')}
            </button>
          </div>
        </div>
      </div>
    </AppProviders>
  );
}
