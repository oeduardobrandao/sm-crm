import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import i18n from 'i18next';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import ptHubLinha from '../../../../../packages/i18n/locales/pt/hubLinha.json';
import type { HubLinha, HubLinhaItem, HubLinhaResposta } from '../../types';

vi.mock('../../api', () => ({
  submitLinhaAcao: vi.fn(),
}));

import { submitLinhaAcao } from '../../api';
import { useLinhaActions } from '../useLinhaActions';

const mockedSubmit = vi.mocked(submitLinhaAcao);

function item(id: string, over: Partial<HubLinhaItem> = {}): HubLinhaItem {
  return {
    id,
    data: '2026-11-03',
    tipo: 'feed',
    titulo: `Post ${id}`,
    direcao: '',
    valores: {},
    aprovacao: null,
    ...over,
  };
}

function resposta(over: Partial<HubLinhaResposta> = {}): HubLinhaResposta {
  return {
    id: 'r1',
    item_id: 'i1',
    acao: 'comentario',
    comentario: 'Trocar o tema',
    is_workspace_user: false,
    created_at: '2026-10-29T12:00:00.000Z',
    ...over,
  };
}

function linha(over: Partial<HubLinha> = {}): HubLinha {
  return {
    id: 'linha-1',
    periodo: '2026-11-01',
    status: 'enviada',
    enviada_at: '2026-10-28T13:00:00.000Z',
    decidida_at: null,
    rodada: 1,
    titulo: null,
    itens: [item('i1'), item('i2')],
    colunas: [],
    respostas: [],
    ...over,
  };
}

function setup(l: HubLinha = linha()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const hook = renderHook(() => useLinhaActions('tok', l), { wrapper });
  return { hook, invalidate };
}

beforeAll(async () => {
  i18n.addResourceBundle('pt', 'hubLinha', ptHubLinha, true, true);
  await i18n.changeLanguage('pt');
});

beforeEach(() => {
  vi.clearAllMocks();
  mockedSubmit.mockResolvedValue({ ok: true });
});

describe('useLinhaActions, bodies', () => {
  it('decideItem sends the row decision', async () => {
    const { hook } = setup();
    let ok: boolean | undefined;
    await act(async () => {
      ok = await hook.result.current.decideItem('i1', 'aprovado');
    });
    expect(ok).toBe(true);
    expect(mockedSubmit).toHaveBeenCalledWith('tok', {
      linha_id: 'linha-1',
      acao: 'aprovado',
      item_id: 'i1',
    });
    await act(async () => {
      await hook.result.current.decideItem('i1', 'pendente');
    });
    expect(mockedSubmit).toHaveBeenLastCalledWith('tok', {
      linha_id: 'linha-1',
      acao: 'pendente',
      item_id: 'i1',
    });
  });

  it('commentItem sends a comentario on the row', async () => {
    const { hook } = setup();
    await act(async () => {
      await hook.result.current.commentItem('i2', 'Mais cor');
    });
    expect(mockedSubmit).toHaveBeenCalledWith('tok', {
      linha_id: 'linha-1',
      acao: 'comentario',
      item_id: 'i2',
      comentario: 'Mais cor',
    });
  });

  it('ajusteItem with text sends it', async () => {
    const { hook } = setup();
    await act(async () => {
      await hook.result.current.ajusteItem('i1', 'Outro tema');
    });
    expect(mockedSubmit).toHaveBeenCalledWith('tok', {
      linha_id: 'linha-1',
      acao: 'ajustes',
      item_id: 'i1',
      comentario: 'Outro tema',
    });
  });

  it('approveLinha and sendAjustesLinha send the finish with no text', async () => {
    const { hook } = setup();
    await act(async () => {
      await hook.result.current.approveLinha();
    });
    expect(mockedSubmit).toHaveBeenLastCalledWith('tok', { linha_id: 'linha-1', acao: 'aprovado' });
    await act(async () => {
      await hook.result.current.sendAjustesLinha();
    });
    expect(mockedSubmit).toHaveBeenLastCalledWith('tok', { linha_id: 'linha-1', acao: 'ajustes' });
  });

  it('submitAdjustments sends the linha ajustes with the text', async () => {
    const { hook } = setup();
    let ok: boolean | undefined;
    await act(async () => {
      ok = await hook.result.current.submitAdjustments('Rever tudo');
    });
    expect(ok).toBe(true);
    expect(mockedSubmit).toHaveBeenCalledWith('tok', {
      linha_id: 'linha-1',
      acao: 'ajustes',
      comentario: 'Rever tudo',
    });
  });
});

