import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useSuggestionDraft } from '../useSuggestionDraft';
import type { HubPost } from '../../types';
import type { useEditSuggestion } from '../useEditSuggestion';

type Edit = ReturnType<typeof useEditSuggestion>;

function post(over: Partial<HubPost> = {}): HubPost {
  return {
    id: 10,
    titulo: 'Post',
    tipo: 'feed',
    status: 'enviado_cliente',
    ordem: 1,
    conteudo: null,
    conteudo_plain: 'Corpo do post',
    scheduled_at: null,
    ig_caption: 'Legenda original',
    instagram_permalink: null,
    published_at: null,
    publish_error: null,
    workflow_id: null,
    workflow_titulo: null,
    workflow_created_at: null,
    media: [
      {
        id: 1,
        post_id: 10,
        kind: 'image',
        mime_type: 'image/jpeg',
        url: 'https://cdn/a.jpg',
        thumbnail_url: null,
        width: 1,
        height: 1,
        duration_seconds: null,
        is_cover: false,
        sort_order: 0,
      },
    ],
    cover_media: null,
    pending_suggestion: null,
    suggestion_rejected_at: null,
    ...over,
  };
}

/** A post with Instagram, TikTok and Geral, each with its own caption (three groups). */
function multiPost(over: Partial<HubPost> = {}): HubPost {
  return post({
    id: 20,
    tipo: 'reels',
    conteudo_plain: 'Corpo',
    ig_caption: 'Legenda IG',
    tiktok_caption: 'Legenda TT',
    geral_caption: 'Legenda G',
    targets: ['instagram', 'tiktok', 'geral'],
    ...over,
  });
}

/** Built the way the CorrectionPanel tests build it: drafts mirror the raw post. */
function makeEdit(p: HubPost, over: Partial<Edit> = {}): Edit {
  return {
    isEditable: true,
    hasPendingSuggestion: false,
    wasRejected: false,
    saveSuggestion: vi.fn(),
    saveState: 'idle',
    approvalBlocked: false,
    dirty: false,
    saveFailed: false,
    saveError: null,
    discardFailedSave: vi.fn(),
    draftConteudo: null,
    draftConteudoPlain: p.conteudo_plain,
    draftIgCaption: p.ig_caption,
    draftTiktokCaption: p.tiktok_caption ?? null,
    draftGeralCaption: p.geral_caption ?? null,
    suggestion: null,
    ...over,
  } as Edit;
}

interface Props {
  post: HubPost;
  edit: Edit;
  otherUnsent: boolean;
  onSavedClean?: () => void;
}

function setup(initial: Props) {
  return renderHook((props: Props) => useSuggestionDraft(props), { initialProps: initial });
}

