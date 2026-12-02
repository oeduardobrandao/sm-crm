import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { HubPost, PendingEditSuggestion } from '../../../../types';
import type { useEditSuggestion } from '../../../../hooks/useEditSuggestion';
import type { SuggestionDraft } from '../../../../hooks/useSuggestionDraft';
import { SuggestionEditor } from '../SuggestionEditor';

vi.mock('../../../../shell/useReadOnly', () => ({ useReadOnly: () => true }));
vi.mock('../../../../components/RichTextContent', () => ({
  RichTextContent: () => <textarea data-testid="rich-body" />,
}));

type Edit = ReturnType<typeof useEditSuggestion>;

const suggestion = {
  id: 5,
  suggested_conteudo: null,
  suggested_conteudo_plain: 'Corpo novo',
  suggested_ig_caption: 'Legenda sugerida',
  changed_fields: ['conteudo_plain', 'ig_caption'],
} as unknown as PendingEditSuggestion;

const textPost = {
  id: 9,
  tipo: 'feed',
  status: 'enviado_cliente',
  conteudo: null,
  conteudo_plain: 'Corpo',
  ig_caption: 'Legenda IG',
  media: [],
  pending_suggestion: suggestion,
  suggestion_rejected_at: null,
} as unknown as HubPost;

// A fixture that would show every field if the editor ignored useReadOnly.
const edit = {
  isEditable: true,
  showsSuggestion: true,
  hasPendingSuggestion: true,
  wasRejected: false,
  saveState: 'idle',
  saveFailed: true,
  saveError: 'retry',
  dirty: true,
  suggestion,
} as unknown as Edit;

const draft = {
  isText: true,
  groupMode: false,
  showCaptionField: true,
  captionGroups: [],
  groupValue: () => '',
  setGroupValue: vi.fn(),
  groupDirty: [],
  activeGroup: 0,
  setActiveGroup: vi.fn(),
  caption: 'Legenda IG',
  setCaption: vi.fn(),
  body: { conteudo: null, plain: 'Corpo', version: 0 },
  setBody: vi.fn(),
  contentDirty: true,
  saving: false,
  showFailure: true,
  saveDisabled: false,
  tiktokMax: 2200,
  submit: vi.fn(),
  discardFailed: vi.fn(),
} as unknown as SuggestionDraft;

describe('SuggestionEditor: staff (read only)', () => {
  it('shows the diff only', () => {
    const { container } = render(<SuggestionEditor post={textPost} edit={edit} draft={draft} />);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByTestId('rich-body')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('As alterações aparecem aqui depois de salvar.')).toBeNull();
    const diff = container.querySelector('.hub-app-suggestion__diff');
    expect(diff).toHaveTextContent('Texto do post');
    expect(diff!.querySelectorAll('ins').length).toBeGreaterThanOrEqual(2);
  });
});
