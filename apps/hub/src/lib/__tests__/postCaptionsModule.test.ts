import { describe, expect, it } from 'vitest';
import { postCaptions, textCaptionGroups } from '../postCaptions';
import type { HubPost, PendingEditSuggestion } from '../../types';

function post(over: Partial<HubPost> = {}): HubPost {
  return {
    id: 1,
    titulo: 'P',
    tipo: 'reels',
    status: 'enviado_cliente',
    ordem: 1,
    conteudo: null,
    conteudo_plain: '',
    scheduled_at: null,
    ig_caption: null,
    instagram_permalink: null,
    published_at: null,
    publish_error: null,
    workflow_id: null,
    workflow_titulo: null,
    workflow_created_at: null,
    media: [],
    cover_media: null,
    pending_suggestion: null,
    suggestion_rejected_at: null,
    ...over,
  } as HubPost;
}

function suggestion(over: Partial<PendingEditSuggestion> = {}): PendingEditSuggestion {
  return {
    id: 9,
    suggested_conteudo: null,
    suggested_conteudo_plain: '',
    suggested_ig_caption: null,
    changed_fields: [],
    updated_at: '2026-11-01T00:00:00Z',
    ...over,
  };
}

describe('postCaptions', () => {
  it('single platform (Instagram only): one block, no groups', () => {
    const c = postCaptions(post({ targets: ['instagram'], ig_caption: 'IG' }), null);
    expect(c.targets).toEqual(['instagram']);
    expect(c.multi).toBe(false);
    expect(c.caption).toBe('IG');
    expect(c.groups).toBeNull();
    expect(c.destinationCaptions).toBeNull();
  });

  it('old payload with no destinations keeps the single block', () => {
    const c = postCaptions(post({ platform: 'other', ig_caption: 'IG' }), null);
    expect(c.targets).toBeNull();
    expect(c.multi).toBe(false);
    expect(c.groups).toBeNull();
  });

  it('falls back to the LEGENDA slice of the body', () => {
    const c = postCaptions(post({ conteudo_plain: 'Corpo\nLEGENDA: texto da legenda' }), null);
    expect(c.caption).toBe('texto da legenda');
  });

  it('multi platform: per-destination captions, equal ones grouped', () => {
    const c = postCaptions(
      post({
        targets: ['instagram', 'tiktok', 'geral'],
        ig_caption: 'IG',
        tiktok_caption: null,
        geral_caption: 'G',
      }),
      null,
    );
    expect(c.multi).toBe(true);
    expect(c.destinationCaptions).toEqual([
      { platform: 'instagram', text: 'IG' },
      { platform: 'tiktok', text: 'IG' },
      { platform: 'geral', text: 'G' },
    ]);
    expect(c.groups).toEqual([
      { platforms: ['instagram', 'tiktok'], text: 'IG' },
      { platforms: ['geral'], text: 'G' },
    ]);
  });

  it('with a suggestion: only the columns it changed follow it', () => {
    const p = post({
      targets: ['instagram', 'tiktok', 'geral'],
      ig_caption: 'IG',
      tiktok_caption: 'TT',
      geral_caption: 'G',
    });
    const s = suggestion({
      suggested_ig_caption: 'IG novo',
      suggested_tiktok_caption: 'TT novo',
      suggested_geral_caption: 'G stale',
      changed_fields: ['ig_caption', 'tiktok_caption'],
    });
    const c = postCaptions(p, s);
    expect(c.caption).toBe('IG novo');
    expect(c.igRaw).toBe('IG novo');
    expect(c.destinationCaptions).toEqual([
      { platform: 'instagram', text: 'IG novo' },
      { platform: 'tiktok', text: 'TT novo' },
      { platform: 'geral', text: 'G' },
    ]);
  });

  it('a suggestion that did not change the caption leaves the live one', () => {
    const p = post({ targets: ['instagram'], ig_caption: 'IG' });
    const c = postCaptions(p, suggestion({ suggested_ig_caption: 'velho', changed_fields: [] }));
    expect(c.caption).toBe('IG');
    expect(c.igRaw).toBe('IG');
  });
});

describe('textCaptionGroups', () => {
  it('null for a single-block post', () => {
    const c = postCaptions(post({ targets: ['instagram'] }), null);
    expect(textCaptionGroups(c, 'x')).toBeNull();
  });

  it('groups the text-post caption per destination', () => {
    const c = postCaptions(
      post({ targets: ['instagram', 'tiktok'], tipo: 'feed', tiktok_caption: null }),
      null,
    );
    expect(textCaptionGroups(c, 'Legenda')).toEqual([
      { platforms: ['instagram', 'tiktok'], text: 'Legenda' },
    ]);
    expect(textCaptionGroups(c, null)).toEqual([{ platforms: ['instagram', 'tiktok'], text: '' }]);
  });
});
