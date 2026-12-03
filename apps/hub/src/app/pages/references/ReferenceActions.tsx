import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ActionSheet, PhoneConfirmSheet, type ActionSheetAction } from '@mesaas/ios-kit';
import type { PostReferencesState } from '../../../hooks/usePostReferences';
import type { ReferenceItem } from '../../../types/postReferences';
import {
  referenceErrorCode,
  referenceErrorMessage,
} from '../../../components/posts/references/referenceErrors';
import { referenceTitle } from '../../../components/posts/references/referenceFormat';
import { useReadOnly } from '../../../shell/useReadOnly';
import { viewerItemFromReference } from '../../ui/viewer/viewerItems';
import { openInNewTab } from '../../ui/openExternal';
import { ReferenceNoteSheet } from './ReferenceNoteSheet';

/** Images and videos open in the viewer; documents and links outside the app. */
export function isViewerReference(item: ReferenceItem): boolean {
  return viewerItemFromReference(item) !== null;
}

/** Opens a document or a link in a new tab. Call it inside the tap (iOS blocks it otherwise). */
export function openReferenceExternally(item: ReferenceItem): void {
  const href = item.kind === 'link' ? item.link_url : item.url;
  if (href) openInNewTab(href);
}

/**
 * Whether a tap on the reference has anything to offer beyond opening it: note and remove
 * need `can_remove`, a client (not staff) and a request still open.
 */
export function referenceCanEdit(item: ReferenceItem, readOnly: boolean, closed = false): boolean {
  return item.can_remove && !readOnly && !closed;
}

interface Props {
  /** The reference whose actions show; null closes the sheet. */
  item: ReferenceItem | null;
  /** The material request closed: the file can only be opened. */
  closed?: boolean;
  onClose: () => void;
  /** Opens an image or video (the viewer). Documents and links open here, in a new tab. */
  onOpen: (item: ReferenceItem) => void;
  refs: PostReferencesState;
  onRemoved?: () => void;
  /**
   * Replaces `refs.remove` (the material request rereads its requests whether or not the
   * remove went through). A rejection still toasts here.
   */
  remove?: (id: number) => Promise<void>;
}

/**
 * "Abrir", "Editar nota" and "Remover" for one reference, with the remove confirm and the
 * note sheet. Uses no sheet context, so a pushed screen can render it too.
 */
export function ReferenceActions({
  item,
  closed = false,
  onClose,
  onOpen,
  refs,
  onRemoved,
  remove: removeOverride,
}: Props) {
  const { t } = useTranslation('hubPosts');
  const readOnly = useReadOnly();
  const [removing, setRemoving] = useState<ReferenceItem | null>(null);
  const [noting, setNoting] = useState<ReferenceItem | null>(null);

  const actions: ActionSheetAction[] = [];
  if (item) {
    const name = referenceTitle(item);
    actions.push(
      isViewerReference(item)
        ? { label: t('references.open', 'Abrir {{name}}', { name }), onSelect: () => onOpen(item) }
        : {
            label: t('references.open', 'Abrir {{name}}', { name }),
            // window.open has to run inside the tap.
            immediate: true,
            onSelect: () => openReferenceExternally(item),
          },
    );
    if (referenceCanEdit(item, readOnly, closed)) {
      actions.push(
        {
          label: item.note
            ? t('references.editNote', 'Editar nota')
            : t('references.addNote', 'Adicionar nota'),
          onSelect: () => setNoting(item),
        },
        {
          label: t('references.removeAction', 'Remover'),
          destructive: true,
          onSelect: () => setRemoving(item),
        },
      );
    }
  }

  async function remove(target: ReferenceItem) {
    try {
      await (removeOverride ?? refs.remove)(target.id);
      onRemoved?.();
    } catch (err) {
      toast.error(referenceErrorMessage(referenceErrorCode(err), t));
    }
  }

  return (
    <>
      <ActionSheet
        open={item !== null}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
        title={item ? referenceTitle(item) : ''}
        actions={actions}
        cancelLabel={t('references.cancel', 'Cancelar')}
      />
      <PhoneConfirmSheet
        open={removing !== null}
        title={t('references.removeConfirm', 'Remover referência?')}
        message={
          removing?.kind === 'link'
            ? t('references.removeConfirmLink', 'A equipe deixa de ver este link.')
            : t('references.removeConfirmFile', 'A equipe deixa de ver este arquivo.')
        }
        cancelLabel={t('references.cancel', 'Cancelar')}
        onCancel={() => setRemoving(null)}
        actions={[
          {
            label: t('references.removeAction', 'Remover'),
            destructive: true,
            onSelect: () => {
              const target = removing;
              setRemoving(null);
              if (target) void remove(target);
            },
          },
        ]}
      />
      <ReferenceNoteSheet
        open={noting !== null}
        item={noting}
        onOpenChange={(next) => {
          if (!next) setNoting(null);
        }}
        onSave={(note) => (noting ? refs.updateNote(noting.id, note) : Promise.resolve())}
      />
    </>
  );
}
