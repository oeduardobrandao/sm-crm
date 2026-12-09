export type ExpressDestination = 'instagram' | 'tiktok';

const ORDER: ExpressDestination[] = ['instagram', 'tiktok'];

export function availableExpressDestinations(a: {
  hasInstagram: boolean;
  hasActiveTikTok: boolean;
  tiktokFeature: boolean;
}): ExpressDestination[] {
  const out: ExpressDestination[] = [];
  if (a.hasInstagram) out.push('instagram');
  if (a.hasActiveTikTok && a.tiktokFeature) out.push('tiktok');
  return out;
}

export function defaultExpressDestinations(available: ExpressDestination[]): ExpressDestination[] {
  if (available.includes('instagram')) return ['instagram'];
  if (available.includes('tiktok')) return ['tiktok'];
  return [];
}

export function toggleExpressDestination(
  current: ExpressDestination[],
  d: ExpressDestination,
  on: boolean,
): ExpressDestination[] {
  const next = new Set(current);
  if (on) next.add(d);
  else next.delete(d);
  if (next.size === 0) return current;
  return ORDER.filter((x) => next.has(x));
}

export function destinationsForFormat(
  current: ExpressDestination[],
  isStory: boolean,
): ExpressDestination[] {
  return isStory ? ['instagram'] : current;
}

/** True when a chosen destination is not one the client can use (e.g. a failed start). */
export function hasUnavailableDestination(
  available: ExpressDestination[],
  chosen: ExpressDestination[],
): boolean {
  return chosen.some((d) => !available.includes(d));
}

/** The destinations to offer: the available ones plus any chosen one that is not, so it can be turned off. */
export function expressDestinationOptions(
  available: ExpressDestination[],
  chosen: ExpressDestination[],
): ExpressDestination[] {
  return ORDER.filter((d) => available.includes(d) || chosen.includes(d));
}

export function expressPlatform(d: ExpressDestination[]): 'instagram' | 'tiktok' | 'both' {
  if (d.includes('instagram') && d.includes('tiktok')) return 'both';
  return d.includes('tiktok') ? 'tiktok' : 'instagram';
}

export type ExpressBlocker =
  | 'needClient'
  | 'needDestination'
  | 'needMedia'
  | 'needCaption'
  | 'accountWarning'
  | 'tiktokSettings'
  | 'hubLink'
  | 'busy';

export function expressBlocker(i: {
  hasDraft: boolean;
  available: ExpressDestination[];
  destinations: ExpressDestination[];
  mediaCount: number;
  isStory: boolean;
  caption: string;
  igAccountWarning: boolean;
  tiktokReady: boolean;
  mode: 'now' | 'approval';
  hubTokenUsable: boolean;
  loading: boolean;
}): ExpressBlocker | null {
  if (i.loading) return 'busy';
  if (!i.hasDraft) return 'needClient';
  if (i.destinations.length === 0 || hasUnavailableDestination(i.available, i.destinations))
    return 'needDestination';
  if (i.mediaCount === 0) return 'needMedia';
  if (!i.isStory && i.caption.trim() === '') return 'needCaption';
  if (i.destinations.includes('instagram') && i.igAccountWarning) return 'accountWarning';
  if (i.destinations.includes('tiktok') && !i.tiktokReady) return 'tiktokSettings';
  if (i.mode === 'approval' && !i.hubTokenUsable) return 'hubLink';
  return null;
}
