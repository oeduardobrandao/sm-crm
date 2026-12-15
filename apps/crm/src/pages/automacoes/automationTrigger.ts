import { CircleDotDashed, MessageCircle, type LucideIcon } from 'lucide-react';
import type { FeatureFlags } from '../../hooks/useWorkspaceLimits';
import type { InstagramAutomationTrigger, InstagramCommentAutomation } from '../../store';

// Read-side helpers of the two triggers, apart from the form dialog on purpose: the
// Entregas chunk renders AutomationTargetCell and only lazy-loads the dialog.

const TRIGGER_META: Record<InstagramAutomationTrigger, { labelKey: string; Icon: LucideIcon }> = {
  comment: { labelKey: 'trigger.comment', Icon: MessageCircle },
  story_reply: { labelKey: 'trigger.storyReply', Icon: CircleDotDashed },
};

/**
 * The story trigger ships dark, per workspace (`feature_instagram_story_automation`).
 * Fail closed: loading, an error or a missing key read as off. Every surface reads the
 * flag through this, never through `hasFeature` (which treats a missing key as on).
 */
export function storyUiOn(features: Partial<FeatureFlags> | null | undefined): boolean {
  return features?.feature_instagram_story_automation === true;
}

/** Whether the workspace has any story automation in a list already loaded. */
export function hasStoryAutomation(
  automations: Pick<InstagramCommentAutomation, 'trigger_kind'>[] | null | undefined,
): boolean {
  return (automations ?? []).some((a) => a.trigger_kind === 'story_reply');
}

/** The trigger label of a row: always with the flag on, and on a story row whatever the
 * flag (a workspace turned off later still reads its own story automations). */
export function showsTrigger(
  a: Pick<InstagramCommentAutomation, 'trigger_kind'>,
  storyUi: boolean,
): boolean {
  return storyUi || a.trigger_kind === 'story_reply';
}

/** Short label and icon of a trigger. Anything but `story_reply` is a comment. */
export function triggerMeta(kind: InstagramAutomationTrigger | null | undefined) {
  return TRIGGER_META[kind === 'story_reply' ? 'story_reply' : 'comment'];
}

/** A story automation with no keyword answers every reply. */
export function answersAnyReply(a: InstagramCommentAutomation): boolean {
  return a.trigger_kind === 'story_reply' && a.keywords.length === 0;
}

/** Whether a saved story automation listens to less than every story of its client. The
 * tombstone counts: its scheduled story is gone, but it never meant every story. */
export function hasSpecificStoryTarget(a: InstagramCommentAutomation): boolean {
  return (
    a.story_media_ids != null || a.workflow_post_id != null || a.pending_post_deleted_at != null
  );
}

/** i18n key that names the target of a story automation. */
export function storyTargetKey(a: InstagramCommentAutomation): string {
  return hasSpecificStoryTarget(a) ? 'form.storyTarget.specific' : 'form.storyTarget.all';
}
