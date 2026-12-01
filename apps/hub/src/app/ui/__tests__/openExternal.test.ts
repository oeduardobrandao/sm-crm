import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadFile, openInNewTab } from '../openExternal';

afterEach(() => vi.restoreAllMocks());

describe('openExternal', () => {
  it('downloadFile clicks a temporary noopener anchor and removes it', () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.href).toBe('https://cdn.example.com/a.pdf');
      expect(this.target).toBe('_blank');
      expect(this.rel).toBe('noopener');
      expect(this.hasAttribute('download')).toBe(true);
    });
    downloadFile('https://cdn.example.com/a.pdf');
    expect(click).toHaveBeenCalledTimes(1);
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('does nothing for a javascript: URL', () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    downloadFile('javascript:alert(1)');
    openInNewTab('javascript:alert(1)');
    expect(click).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it('openInNewTab opens noopener', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    openInNewTab('https://example.com/x');
    expect(open).toHaveBeenCalledWith('https://example.com/x', '_blank', 'noopener');
  });
});
