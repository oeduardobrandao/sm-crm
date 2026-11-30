import { useCallback, useEffect, useState } from 'react';
import { fetchPostHistory, submitApproval } from '../api';
import type { PostHistoryResponse } from '../types';

type LoadState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; data: PostHistoryResponse };

export interface PostHistoryState {
  /** The loaded history; null while idle, loading (a reload drops the old data) or failed. */
  data: PostHistoryResponse | null;
  loading: boolean;
  /** The load failed (a failed send only resolves `send` to false). */
  error: boolean;
  reload: () => void;
  /** Sends a client comment (`mensagem`) and reloads on success. */
  send: (body: string) => Promise<boolean>;
  sending: boolean;
}

/**
 * hub-post-history for one post, plus the comment composer's send. Plain state, no React
 * Query: the dialog tests mount without a client. Nothing is fetched while `enabled` is false,
 * and turning it off keeps whatever was loaded.
 */
export function usePostHistory(token: string, postId: number, enabled = true): PostHistoryState {
  const [load, setLoad] = useState<LoadState>({ status: 'idle' });
  const [reloadKey, setReloadKey] = useState(0);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setLoad({ status: 'loading' });
    fetchPostHistory(token, postId)
      .then((data) => {
        if (!cancelled) setLoad({ status: 'ready', data });
      })
      .catch(() => {
        if (!cancelled) setLoad({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, token, postId, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  async function send(body: string): Promise<boolean> {
    if (!body || sending) return false;
    setSending(true);
    try {
      await submitApproval(token, postId, 'mensagem', body);
      setReloadKey((k) => k + 1);
      return true;
    } catch {
      return false;
    } finally {
      setSending(false);
    }
  }

  return {
    data: load.status === 'ready' ? load.data : null,
    loading: load.status === 'loading',
    error: load.status === 'error',
    reload,
    send,
    sending,
  };
}
