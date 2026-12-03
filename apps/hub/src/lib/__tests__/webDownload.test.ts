import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadViaAnchor } from '../webDownload';

describe('downloadViaAnchor', () => {
  afterEach(() => vi.restoreAllMocks());

  it('clicks a temporary <a download target=_blank> and removes it', () => {
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this);
      expect(this.isConnected).toBe(true);
    });
    downloadViaAnchor('https://cdn.example.com/manual.pdf', 'manual.pdf');
    expect(clicked).toHaveLength(1);
    const a = clicked[0];
    expect(a.href).toBe('https://cdn.example.com/manual.pdf');
    expect(a.download).toBe('manual.pdf');
    expect(a.target).toBe('_blank');
    expect(a.rel).toBe('noopener noreferrer');
    expect(a.isConnected).toBe(false);
  });

  it('refuses a javascript: URL', () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    downloadViaAnchor('javascript:alert(1)', 'x.txt');
    expect(click).not.toHaveBeenCalled();
  });
});
