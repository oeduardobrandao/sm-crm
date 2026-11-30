import type { HubPost, PendingEditSuggestion } from '../types';
import type { PlatformId } from '@mesaas/platforms';
import {
  deriveCaption,
  destinationCaptions,
  groupCaptions,
  resolvePostTargets,
  suggestionAwareCaption,
  suggestionAwareRawCaptions,
  type CaptionGroup,
  type DestinationCaption,
} from './postView';

export interface PostCaptions {
  /** Destinations; null = keep the single Instagram-style block (Instagram-only post, or a
   * payload too old to carry the other captions). */
  targets: PlatformId[] | null;
  /** More than the single Instagram block: show per-platform captions. */
  multi: boolean;
  /** The single-block caption (LEGENDA fallback or the shown suggestion included). */
  caption: string;
  /** The raw Instagram caption shown; feeds TikTok when it has none of its own. */
  igRaw: string | null;
  /** The post with the suggestion-aware TikTok and Geral captions. */
  captionPost: HubPost;
  /** Each destination's caption, in PLATFORM_IDS order; null when not `multi`. */
  destinationCaptions: DestinationCaption[] | null;
  /** Destinations with the same caption grouped; null when not `multi`. */
  groups: CaptionGroup[] | null;
}

/**
 * The captions a media post shows. `suggestion` is the pending suggestion being SHOWN (null
 * when the reader looks at the original post): only the columns it changed follow it.
 */
export function postCaptions(
  post: HubPost,
  suggestion: PendingEditSuggestion | null,
): PostCaptions {
  const caption = suggestion
    ? suggestionAwareCaption(post, suggestion)
    : deriveCaption(post, post.ig_caption);
  const targets = resolvePostTargets(post);
  const multi = targets !== null && !(targets.length === 1 && targets[0] === 'instagram');
  const igRaw =
    suggestion?.suggested_ig_caption != null && suggestion.changed_fields?.includes('ig_caption')
      ? suggestion.suggested_ig_caption
      : post.ig_caption;
  const captionPost = suggestion
    ? { ...post, ...suggestionAwareRawCaptions(post, suggestion) }
    : post;
  const perDestination =
    multi && targets ? destinationCaptions(captionPost, targets, caption, igRaw) : null;
  return {
    targets,
    multi,
    caption,
    igRaw,
    captionPost,
    destinationCaptions: perDestination,
    groups: perDestination ? groupCaptions(perDestination) : null,
  };
}

/** A text post's caption groups (its caption comes from the edit draft, not the suggestion). */
export function textCaptionGroups(
  captions: PostCaptions,
  textCaption: string | null,
): CaptionGroup[] | null {
  if (!captions.multi || captions.targets === null) return null;
  return groupCaptions(
    destinationCaptions(captions.captionPost, captions.targets, textCaption ?? '', textCaption),
  );
}
