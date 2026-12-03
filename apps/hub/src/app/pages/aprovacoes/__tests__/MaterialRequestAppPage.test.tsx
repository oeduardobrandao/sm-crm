import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const unsaved: boolean[] = [];
vi.mock('@mesaas/app-lifecycle', () => ({
  useUnsavedWork: (v: boolean) => {
    unsaved.push(v);
  },
  trackUnsavedWork: <T,>(p: T) => p,
}));
const toastFn = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast: toastFn }));
vi.mock('../../../ui/openExternal', () => ({ openInNewTab: vi.fn(), downloadFile: vi.fn() }));
vi.mock('../../../ui/HubMediaViewer', () => ({
  HubMediaViewer: ({ items }: { items: { id: number }[] }) => (
    <div data-testid="viewer">{`viewer ${items[0].id}`}</div>
  ),
}));
vi.mock('../../post/PostHistorySheet', () => ({
  PostHistorySheet: ({ open, post }: { open: boolean; post: { id: number } }) =>
    open ? <div data-testid="history">{`history ${post.id}`}</div> : null,
}));
vi.mock('../../../../services/postReferences', async (orig) => ({
  ...(await orig<typeof import('../../../../services/postReferences')>()),
  uploadPostReference: vi.fn(),
  removePostReference: vi.fn(),
  addPostReferenceLink: vi.fn(),
  fetchPostReferences: vi.fn(),
}));
vi.mock('../../../../services/materialRequests', async (orig) => ({
  ...(await orig<typeof import('../../../../services/materialRequests')>()),
  fetchMaterialRequests: vi.fn(),
  closeMaterialRequest: vi.fn(),
}));
vi.mock('../../../../api', async (orig) => ({
  ...(await orig<typeof import('../../../../api')>()),
  fetchPosts: vi.fn(),
}));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubMaterial from '../../../../../../../packages/i18n/locales/pt/hubMaterial.json';
import ptHubPosts from '../../../../../../../packages/i18n/locales/pt/hubPosts.json';
import { HubContext } from '../../../../HubContext';
import { makeReferenceItem } from '../../../../hooks/__tests__/postReferencesStub';
import { HUB_MATERIAL_KEY, HUB_POSTS_KEY, hubMaterialRequestsQuery } from '../../../../queries';
import {
  PostReferenceError,
  addPostReferenceLink,
  fetchPostReferences,
  removePostReference,
  uploadPostReference,
} from '../../../../services/postReferences';
import {
  closeMaterialRequest,
  fetchMaterialRequests,
  type HubMaterialRequest,
} from '../../../../services/materialRequests';
import { fetchPosts } from '../../../../api';
import type { ReferenceItem } from '../../../../types/postReferences';
import { MaterialRequestAppPage, MaterialRequestLoadError } from '../MaterialRequestAppPage';
import { AppChromeProvider, useAppChromeState } from '../../../ui/AppChromeContext';

const LABELS = ['Vídeo do Dr. Paulo', 'Foto do consultório', 'Lista de exames'];

function materialEntry(
  over: Partial<HubMaterialRequest> = {},
  done = [false, false, false],
): HubMaterialRequest {
  return {
    post_id: 7,
    titulo: 'Novembro Azul',
    tipo: 'carrossel',
    scheduled_at: '2026-11-14T15:00:00.000Z',
    platform: 'instagram',
    client_visible: false,
    files_by_item: {},
    request: {
      id: 1,
      post_id: 7,
      status: 'aberto',
      closed_by: null,
      closed_at: null,
      opened_at: '2026-11-01T10:00:00.000Z',
      items: LABELS.slice(0, done.length).map((label, i) => ({
        id: 10 + i,
        label,
        detail: i === 0 ? 'Até 1 minuto, olhando para a câmera.' : null,
        position: i,
        file_count: done[i] ? 1 : 0,
        done: done[i],
      })),
    },
    ...over,
  };
}

/** Stands in for the nav badge, which keeps the requests query observed in the app. */
function BadgeProbe() {
  useQuery(hubMaterialRequestsQuery('tok'));
  return null;
}

