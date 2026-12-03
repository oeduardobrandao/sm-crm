import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import { HubViewerFrame } from '../HubViewerFrame';

beforeEach(() => {
  i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
  void i18n.changeLanguage('pt');
  window.history.replaceState({ idx: 3, key: 'page' }, '');
});
afterEach(() => {
  vi.restoreAllMocks();
});

function frame(onRequestClose: () => boolean | void, open = true) {
  return (
    <HubViewerFrame open={open} label="Mídia" onRequestClose={onRequestClose}>
      <p>conteúdo</p>
    </HubViewerFrame>
  );
}

describe('HubViewerFrame', () => {
  it('ignores a pop that lands back on its own entry (a sheet above closing)', async () => {
    const onRequestClose = vi.fn();
    render(frame(onRequestClose));
    await act(async () => {});
    const own = window.history.state;
    expect(own.hubViewerFrame).toBeTruthy();
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: own }));
    });
    expect(onRequestClose).not.toHaveBeenCalled();
  });

  it('ignores a pop that lands on another entry above its own (a confirm over a sheet)', async () => {
    const onRequestClose = vi.fn();
    render(frame(onRequestClose));
    await act(async () => {});
    act(() => {
      window.dispatchEvent(
        new PopStateEvent('popstate', { state: { idx: 4, key: 'sheet', usr: null } }),
      );
    });
    expect(onRequestClose).not.toHaveBeenCalled();
  });

  it('closes on a pop that lands below its entry', async () => {
    const onRequestClose = vi.fn();
    render(frame(onRequestClose));
    await act(async () => {});
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: { idx: 3, key: 'page' } }));
    });
    expect(onRequestClose).toHaveBeenCalledTimes(1);
  });

  it('re-pushes its entry when the parent refuses a Back close', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    const onRequestClose = vi.fn(() => false);
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    const { unmount } = render(frame(onRequestClose));
    await act(async () => {});
    expect(push).toHaveBeenCalledTimes(1);
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: { idx: 3, key: 'page' } }));
    });
    expect(onRequestClose).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(2);
    expect(window.history.state.hubViewerFrame).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Mídia' })).toBeInTheDocument();
    // Still its own entry: closing from inside pops it.
    unmount();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('does not push again when a button or Escape close is refused', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    const onRequestClose = vi.fn(() => false);
    render(frame(onRequestClose));
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onRequestClose).toHaveBeenCalledTimes(2);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('leaves an Escape a sheet above already handled', async () => {
    const onRequestClose = vi.fn();
    render(frame(onRequestClose));
    const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    ev.preventDefault();
    document.dispatchEvent(ev);
    expect(onRequestClose).not.toHaveBeenCalled();
  });

  it('renders the toolbar only when given', () => {
    const { rerender, container } = render(frame(vi.fn()));
    expect(document.querySelector('.hub-app-viewer__toolbar')).toBeNull();
    rerender(
      <HubViewerFrame open label="Mídia" onRequestClose={vi.fn()} toolbar={<button>x</button>}>
        <p>c</p>
      </HubViewerFrame>,
    );
    expect(document.querySelector('.hub-app-viewer__toolbar')).not.toBeNull();
    expect(container).toBeTruthy();
  });
});
