// /rewind: the agency's year in review. Owner and admins who see every client (decision 5).
// The page is a small panel (watch, refresh); the player takes over the screen on top. With no
// rewind for the year yet, opening the page generates it, once per visit.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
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
  useReportRewindOpened,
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

  // No rewind for the year yet: generate it by itself, once per visit. The ref survives the
  // StrictMode double effect and keeps a failure from firing again (only "Tentar de novo" does).
  const autoStarted = useRef(false);
  const missing = allowed && list.isSuccess && !current;
  useEffect(() => {
    if (!missing || autoStarted.current) return;
    autoStarted.current = true;
    generate.mutate();
  }, [missing, generate]);

  // Opening the page plays the rewind straight away once it is there.
  const ready = row.data ?? generate.data;
  useReportRewindOpened(ready?.id);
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

  if (!ready) {
    // Generating (or about to): a loading state until the player can render. A failure shows the
    // error copy, with a retry unless the answer cannot change by retrying now.
    const canRetry = genError !== 'not_enough_data' && genError !== 'rewind_not_open';
    return (
      <RewindPanel title={t('crm.agencyTitle', { year: year ?? rewindYearNow() })} onBack={back}>
        {generate.isError ? (
          <>
            <RewindPanelMessage tone="warn">{t(generateErrorKey(genError))}</RewindPanelMessage>
            {canRetry ? (
              <Button className="self-start" onClick={() => generate.mutate()}>
                {t('crm.retry')}
              </Button>
            ) : null}
          </>
        ) : (
          <div className="flex flex-col items-center gap-3 py-10" role="status" aria-live="polite">
            <Spinner />
            <span className="text-sm text-muted-foreground">{t('crm.generating')}</span>
          </div>
        )}
      </RewindPanel>
    );
  }

  return (
    <RewindPanel
      title={t('crm.agencyTitle', { year: year ?? rewindYearNow() })}
      subtitle={t('crm.generatedAt', {
        date: new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'pt-BR', {
          dateStyle: 'long',
        }).format(new Date(`${ready.snapshot.data_through}T12:00:00`)),
      })}
      onBack={back}
    >
      {generate.isError ? (
        <RewindPanelMessage tone="warn">{t(generateErrorKey(genError))}</RewindPanelMessage>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setPlaying(true)}>{t('crm.play')}</Button>
        <Button
          variant="outline"
          onClick={() => generate.mutate()}
          disabled={generate.isPending}
          aria-busy={generate.isPending || undefined}
        >
          {generate.isPending ? t('crm.generating') : t('crm.regenerate')}
        </Button>
      </div>
      {playing ? (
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
