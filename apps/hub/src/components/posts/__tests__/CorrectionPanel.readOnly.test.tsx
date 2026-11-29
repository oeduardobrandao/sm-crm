import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CorrectionPanel } from '../CorrectionPanel';
import { HubContext } from '../../../HubContext';
import type { HubPost } from '../../../types';

const post = {
  id: 1,
  titulo: 'Post',
  tipo: 'feed',
  status: 'enviado_cliente',
  ordem: 1,
  conteudo: null,
  conteudo_plain: 'Corpo',
  ig_caption: 'Legenda',
  media: [],
} as unknown as HubPost;

describe('CorrectionPanel in read-only mode', () => {
  it('renders nothing and never touches the edit hook or the correction callback', () => {
    const saveSuggestion = vi.fn();
    const onSubmitCorrection = vi.fn();
    const { container } = render(
      <HubContext.Provider value={{ readOnly: true } as never}>
        <CorrectionPanel
          post={post}
          // Any access to the edit state would throw: the panel must not read it at all.
          edit={new Proxy({ saveSuggestion }, { get: () => undefined }) as never}
          submitting={false}
          onSubmitCorrection={onSubmitCorrection}
        />
      </HubContext.Provider>,
    );
    expect(container).toBeEmptyDOMElement();
    expect(saveSuggestion).not.toHaveBeenCalled();
    expect(onSubmitCorrection).not.toHaveBeenCalled();
  });
});
