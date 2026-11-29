import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { InstagramGrid } from '../index';
import type { GridItem } from '../types';

function makeItem(overrides: Partial<GridItem> = {}): GridItem {
  return {
    source: 'hub',
    mobility: 'movable',
    id: 'hub-1',
    postId: 1,
    status: 'agendado',
    thumbnailUrl: 'https://cdn.example.com/cover.jpg',
    videoUrl: null,
    mediaType: 'IMAGE',
    isCarousel: false,
    scheduledAt: '2026-08-20T10:00:00.000Z',
    sortTs: '2026-08-20T10:00:00.000Z',
    ...overrides,
  };
}

describe('InstagramGrid', () => {
  it('renders the neutral placeholder tile instead of a broken image when a tile has no thumbnail or video URL', () => {
    const { container } = render(
      <InstagramGrid
        items={[makeItem({ thumbnailUrl: null, videoUrl: null })]}
        onReorder={async () => {}}
      />,
    );
    expect(container.querySelector('img')).not.toBeInTheDocument();
    expect(container.querySelector('[data-grid-placeholder]')).toBeInTheDocument();
  });

  const swapItems = () => [
    makeItem({
      id: 'hub-1',
      postId: 1,
      status: 'enviado_cliente',
      scheduledAt: '2026-08-20T10:00:00.000Z',
    }),
    makeItem({
      id: 'hub-2',
      postId: 2,
      status: 'enviado_cliente',
      scheduledAt: '2026-08-19T10:00:00.000Z',
    }),
    makeItem({ id: 'live-3', postId: null, source: 'live', mobility: 'fixed', scheduledAt: null }),
  ];
  const swap = (container: HTMLElement) => {
    const cells = container.querySelectorAll('[data-grid-idx]');
    fireEvent.dragStart(cells[0]);
    fireEvent.dragOver(cells[1]);
    fireEvent.drop(cells[1]);
  };

  it('readOnly renders tiles as for an editor (date badge, lock only on fixed) but never drags or saves', async () => {
    const onReorder = vi.fn().mockResolvedValue(undefined);
    const { container } = render(
      <InstagramGrid items={swapItems()} onReorder={onReorder} readOnly />,
    );
    const cells = container.querySelectorAll('[data-grid-idx]');
    expect(cells[0].querySelector('.igp-date')).not.toBeNull();
    expect(cells[0].querySelector('.igp-lock')).toBeNull();
    expect(cells[2].querySelector('.igp-lock')).not.toBeNull();
    expect(cells[0].getAttribute('draggable')).toBe('false');
    swap(container);
    expect(screen.queryByRole('button', { name: /salvar agendamento/i })).toBeNull();
    expect(onReorder).not.toHaveBeenCalled();
  });

  it('by default a drag still offers Save and sends the swap', async () => {
    const onReorder = vi.fn().mockResolvedValue(undefined);
    const { container } = render(<InstagramGrid items={swapItems()} onReorder={onReorder} />);
    expect(container.querySelectorAll('[data-grid-idx]')[0].getAttribute('draggable')).toBe('true');
    swap(container);
    fireEvent.click(await screen.findByRole('button', { name: /salvar agendamento/i }));
    expect(onReorder).toHaveBeenCalledTimes(1);
  });
});
