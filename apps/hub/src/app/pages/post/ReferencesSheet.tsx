import { useRef, useState, type MutableRefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Images, Link2, Paperclip } from 'lucide-react';
import {
  BottomSheet,
  Cell,
  GroupedList,
  PhoneConfirmSheet,
  useSheetActions,
} from '@mesaas/ios-kit';
import type { PostReferencesState } from '../../../hooks/usePostReferences';
import { useReferenceAdd } from '../../../hooks/useReferenceAdd';
import { MAX_REFERENCES_PER_POST } from '../../../services/postReferences';
import { useReadOnly } from '../../../shell/useReadOnly';
import type { HubPost } from '../../../types';
import type { ReferenceItem } from '../../../types/postReferences';
import { ReferenceCell, UploadCell } from '../references/ReferenceCells';
import {
  ReferenceActions,
  isViewerReference,
  openReferenceExternally,
  referenceCanEdit,
} from '../references/ReferenceActions';
import { ReferenceLinkSheet } from '../references/ReferenceLinkSheet';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  post: HubPost;
  refs: PostReferencesState;
  /** Item names of the post's material request, by item id. */
  itemLabels?: Record<number, string>;
  /** Opens an image or video reference in the viewer, after this sheet has closed. */
  onOpenMedia: (item: ReferenceItem) => void;
  /** The screen's `ReferenceInputs`: called synchronously inside the tap. */
  onPickPhotos: () => void;
  onPickFiles: () => void;
}

/**
 * The post's references as a kit sheet: uploads, files and links, and (while `canAdd`) the
 * add rows. Closing with an upload in flight asks first; confirming cancels those uploads.
 * Opening an image or video closes the sheet before the viewer opens, so the viewer never
 * stacks over an open sheet.
 */
export function ReferencesSheet({
  open,
  onOpenChange,
  post,
  refs,
  itemLabels,
  onOpenMedia,
  onPickPhotos,
  onPickFiles,
}: Props) {
  const { t } = useTranslation('hubPosts');
  const [askLeave, setAskLeave] = useState(false);
  /** Set while the sheet closes to open the viewer: that close is never refused. */
  const openingMedia = useRef(false);

  function requestOpenChange(next: boolean) {
    if (next) {
      onOpenChange(true);
      return;
    }
    if (openingMedia.current) {
      openingMedia.current = false;
      onOpenChange(false);
      return;
    }
    if (refs.uploadsInFlight) {
      setAskLeave(true);
      return;
    }
    onOpenChange(false);
  }

  return (
    <>
      <BottomSheet
        open={open}
        onOpenChange={requestOpenChange}
        title={t('hubApp:references.title', 'Referências')}
        detents={['large']}
        repushIfStillOpen
      >
        <ReferencesBody
          post={post}
          refs={refs}
          itemLabels={itemLabels}
          onPickPhotos={onPickPhotos}
          onPickFiles={onPickFiles}
          onOpenMedia={onOpenMedia}
          openingMediaRef={openingMedia}
        />
      </BottomSheet>
      {/* A later sibling: on a refused Back, the sheet's re-push effect runs first. */}
      <PhoneConfirmSheet
        open={askLeave}
        title={t(
          'references.leaveWhileUploading',
          'Um envio ainda está em andamento. Sair e cancelar o envio?',
        )}
        cancelLabel={t('references.cancel', 'Cancelar')}
        onCancel={() => setAskLeave(false)}
        actions={[
          {
            label: t('hubApp:references.leaveAndCancel', 'Sair e cancelar'),
            destructive: true,
            onSelect: () => {
              setAskLeave(false);
              // Failed entries stay, so a reopened sheet still shows them.
              for (const u of refs.uploads) {
                if (u.status === 'uploading') refs.cancelUpload(u.localId);
              }
              onOpenChange(false);
            },
          },
        ]}
      />
    </>
  );
}

