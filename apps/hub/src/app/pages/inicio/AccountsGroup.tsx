import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Cell, GroupedList } from '@mesaas/ios-kit';
import { useHub } from '../../../HubContext';
import { hubDashboardQuery } from '../../../queries';
import { formatCompact } from '../../../lib/dashboardFormat';
import { accountTexts } from '../desempenho/accountText';

/**
 * Início's connected accounts: one cell per account, opening Desempenho on that platform.
 * Reads the same 30-day default entry as Desempenho, so a visit makes one request.
 */
export function AccountsGroup({ base }: { base: string }) {
  const { t, i18n } = useTranslation('hubHome');
  const locale = i18n.language === 'en' ? 'en-US' : 'pt-BR';
  const { token } = useHub();
  const { data } = useQuery(hubDashboardQuery(token, 30));
  const accounts = data?.accounts ?? [];
  if (accounts.length === 0) return null;

  const now = new Date();
  const title = t('accounts.title', 'Contas conectadas');
  return (
    <GroupedList header={title} className="hub-app-accounts">
      {accounts.map((a) => {
        const { sync, status, platformName, reconnect } = accountTexts(t, a, locale, now);
        const subtitle = reconnect
          ? [status, sync].filter(Boolean).join(' · ')
          : [a.username && `@${a.username}`, sync].filter(Boolean).join(' · ');
        return (
          <Cell
            key={a.platform}
            label={platformName}
            subtitle={subtitle || undefined}
            value={
              a.followerCount == null
                ? undefined
                : `${formatCompact(a.followerCount, locale)} ${t('accounts.followers', 'seguidores')}`
            }
            to={`${base}/desempenho?plataforma=${a.platform}`}
          />
        );
      })}
    </GroupedList>
  );
}
