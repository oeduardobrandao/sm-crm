import { fireEvent, render, screen } from '@testing-library/react';
import i18n from 'i18next';
import ptHubMaterial from '../../../../../../packages/i18n/locales/pt/hubMaterial.json';
import enHubMaterial from '../../../../../../packages/i18n/locales/en/hubMaterial.json';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { HubContext } from '../../../HubContext';
import { resetEditSuggestionFailuresForTests } from '../../../hooks/useEditSuggestion';
import { PostDetailDialog } from '../PostDetailDialog';
import type { HubMediaNote, HubPost, HubPostMedia } from '../../../types';

const submitApprovalMock = vi.hoisted(() => vi.fn());
const submitEditMock = vi.hoisted(() => vi.fn());
const createMediaNoteMock = vi.hoisted(() => vi.fn());
const replyMediaNoteMock = vi.hoisted(() => vi.fn());
const materialState = vi.hoisted(() => ({ request: null as unknown, entry: null as unknown }));
vi.mock('../../../api', () => ({
  submitApproval: submitApprovalMock,
  submitEditSuggestion: submitEditMock,
  fetchPostHistory: vi.fn().mockResolvedValue({ events: [], approvals: [], media_notes: [] }),
}));
vi.mock('../../PostMediaLightbox', () => ({
  PostMediaLightbox: ({ canWrite }: { canWrite?: boolean }) => (
    <div data-testid="lightbox">canWrite {String(canWrite)}</div>
  ),
}));
vi.mock('../../../services/mediaNotes', () => ({
  createMediaNote: createMediaNoteMock,
  replyMediaNote: replyMediaNoteMock,
}));
vi.mock('../../../hooks/useOpenMaterialRequest', () => ({
  useOpenMaterialRequest: () => materialState.request,
  useStickyMaterialRequest: (_r: unknown, _id: unknown, open: boolean) => ({
    entry: open ? materialState.entry : null,
    closed: false,
  }),
}));
vi.mock('../../material/MaterialRequestDialog', () => ({
  MaterialRequestDialog: () => <div data-testid="material-dialog" />,
}));
vi.mock('../../../hooks/usePostReferences', async () => {
  const { makePostReferencesStub } = await import('../../../hooks/__tests__/postReferencesStub');
  const stub = makePostReferencesStub();
  return { usePostReferences: () => stub };
});

const MEDIA: HubPostMedia = {
  id: 11,
  post_id: 1,
  kind: 'image',
  mime_type: 'image/jpeg',
  url: 'https://cdn/a.jpg',
  thumbnail_url: null,
  width: 1080,
  height: 1350,
  duration_seconds: null,
  is_cover: false,
  sort_order: 0,
};

const post: HubPost = {
  id: 1,
  titulo: 'Post',
  tipo: 'feed',
  status: 'enviado_cliente',
  ordem: 1,
  conteudo: null,
  conteudo_plain: 'Corpo',
  scheduled_at: '2026-04-28T10:00:00.000Z',
  ig_caption: 'Legenda um',
  instagram_permalink: null,
  published_at: null,
  publish_error: null,
  workflow_id: 1,
  workflow_titulo: 'Editorial',
  workflow_created_at: null,
  media: [MEDIA],
  cover_media: null,
  pending_suggestion: null,
  suggestion_rejected_at: null,
};

const note: HubMediaNote = {
  id: 1,
  post_id: 1,
  media_kind: 'image',
  link_id: 11,
  slide_index: 0,
  is_previous_version: false,
  t_seconds: null,
  x: 0.3,
  y: 0.3,
  author: 'client',
  author_name: null,
  body: 'Trocar a cor',
  status: 'open',
  resolved_at: null,
  created_at: '2026-10-23T00:00:00Z',
  replies: [],
};

function renderDialog(readOnly: boolean, p: HubPost = post) {
  render(
    <HubContext.Provider
      value={
        {
          readOnly,
          bootstrap: { workspace: { name: 'Mesaas', logo_url: '', brand_color: '#0f766e' } },
          token: 'token-publico',
          workspace: 'mesaas',
        } as never
      }
    >
      <MemoryRouter>
        <PostDetailDialog
          posts={[p]}
          currentId={p.id}
          token="token-publico"
          approvals={[]}
          mediaNotes={[note]}
          instagramProfile={null}
          isAutoPublish={() => false}
          onNavigate={vi.fn()}
          onApprovalSubmitted={vi.fn()}
        />
      </MemoryRouter>
    </HubContext.Provider>,
  );
}

describe('PostDetailDialog in read-only mode', () => {
  beforeAll(() => {
    i18n.addResourceBundle('pt', 'hubMaterial', ptHubMaterial, true, true);
    i18n.addResourceBundle('en', 'hubMaterial', enHubMaterial, true, true);
  });
  beforeEach(() => {
    resetEditSuggestionFailuresForTests();
    [submitApprovalMock, submitEditMock, createMediaNoteMock, replyMediaNoteMock].forEach((m) =>
      m.mockReset(),
    );
    materialState.request = null;
    materialState.entry = null;
  });

  it('offers no approve, correct, comment or reply control, and calls no write', () => {
    renderDialog(true);
    expect(screen.queryByRole('button', { name: 'Aprovar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Corrigir' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Comentar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Comentar o slide inteiro' })).toBeNull();
    // The existing note is still shown, without a reply field.
    expect(screen.getByText('Trocar a cor')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(submitApprovalMock).not.toHaveBeenCalled();
    expect(submitEditMock).not.toHaveBeenCalled();
    expect(createMediaNoteMock).not.toHaveBeenCalled();
    expect(replyMediaNoteMock).not.toHaveBeenCalled();
  });

  it('announces an open material request and opens its (read only) dialog', () => {
    const request = { post_id: 1, request: { items: [] } };
    materialState.request = request;
    materialState.entry = request;
    renderDialog(true);
    expect(screen.getByText('A equipe pediu material para este post')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver itens' }));
    expect(screen.getByTestId('material-dialog')).toBeInTheDocument();
  });

  it('shows the suggested caption in the Sua sugestão view, as the client sees it', () => {
    renderDialog(true, {
      ...post,
      ig_caption: 'Legenda original',
      pending_suggestion: {
        id: 5,
        suggested_conteudo: null,
        suggested_conteudo_plain: 'Corpo',
        suggested_ig_caption: 'Legenda sugerida',
        changed_fields: ['ig_caption'],
        updated_at: '2026-10-30T10:00:00.000Z',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sua sugestão' }));
    expect(screen.getByText('Legenda sugerida')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Original' }));
    expect(screen.getByText('Legenda original')).toBeInTheDocument();
    expect(submitEditMock).not.toHaveBeenCalled();
    expect(submitApprovalMock).not.toHaveBeenCalled();
  });

  it('keeps Aprovar, Corrigir and Comentar for the client', () => {
    renderDialog(false);
    expect(screen.getByRole('button', { name: 'Aprovar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Corrigir' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Comentar' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Corrigir' }));
    expect(submitApprovalMock).not.toHaveBeenCalled();
  });
});
