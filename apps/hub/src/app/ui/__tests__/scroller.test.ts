import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getScrollY,
  onScroll,
  scrollHeight,
  scrollToBottom,
  scrollToY,
  viewportHeight,
} from '../scroller';

// In app mode the inherited CRM globals make document.body the scroller, never the window.
describe('scroller', () => {
  afterEach(() => {
    document.body.scrollTop = 0;
    vi.restoreAllMocks();
  });

  it('reads and writes body.scrollTop, never the window', () => {
    const winScroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    let top = 0;
    vi.spyOn(document.body, 'scrollTop', 'get').mockImplementation(() => top);
    vi.spyOn(document.body, 'scrollTop', 'set').mockImplementation((v: number) => {
      top = v;
    });
    scrollToY(240);
    expect(getScrollY()).toBe(240);
    expect(winScroll).not.toHaveBeenCalled();
  });

  it('measures body and scrolls to its end', () => {
    vi.spyOn(document.body, 'scrollHeight', 'get').mockReturnValue(3000);
    vi.spyOn(document.body, 'clientHeight', 'get').mockReturnValue(800);
    const set = vi.fn();
    vi.spyOn(document.body, 'scrollTop', 'set').mockImplementation(set);
    expect(scrollHeight()).toBe(3000);
    expect(viewportHeight()).toBe(800);
    scrollToBottom();
    expect(set).toHaveBeenCalledWith(3000);
  });

  it('listens to scroll on body and unsubscribes', () => {
    const cb = vi.fn();
    const off = onScroll(cb);
    document.body.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('scroll'));
    expect(cb).toHaveBeenCalledTimes(1);
    off();
    document.body.dispatchEvent(new Event('scroll'));
    expect(cb).toHaveBeenCalledTimes(1);
  });
});
