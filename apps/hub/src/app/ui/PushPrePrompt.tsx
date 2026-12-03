import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { BottomSheet } from '@mesaas/ios-kit';
import type { HubViewer } from '../../types';
import { getAppSession } from '../appSession';
import { isHubAppNative } from '../mode';
import { pushDepsFor } from '../native/pushDeps';

type PushModule = typeof import('../native/push');

export interface PushPrePromptProps {
  viewer: HubViewer;
}

/**
 * Asks before iOS does (the system dialog shows only once): a sheet in the Hub shell, for a
 * client session (never staff) with the permission undecided and no snooze running. "Agora não"
 * and any dismissal snooze it for 7 days; "Ativar avisos" asks iOS and registers.
 */
export function PushPrePrompt({ viewer }: PushPrePromptProps) {
  if (!isHubAppNative()) return null;
  return <PushPrePromptSheet viewer={viewer} />;
}

function PushPrePromptSheet({ viewer }: PushPrePromptProps) {
  const { t } = useTranslation('hubApp');
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const push = useRef<PushModule | null>(null);
  // Set by the two buttons, so the sheet's own close callback never snoozes a second time.
  const handled = useRef(false);
  const staff = viewer.kind === 'staff';

  useEffect(() => {
    if (staff) {
      setOpen(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const mod = await import('../native/push');
        if (cancelled || !mod.isHubPushAvailable() || !getAppSession()) return;
        const snoozedUntil = mod.readPrePromptSnooze();
        if (!mod.shouldShowPrePrompt('prompt', snoozedUntil, Date.now())) return;
        const deps = pushDepsFor(queryClient);
        if (!(await deps.canReceive()) || cancelled) return;
        const permission = await mod.getPushPermission();
        if (cancelled) return;
        if (mod.shouldShowPrePrompt(permission, snoozedUntil, Date.now())) {
          push.current = mod;
          handled.current = false;
          setOpen(true);
        }
      } catch {
        // Never shown is the safe answer.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [staff, queryClient]);

  const later = () => {
    if (handled.current) return;
    handled.current = true;
    push.current?.snoozePrePrompt(Date.now());
    setOpen(false);
  };

  const allow = () => {
    if (handled.current) return;
    handled.current = true;
    setOpen(false);
    const mod = push.current;
    if (mod) void mod.enablePush(pushDepsFor(queryClient));
  };

  return (
    <BottomSheet
      open={open && !staff}
      onOpenChange={(next) => {
        if (!next) later();
      }}
      title={t('push.promptTitle')}
      description={t('push.promptBody')}
      detents={['fit']}
    >
      <div className="hub-app-push-prompt">
        <button type="button" className="hub-app-button" onClick={allow}>
          {t('push.promptAllow')}
        </button>
        <button type="button" className="hub-app-link" onClick={later}>
          {t('push.promptLater')}
        </button>
      </div>
    </BottomSheet>
  );
}
