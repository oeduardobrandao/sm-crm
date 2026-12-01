import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Cell } from '@mesaas/ios-kit';
import { getHubNative } from '../hubNative';
import { isHubAppNative } from '../mode';
import { pushDepsFor } from '../native/pushDeps';

type Shown = 'prompt' | 'denied' | null;

/**
 * Ajustes: says when iOS notifications are off on this iPhone and offers the way back.
 * Undecided: "Ativar" (the system dialog). Denied: "Abrir Ajustes" (iOS asks only once).
 * Hidden when granted, outside the shell, without the plugin and for a staff-only account.
 * A cell: render it inside a GroupedList.
 */
export function PushPermissionCell() {
  if (!isHubAppNative()) return null;
  return <PushPermissionCellInner />;
}

function PushPermissionCellInner() {
  const { t } = useTranslation('hubApp');
  const queryClient = useQueryClient();
  const [shown, setShown] = useState<Shown>(null);
  const [busy, setBusy] = useState(false);

  async function readState(): Promise<Shown> {
    const mod = await import('../native/push');
    if (!mod.isHubPushAvailable()) return null;
    if (!(await pushDepsFor(queryClient).canReceive())) return null;
    const permission = await mod.getPushPermission();
    return permission === 'granted' ? null : permission;
  }

  useEffect(() => {
    let cancelled = false;
    const check = () => {
      readState().then(
        (next) => {
          if (!cancelled) setShown(next);
        },
        () => {
          if (!cancelled) setShown(null);
        },
      );
    };
    check();
    // Back from the Settings app: the switch may have changed there.
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryClient]);

  if (shown === null) return null;

  const denied = shown === 'denied';
  const onAction = async () => {
    if (busy) return;
    if (denied) {
      try {
        await getHubNative()?.openSettings();
      } catch {
        // Nothing to fall back to.
      }
      return;
    }
    setBusy(true);
    try {
      const mod = await import('../native/push');
      await mod.enablePush(pushDepsFor(queryClient));
      // enablePush also answers 'denied' when iOS was never asked: read the real state.
      setShown(await readState());
    } catch {
      // Stays as it was.
    } finally {
      setBusy(false);
    }
  };

  return (
    <Cell
      label={t('push.offTitle')}
      value={denied ? t('push.offSettings') : t('push.offEnable')}
      chevron
      disabled={busy}
      onClick={() => void onAction()}
    />
  );
}
