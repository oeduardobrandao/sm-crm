import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { externalLinkProps, openExternal } from '../externalLink';
import { installHubShell, removeHubShell } from './nativeTestShell';

describe('openExternal', () => {
  let open: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    open = vi.spyOn(window, 'open').mockImplementation(() => null);
  });
  afterEach(() => {
    removeHubShell();
    vi.restoreAllMocks();
  });

  it('in the browser opens a new tab with the feature string PostAppPage used', () => {
    openExternal('https://www.instagram.com/p/abc/');
    expect(open).toHaveBeenCalledWith(
      'https://www.instagram.com/p/abc/',
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('refuses javascript: everywhere', () => {
    openExternal('javascript:alert(1)');
    expect(open).not.toHaveBeenCalled();
    const openUrl = vi.fn().mockResolvedValue(undefined);
    installHubShell({ openUrl });
    openExternal('javascript:alert(1)');
    expect(openUrl).not.toHaveBeenCalled();
  });

  it('in the shell calls openUrl with https URLs only, never window.open', () => {
    const openUrl = vi.fn().mockResolvedValue(undefined);
    installHubShell({ openUrl });
    openExternal('https://www.tiktok.com/@x/video/1');
    expect(openUrl).toHaveBeenCalledWith({ url: 'https://www.tiktok.com/@x/video/1' });
    openExternal('http://insecure.example.com/');
    expect(openUrl).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
  });

  it('in the shell never throws when the bridge fails', async () => {
    installHubShell({ openUrl: vi.fn().mockRejectedValue(new Error('bridge')) });
    expect(() => openExternal('https://example.com/')).not.toThrow();
    installHubShell({
      openUrl: () => {
        throw new Error('sync');
      },
    });
    expect(() => openExternal('https://example.com/')).not.toThrow();
  });
});

describe('externalLinkProps', () => {
  afterEach(() => {
    removeHubShell();
    vi.restoreAllMocks();
  });

  it('keeps href, target=_blank and rel=noopener noreferrer', () => {
    const props = externalLinkProps('https://www.mesaas.com.br/privacidade');
    expect(props).toMatchObject({
      href: 'https://www.mesaas.com.br/privacidade',
      target: '_blank',
      rel: 'noopener noreferrer',
    });
  });

  it('sanitizes the href', () => {
    expect(externalLinkProps('javascript:alert(1)').href).toBe('#');
  });

  it('in the browser lets the click through', () => {
    const preventDefault = vi.fn();
    externalLinkProps('https://example.com/').onClick({ preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it('in the shell prevents the default and opens through openUrl', () => {
    const openUrl = vi.fn().mockResolvedValue(undefined);
    installHubShell({ openUrl });
    const preventDefault = vi.fn();
    externalLinkProps('https://example.com/').onClick({ preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(openUrl).toHaveBeenCalledWith({ url: 'https://example.com/' });
  });
});
