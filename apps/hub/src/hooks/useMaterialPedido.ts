import { useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { parsePedido } from '../lib/pedidoParam';
import type { HubMaterialRequest } from '../services/materialRequests';
import { useStickyMaterialRequest } from './useOpenMaterialRequest';

/**
 * The `?pedido=<postId>` handling of the Material section, shared by the web tab and the app.
 * `entry` is the open request with that id (kept, with `closed`, if a refetch drops it); a param
 * that points at nothing once `data` has loaded is removed. Other params (e.g. `aba`) are kept.
 */
export function useMaterialPedido(data: HubMaterialRequest[] | undefined): {
  entry: HubMaterialRequest | null;
  closed: boolean;
  open: (postId: number) => void;
  drop: () => void;
} {
  const [searchParams, setSearchParams] = useSearchParams();
  const pedidoParam = searchParams.get('pedido');
  const pedidoId = parsePedido(searchParams.toString());
  const hasPedido = pedidoId !== null;
  const live = hasPedido ? (data?.find((r) => r.post_id === pedidoId) ?? null) : null;
  const { entry, closed } = useStickyMaterialRequest(live, pedidoId, hasPedido);
  const drop = useCallback(
    () =>
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('pedido');
          return next;
        },
        { replace: true },
      ),
    [setSearchParams],
  );
  const open = useCallback(
    (postId: number) =>
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('pedido', String(postId));
          return next;
        },
        { replace: true },
      ),
    [setSearchParams],
  );
  // A link to a request that is no longer open (or never was): nothing to show, so no param
  // left behind to pop the dialog later if that post gets a new request.
  const stale = pedidoParam !== null && data !== undefined && entry === null;
  useEffect(() => {
    if (stale) drop();
  }, [stale, drop]);
  return { entry, closed, open, drop };
}
