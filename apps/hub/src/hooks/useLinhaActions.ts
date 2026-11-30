import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import { submitLinhaAcao } from '../api';
import { HUB_LINHAS_KEY } from '../queries';
import type { HubLinha, HubLinhaAcaoBody } from '../types';
import { isItensComAjustes, itemHasClientComment, linhaSummary } from '../lib/linhaView';

export interface LinhaActionError {
  /** The row id the error belongs to, or 'linha' for the decision bar. */
  scope: string;
  message: string;
}

export interface LinhaActions {
  busy: boolean;
  error: LinhaActionError | null;
  clearError(): void;
  /**
   * The error the last action left, read right after its promise resolved false (the
   * `error` state only reaches the next render). Callers toast from it.
   */
  lastError(): LinhaActionError | null;
  decideItem(itemId: string, acao: 'aprovado' | 'pendente'): Promise<boolean>;
  commentItem(itemId: string, text: string): Promise<boolean>;
  /** Empty text is refused (item.ajusteObrigatorio, resolves false) unless the client already commented. */
  ajusteItem(itemId: string, text: string): Promise<boolean>;
  approveLinha(): Promise<boolean>;
  /** hasAjuste path: sends { acao: 'ajustes' } with no text. */
  sendAjustesLinha(): Promise<boolean>;
  /** 'sent' | 'failed' when the client already commented (sent without text); 'ask' when a text is needed. */
  askAdjustments(): Promise<'sent' | 'failed' | 'ask'>;
  /** Empty text sets ajustesObrigatorio on scope 'linha' and resolves false. */
  submitAdjustments(text: string): Promise<boolean>;
}

/**
 * The client's actions on one linha editorial. Owns the mutation, the error mapping and the
 * in-flight hold; drafts stay in the components.
 */
export function useLinhaActions(token: string, linha: HubLinha): LinhaActions {
  const { t } = useTranslation('hubLinha');
  const qc = useQueryClient();
  const [error, setErrorState] = useState<LinhaActionError | null>(null);
  const lastErrorRef = useRef<LinhaActionError | null>(null);
  function setError(next: LinhaActionError | null) {
    lastErrorRef.current = next;
    setErrorState(next);
  }

  const mutation = useMutation({
    mutationFn: (body: HubLinhaAcaoBody) => submitLinhaAcao(token, body),
    // Success or not, resync: a 409 means the agency changed the linha under the client.
    onSettled: () => qc.invalidateQueries({ queryKey: [HUB_LINHAS_KEY, token] }),
  });
  const busy = mutation.isPending;
  useUnsavedWork(busy);

  async function send(scope: string, body: Omit<HubLinhaAcaoBody, 'linha_id'>): Promise<boolean> {
    setError(null);
    try {
      await mutation.mutateAsync({ linha_id: linha.id, ...body });
      return true;
    } catch (err) {
      setError({
        scope,
        message: isItensComAjustes(err) ? t('erroItensComAjustes') : t('erroAcao'),
      });
      return false;
    }
  }

  return {
    busy,
    error,
    clearError: () => setError(null),
    lastError: () => lastErrorRef.current,
    decideItem: (itemId, acao) => send(itemId, { acao, item_id: itemId }),
    commentItem: (itemId, text) =>
      send(itemId, { acao: 'comentario', item_id: itemId, comentario: text }),
    ajusteItem: async (itemId, raw) => {
      const text = raw.trim();
      if (!text && !itemHasClientComment(linha, itemId)) {
        setError({ scope: itemId, message: t('item.ajusteObrigatorio') });
        return false;
      }
      return send(itemId, {
        acao: 'ajustes',
        item_id: itemId,
        ...(text ? { comentario: text } : {}),
      });
    },
    approveLinha: () => send('linha', { acao: 'aprovado' }),
    sendAjustesLinha: () => send('linha', { acao: 'ajustes' }),
    askAdjustments: async () => {
      if (linhaSummary(linha).clientComments > 0) {
        return (await send('linha', { acao: 'ajustes' })) ? 'sent' : 'failed';
      }
      setError(null);
      return 'ask';
    },
    submitAdjustments: async (text) => {
      const trimmed = text.trim();
      if (!trimmed) {
        setError({ scope: 'linha', message: t('ajustesObrigatorio') });
        return false;
      }
      return send('linha', { acao: 'ajustes', comentario: trimmed });
    },
  };
}
