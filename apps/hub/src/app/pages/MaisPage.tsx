import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeftRight,
  BarChart3,
  CalendarDays,
  CircleDot,
  FileText,
  Lightbulb,
  LayoutTemplate,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import { Cell, GroupedList, LargeTitleHeader } from '@mesaas/ios-kit';
import { useHub } from '../../HubContext';
import { hubAccountHubsQuery } from '../../queries';
import { HUB_APP_ENTRY_PATH, isHubAppMode } from '../mode';

interface Section {
  key: 'agenda' | 'relatorios' | 'ideias' | 'briefing' | 'marca' | 'paginas';
  icon: LucideIcon;
}

// Same gating as the web nav (shell/navItems.ts): only Agenda depends on a feature flag.
const SECTIONS: Section[] = [
  { key: 'agenda', icon: CalendarDays },
  { key: 'relatorios', icon: BarChart3 },
  { key: 'ideias', icon: Lightbulb },
  { key: 'briefing', icon: FileText },
  { key: 'marca', icon: CircleDot },
  { key: 'paginas', icon: LayoutTemplate },
];

/** The Mais tab: the Hub's other sections, switching Hub, and Ajustes. */
export function MaisPage() {
  if (!isHubAppMode()) return <Navigate to=".." replace />;
  return <MaisContent />;
}

function MaisContent() {
  const { t } = useTranslation('hubApp');
  const { bootstrap } = useHub();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const hubs = useQuery(hubAccountHubsQuery());
  const base = pathname.replace(/\/mais\/?$/, '');
  const sections = SECTIONS.filter((s) => s.key !== 'agenda' || bootstrap.feature_agenda === true);
  const canSwitch = (hubs.data?.hubs.length ?? 0) > 1;

  return (
    <div>
      <LargeTitleHeader title={t('tabs.mais')} />
      <GroupedList aria-label={t('tabs.mais')}>
        {sections.map(({ key, icon: Icon }) => (
          <Cell key={key} label={t(`nav.${key}`)} icon={<Icon size={18} />} to={`${base}/${key}`} />
        ))}
      </GroupedList>
      <GroupedList aria-label={t('more.settings')}>
        {canSwitch && (
          <Cell
            label={t('more.switchHub')}
            icon={<ArrowLeftRight size={18} />}
            chevron
            onClick={() => navigate(HUB_APP_ENTRY_PATH, { state: { fromHub: true } })}
          />
        )}
        <Cell
          label={t('more.settings')}
          icon={<Settings size={18} />}
          chevron
          onClick={() => navigate(`${HUB_APP_ENTRY_PATH}/ajustes`, { state: { back: pathname } })}
        />
      </GroupedList>
    </div>
  );
}
