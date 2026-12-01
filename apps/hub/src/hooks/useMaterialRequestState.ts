import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { postReferencesKey, usePostReferences, type UploadEntry } from './usePostReferences';
import { HUB_MATERIAL_KEY } from '../queries';
import { closeMaterialRequest, type HubMaterialRequest } from '../services/materialRequests';
import { MAX_REFERENCES_PER_POST } from '../services/postReferences';
import { referenceErrorCode } from '../components/posts/references/referenceErrors';
import type { ReferenceErrorCode, ReferenceItem } from '../types/postReferences';

/**
 * The state of one material request, shared by the web `MaterialRequestDialog` and the app
 * screen: the post's references, per-item files and uploads, progress, the cap and the close.
 * The caller keeps the confirmation, the toast and the staff gate.
 */
export function useMaterialRequestState({
  token,
  entry,
  closed,
}: {
  token: string;
  entry: HubMaterialRequest;
  closed: boolean;
}) {
  void closed;
  const qc = useQueryClient();
  const refs = usePostReferences(token, entry.post_id);
  const [closing, setClosing] = useState(false);
  const [closeErrorCode, setCloseErrorCode] = useState<ReferenceErrorCode | null>(null);

  const items = entry.request.items;
  const total = items.length;
  const filesFor = (itemId: number): ReferenceItem[] =>
    refs.data
      ? refs.items.filter((r) => r.material_item_id === itemId)
      : (entry.files_by_item[itemId] ?? []);
  // The per-post list moves first (an upload lands there at once); the requests list follows
  // after the invalidation below. Before the list loads, trust the server's `done`.
  const isDone = (itemId: number, serverDone: boolean) =>
    refs.data ? filesFor(itemId).length > 0 : serverDone;
  const done = items.filter((i) => isDone(i.id, i.done)).length;
  const inFlight = refs.uploads.filter((u) => u.status === 'uploading').length;
  const atCap = refs.items.length + inFlight >= MAX_REFERENCES_PER_POST;

  // On a draft the handler's own gate says post_not_pending once the request closes;
  // for an item that only ever means the same thing.
  const uploadsFor = (itemId: number): UploadEntry[] =>
    refs.uploads
      .filter((u) => u.materialItemId === itemId)
      .map((u) => (u.error === 'post_not_pending' ? { ...u, error: 'request_closed' } : u));

  const invalidateRequests = useCallback(() => {
    void qc.invalidateQueries({ queryKey: [HUB_MATERIAL_KEY, token] });
  }, [qc, token]);
  // Removing an item's last file can reopen or change the request: reread it either way.
  const removeFile = useCallback(
    async (id: number) => {
      try {
        await refs.remove(id);
      } finally {
        invalidateRequests();
      }
    },
    [refs, invalidateRequests],
  );

  const close = useCallback(async (): Promise<boolean> => {
    setClosing(true);
    setCloseErrorCode(null);
    try {
      await closeMaterialRequest(token, entry.post_id);
      void qc.invalidateQueries({ queryKey: [HUB_MATERIAL_KEY, token] });
      void qc.invalidateQueries({ queryKey: postReferencesKey(entry.post_id) });
      return true;
    } catch (err) {
      const code = referenceErrorCode(err);
      setCloseErrorCode(code);
      if (code === 'request_closed' || code === 'not_found') invalidateRequests();
      return false;
    } finally {
      setClosing(false);
    }
  }, [qc, token, entry.post_id, invalidateRequests]);

  return {
    refs,
    items,
    total,
    done,
    filesFor,
    isDone,
    uploadsFor,
    atCap,
    removeFile,
    invalidateRequests,
    closing,
    closeErrorCode,
    close,
  };
}
