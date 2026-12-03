import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { HubPost, PendingEditSuggestion } from '../../../../types';
import type { useEditSuggestion } from '../../../../hooks/useEditSuggestion';
import { useSuggestionDraft } from '../../../../hooks/useSuggestionDraft';
import { SuggestionEditor } from '../SuggestionEditor';

// The lazy TipTap editor, as a textarea marker that reports the same (doc, plain) pair.
vi.mock('../../../../components/RichTextContent', () => ({
  RichTextContent: ({
    content,
    onUpdate,
  }: {
    content: unknown;
    onUpdate?: (json: unknown, plain: string) => void;
  }) => (
    <textarea
      data-testid="rich-body"
      defaultValue={JSON.stringify(content)}
      onChange={(e) => onUpdate?.({ type: 'doc', text: e.target.value }, e.target.value)}
    />
  ),
}));

type Edit = ReturnType<typeof useEditSuggestion>;

const VIDEO = {
  id: 1,
  post_id: 20,
  kind: 'video' as const,
  mime_type: 'video/mp4',
  url: 'https://cdn/a.mp4',
  thumbnail_url: null,
  width: 1,
  height: 1,
  duration_seconds: 10,
  is_cover: false,
  sort_order: 0,
};

function post(over: Partial<HubPost> = {}): HubPost {
  return {
    id: 20,
    titulo: 'Reels',
    tipo: 'reels',
    status: 'enviado_cliente',
    ordem: 1,
    conteudo: null,
    conteudo_plain: 'Corpo',
    scheduled_at: null,
    ig_caption: 'Legenda IG',
    instagram_permalink: null,
    published_at: null,
    publish_error: null,
    workflow_id: null,
    workflow_titulo: null,
    workflow_created_at: null,
    media: [VIDEO],
    cover_media: null,
    pending_suggestion: null,
    suggestion_rejected_at: null,
    ...over,
  } as HubPost;
}

function makeEdit(p: HubPost, over: Partial<Edit> = {}): Edit {
  return {
    isEditable: true,
    showsSuggestion: true,
    hasPendingSuggestion: false,
    wasRejected: false,
    saveSuggestion: vi.fn(),
    saveState: 'idle',
    approvalBlocked: false,
    dirty: false,
    saveFailed: false,
    saveError: null,
    discardFailedSave: vi.fn(),
    draftConteudo: p.conteudo,
    draftConteudoPlain: p.conteudo_plain ?? '',
    draftIgCaption: p.ig_caption,
    draftTiktokCaption: p.tiktok_caption ?? null,
    draftGeralCaption: p.geral_caption ?? null,
    suggestion: null,
    ...over,
  } as Edit;
}

/** The real draft hook, as Task 10's PostBody will own it. */
function Harness({ p, edit }: { p: HubPost; edit: Edit }) {
  const draft = useSuggestionDraft({ post: p, edit, otherUnsent: false });
  return <SuggestionEditor post={p} edit={edit} draft={draft} />;
}

const multi = (over: Partial<HubPost> = {}) =>
  post({
    tiktok_caption: 'Legenda TT',
    geral_caption: 'Legenda G',
    targets: ['instagram', 'tiktok', 'geral'],
    ...over,
  });

const savedSuggestion = {
  id: 5,
  suggested_conteudo: null,
  suggested_conteudo_plain: 'Corpo',
  suggested_ig_caption: 'Legenda sugerida',
  changed_fields: ['ig_caption'],
} as unknown as PendingEditSuggestion;