function ReferencesBody({
  post,
  refs,
  itemLabels,
  onPickPhotos,
  onPickFiles,
  onOpenMedia,
  openingMediaRef,
}: Pick<Props, 'post' | 'refs' | 'itemLabels' | 'onPickPhotos' | 'onPickFiles' | 'onOpenMedia'> & {
  openingMediaRef: MutableRefObject<boolean>;
}) {
  const { t } = useTranslation('hubPosts');
  const readOnly = useReadOnly();
  const { closeThen } = useSheetActions();
  const [selected, setSelected] = useState<ReferenceItem | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const { addLink } = useReferenceAdd({ refs, source: 'tab' });
  const { data, isLoading, canAdd, items, uploads } = refs;

  function openMedia(item: ReferenceItem) {
    openingMediaRef.current = true;
    closeThen(() => onOpenMedia(item));
  }

  function select(item: ReferenceItem) {
    if (referenceCanEdit(item, readOnly)) {
      setSelected(item);
      return;
    }
    // Nothing but opening: open straight from the tap.
    if (isViewerReference(item)) openMedia(item);
    else openReferenceExternally(item);
  }

  if (!data) {
    return (
      <p className="hub-app-post__note">
        {isLoading
          ? t('references.loading', 'Carregando referências...')
          : t('references.loadError', 'Não foi possível carregar as referências.')}
      </p>
    );
  }

  const inFlight = uploads.filter((u) => u.status === 'uploading').length;
  const atCap = items.length + inFlight >= MAX_REFERENCES_PER_POST;
  const empty = items.length === 0 && uploads.length === 0;

  return (
    <>
      {!canAdd && (
        <p className="hub-app-post__note">
          {post.status === 'postado'
            ? t(
                'references.readOnlyPublished',
                'Post publicado. As referências ficam aqui para consulta.',
              )
            : t('references.readOnly', 'As referências ficam aqui para consulta.')}
        </p>
      )}
      {canAdd && empty && (
        <GroupedList
          footer={t(
            'references.emptyBody',
            'Envie fotos, vídeos, PDFs ou links que ajudem a equipe a ajustar este post.',
          )}
        >
          <Cell label={t('references.emptyTitle', 'Nenhuma referência ainda')} />
        </GroupedList>
      )}
      {uploads.length > 0 && (
        <GroupedList aria-label={t('references.uploadsLabel', 'Envios em andamento')}>
          {uploads.map((entry) => (
            <UploadCell
              key={entry.localId}
              entry={entry}
              onCancel={refs.cancelUpload}
              onRetry={refs.retryUpload}
            />
          ))}
        </GroupedList>
      )}
      {items.length > 0 && (
        <GroupedList aria-label={t('references.listLabel', 'Referências do post')}>
          {items.map((item) => (
            <ReferenceCell
              key={item.id}
              item={item}
              itemLabel={
                item.material_item_id != null ? itemLabels?.[item.material_item_id] : undefined
              }
              onSelect={select}
            />
          ))}
        </GroupedList>
      )}
      {canAdd && (
        <GroupedList
          header={t('hubApp:references.add', 'Adicionar')}
          footer={t(
            'references.hint',
            '{{n}} de 10 por post. Fotos e PDFs até 25 MB, vídeos até 200 MB.',
            // The same count the cap uses: uploads in flight already take a slot.
            { n: items.length + inFlight },
          )}
        >
          <Cell
            icon={<Images size={20} />}
            label={t('hubApp:references.photos', 'Fotos e vídeos')}
            disabled={atCap}
            onClick={onPickPhotos}
          />
          <Cell
            icon={<Paperclip size={20} />}
            label={t('hubApp:references.files', 'Arquivos')}
            disabled={atCap}
            onClick={onPickFiles}
          />
          <Cell
            icon={<Link2 size={20} />}
            label={t('hubApp:references.link', 'Link')}
            disabled={atCap}
            onClick={() => setLinkOpen(true)}
          />
        </GroupedList>
      )}
      <ReferenceActions
        item={selected}
        onClose={() => setSelected(null)}
        onOpen={openMedia}
        refs={refs}
      />
      <ReferenceLinkSheet open={linkOpen} onOpenChange={setLinkOpen} onSubmit={addLink} />
    </>
  );
}
