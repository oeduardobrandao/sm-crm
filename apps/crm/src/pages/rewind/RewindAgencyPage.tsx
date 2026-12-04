// /rewind: the agency's year in review. Owner and admins who see every client (decision 5).
// The page is a small panel (generate, watch, refresh); the player takes over the screen on top.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { RewindPlayer } from '@mesaas/rewind';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { shareOrDownloadImage } from '@/lib/rewindShare';
import { generateRewind, getRewind, rewindErrorCode } from '@/store/rewind';
import { renderRewindButton } from './rewindButton';
import { RewindPanel, RewindPanelMessage } from './RewindPanel';
import {
  REWIND_LIST_KEY,
  rewindKey,
  rewindYearNow,
  useAgencyRewindViewer,
  useRewindLang,
  generateErrorKey,
  useRewindList,
} from './useRewind';

export default function RewindAgencyPage() {
  const { t } = useTranslation('rewind');
  const navigate = useNavigate();
  const lang = useRewindLang();
  const viewer = useAgencyRewindViewer();
  const queryClient = useQueryClient();
  const allowed = viewer === 'owner' || viewer === 'admin';
  const list = useRewindList(allowed);
  const current = list.data
    ?.filter((r) => r.scope === 'workspace')
    .sort((a, b) => b.year - a.year)[0];
  const item = current;
  const row = useQuery({
    queryKey: rewindKey(current?.id ?? ''),
    queryFn: () => getRewind(current!.id),
    enabled: Boolean(current),
    retry: false,
  });
  const [playing, setPlaying] = useState(false);

  const generate = useMutation({
    mutationFn: () => generateRewind({ scope: 'workspace' }),
    onSuccess: (fresh) => {
      queryClient.setQueryData(rewindKey(fresh.id), fresh);
      void queryClient.invalidateQueries({ queryKey: REWIND_LIST_KEY });
      setPlaying(true);
    },
  });

  // Opening the page plays the rewind straight away once it is there.
  const ready = row.data;
  const [autoPlayed, setAutoPlayed] = useState(false);
  useEffect(() => {
    if (ready && !autoPlayed) {
      setAutoPlayed(true);
      setPlaying(true);
    }
  }, [ready, autoPlayed]);

  const back = () => navigate('/dashboard');

  if (viewer === 'unknown' || (allowed && list.isLoading) || (current && row.isLoading)) {
    return (
      <RewindPanel title={t('crm.agencyTitle', { year: rewindYearNow() })} onBack={back}>
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      </RewindPanel>
    );
  }
  if (!allowed) {
    return (
      <RewindPanel title={t('crm.agencyTitle', { year: rewindYearNow() })} onBack={back}>
        <RewindPanelMessage>{t('crm.noAccess')}</RewindPanelMessage>
      </RewindPanel>
    );
  }
  if (list.isError) {
    // Switched off for this workspace (pilot or global switch): leave silently.
    if (rewindErrorCode(list.error) === 'rewind_disabled')
      return <Navigate to="/dashboard" replace />;
    return (
      <RewindPanel title={t('crm.agencyTitle', { year: rewindYearNow() })} onBack={back}>
        <RewindPanelMessage>{t('crm.loadError')}</RewindPanelMessage>
        <Button variant="outline" onClick={() => void list.refetch()}>
          {t('crm.retry')}
        </Button>
      </RewindPanel>
    );
  }

  const genError = generate.isError ? rewindErrorCode(generate.error) : null;
  const year = ready?.year ?? item?.year;

  return (
    <RewindPanel
      title={t('crm.agencyTitle', { year: year ?? rewindYearNow() })}
      subtitle={
        ready
          ? t('crm.generatedAt', {
              date: new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'pt-BR', {
                dateStyle: 'long',
              }).format(new Date(`${ready.snapshot.data_through}T12:00:00`)),
            })
          : undefined
      }
      onBack={back}
    >
      {!ready ? (
        <RewindPanelMessage>
          {t('crm.notGenerated', { year: year ?? rewindYearNow() })}
        </RewindPanelMessage>
      ) : null}
      {generate.isError ? (
        <RewindPanelMessage tone="warn">{t(generateErrorKey(genError))}</RewindPanelMessage>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {ready ? <Button onClick={() => setPlaying(true)}>{t('crm.play')}</Button> : null}
        <Button
          variant={ready ? 'outline' : 'default'}
          onClick={() => generate.mutate()}
          disabled={generate.isPending}
          aria-busy={generate.isPending || undefined}
        >
          {generate.isPending
            ? t('crm.generating')
            : ready
              ? t('crm.regenerate')
              : t('crm.generate')}
        </Button>
      </div>
      {playing && ready ? (
        <RewindPlayer
          snapshot={ready.snapshot}
          hiddenSlides={ready.hidden_slides}
          viewer={viewer}
          lang={lang}
          onClose={() => setPlaying(false)}
          renderButton={renderRewindButton}
          onShare={(file, mode) => {
            shareOrDownloadImage(file, mode).then(
              (outcome) => {
                if (outcome === 'downloaded') toast.success(t('crm.imageSaved'));
              },
              () => toast.error(t('crm.saveError')),
            );
          }}
        />
      ) : null}
    </RewindPanel>
  );
}
