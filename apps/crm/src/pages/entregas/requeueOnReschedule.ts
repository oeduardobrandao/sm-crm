import { i18n } from '@mesaas/i18n';
import { toast } from 'sonner';
import { retryInstagramPublish } from '@/services/instagram';
import { retryTikTokPublish } from '@/services/tiktok';
import type { WorkflowPost } from '@/store/posts';

type FailedPostShape = Pick<
  WorkflowPost,
  'id' | 'status' | 'platform' | 'publish_error' | 'instagram_media_id' | 'tiktok_publish_status'
>;

/**
 * Which sides of a `falha_publicacao` post a new date should put back in the queue.
 * Mirrors ScheduleButton's retry targeting: Instagram failed when there is an error and no
 * media id; TikTok failed when its destination says so. A tiktok-only post in
 * `falha_publicacao` failed on TikTok by definition.
 */
export function failedSidesToRequeue(
  post: FailedPostShape,
  newScheduledAt: string | null,
  now: number = Date.now(),
): { instagram: boolean; tiktok: boolean } {
  const none = { instagram: false, tiktok: false };
  if (post.status !== 'falha_publicacao' || !post.id) return none;
  // Only a future date requeues. A past date (or clearing it) would make the cron publish
  // right away, which is "Tentar novamente", not a reschedule.
  if (!newScheduledAt) return none;
  const at = new Date(newScheduledAt).getTime();
  if (!Number.isFinite(at) || at <= now) return none;

  const platform = post.platform ?? 'instagram';
  if (platform === 'instagram') return { instagram: true, tiktok: false };
  if (platform === 'tiktok') return { instagram: false, tiktok: true };
  return {
    instagram: !!post.publish_error && !post.instagram_media_id,
    tiktok: post.tiktok_publish_status === 'failed',
  };
}

/**
 * Called after the editor saved a new `scheduled_at`. A post in `falha_publicacao` is
 * ignored by the publish cron's schedule phases, so a new date alone never publishes it:
 * move the failed side(s) back to `agendado` through the same retry endpoints as the
 * "Tentar novamente" button (they reset the retry count, error and container). The date
 * was already saved, so a failure here only warns.
 *
 * Returns true when at least one side was requeued (the caller should refresh).
 */
export async function requeueFailedPostAfterReschedule(
  post: FailedPostShape,
  newScheduledAt: string | null,
): Promise<boolean> {
  const sides = failedSidesToRequeue(post, newScheduledAt);
  if (!sides.instagram && !sides.tiktok) return false;

  let requeued = false;
  let failed = false;
  // Instagram first, as ScheduleButton does: the TikTok retry accepts a post that the
  // Instagram retry already moved back to agendado.
  if (sides.instagram) {
    try {
      await retryInstagramPublish(post.id!);
      requeued = true;
    } catch {
      failed = true;
    }
  }
  if (sides.tiktok) {
    try {
      await retryTikTokPublish(post.id!);
      requeued = true;
    } catch {
      failed = true;
    }
  }

  if (failed) {
    toast.error(i18n.t('posts:publishError.requeueFailed'));
  } else if (requeued) {
    toast.success(i18n.t('posts:publishError.rescheduled'));
  }
  return requeued;
}
