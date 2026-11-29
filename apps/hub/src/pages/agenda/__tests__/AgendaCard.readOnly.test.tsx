import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HubContext } from '../../../HubContext';
import type { HubAgendaItem } from '../../../types';

vi.mock('../../../api', () => ({
  responderAgenda: vi.fn(),
  cancelarRemarcacao: vi.fn(),
  remarcarAgenda: vi.fn(),
  agendaIcsUrl: () => 'https://x/y.ics',
  downloadAgendaIcs: vi.fn(),
}));

import * as api from '../../../api';
import { AgendaCard } from '../AgendaCard';

const ITEM: HubAgendaItem = {
  ocorrencia_id: 10,
  sequencia: 1,
  inicio: '2026-10-20T18:00:00+00:00',
  fim: '2026-10-20T19:00:00+00:00',
  dia_inteiro: false,
  data_inicio_local: '2026-10-20',
  data_fim_local: '2026-10-20',
  tz: 'America/Sao_Paulo',
  titulo: 'Gravação de reels',
  descricao: null,
  local: null,
  link_reuniao: 'https://meet.example.com/x',
  resposta: null,
  remarcacao: {
    id: 3,
    inicio_sugerido: '2026-10-21T18:00:00+00:00',
    mensagem: null,
  } as never,
};

function renderCard(readOnly: boolean, item: HubAgendaItem = ITEM) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <HubContext.Provider
        value={
          {
            bootstrap: {
              workspace: { name: 'Mesaas', logo_url: null, brand_color: '#0f766e' },
              cliente_nome: 'Aurora',
              is_active: true,
              cliente_id: 14,
              feature_mensagens: true,
              feature_agenda: true,
            },
            token: 'tk',
            workspace: 'mesaas',
            readOnly,
            viewer: readOnly ? { kind: 'staff', nome: 'Marina' } : { kind: 'client' },
          } as never
        }
      >
        <AgendaCard item={item} token="tk" agora={Date.parse('2026-10-07T15:00:00Z')} />
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

describe('AgendaCard read only', () => {
  it('agenda, read only: no sim, não, remarcar or cancelar button; the event still renders', async () => {
    renderCard(true);
    expect(screen.getByText('Gravação de reels')).toBeInTheDocument();
    expect(screen.getByText(/Aguardando a equipe/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /entrar na reunião/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /não vou/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /cancelar pedido/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mais opções' }));
    await screen.findByText('Baixar .ics');
    expect(screen.queryByText('Pedir para remarcar')).not.toBeInTheDocument();
    expect(api.responderAgenda).not.toHaveBeenCalled();
    expect(api.cancelarRemarcacao).not.toHaveBeenCalled();
    expect(api.remarcarAgenda).not.toHaveBeenCalled();
  });

  it('agenda, read only, no pending request: no Pedir para remarcar in the menu', async () => {
    renderCard(true, { ...ITEM, remarcacao: null });
    fireEvent.click(screen.getByRole('button', { name: 'Mais opções' }));
    await screen.findByText('Baixar .ics');
    expect(screen.queryByText('Pedir para remarcar')).not.toBeInTheDocument();
  });

  it('agenda, client: Confirmar, Não vou, Cancelar pedido and remarcar present', async () => {
    renderCard(false);
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /não vou/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /cancelar pedido/i })).toBeInTheDocument();
  });

  it('agenda, client, no pending request: Pedir para remarcar present', async () => {
    renderCard(false, { ...ITEM, remarcacao: null });
    fireEvent.click(screen.getByRole('button', { name: 'Mais opções' }));
    expect(await screen.findByText('Pedir para remarcar')).toBeInTheDocument();
  });
});
