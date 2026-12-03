import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installHubShell, removeHubShell } from '../../app/__tests__/nativeTestShell';
import { PageBlocks } from '../PageBlocks';
import type { HubContentBlock } from '../../types';

const blocks: HubContentBlock[] = [
  { type: 'link', content: 'Site', href: 'https://exemplo.com.br/a' },
  { type: 'markdown', content: 'Veja [o guia](https://exemplo.com.br/guia).' },
];

function click(name: string) {
  const link = screen.getByRole('link', { name });
  const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
  fireEvent(link, ev);
  return { link, prevented: ev.defaultPrevented };
}

describe('PageBlocks outside links', () => {
  afterEach(() => {
    removeHubShell();
    vi.restoreAllMocks();
  });

  it('outside the shell keep href, target=_blank and rel, and follow the anchor', () => {
    render(<PageBlocks blocks={blocks} />);
    for (const [name, href] of [
      ['Site', 'https://exemplo.com.br/a'],
      ['o guia', 'https://exemplo.com.br/guia'],
    ]) {
      const { link, prevented } = click(name);
      expect(link).toHaveAttribute('href', href);
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      expect(prevented).toBe(false);
    }
  });

  it('in the shell open Safari through openUrl instead of following the anchor', () => {
    const openUrl = vi.fn().mockResolvedValue(undefined);
    installHubShell({ openUrl });
    render(<PageBlocks blocks={blocks} />);
    expect(click('Site').prevented).toBe(true);
    expect(click('o guia').prevented).toBe(true);
    expect(openUrl.mock.calls).toEqual([
      [{ url: 'https://exemplo.com.br/a' }],
      [{ url: 'https://exemplo.com.br/guia' }],
    ]);
  });
});
