import { render, screen } from '@testing-library/react';
import i18n from 'i18next';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import ptHubMaterial from '../../../../../../packages/i18n/locales/pt/hubMaterial.json';
import enHubMaterial from '../../../../../../packages/i18n/locales/en/hubMaterial.json';
import { HubContext } from '../../../HubContext';
import type { HubMaterialRequest } from '../../../services/materialRequests';
import { MaterialTile } from '../MaterialTile';

const request = {
  post_id: 7,
  titulo: 'Novembro Azul',
  tipo: 'feed',
  scheduled_at: '2026-11-14T15:00:00.000Z',
  platform: null,
  client_visible: true,
  files_by_item: {},
  request: {
    id: 1,
    post_id: 7,
    status: 'aberto',
    closed_by: null,
    closed_at: null,
    opened_at: '2026-11-01T10:00:00.000Z',
    items: [{ id: 10, label: 'Foto', detail: null, position: 0, file_count: 0, done: false }],
  },
} as HubMaterialRequest;

function renderTile(readOnly: boolean) {
  const onOpen = vi.fn();
  render(
    <HubContext.Provider value={{ readOnly } as never}>
      <MaterialTile request={request} onOpen={onOpen} />
    </HubContext.Provider>,
  );
  return onOpen;
}

describe('MaterialTile in read-only mode', () => {
  beforeAll(() => {
    i18n.addResourceBundle('pt', 'hubMaterial', ptHubMaterial, true, true);
    i18n.addResourceBundle('en', 'hubMaterial', enHubMaterial, true, true);
  });

  it('says Ver itens instead of Enviar for the team', () => {
    renderTile(true);
    expect(screen.getByText('Ver itens')).toBeInTheDocument();
    expect(screen.queryByText('Enviar')).toBeNull();
  });

  it('keeps Enviar for the client', () => {
    renderTile(false);
    expect(screen.getByText('Enviar')).toBeInTheDocument();
  });
});