describe('SuggestionEditor', () => {
  it('renders one field per caption group, with the TikTok counter turning red over the limit', () => {
    const p = multi();
    render(<Harness p={p} edit={makeEdit(p)} />);
    expect(screen.getByRole('textbox', { name: 'Legenda do Instagram' })).toHaveValue('Legenda IG');
    expect(screen.getByRole('textbox', { name: 'Legenda Geral' })).toHaveValue('Legenda G');
    const tiktok = screen.getByRole('textbox', { name: 'Legenda do TikTok' });
    expect(tiktok).toHaveValue('Legenda TT');
    // No tabs in the app: every group is on screen at once.
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();

    const counter = screen.getByText('10 / 2.200');
    expect(counter).toHaveClass('hub-app-suggestion__counter');
    expect(counter).not.toHaveClass('hub-app-suggestion__counter--over');
    fireEvent.change(tiktok, { target: { value: 'x'.repeat(2201) } });
    expect(screen.getByText('2.201 / 2.200')).toHaveClass('hub-app-suggestion__counter--over');
  });

  it('labels a shared group with its destinations and says the change applies to them', () => {
    // TikTok with no caption of its own follows Instagram: one group for both.
    const p = multi({ tiktok_caption: null, targets: ['instagram', 'tiktok'] });
    render(<Harness p={p} edit={makeEdit(p)} />);
    expect(screen.getByRole('textbox', { name: 'Legenda de Instagram e TikTok' })).toHaveValue(
      'Legenda IG',
    );
    expect(screen.getByText('Esta mudança vale para o Instagram e o TikTok.')).toBeInTheDocument();
  });

  it('an Instagram-only post edits the single caption field', () => {
    const p = post();
    render(<Harness p={p} edit={makeEdit(p)} />);
    expect(screen.getByRole('textbox', { name: 'Legenda do post' })).toHaveValue('Legenda IG');
    expect(screen.queryByText(/\/ 2\.200/)).not.toBeInTheDocument();
  });

  it('a typed caption enables Salvar edição, and saving submits the draft', () => {
    const p = post();
    const edit = makeEdit(p);
    render(<Harness p={p} edit={edit} />);
    const save = screen.getByRole('button', { name: 'Salvar edição' });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Legenda do post' }), {
      target: { value: 'Legenda nova' },
    });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    expect(edit.saveSuggestion).toHaveBeenCalledTimes(1);
    expect(vi.mocked(edit.saveSuggestion).mock.calls[0][2]).toBe('Legenda nova');
  });

  it('shows "Salvando..." on a disabled button while saving', () => {
    const p = post();
    render(<Harness p={p} edit={makeEdit(p, { saveState: 'saving' })} />);
    expect(screen.getByRole('button', { name: 'Salvando...' })).toBeDisabled();
  });

  it('a failed save shows the failure line with retry and discard', () => {
    const p = post();
    const edit = makeEdit(p, { saveFailed: true, dirty: true, saveError: 'retry' });
    render(<Harness p={p} edit={edit} />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Não deu para salvar agora. Tente de novo.',
    );
    // Nothing staged here (a failure remembered from an earlier visit): discard only.
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Legenda do post' }), {
      target: { value: 'Outra legenda' },
    });
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();
    // Discard drops the failure and the staged text back to the baseline.
    fireEvent.click(screen.getByRole('button', { name: 'Descartar edição' }));
    expect(edit.discardFailedSave).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('textbox', { name: 'Legenda do post' })).toHaveValue('Legenda IG');
  });

  it('retrying a failed save resubmits what is staged', () => {
    const p = post();
    const edit = makeEdit(p, { saveFailed: true, dirty: true, saveError: 'retry' });
    render(<Harness p={p} edit={edit} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Legenda do post' }), {
      target: { value: 'Outra legenda' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(edit.saveSuggestion).toHaveBeenCalledTimes(1);
    expect(vi.mocked(edit.saveSuggestion).mock.calls[0][2]).toBe('Outra legenda');
  });

  it('renders the saved suggestion as TextDiff groups, with the unsaved note while dirty', () => {
    const p = post({ pending_suggestion: savedSuggestion });
    const edit = makeEdit(p, {
      hasPendingSuggestion: true,
      suggestion: savedSuggestion,
      draftIgCaption: 'Legenda sugerida',
    });
    const { container } = render(<Harness p={p} edit={edit} />);
    expect(
      screen.getByText(
        'Você está editando a sugestão que já enviou. As alterações anteriores continuam valendo.',
      ),
    ).toBeInTheDocument();
    const diff = container.querySelector('.hub-app-suggestion__diff');
    expect(diff).not.toBeNull();
    expect(diff!.querySelector('del')).toHaveTextContent('IG');
    expect(diff!.querySelector('ins')).toHaveTextContent('sugerida');
    expect(diff).toHaveTextContent('Legenda');

    const unsaved = 'As alterações aparecem aqui depois de salvar.';
    expect(screen.queryByText(unsaved)).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Legenda do post' }), {
      target: { value: 'Mais uma' },
    });
    expect(screen.getByText(unsaved)).toHaveClass('hub-app-suggestion__note');
  });

  it('a text post edits its body in the rich editor', () => {
    const doc = { type: 'doc', content: [] };
    const p = post({ media: [], tipo: 'feed', conteudo: doc, conteudo_plain: 'Corpo' });
    const edit = makeEdit(p);
    render(<Harness p={p} edit={edit} />);
    fireEvent.change(screen.getByTestId('rich-body'), { target: { value: 'Corpo novo' } });
    const save = screen.getByRole('button', { name: 'Salvar edição' });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    expect(vi.mocked(edit.saveSuggestion).mock.calls[0][1]).toBe('Corpo novo');
  });

  it('a text post without a document edits the plain body', () => {
    const p = post({ media: [], tipo: 'feed', conteudo: null, conteudo_plain: 'Corpo' });
    render(<Harness p={p} edit={makeEdit(p)} />);
    expect(screen.getByRole('textbox', { name: 'Conteúdo do post' })).toHaveValue('Corpo');
  });

  it('warns about a rejected suggestion instead of the info note', () => {
    const p = post({ suggestion_rejected_at: '2026-11-01T00:00:00Z' });
    render(<Harness p={p} edit={makeEdit(p, { wasRejected: true })} />);
    expect(screen.getByText(/Sua sugestão anterior foi rejeitada/)).toBeInTheDocument();
    expect(screen.queryByText(/serão enviadas como sugestão/)).not.toBeInTheDocument();
  });

  it('a post no longer pending shows only the diff', () => {
    const p = post({ status: 'aprovado_cliente', pending_suggestion: savedSuggestion });
    const edit = makeEdit(p, {
      isEditable: false,
      hasPendingSuggestion: true,
      suggestion: savedSuggestion,
    });
    const { container } = render(<Harness p={p} edit={edit} />);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar edição' })).not.toBeInTheDocument();
    expect(container.querySelector('.hub-app-suggestion__diff ins')).toHaveTextContent('sugerida');
  });
});
