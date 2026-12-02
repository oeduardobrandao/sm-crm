import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mesaas/app-lifecycle', () => ({
  useUnsavedWork: () => undefined,
  trackUnsavedWork: <T,>(p: T) => p,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const openInNewTab = vi.fn();
vi.mock('../../../ui/openExternal', () => ({
  openInNewTab: (u: string) => openInNewTab(u),
  downloadFile: vi.fn(),
}));

import { i18n } from '@mesaas/i18n';
import ptHubPosts from '../../../../../../../packages/i18n/locales/pt/hubPosts.json';
import { HubContext } from '../../../../HubContext';
import type { PostReferencesState } from '../../../../hooks/usePostReferences';
import type { HubBootstrap, HubPost } from '../../../../types';
import type { ReferenceItem } from '../../../../types/postReferences';
import { ReferencesSheet } from '../ReferencesSheet';
import { fakeRefs, pdfItem, refItem, upload } from '../../references/__tests__/fakeRefs';

beforeAll(async () => {
  i18n.addResourceBundle('pt', 'hubPosts', ptHubPosts, true, true);
  await i18n.changeLanguage('pt');
});
beforeEach(() => openInNewTab.mockClear());

const POST = { id: 9, status: 'enviado_cliente' } as HubPost;
const LEAVE = 'Um envio ainda está em andamento. Sair e cancelar o envio?';

function Harness({
  refs,
  readOnly = false,
  onOpenMedia,
  onPickPhotos,
  onPickFiles,
  log,
}: {
  refs: PostReferencesState;
  readOnly?: boolean;
  onOpenMedia: (item: ReferenceItem) => void;
  onPickPhotos?: () => void;
  onPickFiles?: () => void;
  log?: string[];
}) {
  const [open, setOpen] = useState(true);
  const value = {
    bootstrap: {} as HubBootstrap,
    token: 'tok',
    workspace: 'aurora',
    theme: 'light' as const,
    toggleTheme: () => undefined,
    person: null,
    signOut: () => undefined,
    viewer: readOnly ? { kind: 'staff' as const, nome: 'Eq' } : { kind: 'client' as const },
    readOnly,
  };
  return (
    <HubContext.Provider value={value}>
      <MemoryRouter>
        <span data-testid="state">{open ? 'open' : 'closed'}</span>
        <button type="button" onClick={() => setOpen(true)}>
          reabrir
        </button>
        <ReferencesSheet
          open={open}
          onOpenChange={(next) => {
            log?.push(`open:${next}`);
            setOpen(next);
          }}
          post={POST}
          refs={refs}
          itemLabels={{ 5: 'Logo' }}
          onOpenMedia={(item) => {
            log?.push(`media:${item.id}`);
            onOpenMedia(item);
          }}
          onPickPhotos={onPickPhotos ?? vi.fn()}
          onPickFiles={onPickFiles ?? vi.fn()}
        />
      </MemoryRouter>
    </HubContext.Provider>
  );
}

const sheetClose = () =>
  within(screen.getByRole('dialog', { name: 'Referências' })).getByRole('button', {
    name: 'Fechar',
  });

