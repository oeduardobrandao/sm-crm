// /rewind/cliente/:id: the agency generates a client's rewind, watches it as the client will,
// turns screens off, then sends it to the client's Hub ("Enviar ao cliente") or takes it back.
// With no rewind for the client yet, opening the page generates it, once per visit.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { RewindPlayer, buildSlides, slideOrder, type SlideId } from '@mesaas/rewind';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { compactHubToken } from '@/lib/hubLinks';
import { getCliente } from '@/store/clients';
import { getHubToken, getWorkspaceSlug } from '@/store/hub';
import {
  generateRewind,
  getRewind,
  publishRewind,
  rewindErrorCode,
  setRewindHiddenSlides,
  unpublishRewind,
  type RewindRow,
} from '@/store/rewind';
import { useHubPortalDataEnabled } from '../cliente-detalhe/hub/HubRoleGate';
import { renderRewindButton } from './rewindButton';
import { RewindPanel, RewindPanelMessage } from './RewindPanel';
import {
  REWIND_LIST_KEY,
  rewindKey,
  rewindYearNow,
  useRewindLang,
  generateErrorKey,
  useRewindList,
  useReportRewindOpened,
} from './useRewind';

export default function RewindClientReviewPage() {
  const { id } = useParams();
  const clienteId = parseInt(id ?? '', 10);
  if (isNaN(clienteId)) return <Navigate to="/clientes" replace />;
  return <Review clienteId={clienteId} />;
}

