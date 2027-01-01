import type { TFunction } from 'i18next';
import type { PlatformId } from '@mesaas/platforms';
import type { HubPost } from '../types';
import { getTipoLabel, pickPostCardKind, resolvePostTargets } from './postView';

/** One plain-text fact about a post, in display order (status is a tag, not a fact). */
export type Fact =
  | { kind: 'type'; text: string }
  | {
      kind: 'platforms';
      /** Destinations; null = label the legacy `platform` field instead. */
      targets: PlatformId[] | null;
      legacyPlatform: NonNullable<HubPost['platform']>;
    }
  | { kind: 'collaborators'; handles: string[]; names: string }
  | { kind: 'date'; at: string | null }
  | { kind: 'workflow'; text: string };

/** `t` is the hubPosts translator; `language` formats the collaborator list. */
export function postFacts(post: HubPost, t: TFunction, language: string): Fact[] {
  const kind = pickPostCardKind(post);
  const typeText =
    kind === 'story'
      ? t('posts.storyFrames', 'Story · {{count}}', { count: post.media.length })
      : kind === 'text'
        ? `${getTipoLabel(t, post.tipo, post.video_orientacao)} · ${t('posts.noMedia', 'Sem mídia')}`
        : post.media.length > 1
          ? `${getTipoLabel(t, post.tipo, post.video_orientacao)} · ${t('posts.slides', '{{count}} slides', { count: post.media.length })}`
          : getTipoLabel(t, post.tipo, post.video_orientacao);
  const facts: Fact[] = [
    { kind: 'type', text: typeText },
    {
      kind: 'platforms',
      targets: resolvePostTargets(post),
      legacyPlatform: post.platform ?? 'instagram',
    },
  ];
  // Collab post: a stale cached payload may lack the field, so null/undefined reads as [].
  const collaborators = post.ig_collaborators ?? [];
  if (collaborators.length > 0)
    facts.push({
      kind: 'collaborators',
      handles: collaborators,
      names: formatCollaboratorNames(collaborators, language),
    });
  facts.push({ kind: 'date', at: post.scheduled_at });
  if (post.workflow_titulo) facts.push({ kind: 'workflow', text: post.workflow_titulo });
  return facts;
}

/** "@a, @b e @c" no idioma do Hub. Intl.ListFormat falta em Safari < 14.5: cai para vírgulas. */
export function formatCollaboratorNames(collaborators: string[], language: string): string {
  if (collaborators.length === 0) return '';
  const handles = collaborators.map((name) => `@${name}`);
  try {
    return new Intl.ListFormat(language, { style: 'long', type: 'conjunction' }).format(handles);
  } catch {
    return handles.join(', ');
  }
}

/** Every published destination's link (a post on both platforms gets both). */
export function publishedLinks(post: HubPost): { platform: 'instagram' | 'tiktok'; url: string }[] {
  if (post.status !== 'postado') return [];
  const links: { platform: 'instagram' | 'tiktok'; url: string }[] = [];
  if (post.instagram_permalink)
    links.push({ platform: 'instagram', url: post.instagram_permalink });
  if (post.tiktok_post_url) links.push({ platform: 'tiktok', url: post.tiktok_post_url });
  return links;
}
