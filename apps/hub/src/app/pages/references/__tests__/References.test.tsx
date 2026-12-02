import { createRef } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mesaas/app-lifecycle', () => ({
  useUnsavedWork: () => undefined,
  trackUnsavedWork: <T,>(p: T) => p,
}));
const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: (m: string) => toastError(m) } }));
const openInNewTab = vi.fn();
vi.mock('../../../ui/openExternal', () => ({
  openInNewTab: (u: string) => openInNewTab(u),
  downloadFile: vi.fn(),
}));

import { i18n } from '@mesaas/i18n';
import ptHubPosts from '../../../../../../../packages/i18n/locales/pt/hubPosts.json';
import { PostReferenceError } from '../../../../services/postReferences';
import { ReferenceInputs, type ReferenceInputsHandle } from '../ReferenceInputs';
import { ReferenceLinkSheet } from '../ReferenceLinkSheet';
import { ReferenceCell, UploadCell } from '../ReferenceCells';
import { ReferenceActions } from '../ReferenceActions';
import { fakeRefs, linkItem, pdfItem, refItem, upload } from './fakeRefs';

beforeAll(async () => {
  i18n.addResourceBundle('pt', 'hubPosts', ptHubPosts, true, true);
  await i18n.changeLanguage('pt');
});
beforeEach(() => {
  toastError.mockClear();
  openInNewTab.mockClear();
});

describe('ReferenceInputs', () => {
  it('clicks the photo input synchronously, accepting only images and videos', () => {
    const ref = createRef<ReferenceInputsHandle>();
    const onFiles = vi.fn();
    render(<ReferenceInputs ref={ref} onFiles={onFiles} />);
    const photos = screen.getByTestId('reference-input-photos') as HTMLInputElement;
    const files = screen.getByTestId('reference-input-files') as HTMLInputElement;
    const click = vi.spyOn(photos, 'click');
    ref.current!.pickPhotos();
    expect(click).toHaveBeenCalledTimes(1);
    const accept = photos.accept.split(',');
    expect(accept.length).toBeGreaterThan(0);
    expect(accept.every((m) => m.startsWith('image/') || m.startsWith('video/'))).toBe(true);
    expect(accept).not.toContain('application/pdf');
    expect(files.accept.split(',')).toContain('application/pdf');
    const fileClick = vi.spyOn(files, 'click');
    ref.current!.pickFiles();
    expect(fileClick).toHaveBeenCalledTimes(1);
  });

  it('hands the chosen files over', () => {
    const onFiles = vi.fn();
    render(<ReferenceInputs onFiles={onFiles} />);
    const file = new File(['x'], 'a.png', { type: 'image/png' });
    fireEvent.change(screen.getByTestId('reference-input-files'), { target: { files: [file] } });
    expect(onFiles).toHaveBeenCalledWith([file]);
  });
});

function renderLinkSheet(onSubmit: (i: unknown) => Promise<unknown>) {
  const onOpenChange = vi.fn();
  render(
    <MemoryRouter>
      <ReferenceLinkSheet open onOpenChange={onOpenChange} onSubmit={onSubmit} />
    </MemoryRouter>,
  );
  return { onOpenChange };
}

