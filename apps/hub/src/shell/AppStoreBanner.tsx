import { useState } from 'react';
import { Smartphone, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useHub } from '../HubContext';
import {
  HUB_APP_STORE_URL,
  appStoreUrl,
  readBannerDismissed,
  readBannerEnvironment,
  shouldShowAppBanner,
  writeBannerDismissed,
} from '../lib/appStoreBanner';

/** "Get the app" card for a signed-in client on an iOS browser. Renders nothing until the URL is set. */
export function AppStoreBanner({ url = HUB_APP_STORE_URL }: { url?: string }) {
  const { t } = useTranslation();
  const { person, readOnly } = useHub();
  // Storage failed on write: still hide for this page load.
  const [hidden, setHidden] = useState(false);
  const valid = appStoreUrl(url);
  const show =
    !hidden &&
    shouldShowAppBanner({
      url: valid,
      hasPerson: person !== null,
      readOnly,
      dismissed: readBannerDismissed(),
      ...readBannerEnvironment(),
    });
  if (!show || !valid) return null;
  return (
    <div
      className="hub-card relative flex items-start gap-3 p-4 pr-12"
      role="region"
      aria-label={t('hub.appBanner.title')}
    >
      <Smartphone className="mt-0.5 h-5 w-5 shrink-0 hub-tx2" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold hub-txt">{t('hub.appBanner.title')}</p>
        <p className="mt-0.5 text-[13px] hub-tx2">{t('hub.appBanner.body')}</p>
        <a
          href={valid}
          target="_blank"
          rel="noopener noreferrer"
          className="hub-btn-primary mt-3 inline-flex min-h-[44px] items-center rounded-lg px-4 text-[13px] font-semibold"
        >
          {t('hub.appBanner.cta')}
        </a>
      </div>
      <button
        type="button"
        aria-label={t('hub.appBanner.dismiss')}
        onClick={() => {
          writeBannerDismissed();
          setHidden(true);
        }}
        className="hub-tx2 absolute right-1 top-1 flex h-11 w-11 items-center justify-center"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
