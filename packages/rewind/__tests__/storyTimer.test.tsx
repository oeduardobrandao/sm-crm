import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import cliente from '../fixtures/cliente.json';
import { STORY_MS } from '../src/constants';
import { RewindPlayer } from '../src/RewindPlayer';
import type { RewindSnapshot } from '../src/types';

vi.mock('../src/shareCard', async (orig) => ({
  ...(await orig<typeof import('../src/shareCard')>()),
  renderShareCard: vi.fn(async () => ({
    blob: new Blob(['x'], { type: 'image/png' }),
    dataUrl: 'data:image/png;base64,eA==',
  })),
}));

const cl = cliente as RewindSnapshot;

function slideId() {
  return document.querySelector('.rw-root')?.getAttribute('data-rewind-slide');
}
function tick(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  document.body.style.overflow = '';
});

describe('story timer', () => {
  it('advances by itself after the story time, and restarts the count on each screen', () => {
    render(<RewindPlayer snapshot={cl} viewer="client" lang="pt" onClose={() => {}} />);
    expect(slideId()).toBe('intro');
    tick(STORY_MS - 1);
    expect(slideId()).toBe('intro');
    tick(1);
    expect(slideId()).toBe('posts');
    // A tap halfway through the next screen starts a full count on the one after.
    tick(STORY_MS / 2);
    fireEvent.click(screen.getByRole('button', { name: 'Próximo' }));
    expect(slideId()).toBe('followers');
    tick(STORY_MS - 1);
    expect(slideId()).toBe('followers');
    tick(1);
    expect(slideId()).not.toBe('followers');
  });

  it('stops on the last screen', () => {
    render(
      <RewindPlayer snapshot={cl} viewer="client" lang="pt" onClose={() => {}} initialIndex={99} />,
    );
    expect(slideId()).toBe('summary');
    tick(STORY_MS * 3);
    expect(slideId()).toBe('summary');
    expect(screen.queryByRole('button', { name: 'Pausar' })).toBeNull();
  });

  it('pauses while held, keeps what was left, and a long press is not a tap', () => {
    render(<RewindPlayer snapshot={cl} viewer="client" lang="pt" onClose={() => {}} />);
    tick(STORY_MS - 1000);
    const nextZone = screen.getByRole('button', { name: 'Próximo' });
    fireEvent.pointerDown(nextZone, { button: 0 });
    tick(STORY_MS * 2);
    expect(slideId()).toBe('intro');
    fireEvent.pointerUp(window);
    fireEvent.click(nextZone); // the click that ends a long press
    expect(slideId()).toBe('intro');
    tick(999);
    expect(slideId()).toBe('intro');
    tick(1);
    expect(slideId()).toBe('posts');
  });

  it('a press on the first screen pauses it, and the previous zone never goes back', () => {
    render(<RewindPlayer snapshot={cl} viewer="client" lang="pt" onClose={() => {}} />);
    const prevZone = screen.getByRole('button', { name: 'Anterior' });
    expect(prevZone).toHaveAttribute('aria-disabled', 'true');
    fireEvent.pointerDown(prevZone, { button: 0 });
    tick(STORY_MS + 10);
    expect(slideId()).toBe('intro');
    fireEvent.pointerCancel(window);
    tick(STORY_MS);
    expect(slideId()).toBe('posts');
  });

  it('pauses and resumes with the button', () => {
    render(<RewindPlayer snapshot={cl} viewer="client" lang="pt" onClose={() => {}} />);
    tick(2000);
    fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
    tick(STORY_MS * 2);
    expect(slideId()).toBe('intro');
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    tick(STORY_MS - 2001);
    expect(slideId()).toBe('intro');
    tick(1);
    expect(slideId()).toBe('posts');
  });

  it('pauses while the share sheet is open', () => {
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
    tick(STORY_MS * 2);
    expect(slideId()).toBe('intro');
    fireEvent.click(document.querySelector('.rw-sheet-close')!);
    tick(STORY_MS);
    expect(slideId()).toBe('posts');
  });

  it('pauses while the tab is hidden', () => {
    render(<RewindPlayer snapshot={cl} viewer="client" lang="pt" onClose={() => {}} />);
    const vis = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    tick(STORY_MS * 2);
    expect(slideId()).toBe('intro');
    vis.mockReturnValue('visible');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    tick(STORY_MS);
    expect(slideId()).toBe('posts');
    vis.mockRestore();
  });

  it('never runs inline (the review screen)', () => {
    render(<RewindPlayer snapshot={cl} viewer="client" lang="pt" inline />);
    tick(STORY_MS * 3);
    expect(slideId()).toBe('intro');
    expect(screen.queryByRole('button', { name: 'Pausar' })).toBeNull();
  });

  it('never runs under reduced motion', () => {
    const mm = vi.spyOn(window, 'matchMedia').mockImplementation(
      (q: string) =>
        ({
          matches: q.includes('reduce'),
          media: q,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    render(<RewindPlayer snapshot={cl} viewer="client" lang="pt" onClose={() => {}} />);
    tick(STORY_MS * 3);
    expect(slideId()).toBe('intro');
    mm.mockRestore();
  });
});
