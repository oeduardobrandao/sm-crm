import type { VideoOrientacao } from '@mesaas/platforms';
import { isTikTokAlreadyPublishing } from '../../services/tiktok';
import type { ExpressDestination } from './expressDestinations';

export type DestinationProgress = 'waiting' | 'publishing' | 'published' | 'queued' | 'failed';

export type ExpressPublishResult =
  | { kind: 'done'; instagramStatus?: string }
  | { kind: 'refused'; error: string }
  | { kind: 'instagramFailed'; error: string }
  | { kind: 'tiktokQueued' }
  /** Instagram went out and TikTok failed for good (post in falha_publicacao). */
  | { kind: 'tiktokFailed'; error: string };

export interface ExpressPublishArgs {
  postId: number;
  destinations: ExpressDestination[];
  caption: string;
  tipo: 'feed' | 'reels' | 'carrossel' | 'stories';
  /** Written with tipo in one update: a trigger resets it when tipo is not reels. */
  videoOrientacao: VideoOrientacao;
  onProgress: (d: ExpressDestination, p: DestinationProgress) => void;
}

export interface ExpressPublishDeps {
  updatePost: (id: number, fields: Record<string, unknown>) => Promise<unknown>;
  publishInstagram: (id: number) => Promise<{ status: string }>;
  publishTikTok: (id: number) => Promise<unknown>;
  readPostStatus: (id: number) => Promise<string | null>;
  now: () => string;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export async function publishExpressNow(
  args: ExpressPublishArgs,
  deps: ExpressPublishDeps,
): Promise<ExpressPublishResult> {
  const { postId, destinations, caption, tipo, videoOrientacao, onProgress } = args;
  const hasIg = destinations.includes('instagram');
  const hasTt = destinations.includes('tiktok');

  for (const d of destinations) onProgress(d, 'waiting');

  try {
    await deps.updatePost(postId, {
      status: 'aprovado_cliente',
      ig_caption: tipo === 'stories' ? '' : caption.trim(),
      tipo,
      video_orientacao: videoOrientacao,
      scheduled_at: deps.now(),
    });
  } catch (e) {
    return { kind: 'refused', error: message(e) };
  }

  let instagramStatus: string | undefined;
  if (hasIg) {
    onProgress('instagram', 'publishing');
    try {
      instagramStatus = (await deps.publishInstagram(postId)).status;
      onProgress('instagram', 'published');
    } catch (e) {
      let current: string | null = null;
      try {
        current = await deps.readPostStatus(postId);
      } catch {
        current = null;
      }
      if (current === 'aprovado_cliente') {
        onProgress('instagram', 'waiting');
        return { kind: 'refused', error: message(e) };
      }
      onProgress('instagram', 'failed');
      return { kind: 'instagramFailed', error: message(e) };
    }
  }

  if (hasTt) {
    onProgress('tiktok', 'publishing');
    try {
      await deps.publishTikTok(postId);
      onProgress('tiktok', 'published');
    } catch (e) {
      if (isTikTokAlreadyPublishing(e)) {
        onProgress('tiktok', 'published');
      } else if (hasIg) {
        // Instagram already left: a claimed-and-failed TikTok moves the post to
        // falha_publicacao (mark_target_failed); otherwise it is still pending.
        let current: string | null = null;
        try {
          current = await deps.readPostStatus(postId);
        } catch {
          current = null;
        }
        if (current === 'falha_publicacao') {
          onProgress('tiktok', 'failed');
          return { kind: 'tiktokFailed', error: message(e) };
        }
        onProgress('tiktok', 'queued');
        return { kind: 'tiktokQueued' };
      } else {
        // Nothing went out: the page keeps its state, and a retry resets the TikTok row
        // (workflow_posts_z9_reset_tiktok_target), so the status read changes nothing.
        onProgress('tiktok', 'waiting');
        return { kind: 'refused', error: message(e) };
      }
    }
  }

  return { kind: 'done', instagramStatus };
}
