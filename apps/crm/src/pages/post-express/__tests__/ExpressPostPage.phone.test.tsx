// Post Express no celular (PLAN F4.5). jsdom responde false a todo matchMedia, então
// useIsDesktop(768) é false e a página renderiza o ramo do celular sem mock.
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => vi.fn() };
});

// As ações do cabeçalho (ajuda + sino) precisam da KB e das notificações; as suítes
// delas cobrem isso.
vi.mock('@/components/layout/PhoneShellHeader', () => ({
  PhoneShellActions: () => <div data-testid="shell-actions" />,
}));

vi.mock('../../../store', () => ({
  getClientes: vi.fn(),
  createAvulsoPost: vi.fn(),
  updateWorkflowPost: vi.fn(),
  removeWorkflowPost: vi.fn(),
  getHubToken: vi.fn(),
  addPostDestination: vi.fn(),
  removePostDestination: vi.fn(),
  getPostTargets: vi.fn(),
}));

vi.mock('../../../services/instagram', () => ({
  publishInstagramPostNow: vi.fn(),
}));

vi.mock('../../../services/tiktok', async () => {
  const actual = await vi.importActual<typeof import('../../../services/tiktok')>(
    '../../../services/tiktok',
  );
  return { ...actual, publishTikTokPostNow: vi.fn() };
});

// The real panel talks to TikTok; this one reports readiness on a click.
vi.mock('../../entregas/components/TikTokSettingsPanel', () => ({
  TikTokSettingsPanel: ({
    onReadinessChange,
    layout,
  }: {
    onReadinessChange?: (r: { complete: boolean; reason?: string }) => void;
    layout?: string;
  }) => (
    <div data-testid="tiktok-panel" data-layout={layout}>
      <button type="button" onClick={() => onReadinessChange?.({ complete: true })}>
        Completar TikTok
      </button>
    </div>
  ),
}));

vi.mock('../../../hooks/useWorkspaceLimits', () => ({
  useWorkspaceLimits: vi.fn(),
}));

const { db } = vi.hoisted(() => ({
  db: {
    igClients: [] as { client_id: number }[],
    ttClients: [] as { client_id: number }[],
    igAccount: null as Record<string, unknown> | null,
    ttAccount: null as Record<string, unknown> | null,
    igError: false,
    ttError: false,
    postStatus: 'aprovado_cliente' as string | null,
  },
}));
// Table-aware: list reads await the query, single reads end in maybeSingle().
vi.mock('../../../lib/supabase', () => {
  const list = (table: string) =>
    table === 'instagram_accounts' ? db.igClients : table === 'tiktok_accounts' ? db.ttClients : [];
  const single = (table: string) =>
    table === 'instagram_accounts'
      ? db.igAccount
      : table === 'tiktok_accounts'
        ? db.ttAccount
        : { status: db.postStatus };
  return {
    supabase: {
      from: vi.fn((table: string) => {
        const q: Record<string, unknown> = {};
        q.select = () => q;
        q.eq = () => q;
        q.maybeSingle = async () =>
          (table === 'instagram_accounts' && db.igError) ||
          (table === 'tiktok_accounts' && db.ttError)
            ? { data: null, error: { message: 'leitura falhou' } }
            : { data: single(table), error: null };
        q.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
          Promise.resolve({ data: list(table) }).then(res, rej);
        return q;
      }),
    },
  };
});

