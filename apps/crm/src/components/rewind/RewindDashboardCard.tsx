// Dashboard entry to the agency rewind, while the switch is on (the list call succeeds) and only
// for owner/admins who see every client. Dismissed per workspace and year, for good.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/AuthContext';
import { rewindYearNow, useAgencyRewindViewer, useRewindList } from '@/pages/rewind/useRewind';

export function rewindCardDismissKey(contaId: string | null | undefined, year: number): string {
  return `mesaas:rewind-card-dismissed:${contaId ?? 'unknown'}:${year}`;
}

function readDismissed(key: string): boolean {
  try {
    return Boolean(localStorage.getItem(key));
  } catch {
    return false;
  }
}

export function RewindDashboardCard() {
  const { t } = useTranslation('rewind');
  const { profile } = useAuth();
  const viewer = useAgencyRewindViewer();
  const allowed = viewer === 'owner' || viewer === 'admin';
  const list = useRewindList(allowed);
  const year = list.data?.find((r) => r.scope === 'workspace')?.year ?? rewindYearNow();
  const key = rewindCardDismissKey(profile?.conta_id, year);
  const [dismissed, setDismissed] = useState(() => readDismissed(key));

  if (!allowed || !list.isSuccess || dismissed) return null;

  function dismiss() {
    try {
      localStorage.setItem(key, new Date().toISOString());
    } catch {
      // Storage blocked: hidden for this visit only.
    }
    setDismissed(true);
  }

  return (
    <section
      aria-labelledby="rewind-card-title"
      className="card relative flex flex-col gap-3 overflow-hidden"
      data-testid="rewind-dashboard-card"
    >
      <div className="flex items-start gap-3 pr-8">
        <Sparkles
          size={22}
          aria-hidden="true"
          className="mt-0.5 shrink-0 text-[var(--primary-color)]"
        />
        <div className="min-w-0">
          <h2 id="rewind-card-title" className="text-base font-semibold">
            {t('crm.cardTitle', { year })}
          </h2>
          <p className="text-sm text-muted-foreground">{t('crm.cardBody')}</p>
        </div>
      </div>
      <Button asChild className="mb-0 self-start">
        <Link to="/rewind">{t('crm.cardCta')}</Link>
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={dismiss}
        aria-label={t('crm.cardDismiss')}
        className="absolute right-2 top-2 mb-0"
      >
        <X size={16} />
      </Button>
    </section>
  );
}
