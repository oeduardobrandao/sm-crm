import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigationType } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../services/materialRequests', async (orig) => ({
  ...(await orig<typeof import('../../../../services/materialRequests')>()),
  fetchMaterialRequests: vi.fn(),
}));
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubMaterial from '../../../../../../../packages/i18n/locales/pt/hubMaterial.json';
import { HubContext } from '../../../../HubContext';
import {
  fetchMaterialRequests,
  type HubMaterialRequest,
} from '../../../../services/materialRequests';
import { MaterialSegment } from '../MaterialSegment';

function Search() {
  return (
    <>
      <span data-testid="search">{useLocation().search}</span>
      <span data-testid="nav-type">{useNavigationType()}</span>
    </>
  );
}

function req(over: Partial<HubMaterialRequest> = {}): HubMaterialRequest {
  const labels = ['Vídeo do Dr. Paulo', 'Foto do consultório', 'Lista de exames'];
  const postId = over.post_id ?? 1;
  return {
    post_id: postId,
    titulo: 'Novembro Azul',
    tipo: 'carrossel',
    scheduled_at: '2026-11-14T15:00:00.000Z',
    platform: 'instagram',
    client_visible: false,
    files_by_item: {},
    request: {
      id: postId,
      post_id: postId,
      status: 'aberto',
      closed_by: null,
      closed_at: null,
      opened_at: '2026-11-01T10:00:00.000Z',
      items: labels.map((label, i) => ({
        id: postId * 10 + i,
        label,
        detail: null,
        position: i,
        file_count: i === 0 ? 2 : 0,
        done: i === 0,
      })),
    },
    ...over,
  };
}

function renderSegment(
  opts: { url?: string; readOnly?: boolean; onOpenRequest?: () => void } = {},
) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    token: 'tok',
    workspace: 'ws',
    bootstrap: {},
    readOnly: opts.readOnly === true,
  } as never;
  render(
    <QueryClientProvider client={qc}>
      <HubContext.Provider value={value}>
        <MemoryRouter initialEntries={[opts.url ?? '/?aba=material']}>
          <MaterialSegment onOpenRequest={opts.onOpenRequest} />
          <Search />
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

describe('MaterialSegment', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubMaterial', ptHubMaterial, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    vi.mocked(fetchMaterialRequests).mockReset().mockResolvedValue([req()]);
  });

  it('renders one group per request, in order, with progress, subtitle and item states', async () => {
    vi.mocked(fetchMaterialRequests).mockResolvedValue([
      req(),
      req({ post_id: 2, titulo: 'Dezembro', tipo: null, scheduled_at: null }),
    ]);
    renderSegment();
    const first = await screen.findByRole('list', { name: 'Novembro Azul' });
    const second = screen.getByRole('list', { name: 'Dezembro' });
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    expect(within(first).getByText('1 de 3 itens enviados')).toBeInTheDocument();
    const bar = within(first).getByRole('progressbar', { name: '1 de 3 itens' });
    expect(bar).toHaveAttribute('aria-valuenow', '1');
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '3');
    expect(bar).toHaveClass('hub-app-material__progress');
    expect((bar.firstElementChild as HTMLElement).style.width).toBe('33%');
    expect(within(first).getByText(/^Carrossel · /)).toBeInTheDocument();

    const items = within(first).getAllByRole('listitem');
    // progress, three items, send
    expect(items).toHaveLength(5);
    expect(items[1]).toHaveTextContent('Enviado: Vídeo do Dr. Paulo');
    expect(items[2]).toHaveTextContent('Pendente: Foto do consultório');
    expect(items[3]).toHaveTextContent('Pendente: Lista de exames');

    // No tipo and no date: only "Sem data".
    expect(within(second).getByText('Sem data')).toBeInTheDocument();
    expect(within(second).queryByText(/·/)).not.toBeInTheDocument();
  });

  it('tapping Enviar material pushes ?aba=material&pedido=', async () => {
    const onOpenRequest = vi.fn();
    renderSegment({ onOpenRequest });
    const list = await screen.findByRole('list', { name: 'Novembro Azul' });
    expect(screen.getByTestId('nav-type')).toHaveTextContent('POP');
    fireEvent.click(within(list).getByRole('button', { name: 'Enviar material' }));
    expect(onOpenRequest).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('search')).toHaveTextContent('?aba=material&pedido=1');
    // A push, not a replace: Back returns to the list.
    expect(screen.getByTestId('nav-type')).toHaveTextContent('PUSH');
  });

  it('staff sees Ver pedido, never Enviar material', async () => {
    renderSegment({ readOnly: true });
    const list = await screen.findByRole('list', { name: 'Novembro Azul' });
    expect(within(list).getByRole('button', { name: 'Ver pedido' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar material' })).not.toBeInTheDocument();
    fireEvent.click(within(list).getByRole('button', { name: 'Ver pedido' }));
    expect(screen.getByTestId('search')).toHaveTextContent('pedido=1');
    expect(screen.getByTestId('nav-type')).toHaveTextContent('PUSH');
  });

  it('shows the loading text while the list loads', async () => {
    vi.mocked(fetchMaterialRequests).mockReturnValue(new Promise(() => undefined));
    renderSegment();
    expect(await screen.findByRole('status')).toHaveTextContent('Carregando pedidos de material.');
  });

  it('shows the error text when the list fails to load', async () => {
    vi.mocked(fetchMaterialRequests).mockRejectedValue(new Error('boom'));
    renderSegment();
    expect(
      await screen.findByText('Não foi possível carregar os pedidos de material.'),
    ).toBeInTheDocument();
  });

  it('shows the empty text with no open request', async () => {
    vi.mocked(fetchMaterialRequests).mockResolvedValue([]);
    renderSegment();
    expect(await screen.findByText('Nenhum pedido de material no momento.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});
