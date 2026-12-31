import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { submitMock, unsaved } = vi.hoisted(() => ({ submitMock: vi.fn(), unsaved: vi.fn() }));

vi.mock('../../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../../api')>('../../../../api');
  return { ...actual, submitLinhaAcao: submitMock };
});
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: (v: boolean) => unsaved(v) }));

import { i18n } from '@mesaas/i18n';
import { toast } from 'sonner';
import ptHubLinha from '../../../../../../../packages/i18n/locales/pt/hubLinha.json';
import ptHubApp from '../../../../../../../packages/i18n/locales/pt/hubApp.json';
import { useLinhaActions } from '../../../../hooks/useLinhaActions';
import type { HubLinha, HubLinhaItem, HubLinhaResposta } from '../../../../types';
import { LinhaItemSheet } from '../LinhaItemSheet';

function item(over: Partial<HubLinhaItem> = {}): HubLinhaItem {
  return {
    id: 'i1',
    data: '2026-11-03',
    tipo: 'reels',
    titulo: 'Bastidores do consultório',
    direcao: 'Mostrar a recepção\nE a equipe',
    valores: {},
    aprovacao: null,
    ...over,
  };
}

function linha(over: Partial<HubLinha> = {}): HubLinha {
  return {
    id: 'l1',
    periodo: '2026-11-01',
    status: 'enviada',
    enviada_at: '2026-10-28T13:00:00.000Z',
    decidida_at: null,
    rodada: 1,
    titulo: null,
    itens: [item()],
    colunas: [],
    respostas: [],
    ...over,
  };
}

function resposta(over: Partial<HubLinhaResposta> = {}): HubLinhaResposta {
  return {
    id: 'r1',
    item_id: 'i1',
    acao: 'comentario',
    comentario: 'Gostei da ideia',
    is_workspace_user: false,
    created_at: '2026-10-29T12:00:00.000Z',
    ...over,
  };
}

function OpenHarness({
  value,
  open,
  onDirty,
}: {
  value: HubLinha;
  open: boolean;
  onDirty: (d: boolean) => void;
}) {
  const actions = useLinhaActions('tok', value);
  return (
    <LinhaItemSheet
      open={open}
      onOpenChange={() => undefined}
      linha={value}
      item={value.itens.find((i) => i.id === 'i1') ?? null}
      actions={actions}
      editable={value.status === 'enviada'}
      onDirtyChange={onDirty}
    />
  );
}

function Harness({ value, editable }: { value: HubLinha; editable?: boolean }) {
  const actions = useLinhaActions('tok', value);
  const current = value.itens.find((i) => i.id === 'i1') ?? null;
  return (
    <LinhaItemSheet
      open
      onOpenChange={() => undefined}
      linha={value}
      item={current}
      actions={actions}
      editable={editable ?? value.status === 'enviada'}
    />
  );
}

