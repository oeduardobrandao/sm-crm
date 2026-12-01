import { useCallback, useEffect, useMemo } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchMensagens, markMensagensSeen, sendHubMensagem, submitApproval } from '../api';
import { MENSAGENS_PAGE_SIZE } from '../lib/mensagensView';
import type { MensagemFeedItem, MensagensCursor } from '../types';

export function useMensagensFeed(
  token: string,
  opts: { enabled: boolean; markSeen: boolean },
): {
  items: MensagemFeedItem[];
  isLoading: boolean;
  isError: boolean;
  hasOlder: boolean;
  isLoadingOlder: boolean;
  loadOlder: () => void;
  send: (text: string, replyPostId: number | null) => Promise<void>;
  isSending: boolean;
  markSeenNow: () => void;
} {
  const { enabled, markSeen } = opts;
  const qc = useQueryClient();

  const feed = useInfiniteQuery({
    queryKey: ['hub-mensagens', token],
    queryFn: ({ pageParam }) => fetchMensagens(token, pageParam),
    initialPageParam: undefined as MensagensCursor | undefined,
    getNextPageParam: (last) => {
      if (last.items.length !== MENSAGENS_PAGE_SIZE) return undefined;
      const lastItem = last.items[last.items.length - 1];
      return {
        before: lastItem.created_at,
        beforeSource: lastItem.source,
        beforeItemId: lastItem.item_id,
      };
    },
    enabled,
  });

  const markSeenNow = useCallback(() => {
    // Staff looking must not change the client's unread state.
    if (!enabled || !token || !markSeen) return;
    markMensagensSeen(token)
      .then(() => {
        qc.invalidateQueries({ queryKey: ['hub-mensagens-count', token] });
      })
      // A failed marker just leaves the badge as-is until the next poll; it
      // must not surface as an unhandled rejection.
      .catch(() => {});
  }, [enabled, token, qc, markSeen]);

  useEffect(() => {
    markSeenNow();
  }, [markSeenNow]);

  const items = useMemo(() => {
    const all = (feed.data?.pages ?? []).flatMap((p) => p.items);
    return [...all].sort((a, b) => a.created_at.localeCompare(b.created_at));
  }, [feed.data]);

  const sendMutation = useMutation({
    mutationFn: async ({ text, replyPostId }: { text: string; replyPostId: number | null }) => {
      if (replyPostId != null) return submitApproval(token, replyPostId, 'mensagem', text);
      return sendHubMensagem(token, text);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hub-mensagens', token] });
    },
  });

  const { mutateAsync } = sendMutation;
  const send = useCallback(
    async (text: string, replyPostId: number | null) => {
      await mutateAsync({ text, replyPostId });
    },
    [mutateAsync],
  );

  return {
    items,
    isLoading: feed.isLoading,
    isError: feed.isError,
    hasOlder: !!feed.hasNextPage,
    isLoadingOlder: feed.isFetchingNextPage,
    loadOlder: () => {
      void feed.fetchNextPage();
    },
    send,
    isSending: sendMutation.isPending,
    markSeenNow,
  };
}
