import { useCallback, useRef, useState } from 'react';
import { toast } from 'sonner';
import { addPostDestination, getPostTargets, removePostDestination } from '../../store';
import type { ExpressDestination } from './expressDestinations';

interface Draft {
  postId: number;
  contaId: string;
}

const ORDER: ExpressDestination[] = ['instagram', 'tiktok'];

function isExpressDestination(p: string): p is ExpressDestination {
  return p === 'instagram' || p === 'tiktok';
}

/**
 * Destinos do rascunho do Post Express gravados em post_targets. O banco semeia
 * {instagram} ao criar o post; aqui só se ajusta a diferença. Sempre adiciona antes de
 * remover, para o post nunca ficar com zero destinos.
 */
export function useExpressDestinations() {
  const [destinations, setLocal] = useState<ExpressDestination[]>([]);
  const [inFlight, setInFlight] = useState(0);
  const draftRef = useRef<Draft | null>(null);
  const currentRef = useRef<ExpressDestination[]>([]);

  const setBoth = useCallback((next: ExpressDestination[]) => {
    currentRef.current = next;
    setLocal(next);
  }, []);

  const write = useCallback(
    async (draft: Draft, from: ExpressDestination[], to: ExpressDestination[]) => {
      const added = to.filter((d) => !from.includes(d));
      const removed = from.filter((d) => !to.includes(d));
      if (added.length === 0 && removed.length === 0) return;
      setInFlight((n) => n + 1);
      try {
        for (const platform of added) {
          await addPostDestination({
            postId: draft.postId,
            contaId: draft.contaId,
            platform,
            seedCaption: null,
          });
        }
        for (const platform of removed) {
          await removePostDestination(draft.postId, platform);
        }
      } catch (err) {
        if (draftRef.current?.postId !== draft.postId) return;
        toast.error(err instanceof Error ? err.message : String(err));
        try {
          const rows = await getPostTargets(draft.postId);
          if (draftRef.current?.postId !== draft.postId) return;
          const real = rows.map((r) => r.platform as string).filter(isExpressDestination);
          setBoth(ORDER.filter((d) => real.includes(d)));
        } catch {
          // sem como reconciliar: mantém o estado local
        }
      } finally {
        setInFlight((n) => n - 1);
      }
    },
    [setBoth],
  );

  const init = useCallback(
    async (draft: Draft, initial: ExpressDestination[]) => {
      draftRef.current = draft;
      setBoth(initial);
      await write(draft, ['instagram'], initial);
    },
    [setBoth, write],
  );

  const setDestinations = useCallback(
    async (next: ExpressDestination[]) => {
      const prev = currentRef.current;
      setBoth(next);
      const draft = draftRef.current;
      if (!draft) return;
      await write(draft, prev, next);
    },
    [setBoth, write],
  );

  const reset = useCallback(() => {
    draftRef.current = null;
    setBoth([]);
  }, [setBoth]);

  return { destinations, pending: inFlight > 0, init, setDestinations, reset };
}
