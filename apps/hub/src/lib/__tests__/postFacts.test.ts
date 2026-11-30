import { describe, expect, it } from 'vitest';
import i18n from 'i18next';
import { formatCollaboratorNames, postFacts, publishedLinks } from '../postFacts';
import type { HubPost } from '../../types';

const t = i18n.getFixedT('pt', 'hubPosts');

function post(over: Partial<HubPost> = {}): HubPost {
  return {
    id: 1,
    titulo: 'P',
    tipo: 'feed',
    status: 'enviado_cliente',
    ordem: 1,
    conteudo: null,
    conteudo_plain: '',
    scheduled_at: '2026-12-01T12:00:00Z',
    ig_caption: null,
    instagram_permalink: null,
    workflow_id: null,
    workflow_titulo: null,
    media: [],
    cover_media: null,
    pending_suggestion: null,
    suggestion_rejected_at: null,
    ...over,
  } as HubPost;
}

const media = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: i + 1, kind: 'image' })) as HubPost['media'];

function typeText(p: HubPost): string {
  const f = postFacts(p, t, 'pt-BR').find((x) => x.kind === 'type');
  return f && f.kind === 'type' ? f.text : '';
}

describe('postFacts', () => {
  it('feed with one image: the type label alone', () => {
    expect(typeText(post({ tipo: 'feed', media: media(1) }))).toBe(t('hubPostCard:tipo.feed'));
  });

  it('carousel: the type label and the slide count', () => {
    const text = typeText(post({ tipo: 'carrossel', media: media(3) }));
    expect(text).toContain('·');
    expect(text).toContain('3');
  });

  it('story: the frame count', () => {
    const text = typeText(post({ tipo: 'stories', media: media(2) }));
    expect(text).toBe(t('posts.storyFrames', { count: 2 }));
  });

  it('text post: the type label and "no media"', () => {
    const text = typeText(post({ tipo: 'feed', media: [] }));
    expect(text).toContain(t('posts.noMedia'));
  });

  it('reels with one video', () => {
    expect(typeText(post({ tipo: 'reels', media: media(1) }))).toBe(t('hubPostCard:tipo.reels'));
  });

  it('lists the facts in display order, skipping empty ones', () => {
    const kinds = postFacts(post({ media: media(1) }), t, 'pt-BR').map((f) => f.kind);
    expect(kinds).toEqual(['type', 'platforms', 'date']);
    const full = postFacts(
      post({ media: media(1), ig_collaborators: ['a', 'b'], workflow_titulo: 'Fluxo' }),
      t,
      'pt-BR',
    );
    expect(full.map((f) => f.kind)).toEqual([
      'type',
      'platforms',
      'collaborators',
      'date',
      'workflow',
    ]);
    const collab = full.find((f) => f.kind === 'collaborators');
    expect(collab && collab.kind === 'collaborators' && collab.names).toBe('@a e @b');
  });

  it('platforms: destinations when resolvable, else the legacy platform', () => {
    const facts = postFacts(post({ targets: ['instagram', 'tiktok'] }), t, 'pt-BR');
    expect(facts.find((f) => f.kind === 'platforms')).toEqual({
      kind: 'platforms',
      targets: ['instagram', 'tiktok'],
      legacyPlatform: 'instagram',
    });
    const legacy = postFacts(post({ platform: 'other' }), t, 'pt-BR');
    expect(legacy.find((f) => f.kind === 'platforms')).toEqual({
      kind: 'platforms',
      targets: null,
      legacyPlatform: 'other',
    });
  });
});

describe('formatCollaboratorNames', () => {
  it('empty list', () => {
    expect(formatCollaboratorNames([], 'pt-BR')).toBe('');
  });
  it('one handle', () => {
    expect(formatCollaboratorNames(['x'], 'en')).toBe('@x');
  });
});

describe('publishedLinks', () => {
  it('none before publishing', () => {
    expect(publishedLinks(post({ instagram_permalink: 'https://ig/p' }))).toEqual([]);
  });

  it('every published destination', () => {
    expect(
      publishedLinks(
        post({
          status: 'postado',
          instagram_permalink: 'https://ig/p',
          tiktok_post_url: 'https://tt/v',
        }),
      ),
    ).toEqual([
      { platform: 'instagram', url: 'https://ig/p' },
      { platform: 'tiktok', url: 'https://tt/v' },
    ]);
  });

  it('only the ones with a link', () => {
    expect(publishedLinks(post({ status: 'postado', tiktok_post_url: 'https://tt/v' }))).toEqual([
      { platform: 'tiktok', url: 'https://tt/v' },
    ]);
  });
});
