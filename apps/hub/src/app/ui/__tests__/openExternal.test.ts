import { afterEach, describe, expect, it, vi } from 'vitest';
import { openInNewTab } from '../openExternal';

afterEach(() => vi.restoreAllMocks());

describe('openExternal', () => {
  it('does nothing for a javascript: URL', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    openInNewTab('javascript:alert(1)');
    expect(open).not.toHaveBeenCalled();
  });

  it('openInNewTab opens noopener', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    openInNewTab('https://example.com/x');
    expect(open).toHaveBeenCalledWith('https://example.com/x', '_blank', 'noopener,noreferrer');
  });
});
