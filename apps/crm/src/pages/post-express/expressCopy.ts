import { PLATFORM_DEFS } from '@mesaas/platforms';
import { getIntlLocale } from '@mesaas/i18n';
import type { ExpressBlocker, ExpressDestination } from './expressDestinations';
import type { ExpressPublishResult } from './expressPublish';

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

/**
 * Title and description of the confirm dialog (desktop) and sheet (phone). The partial
 * outcomes that keep it open reuse the toast copy as the summary.
 */
export function expressConfirmCopy(
  t: (key: string, opts?: Record<string, unknown>) => string,
  i: {
    mode: 'now' | 'approval';
    publishing: boolean;
    publishResult: ExpressPublishResult | null;
    destinations: ExpressDestination[];
  },
): { title: string; description: string | null } {
  const r = i.publishResult;
  if (r?.kind === 'instagramFailed') {
    return {
      title: t('posts:toast.instagramFailed', { error: r.error }),
      description: i.destinations.includes('tiktok') ? t('posts:toast.tiktokNotSent') : null,
    };
  }
  if (r?.kind === 'tiktokQueued')
    return { title: t('posts:toast.tiktokQueued'), description: null };
  if (r?.kind === 'tiktokFailed') {
    return {
      title: t('posts:toast.tiktokFailed', { error: r.error }),
      description: t('posts:toast.tiktokFailedNote'),
    };
  }
  if (i.publishing) {
    return {
      title: t('posts:publish.publishingTitle'),
      description: t('posts:publish.publishingDescription'),
    };
  }
  if (i.mode === 'approval') {
    return {
      title: t('posts:approval.confirmTitle'),
      description: t('posts:approval.confirmDescription'),
    };
  }
  return {
    title: t('posts:publish.confirmTitle'),
    description: t('posts:publish.confirmDescription', {
      networks: expressNetworksLabel(i.destinations),
    }),
  };
}
