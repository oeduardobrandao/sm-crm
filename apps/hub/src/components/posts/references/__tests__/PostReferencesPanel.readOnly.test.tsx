import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PostReferencesPanel } from '../PostReferencesPanel';
import { HubContext } from '../../../../HubContext';
import {
  makePostReferencesStub,
  makeReferenceItem,
} from '../../../../hooks/__tests__/postReferencesStub';
import type { HubPost } from '../../../../types';
import type { PostReferencesState } from '../../../../hooks/usePostReferences';

const post = {
  id: 1,
  titulo: 'Post',
  tipo: 'feed',
  status: 'enviado_cliente',
  ordem: 1,
  conteudo: null,
  conteudo_plain: 'Corpo',
  media: [],
} as unknown as HubPost;

function renderPanel(refs: PostReferencesState, readOnly: boolean) {
  render(
    <HubContext.Provider value={{ readOnly } as never}>
      <PostReferencesPanel post={post} refs={refs} onOpen={vi.fn()} />
    </HubContext.Provider>,
  );
}

describe('PostReferencesPanel in read-only mode', () => {
  it('lists the references without remove, note edit or add controls', () => {
    // The real hook reports canAdd false for a team member; the item still says can_remove.
    const refs = makePostReferencesStub({
      canAdd: false,
      items: [makeReferenceItem(1, { can_remove: true })],
    });
    renderPanel(refs, true);
    expect(screen.getByText('As referências ficam aqui para consulta.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remover referência' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Adicionar arquivo' })).not.toBeInTheDocument();
    expect(refs.remove).not.toHaveBeenCalled();
  });

  it('renders no upload or link picker even if canAdd were true', () => {
    renderPanel(makePostReferencesStub({ canAdd: true }), true);
    expect(screen.queryByRole('button', { name: 'Adicionar arquivo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Adicionar link' })).not.toBeInTheDocument();
  });

  it('keeps the remove and add controls for the client', () => {
    renderPanel(
      makePostReferencesStub({ canAdd: true, items: [makeReferenceItem(1, { can_remove: true })] }),
      false,
    );
    expect(screen.getByRole('button', { name: 'Remover referência' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Adicionar arquivo' })).toBeInTheDocument();
  });
});
