import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, Circle, FileText, Images, Link2, Paperclip, Upload } from 'lucide-react';
import {
  ActionSheet,
  BottomActionBar,
  Cell,
  GroupedList,
  PhoneConfirmSheet,
  type ActionSheetAction,
} from '@mesaas/ios-kit';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import type { PlatformId } from '@mesaas/platforms';
import { useHub } from '../../../HubContext';
import { useMaterialRequestState } from '../../../hooks/useMaterialRequestState';
import { useReferenceAdd } from '../../../hooks/useReferenceAdd';
import { compactHubToken } from '../../../lib/hubLinks';
import { shortDate } from '../../../lib/materialDates';
import { getTipoLabel } from '../../../lib/postView';
import { hubPostsQuery } from '../../../queries';
import { materialTitle, type HubMaterialRequest } from '../../../services/materialRequests';
import { useReadOnly } from '../../../shell/useReadOnly';
import type { ReferenceItem } from '../../../types/postReferences';
import { usePlatformNames } from '../../../components/posts/PlatformCaptions';
import { referenceErrorMessage } from '../../../components/posts/references/referenceErrors';
import { useAppChrome } from '../../ui/AppChromeContext';
import { HubMediaViewer } from '../../ui/HubMediaViewer';
import { viewerItemFromReference } from '../../ui/viewer/viewerItems';
import { PostHistorySheet } from '../post/PostHistorySheet';
import { ReferenceInputs, type ReferenceInputsHandle } from '../references/ReferenceInputs';
import { ReferenceLinkSheet } from '../references/ReferenceLinkSheet';
import { ReferenceCell, UploadCell } from '../references/ReferenceCells';
import {
  ReferenceActions,
  isViewerReference,
  openReferenceExternally,
  referenceCanEdit,
} from '../references/ReferenceActions';

const KNOWN_PLATFORMS: readonly string[] = ['instagram', 'tiktok', 'geral'];

interface Props {
  entry: HubMaterialRequest;
  /** The request left the open list (auto-completed, closed by the team, request_closed). */
  closed: boolean;
  /** "Enviei o que tenho" went through: the host leaves the screen. */
  onDone: () => void;
}

function useScreenTitle(): string {
  const { t } = useTranslation('hubApp');
  return t('hubApp:material.screenTitle', 'Pedido de material');
}

/**
 * The note `AprovacoesAppPage` can show while `?pedido=` is set and the request list has not
 * loaded yet. It sets the pushed screen's chrome, so the nav bar already reads like the screen.
 */
export function MaterialRequestLoading() {
  const { t } = useTranslation('hubApp');
  useAppChrome({ title: useScreenTitle(), hideTabBar: true });
  return (
    <p role="status" className="hub-app-material__note">
      {t('hubApp:material.loading', 'Carregando pedido de material...')}
    </p>
  );
}

/**
 * `?pedido=` is set and the request list failed before it ever loaded: the pushed screen's
 * chrome with the error and a retry, never the list's title and segments under that nav bar.
 */
