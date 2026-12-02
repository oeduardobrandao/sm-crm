import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const unsaved = vi.fn();
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: (v: boolean) => unsaved(v) }));
const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: (m: string) => toastError(m) } }));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubPosts from '../../../../../../../packages/i18n/locales/pt/hubPosts.json';
import type { HubMediaNote } from '../../../../types';
import { NoteComposerSheet } from '../NoteComposerSheet';
import { NotesListSheet } from '../NotesListSheet';

beforeAll(async () => {
  i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
  i18n.addResourceBundle('pt', 'hubPosts', ptHubPosts, true, true);
  await i18n.changeLanguage('pt');
});
beforeEach(() => {
  unsaved.mockClear();
  toastError.mockClear();
});

function note(over: Partial<HubMediaNote>): HubMediaNote {
  return {
    id: 1,
    post_id: 9,
    media_kind: 'image',
    link_id: 100,
    slide_index: 0,
    is_previous_version: false,
    t_seconds: null,
    x: 0.5,
    y: 0.5,
    author: 'client',
    author_name: null,
    body: 'Trocar a cor',
    status: 'open',
    resolved_at: null,
    created_at: '2026-11-01T12:00:00Z',
    replies: [],
    ...over,
  };
}

function Composer({ onSubmit }: { onSubmit: (b: string) => Promise<void> }) {
  const [open, setOpen] = useState(true);
  return (
    <MemoryRouter>
      <span data-testid="state">{open ? 'open' : 'closed'}</span>
      <NoteComposerSheet
        open={open}
        title="Comentário em 0:42"
        onOpenChange={setOpen}
        onSubmit={onSubmit}
      />
    </MemoryRouter>
  );
}

describe('NoteComposerSheet', () => {
  it('sends the trimmed text and holds unsaved work while text exists', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<Composer onSubmit={onSubmit} />);
    const send = screen.getByRole('button', { name: 'Enviar comentário' });
    expect(send).toBeDisabled();
    expect(unsaved).toHaveBeenLastCalledWith(false);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '  mais claro ' } });
    expect(unsaved).toHaveBeenLastCalledWith(true);
    fireEvent.click(send);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('mais claro'));
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(''));
  });

  it('keeps the text and toasts when the send fails', async () => {
    const onSubmit = vi.fn().mockRejectedValue(new Error('x'));
    render(<Composer onSubmit={onSubmit} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'ajustar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar comentário' }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith('Não foi possível enviar. Tente novamente.'),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível enviar');
    expect(screen.getByRole('textbox')).toHaveValue('ajustar');
  });

  it('asks before closing with text; cancel keeps it, confirm drops it', async () => {
    render(<Composer onSubmit={vi.fn()} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'rascunho' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    expect(await screen.findByText('Descartar as alterações não enviadas?')).toBeInTheDocument();
    expect(screen.getByTestId('state')).toHaveTextContent('open');
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() =>
      expect(screen.queryByText('Descartar as alterações não enviadas?')).toBeNull(),
    );
    expect(screen.getByRole('textbox')).toHaveValue('rascunho');

    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar' }));
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('closed'));
    expect(unsaved).toHaveBeenLastCalledWith(false);
  });

  it('closes without asking when empty', async () => {
    render(<Composer onSubmit={vi.fn()} />);
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('closed'));
  });

  it('cannot be closed while a send is in flight', async () => {
    let resolve: () => void = () => {};
    const onSubmit = vi.fn(() => new Promise<void>((r) => (resolve = r)));
    render(<Composer onSubmit={onSubmit} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar comentário' }));
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    expect(screen.getByTestId('state')).toHaveTextContent('open');
    expect(screen.queryByText('Descartar as alterações não enviadas?')).toBeNull();
    resolve();
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(''));
  });
});

function List(props: {
  notes: HubMediaNote[];
  canReply: boolean;
  onJump?: (n: HubMediaNote) => void;
  onReply?: (id: number, body: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(true);
  return (
    <MemoryRouter>
      <span data-testid="state">{open ? 'open' : 'closed'}</span>
      <NotesListSheet
        open={open}
        onOpenChange={setOpen}
        notes={props.notes}
        canReply={props.canReply}
        onJump={props.onJump ?? vi.fn()}
        onReply={props.onReply ?? vi.fn().mockResolvedValue(undefined)}
      />
    </MemoryRouter>
  );
}

describe('NotesListSheet', () => {
  const notes = [
    note({ id: 1, body: 'Trocar a cor' }),
    note({
      id: 2,
      media_kind: 'video',
      link_id: 200,
      slide_index: 1,
      t_seconds: 42,
      x: null,
      y: null,
      body: 'Cortar aqui',
      status: 'resolved',
      replies: [
        {
          id: 7,
          author: 'team',
          author_name: 'Ana',
          body: 'Feito',
          created_at: '2026-11-02T12:00:00Z',
        },
      ],
    }),
    note({ id: 3, is_previous_version: true, link_id: null, body: 'Antiga' }),
  ];

  it('groups notes under their anchor, with status and replies', () => {
    render(<List notes={notes} canReply />);
    expect(screen.getByRole('heading', { name: 'Slide 1 · ponto 1' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '0:42' })).toBeInTheDocument();
    expect(screen.getByText('Feito')).toBeInTheDocument();
    expect(screen.getByText(/Ana/)).toBeInTheDocument();
    expect(screen.getAllByText('Em aberto').length).toBeGreaterThan(0);
    expect(screen.getByText('Resolvido')).toBeInTheDocument();
  });

  it('jumps on a note tap, never on a previous-version note', () => {
    const onJump = vi.fn();
    render(<List notes={notes} canReply onJump={onJump} />);
    fireEvent.click(screen.getByRole('button', { name: /Cortar aqui/ }));
    expect(onJump).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }));
    expect(screen.queryByRole('button', { name: /Antiga/ })).toBeNull();
  });

  it('sends a reply', async () => {
    const onReply = vi.fn().mockResolvedValue(undefined);
    render(<List notes={[notes[0]]} canReply onReply={onReply} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Responder' }), {
      target: { value: ' ok ' },
    });
    expect(unsaved).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Responder' }));
    await waitFor(() => expect(onReply).toHaveBeenCalledWith(1, 'ok'));
  });

  it('keeps a failed reply and toasts', async () => {
    const onReply = vi.fn().mockRejectedValue(new Error('x'));
    render(<List notes={[notes[0]]} canReply onReply={onReply} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Responder' }), {
      target: { value: 'ok' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Responder' }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(screen.getByRole('textbox', { name: 'Responder' })).toHaveValue('ok');
  });

  it('asks before closing with an unsent reply', async () => {
    render(<List notes={[notes[0]]} canReply />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Responder' }), {
      target: { value: 'ok' },
    });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Responder' }), { key: 'Escape' });
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar' }));
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('closed'));
  });

  it('has no reply field when replies are not allowed (staff)', () => {
    render(<List notes={notes} canReply={false} />);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Responder' })).toBeNull();
  });
});