function setup(
  e: HubMaterialRequest,
  opts: { items?: ReferenceItem[]; closed?: boolean; back?: string } = {},
) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData([HUB_MATERIAL_KEY, 'tok'], [e]);
  const posts = {
    posts: [{ id: 7, titulo: 'Novembro Azul', status: 'enviado_cliente' }],
    postApprovals: [],
  };
  qc.setQueryData([HUB_POSTS_KEY, 'tok'], posts);
  vi.mocked(fetchPosts).mockResolvedValue(posts as never);
  vi.mocked(fetchPostReferences).mockResolvedValue({ can_add: false, items: opts.items ?? [] });
  const onDone = vi.fn();
  const invalidate = vi.spyOn(qc, 'invalidateQueries');
  const tree = (closed: boolean) => (
    <QueryClientProvider client={qc}>
      <HubContext.Provider
        value={{ token: 'tok', workspace: 'ws', bootstrap: {}, readOnly: false } as never}
      >
        <MemoryRouter
          initialEntries={[
            { pathname: '/ws/hub/tok/aprovacoes', state: opts.back ? { back: opts.back } : null },
          ]}
        >
          <BadgeProbe />
          <MaterialRequestAppPage entry={e} closed={closed} onDone={onDone} />
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>
  );
  const { rerender } = render(tree(opts.closed ?? false));
  return { qc, onDone, invalidate, setClosed: (c: boolean) => rerender(tree(c)) };
}

const group = (label: string) => screen.getByRole('list', { name: label });
const sendCell = (label: string) =>
  within(group(label)).getByRole('button', { name: `Enviar arquivo para ${label}` });

beforeAll(async () => {
  i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
  i18n.addResourceBundle('pt', 'hubMaterial', ptHubMaterial, true, true);
  i18n.addResourceBundle('pt', 'hubPosts', ptHubPosts, true, true);
  await i18n.changeLanguage('pt');
});
beforeEach(() => {
  unsaved.length = 0;
  toastFn.mockClear();
  vi.mocked(uploadPostReference).mockReset();
  vi.mocked(addPostReferenceLink).mockReset();
  vi.mocked(closeMaterialRequest).mockReset();
  vi.mocked(removePostReference).mockReset();
  vi.mocked(fetchMaterialRequests).mockReset().mockResolvedValue([]);
});