describe('ReferenceLinkSheet', () => {
  it('rejects an invalid address without calling the server', () => {
    const onSubmit = vi.fn();
    renderLinkSheet(onSubmit);
    fireEvent.change(screen.getByLabelText('Endereço'), { target: { value: 'google' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar link' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Informe um endereço completo, como exemplo.com.br.',
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('keeps every field on a server error', async () => {
    const onSubmit = vi.fn().mockRejectedValue(new PostReferenceError('rate_limited'));
    const { onOpenChange } = renderLinkSheet(onSubmit);
    fireEvent.change(screen.getByLabelText('Endereço'), {
      target: { value: 'exemplo.com.br' },
    });
    fireEvent.change(screen.getByLabelText('Título (opcional)'), { target: { value: 'Ref' } });
    fireEvent.change(screen.getByLabelText('O que a equipe deve ver aqui? (opcional)'), {
      target: { value: 'a cor' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar link' }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Muitas tentativas seguidas'),
    );
    expect(onSubmit).toHaveBeenCalledWith({ url: 'exemplo.com.br', title: 'Ref', note: 'a cor' });
    expect(screen.getByLabelText('Endereço')).toHaveValue('exemplo.com.br');
    expect(screen.getByLabelText('Título (opcional)')).toHaveValue('Ref');
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('closes once the link exists', async () => {
    const onSubmit = vi.fn().mockResolvedValue({});
    const { onOpenChange } = renderLinkSheet(onSubmit);
    fireEvent.change(screen.getByLabelText('Endereço'), {
      target: { value: 'https://exemplo.com.br' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar link' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });
});

describe('ReferenceCells', () => {
  it('shows the upload percentage and cancels it', () => {
    const onCancel = vi.fn();
    render(
      <ul>
        <UploadCell entry={upload()} onCancel={onCancel} onRetry={vi.fn()} />
      </ul>,
    );
    expect(screen.getByText('42%')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42');
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar envio de video.mp4' }));
    expect(onCancel).toHaveBeenCalledWith('u1');
  });

  it('shows the error from referenceErrorMessage, with retry and discard', () => {
    const onCancel = vi.fn();
    const onRetry = vi.fn();
    render(
      <ul>
        <UploadCell
          entry={upload({ status: 'error', error: 'rate_limited' })}
          onCancel={onCancel}
          onRetry={onRetry}
        />
      </ul>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Muitas tentativas seguidas. Aguarde um minuto e tente novamente.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(onRetry).toHaveBeenCalledWith('u1');
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(onCancel).toHaveBeenCalledWith('u1');
  });

  it('offers no retry when retrying cannot help', () => {
    render(
      <ul>
        <UploadCell
          entry={upload({ status: 'error', error: 'too_large', total: 300 * 1024 * 1024 })}
          onCancel={vi.fn()}
          onRetry={vi.fn()}
        />
      </ul>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('O vídeo tem 300 MB');
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull();
  });

  it('a reference cell shows title, item, size and note, and selects on tap', () => {
    const onSelect = vi.fn();
    const item = refItem({ note: 'mais claro', material_item_id: 5 });
    render(
      <MemoryRouter>
        <ul>
          <ReferenceCell item={item} itemLabel="Logo" onSelect={onSelect} />
        </ul>
      </MemoryRouter>,
    );
    const cell = screen.getByRole('button', { name: /foto\.jpg/ });
    expect(cell).toHaveTextContent('Item: Logo');
    expect(cell).toHaveTextContent('2,3 MB');
    expect(cell).toHaveTextContent('mais claro');
    fireEvent.click(cell);
    expect(onSelect).toHaveBeenCalledWith(item);
  });

  it('a link cell shows its domain', () => {
    render(
      <MemoryRouter>
        <ul>
          <ReferenceCell item={linkItem()} onSelect={vi.fn()} />
        </ul>
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: /Exemplo/ })).toHaveTextContent('exemplo.com.br');
  });
});

function renderActions(item: ReturnType<typeof refItem>, opts: { closed?: boolean } = {}) {
  const refs = fakeRefs({ items: [item] });
  const onOpen = vi.fn();
  const onClose = vi.fn();
  const onRemoved = vi.fn();
  render(
    <MemoryRouter>
      <ReferenceActions
        item={item}
        closed={opts.closed}
        onClose={onClose}
        onOpen={onOpen}
        refs={refs}
        onRemoved={onRemoved}
      />
    </MemoryRouter>,
  );
  return { refs, onOpen, onClose, onRemoved };
}

describe('ReferenceActions', () => {
  it('"Remover" asks, then calls refs.remove', async () => {
    const { refs, onRemoved } = renderActions(refItem());
    fireEvent.click(screen.getByRole('button', { name: 'Remover' }));
    expect(refs.remove).not.toHaveBeenCalled();
    expect(await screen.findByText('A equipe deixa de ver este arquivo.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remover' }));
    await waitFor(() => expect(refs.remove).toHaveBeenCalledWith(1));
    await waitFor(() => expect(onRemoved).toHaveBeenCalled());
  });

  it('confirms a link with the link copy, and toasts a failed remove', async () => {
    const item = linkItem();
    const refs = fakeRefs({
      items: [item],
      remove: vi.fn().mockRejectedValue(new PostReferenceError('locked')),
    });
    render(
      <MemoryRouter>
        <ReferenceActions item={item} onClose={vi.fn()} onOpen={vi.fn()} refs={refs} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remover' }));
    expect(await screen.findByText('A equipe deixa de ver este link.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remover' }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        'A equipe já recebeu esta referência. Ela não pode mais ser alterada.',
      ),
    );
  });

  it('"Editar nota" saves through refs.updateNote, at most 500 characters', async () => {
    const { refs } = renderActions(refItem({ note: 'antes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Editar nota' }));
    const field = await screen.findByLabelText('O que mudar com isso? (opcional)');
    expect(field).toHaveValue('antes');
    expect(field).toHaveAttribute('maxLength', '500');
    fireEvent.change(field, { target: { value: 'x'.repeat(600) } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar nota' }));
    await waitFor(() => expect(refs.updateNote).toHaveBeenCalledWith(1, 'x'.repeat(500)));
  });

  it('a failed note save keeps the sheet and shows the error', async () => {
    const item = refItem();
    const refs = fakeRefs({
      items: [item],
      updateNote: vi.fn().mockRejectedValue(new PostReferenceError('invalid_note')),
    });
    render(
      <MemoryRouter>
        <ReferenceActions item={item} onClose={vi.fn()} onOpen={vi.fn()} refs={refs} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar nota' }));
    fireEvent.change(await screen.findByLabelText('O que mudar com isso? (opcional)'), {
      target: { value: 'nova' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar nota' }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('A nota pode ter até 500 caracteres.'),
    );
    expect(screen.getByLabelText('O que mudar com isso? (opcional)')).toHaveValue('nova');
  });

  it('"Abrir" on a PDF opens a new tab inside the tap', () => {
    const { onOpen } = renderActions(pdfItem());
    fireEvent.click(screen.getByRole('button', { name: 'Abrir briefing.pdf' }));
    expect(openInNewTab).toHaveBeenCalledWith('https://cdn.example.com/briefing.pdf');
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('"Abrir" on a link opens its address', () => {
    renderActions(linkItem());
    fireEvent.click(screen.getByRole('button', { name: 'Abrir Exemplo' }));
    expect(openInNewTab).toHaveBeenCalledWith('https://exemplo.com.br/a');
  });

  it('"Abrir" on an image calls onOpen', async () => {
    const item = refItem();
    const { onOpen } = renderActions(item);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir foto.jpg' }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith(item));
    expect(openInNewTab).not.toHaveBeenCalled();
  });

  it('a closed request or a locked item only opens', () => {
    renderActions(refItem(), { closed: true });
    expect(screen.getByRole('button', { name: 'Abrir foto.jpg' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remover' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Adicionar nota' })).toBeNull();
  });
});
