import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import cliente from '../fixtures/cliente.json';
import workspace from '../fixtures/workspace.json';
import type { RewindSnapshot } from '../src/types';

vi.mock('../src/shareCard', async (orig) => ({
  ...(await orig<typeof import('../src/shareCard')>()),
  renderShareCard: vi.fn(async () => ({
    blob: new Blob(['x'], { type: 'image/png' }),
    dataUrl: 'data:image/png;base64,eA==',
  })),
}));

import { RewindPlayer } from '../src/RewindPlayer';

const cl = cliente as RewindSnapshot;
const ws = workspace as RewindSnapshot;

afterEach(() => {
  document.body.style.overflow = '';
});

function slideId() {
  return document.querySelector('.rw-root')?.getAttribute('data-rewind-slide');
}

describe('RewindPlayer', () => {
  it('opens on the intro, advances with the arrow key and the tap zone, closes on Escape', () => {
    const onClose = vi.fn();
    render(<RewindPlayer snapshot={cl} viewer="client" lang="pt" onClose={onClose} />);
    expect(slideId()).toBe('intro');
    expect(screen.getByRole('dialog', { name: 'Rewind 2026' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(slideId()).toBe('posts');
    fireEvent.click(screen.getByRole('button', { name: 'Próximo' }));
    expect(slideId()).toBe('followers');
    fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
    expect(slideId()).toBe('posts');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('shows exactly one watermark on every screen', () => {
    render(<RewindPlayer snapshot={ws} viewer="owner" lang="en" onClose={() => {}} />);
    for (let k = 0; k < 13; k++) {
      const marks = [...document.querySelectorAll('.rw-root *')].filter(
        (el) => el.children.length === 0 && /mesaas/i.test(el.textContent ?? ''),
      );
      expect(marks).toHaveLength(1);
      expect(marks[0].textContent).toBe('made with mesaas');
      fireEvent.keyDown(document, { key: 'ArrowRight' });
    }
    expect(slideId()).toBe('summary');
  });

  it('has no share button without onShare', () => {
    render(
      <RewindPlayer snapshot={cl} viewer="client" lang="pt" onClose={() => {}} initialIndex={99} />,
    );
    expect(slideId()).toBe('summary');
    expect(screen.queryByRole('button', { name: /compartilhar|preparando/i })).toBeNull();
    expect(screen.getByRole('button', { name: 'Ver de novo' })).toBeInTheDocument();
  });

  it('prepares the image on the summary and hands it over inside the click', async () => {
    const onShare = vi.fn();
    render(
      <RewindPlayer
        snapshot={cl}
        viewer="client"
        lang="pt"
        onClose={() => {}}
        onShare={onShare}
        initialIndex={99}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Compartilhar' }));
    const sheet = screen.getByRole('dialog', { name: 'Compartilhar o seu Rewind' });
    expect(sheet).toBeInTheDocument();
    const shareImage = await screen.findByRole('button', { name: 'Compartilhar imagem' });
    await act(async () => {
      fireEvent.click(shareImage);
    });
    expect(onShare).toHaveBeenCalledTimes(1);
    expect(onShare.mock.calls[0][0].filename).toBe('rewind-2026-clinica-vila-verde.png');
    expect(onShare.mock.calls[0][1]).toBe('share');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar na galeria' }));
    expect(onShare.mock.calls[1][1]).toBe('save');
    // Escape closes the sheet first, not the player.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'Salvar na galeria' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ver de novo' }));
    expect(slideId()).toBe('intro');
  });

  it('inline mode renders in place, without a close button or a scroll lock', () => {
    const { container } = render(
      <div>
        <RewindPlayer snapshot={cl} viewer="client" lang="pt" inline />
      </div>,
    );
    const root = container.querySelector('.rw-root');
    expect(root).not.toBeNull();
    expect(root!.classList.contains('rw-root--inline')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Fechar' })).toBeNull();
    expect(document.body.style.overflow).toBe('');
  });

  it('uses the host button primitive when given', () => {
    render(
      <RewindPlayer
        snapshot={cl}
        viewer="client"
        lang="pt"
        onClose={() => {}}
        initialIndex={99}
        renderButton={({ children, onClick }) => (
          <button type="button" data-host-button onClick={onClick}>
            {children}
          </button>
        )}
      />,
    );
    expect(document.querySelector('[data-host-button]')).not.toBeNull();
  });
});
