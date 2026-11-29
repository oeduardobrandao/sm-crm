import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MediaNoteComposer } from '../MediaNoteComposer';
import { HubContext } from '../../../../HubContext';

function renderComposer(readOnly: boolean) {
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  render(
    <HubContext.Provider value={{ readOnly } as never}>
      <MediaNoteComposer
        open
        title="Comentário em 0:42"
        onSubmit={onSubmit}
        onCancel={vi.fn()}
        onOverlayChange={vi.fn()}
      />
    </HubContext.Provider>,
  );
  return { onSubmit };
}

describe('MediaNoteComposer in read-only mode', () => {
  it('is never rendered, even when asked to open', () => {
    const { onSubmit } = renderComposer(true);
    expect(screen.queryByPlaceholderText('O que você quer mudar aqui?')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar comentário' })).not.toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('still opens for the client', () => {
    const { onSubmit } = renderComposer(false);
    const field = screen.getByPlaceholderText('O que você quer mudar aqui?');
    fireEvent.change(field, { target: { value: 'x' } });
    expect(screen.getByRole('button', { name: 'Enviar comentário' })).toBeEnabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
