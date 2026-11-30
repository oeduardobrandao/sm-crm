import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Home, LayoutList, MessageCircle, MoreHorizontal } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useHub } from '../../HubContext';
import { compactHubToken } from '../../lib/hubLinks';
import { usePendingApprovalsCount } from '../../hooks/usePendingApprovalsCount';
import { useMensagensUnreadCount } from '../../hooks/useMensagensUnreadCount';
import { appTabs, type AppTab } from './navModel';

const ICONS: Record<AppTab, LucideIcon> = {
  inicio: Home,
  aprovacoes: CheckCircle2,
  postagens: LayoutList,
  mensagens: MessageCircle,
  mais: MoreHorizontal,
};

function badgeText(n: number): string {
  return n > 99 ? '99+' : String(n);
}

export function HubTabBar({ active }: { active: AppTab }) {
  const { bootstrap, token, workspace } = useHub();
  const { t } = useTranslation('hubApp');
  const pending = usePendingApprovalsCount(token, bootstrap.feature_linha_editorial === true);
  const unread = useMensagensUnreadCount(token, bootstrap.feature_mensagens);
  const tabs = appTabs(bootstrap);
  // Compact token, as in the URL: the canonical one would trigger the link rewrite on every tap.
  const base = `/${workspace}/hub/${compactHubToken(token)}`;
  const counts: Partial<Record<AppTab, number>> = { aprovacoes: pending, mensagens: unread };

  return (
    <nav
      className="hub-app-tabbar"
      aria-label={t('tabs.label')}
      style={{ '--tab-count': String(tabs.length) } as CSSProperties}
    >
      {tabs.map((tab) => {
        const Icon = ICONS[tab];
        const count = counts[tab] ?? 0;
        // The active tab comes from the route model, not URL matching: agenda belongs to Mais.
        // A plain Link, not NavLink: NavLink only sets aria-current on its own URL match.
        const isActive = tab === active;
        return (
          <Link
            key={tab}
            to={tab === 'inicio' ? base : `${base}/${tab}`}
            className={
              isActive
                ? 'hub-app-tabbar__item hub-app-tabbar__item--active'
                : 'hub-app-tabbar__item'
            }
            aria-current={isActive ? 'page' : undefined}
          >
            <span className="hub-app-tabbar__icon">
              <Icon aria-hidden="true" />
              {count > 0 && <span className="hub-app-tabbar__badge">{badgeText(count)}</span>}
            </span>
            <span className="hub-app-tabbar__label">{t(`tabs.${tab}`)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
