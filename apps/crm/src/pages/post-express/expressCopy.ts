import { PLATFORM_DEFS } from '@mesaas/platforms';
import { getIntlLocale } from '@mesaas/i18n';
import type { ExpressBlocker, ExpressDestination } from './expressDestinations';

/** "Instagram e TikTok" / "Instagram and TikTok", in the current display locale. */
export function expressNetworksLabel(destinations: ExpressDestination[]): string {
  return new Intl.ListFormat(getIntlLocale(), { type: 'conjunction' }).format(
    destinations.map((d) => PLATFORM_DEFS[d].label),
  );
}

/**
 * The readiness line for a blocker. `busy` has no line: the page is
 * mid-write and the line would flicker. The TikTok panel's own reason wins when it has one.
 */
export function expressBlockerText(
  blocker: ExpressBlocker,
  t: (key: string) => string,
  tiktokReason: string | undefined,
): string | null {
  switch (blocker) {
    case 'needClient':
      return t('posts:steps.needClient');
    case 'needDestination':
      return t('posts:readiness.needDestination');
    case 'needMedia':
      return t('posts:readiness.needMedia');
    case 'needCaption':
      return t('posts:readiness.needCaption');
    case 'accountWarning':
      return t('posts:readiness.needAccount');
    case 'tiktokSettings':
      return tiktokReason || t('posts:readiness.needTikTokSettings');
    case 'hubLink':
      return t('posts:approval.noHubLink');
    case 'busy':
      return null;
  }
}