describe('useSuggestionDraft', () => {
  it('a caption edit marks legenda touched and sends only its base', () => {
    const p = post();
    const edit = makeEdit(p);
    const { result } = setup({ post: p, edit, otherUnsent: false });
    expect(result.current.groupMode).toBe(false);
    expect(result.current.showCaptionField).toBe(true);
    expect(result.current.caption).toBe('Legenda original');
    expect(result.current.contentDirty).toBe(false);
    expect(result.current.saveDisabled).toBe(true);

    act(() => result.current.setCaption('Legenda nova'));
    expect(result.current.contentDirty).toBe(true);
    expect(result.current.saveDisabled).toBe(false);

    act(() => result.current.submit());
    expect(edit.saveSuggestion).toHaveBeenCalledTimes(1);
    const args = vi.mocked(edit.saveSuggestion).mock.calls[0];
    // An Instagram-only post sends no TikTok/Geral keys at all.
    expect(args).toHaveLength(4);
    expect(args).toEqual([
      null,
      'Corpo do post',
      'Legenda nova',
      { fields: ['legenda'], bases: { ig_caption: 'Legenda original' } },
    ]);
  });

  it('a refetch moves an untouched group and leaves a typed one alone', () => {
    const p = multiPost();
    const edit = makeEdit(p);
    const { result, rerender } = setup({ post: p, edit, otherUnsent: false });
    expect(result.current.groupMode).toBe(true);
    const groups = () => result.current.captionGroups;
    expect(groups().map((g) => g.platforms)).toEqual([['instagram'], ['tiktok'], ['geral']]);

    act(() => result.current.setGroupValue(groups()[1], 'TT digitada'));
    expect(result.current.groupDirty).toEqual([false, true, false]);

    // The team changes both the TikTok and the Geral caption; the panel stays open.
    const refetched = multiPost({ tiktok_caption: 'TT da equipe', geral_caption: 'G da equipe' });
    const edit2 = makeEdit(refetched, { saveSuggestion: edit.saveSuggestion });
    rerender({ post: refetched, edit: edit2, otherUnsent: false });

    expect(result.current.groupValue(groups()[1])).toBe('TT digitada');
    expect(result.current.groupValue(groups()[2])).toBe('G da equipe');
    expect(result.current.groupDirty).toEqual([false, true, false]);

    // The untouched Geral re-seeded its base; the typed TikTok keeps the one it opened with.
    act(() => result.current.setGroupValue(groups()[2], 'G digitada'));
    act(() => result.current.submit());
    expect(edit.saveSuggestion).toHaveBeenCalledWith(
      null,
      'Corpo',
      'Legenda IG',
      {
        fields: ['legenda_tiktok', 'legenda_geral'],
        bases: { tiktok_caption: 'Legenda TT', geral_caption: 'G da equipe' },
      },
      { tiktok_caption: 'TT digitada', geral_caption: 'G digitada' },
    );
  });

  it('a save that lands after more typing keeps the newer text and does not call onSavedClean', () => {
    const p = post();
    const edit = makeEdit(p);
    const onSavedClean = vi.fn();
    const { result, rerender } = setup({ post: p, edit, otherUnsent: false, onSavedClean });

    act(() => result.current.setCaption('Primeira'));
    act(() => result.current.submit());
    rerender({ post: p, edit: { ...edit, dirty: true }, otherUnsent: false, onSavedClean });
    expect(result.current.saving).toBe(true);
    act(() => result.current.setCaption('Primeira e mais'));

    rerender({ post: p, edit: { ...edit, saveState: 'saved' }, otherUnsent: false, onSavedClean });
    expect(result.current.caption).toBe('Primeira e mais');
    expect(result.current.contentDirty).toBe(true);
    expect(onSavedClean).not.toHaveBeenCalled();
  });

  it('a save that lands with nothing typed after it resets and calls onSavedClean', () => {
    const p = post();
    const edit = makeEdit(p);
    const onSavedClean = vi.fn();
    const { result, rerender } = setup({ post: p, edit, otherUnsent: false, onSavedClean });
    act(() => result.current.setCaption('Primeira'));
    act(() => result.current.submit());
    // The refetch brings the saved suggestion as the new draft together with 'saved'.
    const savedPost = { ...p, ig_caption: 'Primeira' };
    const saved = makeEdit(savedPost, { saveSuggestion: edit.saveSuggestion, saveState: 'saved' });
    rerender({ post: savedPost, edit: saved, otherUnsent: false, onSavedClean });
    expect(result.current.caption).toBe('Primeira');
    expect(result.current.contentDirty).toBe(false);
    expect(onSavedClean).toHaveBeenCalledTimes(1);
  });

  it('otherUnsent keeps onSavedClean from firing', () => {
    const p = post();
    const edit = makeEdit(p);
    const onSavedClean = vi.fn();
    const { result, rerender } = setup({ post: p, edit, otherUnsent: true, onSavedClean });
    act(() => result.current.setCaption('Primeira'));
    act(() => result.current.submit());
    rerender({ post: p, edit: { ...edit, saveState: 'saved' }, otherUnsent: true, onSavedClean });
    expect(onSavedClean).not.toHaveBeenCalled();
  });

  it('discardFailed restores the baseline and bumps body.version', () => {
    const p = post({ tipo: 'texto', media: [], ig_caption: null });
    const edit = makeEdit(p, { saveFailed: true, dirty: true });
    const { result } = setup({ post: p, edit, otherUnsent: false });
    expect(result.current.isText).toBe(true);
    expect(result.current.showCaptionField).toBe(false);
    const v0 = result.current.body.version;

    act(() => result.current.setBody(null, 'Corpo editado'));
    expect(result.current.body.plain).toBe('Corpo editado');
    expect(result.current.contentDirty).toBe(true);
    expect(result.current.showFailure).toBe(true);

    act(() => result.current.discardFailed());
    expect(edit.discardFailedSave).toHaveBeenCalledTimes(1);
    expect(result.current.body.plain).toBe('Corpo do post');
    expect(result.current.body.conteudo).toBeNull();
    expect(result.current.body.version).toBe(v0 + 1);
    expect(result.current.contentDirty).toBe(false);
  });

  it('group mode sends tiktok_caption and geral_caption, and a removed destination drops its touched field', () => {
    const p = multiPost();
    const edit = makeEdit(p);
    const { result, rerender } = setup({ post: p, edit, otherUnsent: false });
    expect(result.current.tiktokMax).toBe(2200);

    act(() => result.current.setGroupValue(result.current.captionGroups[1], 'TT nova'));
    act(() => result.current.submit());
    expect(edit.saveSuggestion).toHaveBeenLastCalledWith(
      null,
      'Corpo',
      'Legenda IG',
      { fields: ['legenda_tiktok'], bases: { tiktok_caption: 'Legenda TT' } },
      { tiktok_caption: 'TT nova', geral_caption: 'Legenda G' },
    );

    // TikTok leaves the post (409 target_gone, refetch): its group and touched field go away.
    const without = multiPost({ targets: ['instagram', 'geral'] });
    rerender({
      post: without,
      edit: makeEdit(without, { saveSuggestion: edit.saveSuggestion }),
      otherUnsent: false,
    });
    expect(result.current.captionGroups.map((g) => g.platforms)).toEqual([
      ['instagram'],
      ['geral'],
    ]);

    act(() => result.current.setGroupValue(result.current.captionGroups[1], 'G nova'));
    act(() => result.current.submit());
    const last = vi.mocked(edit.saveSuggestion).mock.calls.at(-1)!;
    expect(last[3]).toEqual({ fields: ['legenda_geral'], bases: { geral_caption: 'Legenda G' } });
    expect(last[4]).toEqual({ tiktok_caption: 'Legenda TT', geral_caption: 'G nova' });
  });
});
