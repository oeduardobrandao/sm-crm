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
  // Lista otimista (o que a tela mostra) e lista confirmada (o que o banco tem).
  const currentRef = useRef<ExpressDestination[]>([]);
  const committedRef = useRef<ExpressDestination[]>(['instagram']);
  // Fila por rascunho: gravações do mesmo post nunca se sobrepõem.
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const seqRef = useRef(0);

  const setBoth = useCallback((next: ExpressDestination[]) => {
    currentRef.current = next;
    setLocal(next);
  }, []);

  const enqueue = useCallback(
    (draft: Draft, target: ExpressDestination[]) => {
      const seq = ++seqRef.current;
      setInFlight((n) => n + 1);
      const run = async () => {
        try {
          // Rascunho trocado ou encerrado na espera: não grava nada.
          if (draftRef.current !== draft) return;
          const from = committedRef.current;
          const added = target.filter((d) => !from.includes(d));
          const removed = from.filter((d) => !target.includes(d));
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
            if (draftRef.current === draft) committedRef.current = target;
          } catch (err) {
            if (draftRef.current !== draft) return;
            toast.error(err instanceof Error ? err.message : String(err));
            try {
              const rows = await getPostTargets(draft.postId);
              if (draftRef.current !== draft) return;
              const real = rows.map((r) => r.platform as string).filter(isExpressDestination);
              committedRef.current = ORDER.filter((d) => real.includes(d));
              // Com gravação mais nova na fila, ela é quem acerta a tela.
              if (seq === seqRef.current) setBoth(committedRef.current);
            } catch {
              // sem como reconciliar: mantém o estado local
            }
          }
        } finally {
          setInFlight((n) => n - 1);
        }
      };
      // A throw from inside run's own catch must not reject the queue: every later write
      // chains on it and would be skipped.
      const task = queueRef.current.then(run).catch(() => {});
      queueRef.current = task;
      return task;
    },
    [setBoth],
  );

  const init = useCallback(
    async (draft: Draft, initial: ExpressDestination[]) => {
      const d = { ...draft };
      draftRef.current = d;
      committedRef.current = ['instagram'];
      queueRef.current = Promise.resolve();
      setBoth(initial);
      await enqueue(d, initial);
    },
    [setBoth, enqueue],
  );

  const setDestinations = useCallback(
    async (next: ExpressDestination[]) => {
      if (next.length === 0) return;
      const prev = currentRef.current;
      if (prev.length === next.length && prev.every((d, i) => d === next[i])) return;
      setBoth(next);
      const draft = draftRef.current;
      if (!draft) return;
      await enqueue(draft, next);
    },
    [setBoth, enqueue],
  );

  /** Resolves once every write queued so far for the current draft has settled. */
  const flush = useCallback(() => queueRef.current, []);

  const reset = useCallback(() => {
    draftRef.current = null;
    queueRef.current = Promise.resolve();
    setBoth([]);
  }, [setBoth]);

  return { destinations, pending: inFlight > 0, init, setDestinations, flush, reset };
}
