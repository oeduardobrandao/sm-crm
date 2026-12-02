import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installHubShell, removeHubShell } from '../../app/__tests__/nativeTestShell';
import { RichTextContent } from '../RichTextTiptap';

const doc = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        {
          type: 'text',
          text: 'o guia',
          marks: [{ type: 'link', attrs: { href: 'https://exemplo.com.br/guia' } }],
        },
      ],
    },
  ],
};

async function clickLink() {
  const link = await screen.findByRole('link', { name: 'o guia' });
  const ev = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
  fireEvent(link, ev);
  return { link, prevented: ev.defaultPrevented };
}

describe('RichTextContent read-only links', () => {
  afterEach(() => {
    removeHubShell();
    vi.restoreAllMocks();
  });

  it('outside the shell keep the new-tab anchor and follow it natively', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(<RichTextContent content={doc} />);
    const { link, prevented } = await clickLink();
    expect(link).toHaveAttribute('href', 'https://exemplo.com.br/guia');
    expect(link).toHaveAttribute('target', '_blank');
    expect(prevented).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it('in the shell open Safari through openUrl instead of following the anchor', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const openUrl = vi.fn().mockResolvedValue(undefined);
    installHubShell({ openUrl });
    render(<RichTextContent content={doc} />);
    const { prevented } = await clickLink();
    expect(prevented).toBe(true);
    expect(openUrl).toHaveBeenCalledWith({ url: 'https://exemplo.com.br/guia' });
    expect(open).not.toHaveBeenCalled();
  });

  it('an editable editor never opens the link, in the shell either', async () => {
    const openUrl = vi.fn().mockResolvedValue(undefined);
    installHubShell({ openUrl });
    render(<RichTextContent content={doc} editable />);
    await clickLink();
    expect(openUrl).not.toHaveBeenCalled();
  });
});
