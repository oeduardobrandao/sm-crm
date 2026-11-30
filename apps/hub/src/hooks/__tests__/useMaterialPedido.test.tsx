import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { HubMaterialRequest } from '../../services/materialRequests';
import { useMaterialPedido } from '../useMaterialPedido';

function req(postId: number): HubMaterialRequest {
  return {
    post_id: postId,
    titulo: `Post ${postId}`,
    tipo: null,
    scheduled_at: null,
    platform: null,
    client_visible: true,
    request: {} as HubMaterialRequest['request'],
    files_by_item: {},
  };
}

function setup(initial: string, initialData: HubMaterialRequest[] | undefined) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[initial]}>{children}</MemoryRouter>
  );
  return renderHook(
    ({ data }: { data: HubMaterialRequest[] | undefined }) => ({
      pedido: useMaterialPedido(data),
      location: useLocation(),
    }),
    { wrapper, initialProps: { data: initialData } },
  );
}

describe('useMaterialPedido', () => {
  it('returns the live entry for ?pedido= and keeps it (closed) when a refetch drops it', () => {
    const r = setup('/aprovacoes?pedido=1', [req(1)]);
    expect(r.result.current.pedido.entry?.post_id).toBe(1);
    expect(r.result.current.pedido.closed).toBe(false);
    r.rerender({ data: [] });
    expect(r.result.current.pedido.entry?.post_id).toBe(1);
    expect(r.result.current.pedido.closed).toBe(true);
    expect(r.result.current.location.search).toBe('?pedido=1');
  });

  it('drops an unknown id once data is loaded', () => {
    const r = setup('/aprovacoes?pedido=9', [req(1)]);
    expect(r.result.current.pedido.entry).toBeNull();
    expect(r.result.current.location.search).toBe('');
  });

  it('waits for data before dropping', () => {
    const r = setup('/aprovacoes?pedido=9', undefined);
    expect(r.result.current.location.search).toBe('?pedido=9');
  });

  it('treats a non-numeric param as no entry', () => {
    const r = setup('/aprovacoes?pedido=abc', [req(1)]);
    expect(r.result.current.pedido.entry).toBeNull();
  });

  it('open and drop keep other params', () => {
    const r = setup('/aprovacoes?aba=material', [req(3)]);
    act(() => r.result.current.pedido.open(3));
    expect(new URLSearchParams(r.result.current.location.search).get('pedido')).toBe('3');
    expect(new URLSearchParams(r.result.current.location.search).get('aba')).toBe('material');
    expect(r.result.current.pedido.entry?.post_id).toBe(3);
    act(() => r.result.current.pedido.drop());
    expect(r.result.current.location.search).toBe('?aba=material');
  });
});
