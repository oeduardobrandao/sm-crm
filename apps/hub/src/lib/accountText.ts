import type { TFunction } from 'i18next';
import type { DashboardPlatform, HubAccountSummary } from '../types';
import { formatCount, formatDayMonth } from './dashboardFormat';
import { accountSync, followersDelta, type SyncLine } from './accountSummary';

/** `t` bound to `hubHome`. */
type HomeT = TFunction<'hubHome'> | TFunction;

export function syncText(t: HomeT, line: SyncLine | null, locale: string): string | null {
  const day = (iso: string) => formatDayMonth(iso, locale);
  if (!line) return null;
  if (line.kind === 'last') {
    return t('accounts.sync.last', 'Última atualização em {{date}}', { date: day(line.iso) });
  }
  if (line.kind === 'minutes')
    return t('accounts.sync.minutes', 'Atualizado há {{n}} min', { n: line.n });
  if (line.kind === 'hours')
    return t('accounts.sync.hours', 'Atualizado há {{n}} h', { n: line.n });
  if (line.kind === 'date') {
    return t('accounts.sync.date', 'Atualizado em {{date}}', { date: day(line.iso) });
  }
  return t('accounts.sync.never', 'Aguardando a primeira atualização');
}

/** The platform's display name (`hubHome:accounts.platform.*`). */
export function platformLabel(t: HomeT, platform: DashboardPlatform): string {
  return t(`accounts.platform.${platform}`, platform === 'instagram' ? 'Instagram' : 'TikTok');
}

/** The sync line and, for a reconnect, the footer, both from the same `accountSync` result. */
export function accountTexts(t: HomeT, account: HubAccountSummary, locale: string, now: Date) {
  const line = accountSync(account, now);
  const reconnect = account.state === 'needs_reconnect';
  const sync = syncText(t, line, locale);
  let footer: string | null = null;
  if (reconnect) {
    footer =
      line?.kind === 'last'
        ? t(
            'accounts.reconnect.stopped',
            'Os números pararam de atualizar em {{date}}. Fale com a sua agência para reconectar a conta.',
            { date: formatDayMonth(line.iso, locale) },
          )
        : t(
            'accounts.reconnect.never',
            'Os números não estão sendo atualizados. Fale com a sua agência para reconectar a conta.',
          );
  }
  const status = reconnect
    ? t('accounts.status.needsReconnect', 'Reconexão necessária')
    : t('accounts.status.connected', 'Conectada');
  const platformName = platformLabel(t, account.platform);
  return { sync, footer, status, platformName, reconnect };
}

export function deltaText(t: HomeT, account: HubAccountSummary, locale: string): string | null {
  const delta = followersDelta(account);
  if (!delta) return null;
  const date = formatDayMonth(delta.since, locale);
  const value = `${delta.value > 0 ? '+' : '-'}${formatCount(Math.abs(delta.value), locale)}`;
  if (delta.kind === 'noneWindow') return t('accounts.delta.noneWindow', 'Sem variação em 30 dias');
  if (delta.kind === 'noneSince') {
    return t('accounts.delta.noneSince', 'Sem variação desde {{date}}', { date });
  }
  if (delta.kind === 'window') return t('accounts.delta.window', '{{value}} em 30 dias', { value });
  return t('accounts.delta.since', '{{value}} desde {{date}}', { value, date });
}
