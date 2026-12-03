import { useCallback } from 'react';
import type { AddReferenceLinkInput, PostReferencesState, UploadSource } from './usePostReferences';
import { PostReferenceError } from '../services/postReferences';
import type { ReferenceItem } from '../types/postReferences';

/**
 * Adding references to a post (files and links), shared by the web `ReferencePicker` and the app
 * screens. Files go through `refs.startUploads`; a link through `refs.addLink`. Both report each
 * new reference to `onAdded`. No React Query, no `api.ts`.
 */
export function useReferenceAdd({
  refs,
  source,
  materialItemId,
  onAdded,
}: {
  refs: PostReferencesState;
  source: UploadSource;
  /** The material request item every file and link goes to. */
  materialItemId?: number;
  onAdded?: (item: ReferenceItem) => void;
}) {
  const addFiles = useCallback(
    (list: FileList | File[] | null) => {
      const files = list ? Array.from(list) : [];
      if (files.length > 0)
        void refs.startUploads(files, {
          onUploaded: onAdded,
          source,
          ...(materialItemId !== undefined ? { materialItemId } : {}),
        });
    },
    [refs, source, materialItemId, onAdded],
  );

  const addLink = useCallback(
    async (input: AddReferenceLinkInput): Promise<ReferenceItem> => {
      let item: ReferenceItem;
      try {
        item = await refs.addLink(
          materialItemId !== undefined ? { ...input, materialItemId } : input,
        );
      } catch (err) {
        // On a draft the handler's own gate answers post_not_pending once the request closes;
        // for an item that only ever means the request closed (same mapping as item uploads).
        if (
          materialItemId !== undefined &&
          err instanceof PostReferenceError &&
          err.code === 'post_not_pending'
        ) {
          throw new PostReferenceError('request_closed');
        }
        throw err;
      }
      onAdded?.(item);
      return item;
    },
    [refs, materialItemId, onAdded],
  );

  return { addFiles, addLink };
}