describe('MaterialRequestAppPage', () => {
  it('renders one group per item with its files, its uploads and Enviar', async () => {
    vi.mocked(uploadPostReference).mockReturnValue(new Promise(() => {}));
    setup(materialEntry({}, [true, false, false]), {
      items: [makeReferenceItem(5, { name: 'checkup.mov', material_item_id: 10 })],
    });
    for (const label of LABELS) expect(sendCell(label)).toBeEnabled();
    expect(await within(group(LABELS[0])).findByText('checkup.mov')).toBeInTheDocument();
    expect(screen.getByText('Até 1 minuto, olhando para a câmera.')).toBeInTheDocument();
    expect(within(group(LABELS[0])).getByText(/Enviado:/)).toBeInTheDocument();
    expect(within(group(LABELS[1])).getByText(/Pendente:/)).toBeInTheDocument();

    expect(unsaved).not.toContain(true);
    fireEvent.click(sendCell(LABELS[2]));
    const input = screen.getByTestId('reference-input-files');
    fireEvent.click(await screen.findByRole('button', { name: 'Arquivos' }));
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'lista.pdf', { type: 'application/pdf' })] },
    });
    expect(
      await within(group(LABELS[2])).findByRole('progressbar', { name: 'Envio de lista.pdf' }),
    ).toBeInTheDocument();
    // Leaving now aborts the upload with no question: the screen says so.
    expect(
      screen.getByText('Um envio ainda está em andamento. Sair e cancelar o envio?'),
    ).toBeInTheDocument();
    // The screen holds unsaved work while the upload runs (no sheet is open to hold it).
    expect(unsaved).toContain(true);
  });

  it('Enviar, then Fotos e vídeos, clicks the photo input inside the tap and uploads to that item', async () => {
    const item = makeReferenceItem(99, { material_item_id: 11 });
    vi.mocked(uploadPostReference).mockResolvedValue(item);
    const { invalidate } = setup(materialEntry());
    await waitFor(() => expect(fetchPostReferences).toHaveBeenCalled());
    const photos = screen.getByTestId('reference-input-photos') as HTMLInputElement;
    const click = vi.spyOn(photos, 'click');
    fireEvent.click(sendCell(LABELS[1]));
    fireEvent.click(await screen.findByRole('button', { name: 'Fotos e vídeos' }));
    // Same tap, no waiting: iOS drops a picker opened later.
    expect(click).toHaveBeenCalledTimes(1);
    fireEvent.change(photos, {
      target: { files: [new File(['x'], 'foto.jpg', { type: 'image/jpeg' })] },
    });
    await waitFor(() => expect(uploadPostReference).toHaveBeenCalled());
    expect(vi.mocked(uploadPostReference).mock.calls[0][1]).toBe(7);
    expect(vi.mocked(uploadPostReference).mock.calls[0][3]).toEqual(
      expect.objectContaining({ materialItemId: 11 }),
    );
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: [HUB_MATERIAL_KEY, 'tok'] }),
    );
  });

  it('sends a link to the item and maps post_not_pending to request_closed', async () => {
    vi.mocked(addPostReferenceLink).mockRejectedValue(new PostReferenceError('post_not_pending'));
    setup(materialEntry());
    await waitFor(() => expect(fetchPostReferences).toHaveBeenCalled());
    fireEvent.click(sendCell(LABELS[2]));
    fireEvent.click(await screen.findByRole('button', { name: 'Link' }));
    fireEvent.change(await screen.findByLabelText('Endereço'), {
      target: { value: 'exemplo.com.br/exames' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar link' }));
    expect(await screen.findByText('Este pedido foi encerrado pela equipe.')).toBeInTheDocument();
    expect(vi.mocked(addPostReferenceLink).mock.calls[0][2]).toEqual(
      expect.objectContaining({ materialItemId: 12 }),
    );
  });

  it('shows the header and the progress values', () => {
    setup(materialEntry({}, [true, false, false]));
    const head = screen.getByRole('list', { name: 'Novembro Azul' });
    expect(within(head).getByText('Aguardando material')).toBeInTheDocument();
    expect(within(head).getByText(/^Carrossel · Instagram · /)).toBeInTheDocument();
    expect(within(head).getByText('1 de 3 enviados')).toBeInTheDocument();
    expect(within(head).getByText('A equipe precisa de 3 itens')).toBeInTheDocument();
    const bar = within(head).getByRole('progressbar', { name: '1 de 3 itens' });
    expect(bar).toHaveAttribute('aria-valuenow', '1');
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '3');
    expect(bar).toHaveClass('hub-app-material__progress');
    expect((bar.firstElementChild as HTMLElement).style.width).toBe('33%');
    expect(screen.getByText('Fotos e PDFs até 25 MB, vídeos até 200 MB.')).toBeInTheDocument();
    expect(
      screen.getByText('Quando os 3 itens tiverem arquivo, a equipe é avisada. Não tem algum?'),
    ).toBeInTheDocument();
  });

  it('counts an item done as soon as its file is in the post list', async () => {
    setup(materialEntry(), {
      items: [makeReferenceItem(5, { material_item_id: 11 })],
    });
    expect(await screen.findByText('1 de 3 enviados')).toBeInTheDocument();
  });

  it('disables Enviar at the 10-file cap and explains why', async () => {
    const items = Array.from({ length: 10 }, (_, i) => makeReferenceItem(i + 1));
    setup(materialEntry({}, [true, false, false]), { items });
    expect(
      await screen.findByText(
        'Este post chegou ao limite de 10 arquivos. Envie o resto como link ou toque em Enviei o que tenho.',
      ),
    ).toBeInTheDocument();
    for (const label of LABELS) expect(sendCell(label)).toBeDisabled();
  });

  it('Enviei o que tenho: disabled with nothing done', () => {
    setup(materialEntry());
    expect(screen.getByRole('button', { name: 'Enviei o que tenho' })).toBeDisabled();
  });

  it('Enviei o que tenho: confirms, closes, toasts and leaves', async () => {
    vi.mocked(closeMaterialRequest).mockResolvedValue(undefined);
    const { invalidate, onDone } = setup(materialEntry({}, [true, false, false]));
    fireEvent.click(screen.getByRole('button', { name: 'Enviei o que tenho' }));
    expect(closeMaterialRequest).not.toHaveBeenCalled();
    expect(
      await screen.findByText('1 de 3 itens têm arquivo. A equipe segue com o que você enviou.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Avisar a equipe' }));
    await waitFor(() => expect(closeMaterialRequest).toHaveBeenCalledWith('tok', 7));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(toastFn).toHaveBeenCalledWith('Pronto. A equipe foi avisada.');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [HUB_MATERIAL_KEY, 'tok'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['hub-post-references', 7] });
  });

  it('request_closed on close shows the error and rereads the requests', async () => {
    vi.mocked(closeMaterialRequest).mockRejectedValue(new PostReferenceError('request_closed'));
    const { onDone } = setup(materialEntry({}, [true, false, false]));
    const before = vi.mocked(fetchMaterialRequests).mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Enviei o que tenho' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Avisar a equipe' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Este pedido foi encerrado pela equipe.',
    );
    await waitFor(() =>
      expect(vi.mocked(fetchMaterialRequests).mock.calls.length).toBeGreaterThan(before),
    );
    expect(onDone).not.toHaveBeenCalled();
    expect(toastFn).not.toHaveBeenCalled();
  });

  it('a post still in production: the note, and no Ver post or history', () => {
    setup(materialEntry({ client_visible: false }));
    expect(
      screen.getByText(
        'Este post ainda está em produção. A arte e a legenda aparecem aqui quando a equipe enviar o post para a sua aprovação.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ver post' })).not.toBeInTheDocument();
    expect(screen.queryByText('Comentários e histórico')).not.toBeInTheDocument();
  });

  it('a client-visible post: Ver post and the history sheet', async () => {
    setup(materialEntry({ client_visible: true }));
    expect(screen.queryByText('Este post ainda está em produção', { exact: false })).toBeNull();
    expect(screen.getByRole('link', { name: 'Ver post' })).toHaveAttribute(
      'href',
      expect.stringMatching(/\/ws\/hub\/.+\/postagens\/7$/),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Comentários e histórico' }));
    expect(await screen.findByTestId('history')).toHaveTextContent('history 7');
  });

  it.each(['aprovacoes/7', 'postagens/7'])(
    'opened from the post (back %s): no Ver post, the history stays',
    (back) => {
      setup(materialEntry({ client_visible: true }), { back });
      expect(screen.queryByRole('link', { name: 'Ver post' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Comentários e histórico' })).toBeInTheDocument();
    },
  );

  it.each(['aprovacoes?aba=material', 'postagens/8', 'mensagens'])(
    'opened from elsewhere (back %s): Ver post shows',
    (back) => {
      setup(materialEntry({ client_visible: true }), { back });
      expect(screen.getByRole('link', { name: 'Ver post' })).toBeInTheDocument();
    },
  );

  it('a failed remove still rereads the requests', async () => {
    vi.mocked(removePostReference).mockRejectedValue(new PostReferenceError('locked'));
    setup(materialEntry({}, [true, false, false]), {
      items: [makeReferenceItem(5, { name: 'checkup.jpg', material_item_id: 10 })],
    });
    fireEvent.click(await within(group(LABELS[0])).findByRole('button', { name: /checkup\.jpg/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remover' }));
    expect(await screen.findByText('A equipe deixa de ver este arquivo.')).toBeInTheDocument();
    const before = vi.mocked(fetchMaterialRequests).mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Remover' }));
    await waitFor(() => expect(toastFn.error).toHaveBeenCalled());
    await waitFor(() =>
      expect(vi.mocked(fetchMaterialRequests).mock.calls.length).toBeGreaterThan(before),
    );
  });

  it('a file: Abrir closes the action sheet, then opens the viewer', async () => {
    setup(materialEntry({}, [true, false, false]), {
      items: [makeReferenceItem(5, { name: 'checkup.jpg', material_item_id: 10 })],
    });
    fireEvent.click(await within(group(LABELS[0])).findByRole('button', { name: /checkup\.jpg/ }));
    expect(await screen.findByRole('button', { name: 'Remover' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir checkup.jpg' }));
    expect(await screen.findByTestId('viewer')).toHaveTextContent('viewer 5');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remover' })).toBeNull());
  });

  // Review Focus 4: an item uploaded, then the request closed by the agency.
  it('closed while uploading: the upload ends as request_closed, files lock, the bar gives way', async () => {
    let reject!: (e: unknown) => void;
    vi.mocked(uploadPostReference).mockReturnValue(
      new Promise((_, r) => {
        reject = r;
      }),
    );
    const { setClosed } = setup(materialEntry({}, [true, false, false]), {
      items: [
        makeReferenceItem(5, { name: 'checkup.jpg', material_item_id: 10, can_remove: true }),
      ],
    });
    await within(group(LABELS[0])).findByText('checkup.jpg');
    fireEvent.click(sendCell(LABELS[2]));
    const input = screen.getByTestId('reference-input-files');
    fireEvent.click(await screen.findByRole('button', { name: 'Arquivos' }));
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'lista.pdf', { type: 'application/pdf' })] },
    });
    await waitFor(() => expect(uploadPostReference).toHaveBeenCalled());

    // The refetch dropped the request; the host keeps the sticky entry, marked closed.
    setClosed(true);
    reject(new PostReferenceError('post_not_pending'));

    const last = group(LABELS[2]);
    expect(
      await within(last).findByText('Este pedido foi encerrado pela equipe.'),
    ).toBeInTheDocument();
    // Retrying cannot reopen the request: only Descartar.
    expect(within(last).queryByRole('button', { name: 'Tentar novamente' })).toBeNull();
    expect(within(last).getByRole('button', { name: 'Descartar' })).toBeInTheDocument();

    // The screen never goes blank: header, every item, closed note instead of the bar.
    expect(screen.getByText('Material enviado')).toBeInTheDocument();
    for (const label of LABELS) expect(sendCell(label)).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Enviei o que tenho' })).toBeNull();
    expect(
      screen
        .getAllByRole('status')
        .some((n) => n.textContent === 'Este pedido foi encerrado pela equipe.'),
    ).toBe(true);
    expect(screen.queryByText('Fotos e PDFs até 25 MB, vídeos até 200 MB.')).toBeNull();

    // A removable file loses remove and note: the tap opens it.
    fireEvent.click(within(group(LABELS[0])).getByRole('button', { name: /checkup\.jpg/ }));
    expect(await screen.findByTestId('viewer')).toHaveTextContent('viewer 5');
    expect(screen.queryByRole('button', { name: 'Remover' })).toBeNull();
  });

  it('closed with every item done reads Tudo enviado', () => {
    setup(materialEntry({}, [true, true, true]), { closed: true });
    expect(screen.getByRole('status')).toHaveTextContent('Tudo enviado. A equipe foi avisada.');
  });
});

describe('MaterialRequestLoadError', () => {
  function Probe() {
    const c = useAppChromeState();
    return <span data-testid="chrome">{`${c.title ?? ''}|${String(!!c.hideTabBar)}`}</span>;
  }

  it('sets the pushed chrome and retries from its cell', () => {
    const onRetry = vi.fn();
    render(
      <AppChromeProvider>
        <Probe />
        <MaterialRequestLoadError onRetry={onRetry} />
      </AppChromeProvider>,
    );
    expect(screen.getByTestId('chrome')).toHaveTextContent('Pedido de material|true');
    fireEvent.click(
      screen.getByRole('button', { name: /Não foi possível carregar o pedido de material/ }),
    );
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Tentar novamente')).toBeInTheDocument();
  });
});
