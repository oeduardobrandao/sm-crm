import { act, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import { HubImageViewer } from '../HubImageViewer';

beforeEach(() => {
  i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
  void i18n.changeLanguage('pt');
});

describe('HubImageViewer', () => {
  it('renders nothing when closed', () => {
    render(
      <HubImageViewer src="https://x.com/a.png" alt="Logo" open={false} onOpenChange={vi.fn()} />,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the image and closes by button and Escape', () => {
    const onOpenChange = vi.fn();
    render(
      <HubImageViewer src="https://x.com/a.png" alt="Logo" open onOpenChange={onOpenChange} />,
    );
    expect(screen.getByRole('img', { name: 'Logo' })).toHaveAttribute('src', 'https://x.com/a.png');
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onOpenChange).toHaveBeenCalledTimes(2);
  });

  it('does not render a hostile src', () => {
    render(<HubImageViewer src="javascript:alert(1)" alt="Logo" open onOpenChange={vi.fn()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('pushes a history entry and closes on browser Back without calling history.back', async () => {
    const onOpenChange = vi.fn();
    const push = vi.spyOn(window.history, 'pushState');
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    const { unmount } = render(
      <HubImageViewer src="https://x.com/a.png" alt="Logo" open onOpenChange={onOpenChange} />,
    );
    await act(async () => {});
    expect(push).toHaveBeenCalledTimes(1);
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    unmount();
    expect(back).not.toHaveBeenCalled();
  });

  it('pops its own entry when closed from outside', async () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    const { rerender } = render(
      <HubImageViewer src="https://x.com/a.png" alt="Logo" open onOpenChange={vi.fn()} />,
    );
    await act(async () => {});
    rerender(
      <HubImageViewer src="https://x.com/a.png" alt="Logo" open={false} onOpenChange={vi.fn()} />,
    );
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('pops its own entry on unmount while open', async () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    const { unmount } = render(
      <HubImageViewer src="https://x.com/a.png" alt="Logo" open onOpenChange={vi.fn()} />,
    );
    await act(async () => {});
    unmount();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('survives StrictMode: one entry, never closes itself', async () => {
    const onOpenChange = vi.fn();
    const push = vi.spyOn(window.history, 'pushState');
    render(
      <StrictMode>
        <HubImageViewer src="https://x.com/a.png" alt="Logo" open onOpenChange={onOpenChange} />
      </StrictMode>,
    );
    await act(async () => {});
    await new Promise((r) => setTimeout(r, 20));
    expect(push).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('focuses the close button on open and restores focus on close', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const { rerender } = render(
      <HubImageViewer src="https://x.com/a.png" alt="Logo" open onOpenChange={vi.fn()} />,
    );
    expect(screen.getByRole('button', { name: 'Fechar' })).toHaveFocus();
    rerender(
      <HubImageViewer src="https://x.com/a.png" alt="Logo" open={false} onOpenChange={vi.fn()} />,
    );
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it('locks body scroll while open and restores it (StrictMode too)', () => {
    document.body.style.overflow = 'auto';
    const { rerender, unmount } = render(
      <StrictMode>
        <HubImageViewer src="https://x.com/a.png" alt="Logo" open onOpenChange={vi.fn()} />
      </StrictMode>,
    );
    expect(document.body.style.overflow).toBe('hidden');
    rerender(
      <StrictMode>
        <HubImageViewer src="https://x.com/a.png" alt="Logo" open={false} onOpenChange={vi.fn()} />
      </StrictMode>,
    );
    expect(document.body.style.overflow).toBe('auto');
    unmount();
    document.body.style.overflow = '';
  });
});