function Review({ clienteId }: { clienteId: number }) {
  const { t } = useTranslation('rewind');
  const navigate = useNavigate();
  const lang = useRewindLang();
  const queryClient = useQueryClient();
  const portalData = useHubPortalDataEnabled();

  const cliente = useQuery({
    queryKey: ['cliente', clienteId],
    queryFn: () => getCliente(clienteId),
  });
  const list = useRewindList();
  const current = list.data
    ?.filter((r) => r.scope === 'cliente' && r.cliente_id === clienteId)
    .sort((a, b) => b.year - a.year)[0];
  const row = useQuery({
    queryKey: rewindKey(current?.id ?? ''),
    queryFn: () => getRewind(current!.id),
    enabled: Boolean(current),
    retry: false,
  });

  const hubToken = useQuery({
    queryKey: ['hub-token', clienteId],
    queryFn: () => getHubToken(clienteId),
    enabled: portalData,
  });
  const slug = useQuery({
    queryKey: ['workspace-slug'],
    queryFn: getWorkspaceSlug,
    enabled: portalData,
  });
  const tok = hubToken.data;
  const hubLinkActive = Boolean(
    tok && tok.is_active && new Date(tok.expires_at).getTime() > Date.now(),
  );
  const hubUrl =
    tok && slug.data
      ? `${window.location.origin}/${slug.data}/hub/${compactHubToken(tok.token)}/rewind`
      : '';

  const [playing, setPlaying] = useState(false);
  const back = () => navigate(`/clientes/${clienteId}`);

  const setRow = (next: RewindRow) => queryClient.setQueryData(rewindKey(next.id), next);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: REWIND_LIST_KEY });
    if (data) void queryClient.invalidateQueries({ queryKey: rewindKey(data.id) });
  };

  const generate = useMutation({
    mutationFn: () => generateRewind({ scope: 'cliente', cliente_id: clienteId }),
    onSuccess: (fresh) => {
      setRow(fresh);
      void queryClient.invalidateQueries({ queryKey: REWIND_LIST_KEY });
    },
  });
  // Until the refreshed list names the new row, the generated one is what there is.
  const data = row.data ?? (generate.data?.cliente_id === clienteId ? generate.data : undefined);
  useReportRewindOpened(data?.id);

  // No rewind for this client yet: generate it by itself, once per visit, and only for someone
  // who can open the client (its row loaded). The ref survives the StrictMode double effect and
  // keeps a failure from firing again (only "Tentar de novo" does).
  const autoStarted = useRef(false);
  const missing = list.isSuccess && cliente.isSuccess && Boolean(cliente.data) && !current;
  useEffect(() => {
    if (!missing || autoStarted.current) return;
    autoStarted.current = true;
    generate.mutate();
  }, [missing, generate]);

  const hide = useMutation({
    mutationFn: (hidden: string[]) => setRewindHiddenSlides(data!.id, hidden),
    onMutate: (hidden) => {
      const prev = data;
      if (prev)
        setRow({
          ...prev,
          hidden_slides: hidden,
          has_unpublished_changes: prev.status === 'published' || prev.has_unpublished_changes,
        });
      return { prev };
    },
    onError: (_err, _hidden, ctx) => {
      if (ctx?.prev) setRow(ctx.prev);
      toast.error(t('crm.saveError'));
    },
    onSuccess: (fresh) => {
      if (fresh) setRow(fresh);
    },
    onSettled: refresh,
  });

  // `on` publishes (or sends the pending changes of a published rewind); false takes it back.
  const publish = useMutation({
    mutationFn: (on: boolean) => (on ? publishRewind(data!.id) : unpublishRewind(data!.id)),
    onSuccess: (fresh, on) => {
      const wasPublished = data?.status === 'published';
      if (fresh) setRow(fresh);
      else if (data)
        setRow({ ...data, status: on ? 'published' : 'draft', has_unpublished_changes: false });
      toast.success(
        on ? (wasPublished ? t('crm.changesSent') : t('crm.published')) : t('crm.unpublished'),
      );
    },
    onError: (err) => {
      const code = rewindErrorCode(err);
      toast.error(code === 'hub_required' ? t('crm.noHubFeature') : t('crm.saveError'));
    },
    onSettled: refresh,
  });

  // What each screen would show with nothing hidden: a screen the data already skips cannot be
  // toggled on.
  const available = useMemo(() => {
    if (!data) return new Set<SlideId>();
    return new Set(
      buildSlides(data.snapshot, { viewer: 'client', lang, hiddenSlides: [] }).map((s) => s.id),
    );
  }, [data, lang]);

  const name = cliente.data?.nome ?? '';
  const title = t('crm.clientTitle', {
    year: data?.year ?? current?.year ?? rewindYearNow(),
    name,
  });

  if (list.isLoading || cliente.isLoading || (current && row.isLoading)) {
    return (
      <RewindPanel title={name || t('crm.clientAction', { year: rewindYearNow() })} onBack={back}>
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      </RewindPanel>
    );
  }
  if (list.isError || row.isError) {
    // Switched off for this workspace (pilot or global switch): back to the client, silently.
    if (rewindErrorCode(list.error ?? row.error) === 'rewind_disabled') {
      return <Navigate to={`/clientes/${clienteId}`} replace />;
    }
    return (
      <RewindPanel title={name || t('crm.clientAction', { year: rewindYearNow() })} onBack={back}>
        <RewindPanelMessage>{t('crm.loadError')}</RewindPanelMessage>
        <Button variant="outline" className="self-start" onClick={() => void list.refetch()}>
          {t('crm.retry')}
        </Button>
      </RewindPanel>
    );
  }

  const genError = generate.isError ? rewindErrorCode(generate.error) : null;
  const hidden = new Set(data?.hidden_slides ?? []);
  const published = data?.status === 'published';

  async function copyLink() {
    if (!hubUrl || !(data?.hub_link_active ?? hubLinkActive)) {
      toast.error(t('crm.linkUnavailable'));
      return;
    }
    try {
      await navigator.clipboard.writeText(hubUrl);
      toast.success(t('crm.linkCopied'));
    } catch {
      toast.error(t('crm.saveError'));
    }
  }

  // Until the token loads, assume active: the notice must not flash.
  const linkActive =
    data?.hub_link_active ?? (portalData ? hubToken.isPending || hubLinkActive : false);
  const sendLabel = published ? t('crm.sendChanges') : t('crm.publish');
  const canSend = Boolean(data) && (!published || data!.has_unpublished_changes);
  const statusBadge = !data
    ? null
    : !published
      ? { label: t('crm.statusDraft'), variant: 'warning' as const }
      : data.has_unpublished_changes
        ? { label: t('crm.statusChanges'), variant: 'warning' as const }
        : { label: t('crm.statusPublished'), variant: 'success' as const };

  const generateButton = (
    <Button
      variant={data ? 'ghost' : 'default'}
      className="mb-0"
      onClick={() => generate.mutate()}
      disabled={generate.isPending}
      aria-busy={generate.isPending || undefined}
    >
      {generate.isPending ? t('crm.generating') : data ? t('crm.regenerate') : t('crm.generateCta')}
    </Button>
  );

  return (
    <RewindPanel
      wide={Boolean(data)}
      title={title}
      subtitle={
        data
          ? t('crm.generatedAt', {
              date: new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'pt-BR', {
                dateStyle: 'long',
              }).format(new Date(`${data.snapshot.data_through}T12:00:00`)),
            })
          : undefined
      }
      onBack={back}
    >
      {!data ? (
        generate.isError ? (
          <>
            <RewindPanelMessage tone="warn">{t(generateErrorKey(genError))}</RewindPanelMessage>
            {genError === 'not_enough_data' || genError === 'rewind_not_open' ? null : (
              <Button className="self-start" onClick={() => generate.mutate()}>
                {t('crm.retry')}
              </Button>
            )}
          </>
        ) : generate.isIdle && !missing ? (
          // Not generating for someone who cannot open the client: today's text, no button.
          <RewindPanelMessage>
            {t('crm.notGenerated', { year: current?.year ?? rewindYearNow() })}
          </RewindPanelMessage>
        ) : (
          <div className="flex flex-col items-center gap-3 py-10" role="status" aria-live="polite">
            <Spinner />
            <span className="text-sm text-muted-foreground">{t('crm.generating')}</span>
          </div>
        )
      ) : (
        <div className="flex flex-col gap-7 md:flex-row md:items-start">
          <div className="flex flex-col items-center gap-2.5 md:sticky md:top-4">
            <div
              className="relative overflow-hidden rounded-[20px]"
              style={{ width: 240, height: 427 }}
            >
              <RewindPlayer
                inline
                snapshot={data.snapshot}
                hiddenSlides={data.hidden_slides}
                viewer="client"
                lang={lang}
                renderButton={renderRewindButton}
              />
            </div>
            <Button variant="outline" size="sm" className="mb-0" onClick={() => setPlaying(true)}>
              {t('crm.fullscreen')}
            </Button>
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <div className="flex items-center gap-2.5">
              <h2 className="flex-1 text-xl font-bold tracking-tight">{t('crm.reviewTitle')}</h2>
              {statusBadge ? (
                <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
              ) : null}
            </div>
            <p className="text-sm text-muted-foreground">{t('crm.reviewHint')}</p>
            {published && data.has_unpublished_changes ? (
              <RewindPanelMessage tone="warn">{t('crm.pendingChanges')}</RewindPanelMessage>
            ) : null}
            {!linkActive ? (
              <p className="rounded-lg border border-border bg-[var(--surface-hover)] px-4 py-3 text-sm">
                {t('crm.noHubLink')}{' '}
                <Link
                  to={`/clientes/${clienteId}/hub/acesso`}
                  className="font-semibold underline underline-offset-2"
                >
                  {t('crm.noHubLinkCta')}
                </Link>
              </p>
            ) : null}
            {generate.isError ? (
              <RewindPanelMessage tone="warn">{t(generateErrorKey(genError))}</RewindPanelMessage>
            ) : null}

            <section
              aria-label={t('crm.screens')}
              className="rounded-xl border border-border bg-card px-4 py-1"
            >
              <ul className="divide-y divide-border">
                {slideOrder('cliente').map((sid) => {
                  const can = available.has(sid);
                  if (!can) return null;
                  const on = !hidden.has(sid);
                  const labelId = `rewind-slide-${sid}`;
                  return (
                    <li key={sid} className="flex items-center justify-between gap-3 py-2.5">
                      <span id={labelId} className="text-sm font-semibold">
                        {t(`crm.slide.${sid}`)}
                      </span>
                      <Switch
                        aria-labelledby={labelId}
                        checked={on}
                        disabled={hide.isPending}
                        onCheckedChange={(next) => {
                          const set = new Set(hidden);
                          if (next) set.delete(sid);
                          else set.add(sid);
                          hide.mutate([...set]);
                        }}
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
            <p className="text-xs text-muted-foreground">{t('crm.skippedHint')}</p>

            <div className="flex flex-wrap gap-2 pt-1">
              {canSend ? (
                <Button
                  className="mb-0"
                  onClick={() => publish.mutate(true)}
                  disabled={publish.isPending}
                  aria-busy={publish.isPending || undefined}
                >
                  {sendLabel}
                </Button>
              ) : null}
              {portalData ? (
                <Button variant="outline" className="mb-0" onClick={() => void copyLink()}>
                  {t('crm.copyLink')}
                </Button>
              ) : null}
              {generateButton}
              {published ? (
                <Button
                  variant="ghost"
                  className="mb-0"
                  onClick={() => publish.mutate(false)}
                  disabled={publish.isPending}
                >
                  {t('crm.unpublish')}
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {playing && data ? (
        <RewindPlayer
          snapshot={data.snapshot}
          hiddenSlides={data.hidden_slides}
          viewer="client"
          lang={lang}
          onClose={() => setPlaying(false)}
          renderButton={renderRewindButton}
        />
      ) : null}
    </RewindPanel>
  );
}
