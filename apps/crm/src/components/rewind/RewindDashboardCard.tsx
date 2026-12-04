// Dashboard banner for the agency rewind (approved mockup): dark, at the top, "Ver Rewind" /
// "Agora não". Only while the switch is on (the list call succeeds; any failure hides it) and
// only for owner/admins who see every client. "Agora não" hides it for good, per person,
// workspace and year.
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { RewindPromoCard, promoTheme } from '@mesaas/rewind/card';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/AuthContext';
import { getRewind } from '@/store/rewind';
import { getCurrentWorkspace } from '@/store/workspace';
import {
  rewindKey,
  rewindYearNow,
  useAgencyRewindViewer,
  useRewindLang,
  useRewindList,
} from '@/pages/rewind/useRewind';

const THEME = promoTheme('workspace');

export function rewindCardDismissKey(
  userId: string | null | undefined,
  contaId: string | null | undefined,
  year: number,
): string {
  return `mesaas:rewind-card-dismissed:${userId ?? 'unknown'}:${contaId ?? 'unknown'}:${year}`;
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
  const { profile, user } = useAuth();
  const viewer = useAgencyRewindViewer();
  const lang = useRewindLang();
  const allowed = viewer === 'owner' || viewer === 'admin';
  const list = useRewindList(allowed);
  const item = list.data?.find((r) => r.scope === 'workspace');
  const year = item?.year ?? rewindYearNow();
  const key = rewindCardDismissKey(user?.id, profile?.conta_id, year);
  // Read for the current key on every render: the user, workspace or year can arrive after the
  // first render, and a latched value would have read the wrong key.
  const [justDismissed, setJustDismissed] = useState<string | null>(null);
  const dismissed = justDismissed === key || readDismissed(key);
  const ws = useQuery({ queryKey: ['currentWorkspace'], queryFn: getCurrentWorkspace });
  // The numbers in the body come from the generated rewind, when there is one.
  const row = useQuery({
    queryKey: rewindKey(item?.id ?? ''),
    queryFn: () => getRewind(item!.id),
    enabled: allowed && Boolean(item) && !dismissed,
    retry: false,
  });

  if (!allowed || !list.isSuccess || dismissed) return null;

  function dismiss() {
    try {
      localStorage.setItem(key, new Date().toISOString());
    } catch {
      // Storage blocked: hidden for this visit only.
    }
    setJustDismissed(key);
  }

  const snap = row.data?.snapshot;
  const posts = snap?.posts?.total;
  const clients = snap?.portfolio?.active;
  const nf = new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'pt-BR');
  const body =
    posts != null && clients != null
      ? t('crm.bannerBodyPostsClients', {
          posts: nf.format(posts),
          clients: nf.format(clients),
          year,
        })
      : posts != null
        ? t('crm.bannerBodyPosts', { posts: nf.format(posts), year })
        : t('crm.bannerBody', { year });
  const name = ws.data?.name;

  return (
    <RewindPromoCard
      theme={THEME}
      layout="row"
      titleId="rewind-banner-title"
      className="mb-4"
      eyebrow={t('crm.clientAction', { year })}
      title={name ? t('crm.bannerTitle', { name }) : t('crm.cardTitle', { year })}
      body={body}
      actions={
        <>
          <Button asChild variant="secondary" className="mb-0">
            <Link to="/rewind">{t('crm.bannerCta')}</Link>
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={dismiss}
            className="mb-0 text-[#f3f0ff] hover:bg-white/10 hover:text-[#f3f0ff]"
          >
            {t('crm.bannerLater')}
          </Button>
        </>
      }
    />
  );
}