const { galleryProps, VIDEOS } = vi.hoisted(() => {
  const video = (id: number, width?: number, height?: number) => ({
    id,
    kind: 'video',
    url: 'clip.mp4',
    original_filename: 'clip.mp4',
    width,
    height,
  });
  return {
    galleryProps: { current: null as Record<string, unknown> | null },
    VIDEOS: {
      'Simulate 16:9 video': video(2, 1920, 1080),
      'Simulate 9:16 video': video(3, 1080, 1920),
      'Simulate square video': video(4, 1080, 1080),
      'Simulate video without dimensions': video(5),
    },
  };
});
vi.mock('../../entregas/components/PostMediaGallery', () => ({
  PostMediaGallery: (props: { onChange?: (m: unknown[]) => void; variant?: string }) => {
    galleryProps.current = props;
    return (
      <div data-testid="media-gallery" data-variant={props.variant}>
        <button
          type="button"
          onClick={() =>
            props.onChange?.([
              { id: 1, kind: 'image', url: 'test.jpg', original_filename: 'test.jpg' },
            ])
          }
        >
          Simulate Upload
        </button>
        {Object.entries(VIDEOS).map(([label, media]) => (
          <button key={label} type="button" onClick={() => props.onChange?.([media])}>
            {label}
          </button>
        ))}
      </div>
    );
  },
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import ExpressPostPage from '../ExpressPostPage';
import {
  getClientes,
  createAvulsoPost,
  updateWorkflowPost,
  removeWorkflowPost,
  getHubToken,
  addPostDestination,
  removePostDestination,
} from '../../../store';
import { publishInstagramPostNow } from '../../../services/instagram';
import { publishTikTokPostNow } from '../../../services/tiktok';
import { useWorkspaceLimits } from '../../../hooks/useWorkspaceLimits';
import { toast } from 'sonner';

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        <ExpressPostPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const FUTURE = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

const cliente = (id: number, nome: string) => ({
  id,
  nome,
  sigla: nome.slice(0, 2),
  cor: '#000',
  plano: 'pro',
  email: '',
  telefone: '',
  status: 'ativo' as const,
  valor_mensal: 100,
});

const okAccount = {
  id: 9,
  username: 'clienta',
  profile_picture_url: null,
  authorization_status: 'active',
  token_expires_at: FUTURE,
  permissions: ['instagram_business_content_publish'],
};

const okTtAccount = {
  id: 'tt1',
  username: 'clienta_tt',
  display_name: 'Clienta TT',
  avatar_url: null,
  authorization_status: 'active',
};

const limits = (feature_hub_portal: boolean, feature_tiktok = false) => ({
  limits: null,
  features: { feature_hub_portal, feature_tiktok } as never,
  planName: 'pro',
  isLoading: false,
  isUnlimited: false,
});

beforeEach(() => {
  vi.clearAllMocks();
  galleryProps.current = null;
  db.igClients = [{ client_id: 1 }, { client_id: 2 }];
  db.ttClients = [];
  db.igAccount = okAccount;
  db.ttAccount = null;
  db.igError = false;
  db.ttError = false;
  db.postStatus = 'aprovado_cliente';
  vi.mocked(getClientes).mockResolvedValue([cliente(1, 'Client A'), cliente(2, 'Client B')]);
  vi.mocked(useWorkspaceLimits).mockReturnValue(limits(true));
  vi.mocked(getHubToken).mockResolvedValue({
    id: 't1',
    token: 'tok-1',
    is_active: true,
    expires_at: FUTURE,
  });
  vi.mocked(createAvulsoPost).mockResolvedValue({
    id: 30,
    workflow_id: null,
    cliente_id: 1,
    titulo: 'Post Express',
    conteudo: null,
    conteudo_plain: '',
    tipo: 'feed',
    ordem: 0,
    status: 'rascunho',
    is_express: true,
    conta_id: 'conta-1',
  });
  vi.mocked(addPostDestination).mockResolvedValue(undefined as never);
  vi.mocked(removePostDestination).mockResolvedValue(undefined as never);
  vi.mocked(removeWorkflowPost).mockResolvedValue(undefined);
  vi.mocked(updateWorkflowPost).mockResolvedValue({} as never);
});

async function pickClientA() {
  await waitFor(() => expect(screen.getByTestId('express-client')).toBeEnabled());
  fireEvent.click(screen.getByTestId('express-client'));
  const sheet = screen.getByRole('dialog', { name: 'Cliente' });
  fireEvent.click(within(sheet).getByRole('button', { name: /Client A/ }));
  await waitFor(() => expect(screen.getByTestId('media-gallery')).toBeInTheDocument());
}

describe('ExpressPostPage no celular', () => {
  it('mostra o cabeçalho de página com o Formato segmentado, sem cabeçalho de desktop', async () => {
    const { container } = renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Post Express' })).toBeInTheDocument();
    expect(screen.getByText('Publique rapidamente no Instagram')).toBeInTheDocument();
    expect(container.querySelector('.phone-large-title')).not.toBeNull();
    expect(container.querySelector('.header')).toBeNull();
    const format = screen.getByRole('radiogroup', { name: 'Formato' });
    expect(within(format).getByRole('radio', { name: 'Publicação' })).toBeChecked();
    expect(within(format).getByRole('radio', { name: 'Stories' })).not.toBeChecked();
    // Nada do desktop: nem select nativo nem o passo a passo.
    expect(container.querySelector('select')).toBeNull();
    expect(screen.queryByText(/Etapa 1/)).toBeNull();
    expect(screen.getByTestId('express-submit')).toBeDisabled();
    expect(screen.getByTestId('express-submit')).toHaveTextContent('Publicar agora');
  });

  it('Cliente abre o seletor; escolher cria o rascunho e mostra a galeria no formato do celular', async () => {
    renderPage();
    await pickClientA();
    expect(createAvulsoPost).toHaveBeenCalledWith({
      cliente_id: 1,
      titulo: expect.stringContaining('Post Express - Client A - '),
      tipo: 'feed',
      is_express: true,
    });
    expect(screen.getByTestId('media-gallery')).toHaveAttribute('data-variant', 'phone');
    expect(galleryProps.current).toMatchObject({ variant: 'phone', postId: 30, maxFiles: 1 });
    expect(await screen.findByText('@clienta')).toBeInTheDocument();
    expect(screen.getByTestId('express-client')).toHaveTextContent('Client A');
  });

  it('Stories esconde a legenda e libera o envio sem legenda', async () => {
    renderPage();
    await pickClientA();
    expect(screen.getByRole('textbox', { name: 'Legenda' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Stories' }));
    expect(screen.queryByRole('textbox', { name: 'Legenda' })).toBeNull();
    expect(screen.getByText('Stories não usam legenda.')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Simulate Upload'));
    expect(screen.getByTestId('express-submit')).toBeEnabled();
    expect(screen.getByTestId('express-submit')).toHaveTextContent('Publicar Stories');
  });

  it('a legenda mostra o contador e Preview abre a prévia numa folha', async () => {
    renderPage();
    await pickClientA();
    fireEvent.change(screen.getByRole('textbox', { name: 'Legenda' }), {
      target: { value: 'Blend de outono' },
    });
    expect(screen.getByText('15 / 2.200')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: /Preview/ }));
    const sheet = screen.getByRole('dialog', { name: 'Preview' });
    expect(within(sheet).getAllByText('@clienta').length).toBeGreaterThan(0);
    expect(within(sheet).getByText(/Blend de outono/)).toBeInTheDocument();
  });

  it('publicar: confirma numa folha que mostra o progresso até concluir', async () => {
    let finish!: (v: { status: string }) => void;
    vi.mocked(publishInstagramPostNow).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }) as never,
    );
    renderPage();
    await pickClientA();
    fireEvent.click(screen.getByText('Simulate Upload'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Legenda' }), {
      target: { value: 'legenda' },
    });
    fireEvent.click(screen.getByTestId('express-submit'));

    const sheet = screen.getByRole('dialog', { name: 'Publicar agora?' });
    expect(within(sheet).getByText(/Esta ação não pode ser desfeita/)).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Publicar' }));

    expect(await screen.findByRole('dialog', { name: 'Publicando…' })).toBeInTheDocument();
    const rows = within(screen.getByRole('status')).getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('Instagram');
    // Durante a publicação não há como fechar a folha.
    expect(screen.queryByRole('button', { name: 'Fechar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull();
    await waitFor(() => expect(publishInstagramPostNow).toHaveBeenCalledWith(30));
    expect(updateWorkflowPost).toHaveBeenCalledWith(
      30,
      expect.objectContaining({ status: 'aprovado_cliente', ig_caption: 'legenda', tipo: 'feed' }),
    );

    finish({ status: 'postado' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3000 });
    expect(toast.success).toHaveBeenCalled();
  });

  it('falha no Instagram: a folha mostra o resultado com Fechar e fechar recomeça', async () => {
    // The status read after the failure is not aprovado_cliente: the post went out to fail.
    vi.mocked(publishInstagramPostNow).mockRejectedValue(new Error('Mídia recusada'));
    db.postStatus = 'falha_publicacao';
    renderPage();
    await pickClientA();
    fireEvent.click(screen.getByText('Simulate Upload'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Legenda' }), {
      target: { value: 'legenda' },
    });
    fireEvent.click(screen.getByTestId('express-submit'));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Publicar agora?' })).getByRole('button', {
        name: 'Publicar',
      }),
    );

    const sheet = await screen.findByRole('dialog', { name: 'Instagram: Mídia recusada' });
    expect(within(sheet).queryByText(/Esta ação não pode ser desfeita/)).toBeNull();
    expect(within(sheet).getByRole('listitem')).toHaveTextContent(/Instagram.*Falhou/);
    expect(within(sheet).queryByRole('button', { name: 'Publicar' })).toBeNull();
    const close = within(sheet).getAllByRole('button', { name: 'Fechar' });
    expect(close).toHaveLength(1);
    fireEvent.click(close[0]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByTestId('express-client')).not.toHaveTextContent('Client A');
  });

  it('Cancelar fecha a confirmação sem publicar', async () => {
    renderPage();
    await pickClientA();
    fireEvent.click(screen.getByText('Simulate Upload'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Legenda' }), {
      target: { value: 'legenda' },
    });
    fireEvent.click(screen.getByTestId('express-submit'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(publishInstagramPostNow).not.toHaveBeenCalled();
    expect(updateWorkflowPost).not.toHaveBeenCalled();
  });

  it('aprovação do cliente: Envio segmentado, link do portal ativo e envio sem publicar', async () => {
    renderPage();
    await pickClientA();
    fireEvent.click(screen.getByText('Simulate Upload'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Legenda' }), {
      target: { value: 'legenda' },
    });
    const send = screen.getByRole('radiogroup', { name: 'Modo de envio' });
    fireEvent.click(within(send).getByRole('radio', { name: 'Aprovação do cliente' }));
    expect(await screen.findByText('Link do portal ativo para este cliente')).toBeInTheDocument();
    const submit = screen.getByTestId('express-submit');
    await waitFor(() => expect(submit).toBeEnabled());
    expect(submit).toHaveTextContent('Enviar para aprovação');

    fireEvent.click(submit);
    const sheet = screen.getByRole('dialog', { name: 'Enviar para aprovação?' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Enviar' }));
    await waitFor(() =>
      expect(updateWorkflowPost).toHaveBeenCalledWith(
        30,
        expect.objectContaining({ status: 'enviado_cliente', ig_caption: 'legenda' }),
      ),
    );
    expect(publishInstagramPostNow).not.toHaveBeenCalled();
  });

  it('sem link ativo do portal: aviso visível com Configurar portal e envio bloqueado', async () => {
    vi.mocked(getHubToken).mockResolvedValue(null);
    renderPage();
    await pickClientA();
    fireEvent.click(screen.getByText('Simulate Upload'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Legenda' }), {
      target: { value: 'legenda' },
    });
    fireEvent.click(screen.getByRole('radio', { name: 'Aprovação do cliente' }));
    expect(await screen.findByText(/não tem um link ativo do portal/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Configurar portal' })).toHaveAttribute(
      'href',
      '/clientes/1',
    );
    expect(screen.getByTestId('express-submit')).toBeDisabled();
  });

  it('sem o portal no plano, o Envio segmentado não aparece', async () => {
    vi.mocked(useWorkspaceLimits).mockReturnValue(limits(false));
    renderPage();
    await waitFor(() => expect(screen.getByTestId('express-client')).toBeEnabled());
    expect(screen.queryByRole('radiogroup', { name: 'Modo de envio' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Aprovação do cliente' })).toBeNull();
  });

  it('token revogado: aviso visível no rodapé do Cliente com o link Reconectar', async () => {
    db.igAccount = { ...okAccount, authorization_status: 'revoked' };
    renderPage();
    await pickClientA();
    expect(await screen.findByText(/Token do Instagram foi revogado/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Reconectar' })).toHaveAttribute(
      'href',
      '/clientes/1/redes-sociais',
    );
    fireEvent.click(screen.getByText('Simulate Upload'));
    expect(screen.getByTestId('express-submit')).toBeDisabled();
  });

  it('sem cliente com Instagram: aviso e atalho Conectar conta', async () => {
    db.igClients = [];
    renderPage();
    expect(
      await screen.findByText(
        'Nenhum cliente com Instagram conectado. Conecte o Instagram de um cliente para começar a publicar.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Conectar conta/ })).toHaveAttribute(
      'href',
      '/clientes',
    );
    expect(screen.getByTestId('express-client')).toBeDisabled();
  });
});

describe('ExpressPostPage no celular com TikTok', () => {
  beforeEach(() => {
    vi.mocked(useWorkspaceLimits).mockReturnValue(limits(true, true));
  });

  function both() {
    db.ttClients = [{ client_id: 1 }];
    db.ttAccount = okTtAccount;
  }

  function tiktokOnly() {
    db.igClients = [];
    db.igAccount = null;
    db.ttClients = [{ client_id: 1 }];
    db.ttAccount = okTtAccount;
  }

  function fillPost() {
    fireEvent.click(screen.getByText('Simulate Upload'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Legenda' }), {
      target: { value: 'legenda' },
    });
  }

  async function turnTikTokOn() {
    const tt = await screen.findByRole('switch', { name: 'TikTok' });
    await waitFor(() => expect(tt).toBeEnabled());
    fireEvent.click(tt);
    await waitFor(() =>
      expect(addPostDestination).toHaveBeenCalledWith(
        expect.objectContaining({ postId: 30, platform: 'tiktok' }),
      ),
    );
    await waitFor(() => expect(screen.getByRole('switch', { name: 'TikTok' })).toBeEnabled());
  }

  it('destination switches render for an IG+TikTok client', async () => {
    both();
    renderPage();
    await pickClientA();
    const group = (await screen.findByRole('heading', { name: 'Destinos' })).closest('section')!;
    const ig = within(group).getByRole('switch', { name: 'Instagram' });
    const tt = within(group).getByRole('switch', { name: 'TikTok' });
    expect(ig).toHaveAttribute('aria-checked', 'true');
    expect(tt).toHaveAttribute('aria-checked', 'false');
    // The only chosen destination can't be turned off.
    await waitFor(() => expect(ig).toBeDisabled());
    expect(within(group).getByText('@clienta')).toBeInTheDocument();
    expect(within(group).getByText('Clienta TT')).toBeInTheDocument();
    expect(screen.queryByTestId('tiktok-panel')).toBeNull();

    await turnTikTokOn();
    expect(screen.getByRole('switch', { name: 'TikTok' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Instagram' })).toBeEnabled();
    const panel = screen.getByTestId('tiktok-panel');
    expect(panel).toHaveAttribute('data-layout', 'phone');
    expect(panel.closest('section')).toHaveTextContent(/^TikTok/);
    // Instagram stays chosen: its preview stays.
    expect(screen.getByRole('button', { name: /Preview/ })).toBeInTheDocument();
  });

  it('hides Destinos with a single destination and keeps the account on the client row', async () => {
    renderPage();
    await pickClientA();
    expect(await screen.findByText('@clienta')).toBeInTheDocument();
    expect(screen.queryByText('Stories só no Instagram')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Destinos' })).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('Stories disables the TikTok switch', async () => {
    both();
    renderPage();
    await pickClientA();
    await turnTikTokOn();
    fireEvent.click(screen.getByRole('radio', { name: 'Stories' }));
    await waitFor(() => expect(removePostDestination).toHaveBeenCalledWith(30, 'tiktok'));
    const tt = screen.getByRole('switch', { name: 'TikTok' });
    expect(tt).toHaveAttribute('aria-checked', 'false');
    expect(tt).toBeDisabled();
    expect(screen.getByText('Stories não são suportados no TikTok')).toBeInTheDocument();
    expect(screen.queryByTestId('tiktok-panel')).toBeNull();
  });

  it('TikTok-only client: no preview, the account on the client row, Stories disabled', async () => {
    tiktokOnly();
    renderPage();
    await pickClientA();
    await waitFor(() => expect(removePostDestination).toHaveBeenCalledWith(30, 'instagram'));
    expect(screen.getByTestId('tiktok-panel')).toBeInTheDocument();
    expect(screen.getByTestId('express-client')).toHaveTextContent('Clienta TT');
    expect(screen.queryByRole('button', { name: /Preview/ })).toBeNull();
    expect(screen.getByRole('radio', { name: 'Stories' })).toBeDisabled();
    expect(screen.getByText('Stories só no Instagram')).toBeInTheDocument();
  });

  it('declaration in bottom bar when TikTok is chosen', async () => {
    both();
    renderPage();
    await pickClientA();
    expect(screen.queryByTestId('tiktok-posting-declaration')).toBeNull();
    await turnTikTokOn();
    const declaration = screen.getByTestId('tiktok-posting-declaration');
    const bar = screen.getByTestId('express-submit').closest('.phone-bottom-bar')!;
    expect(bar.contains(declaration)).toBe(true);
  });

  it('confirm sheet shows progress rows while publishing', async () => {
    both();
    let finishIg!: (v: { status: string }) => void;
    vi.mocked(publishInstagramPostNow).mockReturnValue(
      new Promise((resolve) => {
        finishIg = resolve;
      }) as never,
    );
    vi.mocked(publishTikTokPostNow).mockResolvedValue({ ok: true, status: 'publicando' });
    renderPage();
    await pickClientA();
    await turnTikTokOn();
    fillPost();
    fireEvent.click(screen.getByRole('button', { name: 'Completar TikTok' }));
    const submit = screen.getByTestId('express-submit');
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);

    const sheet = screen.getByRole('dialog', { name: 'Publicar agora?' });
    expect(
      within(sheet).getByText(/publicado imediatamente no Instagram e no TikTok\./),
    ).toBeTruthy();
    const chips = within(sheet).getByRole('list', { name: 'Destinos' });
    expect(
      within(chips)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Instagram', 'TikTok']);
    expect(within(sheet).getByTestId('tiktok-posting-declaration')).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Publicar' }));

    const publishing = await screen.findByRole('dialog', { name: 'Publicando…' });
    const rows = within(within(publishing).getByRole('status')).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    await waitFor(() => expect(rows[0]).toHaveTextContent(/Instagram.*Publicando/));
    expect(rows[1]).toHaveTextContent(/TikTok.*Aguardando/);
    expect(within(publishing).queryByRole('list', { name: 'Destinos' })).toBeNull();
    expect(within(publishing).queryByTestId('tiktok-posting-declaration')).toBeNull();

    finishIg({ status: 'postado' });
    await waitFor(() => expect(publishTikTokPostNow).toHaveBeenCalledWith(30));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3000 });
    expect(toast.success).toHaveBeenCalledWith(
      'Post publicado no Instagram e no TikTok!',
      expect.anything(),
    );
  });

  it('TikTok queued: the sheet stays with Fechar and closing starts over', async () => {
    both();
    vi.mocked(publishInstagramPostNow).mockResolvedValue({ status: 'postado' } as never);
    vi.mocked(publishTikTokPostNow).mockRejectedValue(new Error('rede'));
    renderPage();
    await pickClientA();
    await turnTikTokOn();
    fillPost();
    fireEvent.click(screen.getByRole('button', { name: 'Completar TikTok' }));
    const submit = screen.getByTestId('express-submit');
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Publicar agora?' })).getByRole('button', {
        name: 'Publicar',
      }),
    );

    const sheet = await screen.findByRole('dialog', {
      name: 'Instagram publicado. O TikTok sai em instantes; acompanhe em Entregas.',
    });
    const rows = within(sheet).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent(/Instagram.*Publicado/);
    expect(rows[1]).toHaveTextContent(/TikTok.*Na fila/);
    await new Promise((r) => setTimeout(r, 700));
    expect(screen.getByRole('dialog')).toBeTruthy();
    const close = within(sheet).getAllByRole('button', { name: 'Fechar' });
    expect(close).toHaveLength(1);
    fireEvent.click(close[0]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByTestId('express-client')).not.toHaveTextContent('Client A');
  });

  it('TikTok failed: the sheet shows the final rows with Fechar and closing starts over', async () => {
    both();
    db.postStatus = 'falha_publicacao';
    vi.mocked(publishInstagramPostNow).mockResolvedValue({ status: 'postado' } as never);
    vi.mocked(publishTikTokPostNow).mockRejectedValue(new Error('Vídeo curto demais.'));
    renderPage();
    await pickClientA();
    await turnTikTokOn();
    fillPost();
    fireEvent.click(screen.getByRole('button', { name: 'Completar TikTok' }));
    const submit = screen.getByTestId('express-submit');
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Publicar agora?' })).getByRole('button', {
        name: 'Publicar',
      }),
    );

    const sheet = await screen.findByRole('dialog', { name: 'TikTok: Vídeo curto demais.' });
    expect(
      within(sheet).getByText('O Instagram foi publicado. Reenvie o TikTok em Entregas.'),
    ).toBeInTheDocument();
    const rows = within(sheet).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent(/Instagram.*Publicado/);
    expect(rows[1]).toHaveTextContent(/TikTok.*Falhou/);
    const close = within(sheet).getAllByRole('button', { name: 'Fechar' });
    expect(close).toHaveLength(1);
    expect(toast.error).toHaveBeenCalledWith('TikTok: Vídeo curto demais.', expect.anything());
    fireEvent.click(close[0]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByTestId('express-client')).not.toHaveTextContent('Client A');
  });

  it('Stories stays disabled for a TikTok-only client when its Instagram read fails', async () => {
    tiktokOnly();
    db.igError = true;
    renderPage();
    await pickClientA();
    await screen.findByRole('alert');
    expect(screen.getByRole('radio', { name: 'Stories' })).toBeDisabled();
  });

  it('choosing Stories before the client keeps Stories once an Instagram client loads', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByTestId('express-client')).toBeEnabled());
    fireEvent.click(screen.getByRole('radio', { name: 'Stories' }));
    await pickClientA();
    expect(await screen.findByText('@clienta')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Stories' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Stories' })).toBeEnabled();
  });

  it('a failed account read shows an error with Tentar novamente that refetches it', async () => {
    both();
    db.ttError = true;
    renderPage();
    await pickClientA();
    const error = await screen.findByText('Não foi possível carregar as contas do cliente.');
    expect(error.closest('[role="alert"]')).not.toBeNull();
    expect(addPostDestination).not.toHaveBeenCalled();

    db.ttError = false;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() =>
      expect(screen.queryByText('Não foi possível carregar as contas do cliente.')).toBeNull(),
    );
    expect(await screen.findByRole('switch', { name: 'TikTok' })).toBeInTheDocument();
    fillPost();
    await waitFor(() => expect(screen.getByTestId('express-submit')).toBeEnabled());
  });
});

describe('ExpressPostPage no celular: orientação do vídeo', () => {
  it('um vídeo 16:9 vira "Vídeo horizontal" no chip, na galeria e no envio', async () => {
    renderPage();
    await pickClientA();
    fireEvent.click(screen.getByText('Simulate 16:9 video'));
    expect(screen.getByText('Vídeo horizontal')).toBeInTheDocument();
    expect(galleryProps.current?.videoFormat).toStrictEqual({
      formato: 'video_horizontal',
      reelsNote: true,
    });

    fireEvent.change(screen.getByRole('textbox', { name: 'Legenda' }), {
      target: { value: 'legenda' },
    });
    const send = screen.getByRole('radiogroup', { name: 'Modo de envio' });
    fireEvent.click(within(send).getByRole('radio', { name: 'Aprovação do cliente' }));
    const submit = screen.getByTestId('express-submit');
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    const sheet = screen.getByRole('dialog', { name: 'Enviar para aprovação?' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Enviar' }));
    await waitFor(() =>
      expect(updateWorkflowPost).toHaveBeenCalledWith(
        30,
        expect.objectContaining({
          status: 'enviado_cliente',
          tipo: 'reels',
          video_orientacao: 'horizontal',
        }),
      ),
    );
  });
});