export function MaterialRequestLoadError({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation('hubApp');
  useAppChrome({ title: useScreenTitle(), hideTabBar: true });
  return (
    <GroupedList
      aria-label={t('hubApp:material.loadError', 'Não foi possível carregar o pedido de material.')}
    >
      <Cell
        label={t('hubApp:material.loadError', 'Não foi possível carregar o pedido de material.')}
        subtitle={t('hubApp:material.retry', 'Tentar novamente')}
        onClick={onRetry}
      />
    </GroupedList>
  );
}

/**
 * The native material request (ruling 10): the header with the progress, one group per
 * requested item with its files, its uploads and "Enviar", "Ver post" and the history when the
 * post is client-visible, and "Enviei o que tenho". Leaving during an upload aborts it with no
 * question (no `useBlocker`); a note under the uploads says so.
 */
export function MaterialRequestAppPage(props: Props) {
  // Keyed by post: the upload queue and every sheet belong to one request.
  return <MaterialRequestBody key={props.entry.post_id} {...props} />;
}

function MaterialRequestBody({ entry, closed, onDone }: Props) {
  const { t, i18n } = useTranslation('hubMaterial');
  const { t: tPosts } = useTranslation('hubPosts');
  const { t: tApp } = useTranslation('hubApp');
  const tRoot = useTranslation().t;
  const { token, workspace } = useHub();
  const readOnly = useReadOnly();
  const location = useLocation();
  const platformNames = usePlatformNames();
  const screenTitle = useScreenTitle();
  const {
    refs,
    items,
    total,
    done,
    filesFor,
    isDone,
    uploadsFor,
    atCap,
    invalidateRequests,
    removeFile,
    closing,
    closeErrorCode,
    close,
  } = useMaterialRequestState({ token, entry });

  useAppChrome({ title: screenTitle, hideTabBar: true });
  useUnsavedWork(refs.uploadsInFlight || closing);

  // The item the next file or link goes to. Set on "Enviar" and kept after the sheet closes:
  // the input's change event and the link sheet both arrive later.
  const [targetItem, setTargetItem] = useState<number | null>(null);
  const [sendOpen, setSendOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [selected, setSelected] = useState<ReferenceItem | null>(null);
  const [viewing, setViewing] = useState<ReferenceItem | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const inputs = useRef<ReferenceInputsHandle>(null);
  const { addFiles, addLink } = useReferenceAdd({
    refs,
    source: 'tab',
    materialItemId: targetItem ?? undefined,
    onAdded: invalidateRequests,
  });

  const { data: postsData } = useQuery({
    ...hubPostsQuery(token),
    enabled: entry.client_visible,
  });
  const historyPost = entry.client_visible
    ? (postsData?.posts.find((p) => p.id === entry.post_id) ?? null)
    : null;

  const base = `/${workspace}/hub/${compactHubToken(token)}`;
  // Opened from the post itself (pushed from Aprovações or Postagens): "Ver post" would lead
  // back to where the client came from.
  const back = (location.state as { back?: unknown } | null)?.back;
  const fromPost = back === `aprovacoes/${entry.post_id}` || back === `postagens/${entry.post_id}`;
  const showViewPost = entry.client_visible && !fromPost;

  const title = materialTitle(entry, t('semTitulo'));
  const date = shortDate(entry.scheduled_at, i18n.language);
  const platform =
    entry.platform && KNOWN_PLATFORMS.includes(entry.platform)
      ? platformNames([entry.platform as PlatformId])
      : null;
  const meta = [
    entry.tipo ? getTipoLabel(tRoot, entry.tipo, entry.video_orientacao) : null,
    platform,
    date,
  ]
    .filter(Boolean)
    .join(' · ');
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const closeError = closeErrorCode ? referenceErrorMessage(closeErrorCode, tPosts) : null;
  const target = items.find((i) => i.id === targetItem) ?? null;

  function openSend(itemId: number) {
    setTargetItem(itemId);
    setSendOpen(true);
  }

  function select(file: ReferenceItem) {
    if (referenceCanEdit(file, readOnly, closed)) {
      setSelected(file);
      return;
    }
    // Nothing but opening, and no sheet is open: open straight from the tap.
    if (isViewerReference(file)) setViewing(file);
    else openReferenceExternally(file);
  }

  async function confirmClose() {
    if (readOnly) return;
    if (await close()) {
      toast(t('dialogo.avisada'));
      onDone();
    }
  }

  const sendActions: ActionSheetAction[] = [
    {
      label: tApp('hubApp:references.photos', 'Fotos e vídeos'),
      icon: <Images size={20} />,
      // The picker needs the tap itself, or iOS drops it.
      immediate: true,
      onSelect: () => inputs.current?.pickPhotos(),
    },
    {
      label: tApp('hubApp:references.files', 'Arquivos'),
      icon: <Paperclip size={20} />,
      immediate: true,
      onSelect: () => inputs.current?.pickFiles(),
    },
    {
      label: tApp('hubApp:references.link', 'Link'),
      icon: <Link2 size={20} />,
      onSelect: () => setLinkOpen(true),
    },
  ];

  const viewerItem = viewing ? viewerItemFromReference(viewing) : null;

  return (
    <div className="hub-app-material">
      <GroupedList className="hub-app-material__head" aria-label={title}>
        <Cell
          label={title}
          subtitle={meta || undefined}
          value={closed ? t('pillEnviado') : t('pill')}
        />
        <Cell
          label={
            <>
              {t('dialogo.enviados', { done, count: total })}
              <span
                role="progressbar"
                aria-label={t('progressoRotulo', { done, count: total })}
                aria-valuenow={done}
                aria-valuemin={0}
                aria-valuemax={total}
                className="hub-app-material__progress"
              >
                <span style={{ width: `${pct}%` }} />
              </span>
            </>
          }
          subtitle={t('dialogo.precisa', { count: total })}
        />
      </GroupedList>

      {!entry.client_visible && (
        <p className="hub-app-material__note">
          {t('dialogo.emProducao')}. {t('dialogo.emProducaoTexto')}
        </p>
      )}

      {items.map((item) => {
        const itemDone = isDone(item.id, item.done);
        return (
          <GroupedList key={item.id} aria-label={item.label} footer={item.detail ?? undefined}>
            <Cell
              icon={itemDone ? <Check size={18} /> : <Circle size={18} />}
              label={
                <>
                  <span className="sr-only">
                    {itemDone ? t('itemEnviado') : t('itemPendente')}:{' '}
                  </span>
                  {item.label}
                </>
              }
            />
            {filesFor(item.id).map((file) => (
              <ReferenceCell key={file.id} item={file} onSelect={select} />
            ))}
            {uploadsFor(item.id).map((u) => (
              <UploadCell
                key={u.localId}
                entry={u}
                onCancel={refs.cancelUpload}
                onRetry={refs.retryUpload}
              />
            ))}
            {!readOnly && (
              <Cell
                icon={<Upload size={18} />}
                label={t('enviar')}
                aria-label={t('dialogo.enviarItem', { label: item.label })}
                disabled={atCap || closed}
                chevron
                onClick={() => openSend(item.id)}
              />
            )}
          </GroupedList>
        );
      })}

      {refs.uploadsInFlight && (
        <p className="hub-app-material__note">{t('dialogo.saindoComEnvio')}</p>
      )}
      {atCap && !closed && !readOnly && (
        <p role="status" className="hub-app-material__note">
          {t('dialogo.limite10')}
        </p>
      )}
      {!readOnly && !closed && <p className="hub-app-material__note">{t('dialogo.limites')}</p>}

      {(showViewPost || historyPost) && (
        <GroupedList>
          {showViewPost && (
            <Cell
              icon={<FileText size={18} />}
              label={t('dialogo.verPost')}
              to={`${base}/postagens/${entry.post_id}`}
            />
          )}
          {historyPost && (
            <Cell
              label={tApp('hubApp:post.history', 'Comentários e histórico')}
              chevron
              onClick={() => setHistoryOpen(true)}
            />
          )}
        </GroupedList>
      )}

      {closed ? (
        <p role="status" className="hub-app-material__note">
          {done === total ? t('dialogo.tudoEnviado') : t('dialogo.encerrado')}
        </p>
      ) : (
        !readOnly && (
          <>
            <p className="hub-app-material__note">{t('dialogo.rodape', { count: total })}</p>
            {closeError && (
              <p role="alert" className="hub-app-approval__error">
                {closeError}
              </p>
            )}
            <BottomActionBar>
              <button
                type="button"
                className="hub-app-button"
                disabled={done === 0 || closing}
                onClick={() => setConfirming(true)}
              >
                {t('dialogo.enviei')}
              </button>
            </BottomActionBar>
          </>
        )
      )}

      {/* Outside every sheet: the pickers are clicked inside the tap. */}
      <ReferenceInputs ref={inputs} onFiles={addFiles} />
      <ActionSheet
        open={sendOpen}
        onOpenChange={setSendOpen}
        title={target ? target.label : t('enviar')}
        actions={sendActions}
        cancelLabel={tPosts('references.cancel', 'Cancelar')}
      />
      <ReferenceLinkSheet open={linkOpen} onOpenChange={setLinkOpen} onSubmit={addLink} />
      <ReferenceActions
        item={selected}
        closed={closed}
        onClose={() => setSelected(null)}
        onOpen={setViewing}
        refs={refs}
        remove={removeFile}
      />
      <PhoneConfirmSheet
        open={confirming}
        title={t('dialogo.confirmarTitulo')}
        message={t('dialogo.confirmarDescricao', { done, total })}
        cancelLabel={t('dialogo.cancelar')}
        onCancel={() => setConfirming(false)}
        actions={[
          {
            label: t('dialogo.confirmar'),
            onSelect: () => {
              setConfirming(false);
              void confirmClose();
            },
          },
        ]}
      />
      {historyPost && (
        <PostHistorySheet
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          post={historyPost}
          token={token}
        />
      )}
      {viewerItem && (
        <HubMediaViewer
          open
          onOpenChange={(next) => {
            if (!next) setViewing(null);
          }}
          items={[viewerItem]}
          initialIndex={0}
        />
      )}
    </div>
  );
}
