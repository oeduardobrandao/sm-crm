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

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { RewindPlayer, pinScroll } from '../src/RewindPlayer';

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
      const marks = document.querySelectorAll('.rw-watermark');
      expect(marks).toHaveLength(1);
      expect(marks[0].textContent).toBe('made with');
      expect(marks[0].querySelectorAll('svg.rw-watermark-logo')).toHaveLength(1);
      // The name is the logo's wordmark, never repeated as text anywhere on the screen.
      const named = [...document.querySelectorAll('.rw-root *')].filter(
        (el) => el.children.length === 0 && /mesaas/i.test(el.textContent ?? ''),
      );
      expect(named).toHaveLength(0);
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

  it("shares any screen from the header menu, with that screen's image", async () => {
    const { renderShareCard } = await import('../src/shareCard');
    const onShare = vi.fn();
    render(
      <RewindPlayer
        snapshot={ws}
        viewer="owner"
        lang="pt"
        onClose={() => {}}
        onShare={onShare}
        initialIndex={1}
      />,
    );
    expect(slideId()).toBe('posts');
    fireEvent.click(screen.getByRole('button', { name: 'Mais opções' }));
    const shareImage = await screen.findByRole('button', { name: 'Compartilhar imagem' });
    expect(vi.mocked(renderShareCard).mock.calls.at(-1)?.[0].slide.id).toBe('posts');
    await act(async () => {
      fireEvent.click(shareImage);
    });
    expect(onShare.mock.calls[0][0].filename).toBe('rewind-2026-estudio-aurora-posts.png');

    // A restricted agency screen (the team) is shared too, with its own image, never the last one.
    fireEvent.click(document.querySelector('.rw-sheet-close')!);
    while (slideId() !== 'team') fireEvent.keyDown(document, { key: 'ArrowRight' });
    fireEvent.click(screen.getByRole('button', { name: 'Mais opções' }));
    // Until the team image is ready, the buttons wait instead of handing out the posts image.
    expect(screen.getByRole('button', { name: 'Salvar na galeria' })).toBeDisabled();
    await screen.findByRole('button', { name: 'Compartilhar imagem' });
    expect(vi.mocked(renderShareCard).mock.calls.at(-1)?.[0].slide.id).toBe('team');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar na galeria' }));
    expect(onShare.mock.calls.at(-1)?.[0].filename).toBe('rewind-2026-estudio-aurora-team.png');
    expect(onShare.mock.calls.at(-1)?.[1]).toBe('save');
  });

  it("reuses a screen's image when its sheet opens again", async () => {
    const { renderShareCard } = await import('../src/shareCard');
    render(
      <RewindPlayer
        snapshot={cl}
        viewer="client"
        lang="pt"
        onClose={() => {}}
        onShare={() => {}}
        initialIndex={2}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Mais opções' }));
    await screen.findByRole('button', { name: 'Compartilhar imagem' });
    const calls = vi.mocked(renderShareCard).mock.calls.length;
    fireEvent.click(document.querySelector('.rw-sheet-close')!);
    fireEvent.click(screen.getByRole('button', { name: 'Mais opções' }));
    expect(screen.getByRole('button', { name: 'Compartilhar imagem' })).toBeEnabled();
    expect(vi.mocked(renderShareCard).mock.calls.length).toBe(calls);
  });

  // Regression (Mesaas Hub app, iPhone): inside the safe-area frame the sheet stopped above the
  // home indicator, floating over the art, and the scrim left that strip uncovered.
  it('puts the share sheet on the root, past the safe-area frame, padded for the home bar', () => {
    render(
      <RewindPlayer
        snapshot={cl}
        viewer="client"
        lang="pt"
        onClose={() => {}}
        onShare={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Mais opções' }));
    const root = document.querySelector('.rw-root')!;
    const sheet = document.querySelector('.rw-sheet')!;
    expect(sheet.parentElement).toBe(root);
    expect(document.querySelector('.rw-scrim')!.parentElement).toBe(root);
    expect(sheet.closest('.rw-frame')).toBeNull();
    const css = readFileSync(resolve(__dirname, '../src/rewind.css'), 'utf8');
    const rule = /^\.rw-sheet \{[^}]*\}/m.exec(css)?.[0] ?? '';
    expect(rule).toMatch(/padding:[^;]*env\(safe-area-inset-bottom/);
  });

  it('has no menu without onShare', () => {
    render(<RewindPlayer snapshot={cl} viewer="client" lang="pt" onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Mais opções' })).toBeNull();
  });

  // Regression (prod, desktop Chrome): opening the share sheet focused its first button while
  // the sheet was still sliding in from below the root, the browser scrolled the overflow-hidden
  // root to reveal it, and every slide stayed shifted with the art blown up behind it.
  it('never scrolls the root when the share sheet takes focus', () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    render(
      <RewindPlayer
        snapshot={cl}
        viewer="client"
        lang="pt"
        onClose={() => {}}
        onShare={() => {}}
        initialIndex={99}
      />,
    );
    focus.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Compartilhar' }));
    const sheetButton = screen.getByRole('button', { name: /Compartilhar imagem|Preparando/ });
    const call = focus.mock.instances.findIndex((el) => el === sheetButton);
    expect(call).toBeGreaterThanOrEqual(0);
    expect(focus.mock.calls[call][0]).toEqual({ preventScroll: true });
    // Every focus the player makes inside itself skips scrolling.
    const root = document.querySelector('.rw-root')!;
    focus.mock.instances.forEach((el, k) => {
      if (root.contains(el as unknown as Node)) {
        expect(focus.mock.calls[k][0]).toEqual({ preventScroll: true });
      }
    });
    focus.mockRestore();
  });

  it('snaps any scroll of the root back to the top (browsers without overflow: clip)', () => {
    const el = document.createElement('div');
    let top = 519;
    let left = 12;
    Object.defineProperty(el, 'scrollTop', { get: () => top, set: (v: number) => (top = v) });
    Object.defineProperty(el, 'scrollLeft', { get: () => left, set: (v: number) => (left = v) });
    pinScroll({ currentTarget: el });
    expect([top, left]).toEqual([0, 0]);
  });

  it('clips the root so script cannot scroll it', () => {
    const css = readFileSync(resolve(__dirname, '../src/rewind.css'), 'utf8');
    const rootRule = /\.rw-root \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rootRule).toMatch(/overflow:\s*clip;/);
  });

  it('shows the subject logo in the header, CORS-safe, and the initials if it fails', async () => {
    const logo = 'https://x.supabase.co/storage/v1/object/public/avatars/w/logo.png';
    const snap = { ...ws, subject: { ...ws.subject, logo_url: logo } } as RewindSnapshot;
    const { renderShareCard } = await import('../src/shareCard');
    render(
      <RewindPlayer
        snapshot={snap}
        viewer="owner"
        lang="pt"
        onClose={() => {}}
        onShare={() => {}}
        initialIndex={99}
      />,
    );
    const img = document.querySelector<HTMLImageElement>('.rw-avatar img')!;
    expect(img.getAttribute('src')).toBe(logo);
    expect(img.getAttribute('crossorigin')).toBe('anonymous');
    // The share card is asked to draw the same logo.
    await act(async () => {});
    expect(vi.mocked(renderShareCard).mock.calls.at(-1)?.[0].logoUrl).toBe(logo);
    fireEvent.error(img);
    expect(document.querySelector('.rw-avatar img')).toBeNull();
    expect(document.querySelector('.rw-avatar')?.textContent).toBe('EA');
  });

  it('puts the agency logo next to every agency credit of a client rewind', () => {
    const url = 'https://x.supabase.co/storage/v1/object/public/avatars/w/logo.png';
    const snap = { ...cl, subject: { ...cl.subject, agency_logo_url: url } } as RewindSnapshot;
    render(<RewindPlayer snapshot={snap} viewer="client" lang="pt" onClose={() => {}} />);
    // Header byline and the intro's "Preparado por" line; the client keeps its own avatar.
    const marks = () => [...document.querySelectorAll<HTMLImageElement>('.rw-agency-logo')];
    expect(marks().map((m) => m.closest('.rw-who, .rw-body')?.className)).toEqual([
      'rw-who',
      'rw-body',
    ]);
    for (const m of marks()) {
      expect(m.getAttribute('src')).toBe(url);
      expect(m.getAttribute('crossorigin')).toBe('anonymous');
    }
    expect(document.querySelector('.rw-avatar img')).toBeNull();
    fireEvent.error(marks()[0]);
    expect(document.querySelector('.rw-who .rw-agency-logo')).toBeNull();
    expect(document.querySelector('.rw-who')?.textContent).toContain('por Estúdio Aurora');
    // Only one watermark.
    expect(document.querySelectorAll('.rw-watermark')).toHaveLength(1);
  });

  it('puts the agency logo in the summary footer and hands it to the share card', async () => {
    const url = 'https://x.supabase.co/storage/v1/object/public/avatars/w/logo.png';
    const snap = { ...cl, subject: { ...cl.subject, agency_logo_url: url } } as RewindSnapshot;
    const { renderShareCard } = await import('../src/shareCard');
    render(
      <RewindPlayer
        snapshot={snap}
        viewer="client"
        lang="pt"
        onClose={() => {}}
        onShare={() => {}}
        initialIndex={99}
      />,
    );
    await act(async () => {});
    const foot = document.querySelector('.rw-summary-foot')!;
    expect(foot.querySelector('.rw-agency-logo')?.getAttribute('src')).toBe(url);
    expect(vi.mocked(renderShareCard).mock.calls.at(-1)?.[0].slide.agencyLogo).toBe(url);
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