function renderSheet(value: HubLinha, editable?: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = (v: HubLinha, e?: boolean) => (
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <Harness value={v} editable={e} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const utils = render(wrap(value, editable));
  return { ...utils, rerenderWith: (v: HubLinha, e?: boolean) => utils.rerender(wrap(v, e)) };
}

const NO_ACTIONS = ['Aprovar', 'Pedir ajuste', 'Comentar', 'Desfazer'];

describe('LinhaItemSheet', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubLinha', ptHubLinha, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    vi.clearAllMocks();
    submitMock.mockResolvedValue({ ok: true });
  });

  it('names a horizontal video on the item', () => {
    const value = linha();
    renderSheet({
      ...value,
      itens: value.itens.map((i) => ({ ...i, tipo: 'reels', video_orientacao: 'horizontal' })),
    });
    expect(screen.getByText('Vídeo horizontal')).toBeInTheDocument();
  });

  it('shows the item and approves it with its id, keeping the sheet open', async () => {
    renderSheet(linha());
    expect(screen.getByRole('dialog', { name: 'Bastidores do consultório' })).toBeInTheDocument();
    expect(screen.getByText('Vídeo vertical')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Aprovar' }));
    await waitFor(() =>
      expect(submitMock).toHaveBeenCalledWith('tok', {
        linha_id: 'l1',
        acao: 'aprovado',
        item_id: 'i1',
      }),
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('shows Desfazer for a decided item and undoes it', async () => {
    renderSheet(linha({ itens: [item({ aprovacao: 'aprovado' })] }));
    expect(screen.queryByRole('button', { name: 'Aprovar' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));
    await waitFor(() =>
      expect(submitMock).toHaveBeenCalledWith('tok', {
        linha_id: 'l1',
        acao: 'pendente',
        item_id: 'i1',
      }),
    );
  });

  it('refuses an empty ajuste with the item message and sends nothing', async () => {
    renderSheet(linha());
    fireEvent.click(screen.getByRole('button', { name: 'Pedir ajuste' }));
    expect(screen.getByRole('textbox', { name: 'O que precisa mudar?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pedir ajuste' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Conte o que precisa mudar neste post.',
    );
    expect(submitMock).not.toHaveBeenCalled();
  });

  it('sends an ajuste without comentario when the client already commented', async () => {
    renderSheet(linha({ respostas: [resposta()] }));
    expect(screen.getByText('Gostei da ideia')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pedir ajuste' }));
    expect(
      screen.getByText('Você já comentou este post. Pode enviar sem texto.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pedir ajuste' }));
    await waitFor(() =>
      expect(submitMock).toHaveBeenCalledWith('tok', {
        linha_id: 'l1',
        acao: 'ajustes',
        item_id: 'i1',
      }),
    );
  });

  it('saves a comment, clears the draft and returns to the detail', async () => {
    renderSheet(linha());
    fireEvent.click(screen.getByRole('button', { name: 'Comentar' }));
    unsaved.mockClear();
    fireEvent.change(screen.getByRole('textbox', { name: 'Seu comentário' }), {
      target: { value: '  trocar a música ' },
    });
    expect(unsaved).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Salvar comentário' }));
    await waitFor(() =>
      expect(submitMock).toHaveBeenCalledWith('tok', {
        linha_id: 'l1',
        acao: 'comentario',
        item_id: 'i1',
        comentario: 'trocar a música',
      }),
    );
    await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Aprovar' })).toBeInTheDocument();
  });

  it('keeps the draft when the save fails, with the error inline and a toast', async () => {
    submitMock.mockRejectedValue(new Error('boom'));
    renderSheet(linha());
    fireEvent.click(screen.getByRole('button', { name: 'Comentar' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Seu comentário' }), {
      target: { value: 'oi' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar comentário' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível enviar agora. Tente novamente.',
    );
    expect(screen.getByRole('textbox', { name: 'Seu comentário' })).toHaveValue('oi');
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith('Não foi possível enviar agora. Tente novamente.');
  });

  it('links a safe url column and renders a javascript: url as text', () => {
    renderSheet(
      linha({
        colunas: [
          { id: 'c1', nome: 'Referência', tipo: 'url', config: {}, ordem: 0 },
          { id: 'c2', nome: 'Outra', tipo: 'url', config: {}, ordem: 1 },
        ],
        itens: [item({ valores: { c1: 'https://exemplo.com/ref', c2: 'javascript:alert(1)' } })],
      }),
    );
    const link = screen.getByRole('link', { name: 'https://exemplo.com/ref' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText('javascript:alert(1)').closest('a')).toBeNull();
  });

  it('shows no buttons for staff or a linha that is not enviada', () => {
    const { rerenderWith } = renderSheet(linha({ respostas: [resposta()] }), false);
    expect(screen.getByText('Gostei da ideia')).toBeInTheDocument();
    for (const name of NO_ACTIONS)
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    rerenderWith(linha({ status: 'aprovada' }));
    for (const name of NO_ACTIONS)
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  });

  it('keeps the draft but drops the actions when the linha turns aprovada mid-compose', () => {
    const { rerenderWith } = renderSheet(linha());
    fireEvent.click(screen.getByRole('button', { name: 'Pedir ajuste' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'O que precisa mudar?' }), {
      target: { value: 'outra foto' },
    });
    unsaved.mockClear();
    rerenderWith(linha({ status: 'aprovada', decidida_at: '2026-11-02T10:00:00.000Z' }));
    expect(screen.getByRole('textbox', { name: 'O que precisa mudar?' })).toHaveValue('outra foto');
    for (const name of NO_ACTIONS)
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    expect(unsaved).toHaveBeenCalledWith(true);
  });

  it('drops the draft of an item the linha lost once no sheet shows it', async () => {
    const onDirty = vi.fn();
    const qc = new QueryClient();
    const view = (v: HubLinha, open: boolean) => (
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <OpenHarness value={v} open={open} onDirty={onDirty} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const { rerender } = render(view(linha(), true));
    fireEvent.click(screen.getByRole('button', { name: 'Comentar' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Seu comentário' }), {
      target: { value: 'oi' },
    });
    expect(onDirty).toHaveBeenLastCalledWith(true);
    rerender(view(linha({ itens: [] }), true));
    expect(onDirty).toHaveBeenLastCalledWith(true);
    rerender(view(linha({ itens: [] }), false));
    await waitFor(() => expect(onDirty).toHaveBeenLastCalledWith(false));
  });

  it('drops a closed-sheet draft once a refetch makes the linha read only', async () => {
    const onDirty = vi.fn();
    const qc = new QueryClient();
    const view = (v: HubLinha, open: boolean) => (
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <OpenHarness value={v} open={open} onDirty={onDirty} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const { rerender } = render(view(linha(), true));
    fireEvent.click(screen.getByRole('button', { name: 'Comentar' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Seu comentário' }), {
      target: { value: 'oi' },
    });
    rerender(view(linha(), false));
    expect(onDirty).toHaveBeenLastCalledWith(true);
    rerender(view(linha({ status: 'aprovada' }), false));
    await waitFor(() => expect(onDirty).toHaveBeenLastCalledWith(false));
  });

  it('keeps showing the last item, without actions, when it leaves the linha', () => {
    const { rerenderWith } = renderSheet(linha());
    rerenderWith(linha({ itens: [] }));
    expect(screen.getByRole('dialog', { name: 'Bastidores do consultório' })).toBeInTheDocument();
    for (const name of NO_ACTIONS)
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  });
});
