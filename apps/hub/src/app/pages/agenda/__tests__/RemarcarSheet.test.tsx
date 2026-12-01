import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, type InfiniteData } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const unsaved = vi.fn();
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: (v: boolean) => unsaved(v) }));
vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast };
});
vi.mock('../../../../api', () => ({
  fetchAgenda: vi.fn(),
  fetchAgendaItem: vi.fn(),
  remarcarAgenda: vi.fn(),
}));

import { toast } from 'sonner';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubAgenda from '../../../../../../../packages/i18n/locales/pt/hubAgenda.json';
import { remarcarAgenda } from '../../../../api';
import { hubAgendaQuery } from '../../../../queries';
import type { HubAgendaItem, HubAgendaResponse } from '../../../../types';
import { RemarcarSheet } from '../RemarcarSheet';

const remarcar = vi.mocked(remarcarAgenda);
const mToast = vi.mocked(toast);
const TOKEN = 'tk';
// 15:00 UTC = 12:00 in São Paulo = 11:00 in Manaus.
const AGORA = new Date('2026-10-07T15:00:00Z');

function item(over: Partial<HubAgendaItem> = {}): HubAgendaItem {
  return {
    ocorrencia_id: 10,
    sequencia: 1,
    inicio: '2026-10-20T18:00:00+00:00',
    fim: '2026-10-20T19:00:00+00:00',
    dia_inteiro: false,
    data_inicio_local: '2026-10-20',
    data_fim_local: '2026-10-20',
    tz: 'America/Manaus',
    titulo: 'Gravação de reels',
    descricao: null,
    local: null,
    link_reuniao: null,
    resposta: null,
    remarcacao: null,
    ...over,
  };
}

function renderSheet(it: HubAgendaItem) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData<InfiniteData<HubAgendaResponse>>(hubAgendaQuery(TOKEN).queryKey, {
    pages: [{ itens: [it], proximo: null }],
    pageParams: [undefined],
  });
  const onOpenChange = vi.fn();
  const onErro = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RemarcarSheet open onOpenChange={onOpenChange} item={it} token={TOKEN} onErro={onErro} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client, onOpenChange, onErro };
}

const enviar = () => fireEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));
const setField = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('RemarcarSheet', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubAgenda', ptHubAgenda, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(AGORA);
    remarcar.mockReset();
    unsaved.mockReset();
    mToast.error.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts from the current wall time in the event tz, with the fuso helper', () => {
    renderSheet(item());
    expect(screen.getByLabelText('Nova data')).toHaveValue('2026-10-20');
    expect(screen.getByLabelText('Novo horário')).toHaveValue('14:00');
    expect(screen.getByText('Horário no fuso do evento (America/Manaus).')).toBeInTheDocument();
  });

  it('the three validation messages', () => {
    renderSheet(item());
    enviar();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Escolha uma data ou horário diferente do atual.',
    );

    setField('Novo horário', '');
    enviar();
    expect(screen.getByRole('alert')).toHaveTextContent('Informe a nova data e o horário.');

    // 10:30 in Manaus today is already past (it is 11:00 there).
    setField('Nova data', '2026-10-07');
    setField('Novo horário', '10:30');
    enviar();
    expect(screen.getByRole('alert')).toHaveTextContent('Escolha um horário no futuro.');
    expect(remarcar).not.toHaveBeenCalled();
  });

  it('judges "past" in the event tz, not the device tz', async () => {
    remarcar.mockResolvedValue({ item: item() } as never);
    renderSheet(item());
    // 11:30 today is future in Manaus, though past in São Paulo and in UTC.
    setField('Nova data', '2026-10-07');
    setField('Novo horário', '11:30');
    enviar();
    await waitFor(() =>
      expect(remarcar).toHaveBeenCalledWith(TOKEN, 10, '2026-10-07', '11:30', ''),
    );
  });

  it('an all-day event has no time row and sends no time', async () => {
    const dia = item({
      dia_inteiro: true,
      inicio: '2026-10-20T03:00:00+00:00',
      fim: '2026-10-21T03:00:00+00:00',
      tz: 'America/Sao_Paulo',
    });
    remarcar.mockResolvedValue({ item: dia } as never);
    renderSheet(dia);
    expect(screen.queryByLabelText('Novo horário')).toBeNull();
    expect(screen.getByText('Evento de dia inteiro: escolha só a nova data.')).toBeInTheDocument();
    setField('Nova data', '2026-10-25');
    setField('Mensagem para a equipe (opcional)', '  Viajando  ');
    enviar();
    await waitFor(() =>
      expect(remarcar).toHaveBeenCalledWith(TOKEN, 10, '2026-10-25', null, 'Viajando'),
    );
  });

  it('success closes the sheet and patches the cache', async () => {
    const pedido = {
      id: 5,
      inicio_sugerido: '2026-10-22T18:00:00+00:00',
      fim_sugerido: '2026-10-22T19:00:00+00:00',
      mensagem: null,
      criado_em: '2026-10-07T15:00:00Z',
    };
    remarcar.mockResolvedValue({ item: item({ remarcacao: pedido }) } as never);
    const { client, onOpenChange } = renderSheet(item());
    setField('Nova data', '2026-10-22');
    enviar();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    const data = client.getQueryData<InfiniteData<HubAgendaResponse>>(
      hubAgendaQuery(TOKEN).queryKey,
    );
    expect(data?.pages[0].itens[0].remarcacao).toEqual(pedido);
  });

  it('a server refusal shows inline, toasts and asks for the reload', async () => {
    remarcar.mockRejectedValue(new Error('Já existe um pedido pendente.'));
    const { onErro, onOpenChange } = renderSheet(item());
    setField('Nova data', '2026-10-22');
    enviar();
    expect(await screen.findByRole('alert')).toHaveTextContent('Já existe um pedido pendente.');
    expect(mToast.error).toHaveBeenCalledWith('Já existe um pedido pendente.');
    expect(onErro).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('holds the silent update while dirty or sending', async () => {
    let resolve!: (v: unknown) => void;
    remarcar.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }) as never,
    );
    renderSheet(item());
    expect(unsaved).toHaveBeenLastCalledWith(false);
    setField('Mensagem para a equipe (opcional)', 'Oi');
    expect(unsaved).toHaveBeenLastCalledWith(true);
    setField('Mensagem para a equipe (opcional)', '');
    expect(unsaved).toHaveBeenLastCalledWith(false);

    setField('Nova data', '2026-10-22');
    enviar();
    await waitFor(() => expect(remarcar).toHaveBeenCalled());
    expect(unsaved).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole('button', { name: 'Enviar pedido' })).toBeDisabled();
    resolve({ item: item() });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Enviar pedido' })).toBeEnabled(),
    );
  });
});