describe('useLinhaActions, ajuste rules', () => {
  it('ajusteItem with no text and no client comment is refused locally', async () => {
    const { hook } = setup();
    let ok: boolean | undefined;
    await act(async () => {
      ok = await hook.result.current.ajusteItem('i1', '');
    });
    expect(ok).toBe(false);
    expect(mockedSubmit).not.toHaveBeenCalled();
    expect(hook.result.current.error).toEqual({
      scope: 'i1',
      message: 'Conte o que precisa mudar neste post.',
    });
  });

  it('ajusteItem with no text is sent when the client already commented on the row', async () => {
    const { hook } = setup(linha({ respostas: [resposta({ item_id: 'i1' })] }));
    let ok: boolean | undefined;
    await act(async () => {
      ok = await hook.result.current.ajusteItem('i1', '');
    });
    expect(ok).toBe(true);
    expect(mockedSubmit).toHaveBeenCalledWith('tok', {
      linha_id: 'linha-1',
      acao: 'ajustes',
      item_id: 'i1',
    });
  });

  it('submitAdjustments with no text sets the linha error and sends nothing', async () => {
    const { hook } = setup();
    let ok: boolean | undefined;
    await act(async () => {
      ok = await hook.result.current.submitAdjustments('  ');
    });
    expect(ok).toBe(false);
    expect(mockedSubmit).not.toHaveBeenCalled();
    expect(hook.result.current.error).toEqual({
      scope: 'linha',
      message: 'Conte o que precisa mudar.',
    });
  });

  it('askAdjustments asks for a text when the client never commented', async () => {
    const { hook } = setup();
    let r: string | undefined;
    await act(async () => {
      r = await hook.result.current.askAdjustments();
    });
    expect(r).toBe('ask');
    expect(mockedSubmit).not.toHaveBeenCalled();
  });

  it('askAdjustments sends without text when the client already commented', async () => {
    const { hook } = setup(linha({ respostas: [resposta({ item_id: null })] }));
    let r: string | undefined;
    await act(async () => {
      r = await hook.result.current.askAdjustments();
    });
    expect(r).toBe('sent');
    expect(mockedSubmit).toHaveBeenCalledWith('tok', { linha_id: 'linha-1', acao: 'ajustes' });
  });

  it('askAdjustments reports a failed send', async () => {
    mockedSubmit.mockRejectedValueOnce(new Error('x'));
    const { hook } = setup(linha({ respostas: [resposta()] }));
    let r: string | undefined;
    await act(async () => {
      r = await hook.result.current.askAdjustments();
    });
    expect(r).toBe('failed');
  });
});

describe('useLinhaActions, errors and resync', () => {
  it('maps itens_com_ajustes to its own copy, scoped to the caller', async () => {
    mockedSubmit.mockRejectedValueOnce({ code: 'itens_com_ajustes' });
    const { hook } = setup();
    let ok: boolean | undefined;
    await act(async () => {
      ok = await hook.result.current.approveLinha();
    });
    expect(ok).toBe(false);
    expect(hook.result.current.error).toEqual({
      scope: 'linha',
      message: 'Um post tem pedido de ajuste. Atualize a página.',
    });
  });

  it('maps any other failure to erroAcao, and clearError clears it', async () => {
    mockedSubmit.mockRejectedValueOnce(new Error('boom'));
    const { hook } = setup();
    await act(async () => {
      await hook.result.current.decideItem('i2', 'aprovado');
    });
    expect(hook.result.current.error).toEqual({
      scope: 'i2',
      message: 'Não foi possível enviar agora. Tente novamente.',
    });
    act(() => hook.result.current.clearError());
    expect(hook.result.current.error).toBeNull();
  });

  it('invalidates the linhas query after a success and after a failure', async () => {
    const { hook, invalidate } = setup();
    await act(async () => {
      await hook.result.current.approveLinha();
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['hub-linhas', 'tok'] });
    invalidate.mockClear();
    mockedSubmit.mockRejectedValueOnce(new Error('boom'));
    await act(async () => {
      await hook.result.current.approveLinha();
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['hub-linhas', 'tok'] });
  });

  it('is busy while a send is in flight', async () => {
    let resolve: (v: { ok: true }) => void = () => {};
    mockedSubmit.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    const { hook } = setup();
    let pending: Promise<boolean> = Promise.resolve(true);
    act(() => {
      pending = hook.result.current.approveLinha();
    });
    await vi.waitFor(() => expect(hook.result.current.busy).toBe(true));
    await act(async () => {
      resolve({ ok: true });
      await pending;
    });
    await vi.waitFor(() => expect(hook.result.current.busy).toBe(false));
  });
});
