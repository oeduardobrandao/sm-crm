import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const unsaved = vi.fn();
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: (v: boolean) => unsaved(v) }));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../../packages/i18n/locales/pt/hubApp.json';
import { AjusteSheet } from '../AjusteSheet';

function Harness({
  onSubmit,
}: {
  onSubmit: (c: string, m: string | null) => Promise<boolean> | void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <MemoryRouter>
      <AjusteSheet open={open} onOpenChange={setOpen} onSubmit={onSubmit} submitting={false} />
    </MemoryRouter>
  );
}

describe('AjusteSheet', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => unsaved.mockClear());

  it('has four reason chips and a send button disabled while the text is blank', () => {
    render(<Harness onSubmit={vi.fn()} />);
    for (const name of ['Mídia', 'Texto', 'Legenda', 'Outro'])
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    const send = screen.getByRole('button', { name: 'Enviar ajuste' });
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '   ' } });
    expect(send).toBeDisabled();
  });

  it('sends the trimmed text and the reason, and flags unsaved work', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    render(<Harness onSubmit={onSubmit} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '  trocar a foto ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mídia' }));
    expect(unsaved).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar ajuste' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('trocar a foto', 'midia'));
  });

  it('keeps the text when the submit fails', async () => {
    const onSubmit = vi.fn().mockResolvedValue(false);
    render(<Harness onSubmit={onSubmit} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'ajustar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar ajuste' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(screen.getByRole('textbox')).toHaveValue('ajustar');
  });

  it('keeps the unsaved-work guard while closed with text, and drops it after a send or clearing', async () => {
    function Toggle({ onSubmit }: { onSubmit: () => Promise<boolean> }) {
      const [open, setOpen] = useState(true);
      return (
        <MemoryRouter>
          <button onClick={() => setOpen(true)}>reopen</button>
          <AjusteSheet open={open} onOpenChange={setOpen} onSubmit={onSubmit} submitting={false} />
        </MemoryRouter>
      );
    }
    const onSubmit = vi.fn().mockResolvedValue(true);
    render(<Toggle onSubmit={onSubmit} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'texto' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument());
    expect(unsaved).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByText('reopen'));
    expect(await screen.findByRole('textbox')).toHaveValue('texto');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar ajuste' }));
    await waitFor(() => expect(unsaved).toHaveBeenLastCalledWith(false));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'x' } });
    expect(unsaved).toHaveBeenLastCalledWith(true);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } });
    expect(unsaved).toHaveBeenLastCalledWith(false);
  });

  it('shows the error prop as an alert', () => {
    render(
      <MemoryRouter>
        <AjusteSheet
          open
          onOpenChange={() => undefined}
          onSubmit={vi.fn()}
          submitting={false}
          error="Falhou"
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Falhou');
  });
});
