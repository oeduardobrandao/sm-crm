// /rewind/cliente/:id: the agency generates a client's rewind, watches it as the client will,
// turns screens off, then sends it to the client's Hub ("Enviar ao cliente") or takes it back.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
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
  const data = row.data;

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

  const hide = useMutation({
    mutationFn: (hidden: string[]) => setRewindHiddenSlides(data!.id, hidden),
    onMutate: (hidden) => {
      const prev = data;
      if (prev) setRow({ ...prev, hidden_slides: hidden });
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
    const code = rewindErrorCode(list.error ?? row.error);
    return (
      <RewindPanel title={name || t('crm.clientAction', { year: rewindYearNow() })} onBack={back}>
        <RewindPanelMessage>
          {code === 'rewind_disabled' ? t('crm.unavailable') : t('crm.loadError')}
        </RewindPanelMessage>
        {code !== 'rewind_disabled' ? (
          <Button variant="outline" className="self-start" onClick={() => void list.refetch()}>
            {t('crm.retry')}
          </Button>
        ) : null}
      </RewindPanel>
    );
  }

  const genError = generate.isError ? rewindErrorCode(generate.error) : null;
  const hidden = new Set(data?.hidden_slides ?? []);
  const published = data?.status === 'published';

  async function copyLink() {
    if (!hubUrl || !hubLinkActive) {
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

  return (
    <RewindPanel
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
      {data ? (
        <div>
          <Badge variant={published ? 'default' : 'secondary'}>
            {published ? t('crm.statusPublished') : t('crm.statusDraft')}
          </Badge>
        </div>
      ) : (
        <RewindPanelMessage>{t('crm.notGenerated', { year: rewindYearNow() })}</RewindPanelMessage>
      )}
      {data && published && data.has_unpublished_changes ? (
        <RewindPanelMessage tone="warn">{t('crm.pendingChanges')}</RewindPanelMessage>
      ) : null}
      {generate.isError ? (
        <RewindPanelMessage tone="warn">{t(generateErrorKey(genError))}</RewindPanelMessage>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {data ? <Button onClick={() => setPlaying(true)}>{t('crm.play')}</Button> : null}
        <Button
          variant={data ? 'outline' : 'default'}
          onClick={() => generate.mutate()}
          disabled={generate.isPending}
          aria-busy={generate.isPending || undefined}
        >
          {generate.isPending
            ? t('crm.generating')
            : data
              ? t('crm.regenerate')
              : t('crm.generate')}
        </Button>
        {data && published && data.has_unpublished_changes ? (
          <Button
            onClick={() => publish.mutate(true)}
            disabled={publish.isPending}
            aria-busy={publish.isPending || undefined}
          >
            {t('crm.sendChanges')}
          </Button>
        ) : null}
        {data ? (
          <Button
            variant={published ? 'outline' : 'default'}
            onClick={() => publish.mutate(!published)}
            disabled={publish.isPending}
            aria-busy={publish.isPending || undefined}
          >
            {published ? t('crm.unpublish') : t('crm.publish')}
          </Button>
        ) : null}
        {data && published && portalData ? (
          <Button variant="outline" onClick={() => void copyLink()}>
            {t('crm.copyLink')}
          </Button>
        ) : null}
      </div>

      {data ? (
        <section aria-labelledby="rewind-screens" className="flex flex-col gap-2">
          <h2 id="rewind-screens" className="text-base font-semibold">
            {t('crm.screens')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('crm.screensHint')}</p>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {slideOrder('cliente').map((sid) => {
              const can = available.has(sid);
              const on = can && !hidden.has(sid);
              const labelId = `rewind-slide-${sid}`;
              return (
                <li key={sid} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p id={labelId} className="text-sm font-medium">
                      {t(`crm.slide.${sid}`)}
                    </p>
                    {!can ? (
                      <p className="text-xs text-muted-foreground">{t('crm.skipped')}</p>
                    ) : null}
                  </div>
                  <Switch
                    aria-labelledby={labelId}
                    checked={on}
                    disabled={!can || hide.isPending}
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
      ) : null}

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
