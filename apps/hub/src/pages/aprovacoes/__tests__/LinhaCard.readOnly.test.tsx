import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import i18n from 'i18next';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import ptHubLinha from '../../../../../../packages/i18n/locales/pt/hubLinha.json';
import enHubLinha from '../../../../../../packages/i18n/locales/en/hubLinha.json';
import { HubContext } from '../../../HubContext';
import type { HubLinha } from '../../../types';

vi.mock('../../../api', () => ({ submitLinhaAcao: vi.fn() }));

import { submitLinhaAcao } from '../../../api';
import { LinhaCard } from '../LinhaCard';

const linha: HubLinha = {
  id: 'linha-1',
  periodo: '2026-11-01',
  status: 'enviada',
  enviada_at: '2026-10-28T13:00:00.000Z',
  decidida_at: null,
  rodada: 1,
  titulo: null,
  itens: [
    {
      id: 'i1',
      data: '2026-11-03',
      tipo: 'feed',
      titulo: 'Post i1',
      direcao: 'Direção i1',
      valores: {},
      aprovacao: null,
    },
  ],
  colunas: [],
  respostas: [
    {
      id: 'r1',
      item_id: 'i1',
      acao: 'comentario',
      comentario: 'Trocar o tema',
      is_workspace_user: false,
      created_at: '2026-10-29T12:00:00.000Z',
    },
  ],
};

function renderCard(readOnly: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <HubContext.Provider
        value={{ readOnly, bootstrap: {}, token: 'tok', workspace: 'mesaas' } as never}
      >
        <LinhaCard linha={linha} token="tok" agencia="Agência Azul" floatingBar />
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

describe('LinhaCard in read-only mode', () => {
  beforeAll(() => {
    i18n.addResourceBundle('pt', 'hubLinha', ptHubLinha, true, true);
    i18n.addResourceBundle('en', 'hubLinha', enHubLinha, true, true);
  });
  beforeEach(() => vi.mocked(submitLinhaAcao).mockReset());

  it('shows the linha and its notes without any decision or comment control', () => {
    renderCard(true);
    expect(screen.getByText('Post i1')).toBeInTheDocument();
    expect(screen.getByText('Trocar o tema')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aprovar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pedir ajuste' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Pedir ajustes/ })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    // The informational intro is read by the team too.
    expect(screen.getByText(/Este é o plano do mês/)).toBeInTheDocument();
    expect(submitLinhaAcao).not.toHaveBeenCalled();
  });

  it('keeps the decision controls for the client', () => {
    renderCard(false);
    expect(screen.getAllByRole('button', { name: 'Aprovar' }).length).toBeGreaterThan(0);
  });
});
