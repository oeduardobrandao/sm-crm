import { useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { UNSAFE_DataRouterStateContext, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Settings } from 'lucide-react';
import {
  Cell,
  FormRow,
  GroupedList,
  LargeTitleHeader,
  PhoneIconButton,
  normalize,
} from '@mesaas/ios-kit';
import { groupHubsByWorkspace, hubPathOf } from '../../../lib/accountHubs';
import { pushTapBlocksAutoSkip, subscribePushTap } from '../../mode';
import type { HubAccountHub, HubAccountHubs } from '../../../types';

const SEARCH_THRESHOLD = 8;

// "Seus Hubs" skips itself once per app run when there is a single open Hub. A page reload is a
// new run; coming back from inside a Hub (`fromHub`) never skips, so a lost Hub cannot loop.
// It also waits while a push tap is being routed and stands down once a tap navigated (cold
// start of the shell: the tap's PUSH to a lazy route would be interrupted by this replace), and
// while any navigation is pending. The navigation state is read from the data router's context,
// not useNavigation(), so Seus Hubs still renders under a plain <MemoryRouter> (the entry
// tests): there it counts as idle.
let autoSkipped = false;
export function resetEntryAutoSkipForTests() {
  autoSkipped = false;
}

interface Props {
  data: HubAccountHubs;
  onSignOut: () => void;
  /** The shell's sign-out is in flight: "Saindo…", and repeat taps are ignored. */
  signingOut?: boolean;
}

export function SeusHubs({ data, onSignOut, signingOut = false }: Props) {
  const { t } = useTranslation('hubApp');
  const navigate = useNavigate();
  const location = useLocation();
  const fromHub = (location.state as { fromHub?: boolean } | null)?.fromHub === true;
  const [query, setQuery] = useState('');
  const tapBlocks = useSyncExternalStore(
    subscribePushTap,
    pushTapBlocksAutoSkip,
    pushTapBlocksAutoSkip,
  );
  const navigationIdle =
    (useContext(UNSAFE_DataRouterStateContext)?.navigation.state ?? 'idle') === 'idle';

  const openHubs = useMemo(() => data.hubs.filter((h) => hubPathOf(h) !== null), [data.hubs]);
  const skipTarget =
    !fromHub && !autoSkipped && !tapBlocks && navigationIdle && openHubs.length === 1
      ? hubPathOf(openHubs[0])
      : null;

  useEffect(() => {
    if (!skipTarget || autoSkipped) return;
    autoSkipped = true;
    navigate(skipTarget, { replace: true });
  }, [skipTarget, navigate]);

  if (data.hubs.length === 0) {
    return (
      <div>
        <LargeTitleHeader title={t('hubs.removedTitle')} subtitle={t('hubs.removedBody')} />
        <div style={{ padding: '8px 0' }}>
          <button
            type="button"
            className="hub-app-button"
            onClick={onSignOut}
            disabled={signingOut}
            aria-busy={signingOut || undefined}
          >
            {signingOut ? t('settings.signingOut') : t('hubs.signOut')}
          </button>
        </div>
      </div>
    );
  }

  if (skipTarget) return null;

  const needle = normalize(query.trim());
  const matches = (h: HubAccountHub) =>
    needle === '' ||
    normalize(h.client_name).includes(needle) ||
    normalize(h.workspace_name).includes(needle);
  const visible = data.hubs.filter(matches);
  const available = groupHubsByWorkspace(visible.filter((h) => hubPathOf(h) !== null));
  const unavailable = visible.filter((h) => hubPathOf(h) === null);

  return (
    <div>
      <LargeTitleHeader
        title={t('hubs.title')}
        subtitle={t('hubs.signedInAs', { email: data.person_email })}
        trailing={
          <PhoneIconButton
            label={t('hubs.settings')}
            onClick={() => navigate('/hub/app/ajustes', { state: { back: '/hub/app' } })}
          >
            <Settings size={18} aria-hidden="true" />
          </PhoneIconButton>
        }
      />
      {data.hubs.length > SEARCH_THRESHOLD && (
        <GroupedList>
          <FormRow
            label={t('hubs.searchLabel')}
            input={{
              type: 'search',
              placeholder: t('hubs.searchPlaceholder'),
              value: query,
              onChange: (e) => setQuery(e.target.value),
            }}
          />
        </GroupedList>
      )}
      {visible.length === 0 && (
        <p style={{ textAlign: 'center', color: 'var(--phone-label-secondary)' }}>
          {t('hubs.noResults')}
        </p>
      )}
      {available.map((group) => (
        <GroupedList
          key={group.key}
          header={available.length > 1 ? group.name : undefined}
          aria-label={group.name}
        >
          {group.hubs.map((h) => (
            <Cell
              key={`${group.key}:${h.cliente_id}`}
              label={h.client_name}
              value={h.role === 'staff' ? t('hubs.staffTag') : undefined}
              to={hubPathOf(h) ?? undefined}
            />
          ))}
        </GroupedList>
      ))}
      {unavailable.length > 0 && (
        <GroupedList header={t('hubs.unavailable')}>
          {unavailable.map((h) => (
            <Cell
              key={`u:${h.workspace_slug}:${h.cliente_id}`}
              label={h.client_name}
              subtitle={t(h.state === 'paused' ? 'hubs.paused' : 'hubs.unavailableRow')}
              value={h.role === 'staff' ? t('hubs.staffTag') : undefined}
              disabled
            />
          ))}
        </GroupedList>
      )}
    </div>
  );
}
