import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PostCard } from '../PostCard';
import { HubContext } from '../../HubContext';
import { submitApproval, submitEditSuggestion } from '../../api';
import type { HubPost } from '../../types';

vi.mock('../../api', () => ({
  submitApproval: vi.fn(),
  submitEditSuggestion: vi.fn(),
}));

function makePost(overrides: Partial<HubPost> = {}): HubPost {
  return {
    id: 7,
    titulo: 'Campanha de Páscoa',
    tipo: 'feed',
    status: 'enviado_cliente',
    ordem: 1,
    conteudo_plain: 'Legenda principal do post.',
    scheduled_at: '2026-04-22T10:00:00.000Z',
    workflow_id: 42,
    workflow_titulo: 'Editorial',
    media: [],
    cover_media: null,
    ...overrides,
  };
}

function renderCard(readOnly: boolean, post: HubPost) {
  return render(
    <HubContext.Provider value={{ readOnly } as never}>
      <PostCard
        post={post}
        token="tok"
        approvals={[]}
        propertyValues={[]}
        workflowSelectOptions={[]}
        onApprovalSubmitted={vi.fn()}
        defaultExpanded
      />
    </HubContext.Provider>,
  );
}

describe('PostCard in read-only mode', () => {
  beforeEach(() => {
    vi.mocked(submitApproval).mockReset();
    vi.mocked(submitEditSuggestion).mockReset();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    });
  });

  it('offers no approve, correction or comment control on a post awaiting approval', () => {
    renderCard(true, makePost());
    expect(screen.getByText('Legenda principal do post.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Aprovar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Solicitar correção/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(submitApproval).not.toHaveBeenCalled();
  });

  it('offers no reply field on a decided post', () => {
    renderCard(true, makePost({ status: 'aprovado_cliente' }));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar' })).not.toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(submitApproval).not.toHaveBeenCalled();
  });

  it('keeps the approve and reply controls for the client', () => {
    renderCard(false, makePost());
    expect(screen.getByRole('button', { name: /Aprovar/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Solicitar correção/i })).toBeInTheDocument();
  });
});