describe('ReferencesSheet', () => {
  it('shows the add rows only with canAdd, and picks inside the tap', () => {
    const onPickPhotos = vi.fn();
    const onPickFiles = vi.fn();
    const { unmount } = render(
      <Harness
        refs={fakeRefs()}
        onOpenMedia={vi.fn()}
        onPickPhotos={onPickPhotos}
        onPickFiles={onPickFiles}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Fotos e vídeos' }));
    expect(onPickPhotos).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Arquivos' }));
    expect(onPickFiles).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Link' })).toBeInTheDocument();
    unmount();

    render(<Harness refs={fakeRefs({ canAdd: false })} onOpenMedia={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Fotos e vídeos' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Link' })).toBeNull();
    expect(screen.getByText('As referências ficam aqui para consulta.')).toBeInTheDocument();
  });

  it('the footer count includes uploads in flight (failed ones do not count)', () => {
    const refs = fakeRefs({
      items: [refItem()],
      uploads: [
        upload({ localId: 'a' }),
        upload({ localId: 'b' }),
        upload({ localId: 'c', status: 'error', error: 'internal' }),
      ],
    });
    render(<Harness refs={refs} onOpenMedia={vi.fn()} />);
    expect(screen.getByText(/^3 de 10 por post\./)).toBeInTheDocument();
  });

  it('adds a link through refs.addLink', async () => {
    const refs = fakeRefs({ addLink: vi.fn().mockResolvedValue(refItem({ id: 7 })) });
    render(<Harness refs={refs} onOpenMedia={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    fireEvent.change(await screen.findByLabelText('Endereço'), {
      target: { value: 'exemplo.com.br' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar link' }));
    await waitFor(() =>
      expect(refs.addLink).toHaveBeenCalledWith({
        url: 'exemplo.com.br',
        title: undefined,
        note: undefined,
      }),
    );
  });

  it('shows the material item on a file', () => {
    render(
      <Harness
        refs={fakeRefs({ items: [refItem({ material_item_id: 5 })] })}
        onOpenMedia={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: /foto\.jpg/ })).toHaveTextContent('Item: Logo');
  });

  it('closes itself before opening an image in the viewer', async () => {
    const log: string[] = [];
    const onOpenMedia = vi.fn();
    const item = refItem();
    render(<Harness refs={fakeRefs({ items: [item] })} onOpenMedia={onOpenMedia} log={log} />);
    fireEvent.click(screen.getByRole('button', { name: /foto\.jpg/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir foto.jpg' }));
    await waitFor(() => expect(onOpenMedia).toHaveBeenCalledWith(item));
    expect(log).toEqual(['open:false', 'media:1']);
    expect(screen.getByTestId('state')).toHaveTextContent('closed');
  });

  it('opens media without asking while an upload runs, and the upload keeps going', async () => {
    const log: string[] = [];
    const refs = fakeRefs({ items: [refItem()], uploads: [upload()] });
    render(<Harness refs={refs} onOpenMedia={vi.fn()} log={log} />);
    fireEvent.click(screen.getByRole('button', { name: /foto\.jpg/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir foto.jpg' }));
    await waitFor(() => expect(log).toEqual(['open:false', 'media:1']));
    expect(screen.queryByText(LEAVE)).toBeNull();
    expect(refs.cancelUpload).not.toHaveBeenCalled();
  });

  describe('Review Focus 3: uploads', () => {
    it('a failed upload shows retry and discard, and the sheet closes freely', () => {
      const refs = fakeRefs({ uploads: [upload({ status: 'error', error: 'internal' })] });
      render(<Harness refs={refs} onOpenMedia={vi.fn()} />);
      expect(screen.getByRole('alert')).toHaveTextContent('Algo deu errado. Tente novamente.');
      fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
      expect(refs.retryUpload).toHaveBeenCalledWith('u1');
      fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));
      expect(refs.cancelUpload).toHaveBeenCalledWith('u1');
      fireEvent.click(sheetClose());
      expect(screen.queryByText(LEAVE)).toBeNull();
      expect(screen.getByTestId('state')).toHaveTextContent('closed');
    });

    it('closing with an upload in flight asks; cancel keeps the sheet', async () => {
      const refs = fakeRefs({ uploads: [upload()] });
      render(<Harness refs={refs} onOpenMedia={vi.fn()} />);
      fireEvent.click(sheetClose());
      expect(await screen.findByText(LEAVE)).toBeInTheDocument();
      expect(screen.getByTestId('state')).toHaveTextContent('open');
      const confirm = screen.getByRole('dialog', { name: LEAVE });
      fireEvent.click(within(confirm).getByRole('button', { name: 'Cancelar' }));
      await waitFor(() => expect(screen.queryByText(LEAVE)).toBeNull());
      expect(screen.getByTestId('state')).toHaveTextContent('open');
      expect(refs.cancelUpload).not.toHaveBeenCalled();
    });

    it('confirming cancels each running upload, keeps failed ones, and closes', async () => {
      const refs = fakeRefs({
        uploads: [
          upload({ localId: 'a' }),
          upload({ localId: 'b', name: 'b.mp4' }),
          upload({ localId: 'c', status: 'error', error: 'internal' }),
        ],
      });
      render(<Harness refs={refs} onOpenMedia={vi.fn()} />);
      fireEvent.click(sheetClose());
      const confirm = await screen.findByRole('dialog', { name: LEAVE });
      fireEvent.click(within(confirm).getByRole('button', { name: 'Sair e cancelar' }));
      await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('closed'));
      expect(refs.cancelUpload).toHaveBeenCalledTimes(2);
      expect(refs.cancelUpload).toHaveBeenCalledWith('a');
      expect(refs.cancelUpload).toHaveBeenCalledWith('b');
    });

    it('a sheet reopened after a failure still shows the error', async () => {
      const refs = fakeRefs({ uploads: [upload({ status: 'error', error: 'rate_limited' })] });
      render(<Harness refs={refs} onOpenMedia={vi.fn()} />);
      fireEvent.click(sheetClose());
      await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('closed'));
      expect(screen.queryByRole('alert')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'reabrir' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Muitas tentativas seguidas');
    });
  });

  describe('staff', () => {
    it('rows open, nothing else', async () => {
      const onOpenMedia = vi.fn();
      const image = refItem();
      const pdf = pdfItem();
      const refs = fakeRefs({ items: [image, pdf], canAdd: false });
      render(<Harness refs={refs} readOnly onOpenMedia={onOpenMedia} />);
      expect(screen.queryByRole('button', { name: 'Fotos e vídeos' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Arquivos' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Link' })).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: /briefing\.pdf/ }));
      expect(openInNewTab).toHaveBeenCalledWith('https://cdn.example.com/briefing.pdf');
      expect(screen.queryByRole('button', { name: 'Remover' })).toBeNull();
      expect(screen.queryByRole('button', { name: /nota/ })).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: /foto\.jpg/ }));
      await waitFor(() => expect(onOpenMedia).toHaveBeenCalledWith(image));
      expect(refs.remove).not.toHaveBeenCalled();
      expect(refs.updateNote).not.toHaveBeenCalled();
    });
  });
});
