// "O post do ano.": the media frame shows the whole image, whatever its aspect ratio. jsdom has no
// layout, so this pins the states and the CSS contract; the real sizes were checked in a browser.
import { fireEvent, render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import workspace from '../fixtures/workspace.json';
import { RewindPlayer } from '../src/RewindPlayer';
import type { RewindSnapshot } from '../src/types';

const URL_ = 'https://cdn.example.com/top.jpg';
const snap = {
  ...(workspace as RewindSnapshot),
  top_post: { ...(workspace as RewindSnapshot).top_post!, thumbnail_url: URL_ },
} as RewindSnapshot;

function openTopPost() {
  render(<RewindPlayer snapshot={snap} viewer="owner" lang="pt" onClose={() => {}} />);
  for (let k = 0; k < 20; k++) {
    if (document.querySelector('.rw-root')?.getAttribute('data-rewind-slide') === 'top_post') break;
    fireEvent.keyDown(document, { key: 'ArrowRight' });
  }
  return document.querySelector('.rw-thumb')!;
}

describe('top post media frame', () => {
  it('holds a placeholder until the image loads, then frames the image itself', () => {
    const thumb = openTopPost();
    expect(thumb.className).toContain('rw-thumb--empty');
    const img = thumb.querySelector('img')!;
    expect(img.getAttribute('src')).toBe(URL_);
    fireEvent.load(img);
    expect(document.querySelector('.rw-thumb')!.className).toContain('rw-thumb--media');
    expect(document.querySelector('.rw-thumb .rw-chip')?.textContent).toBeTruthy();
  });

  it('falls back to the placeholder when the image fails', () => {
    const thumb = openTopPost();
    fireEvent.error(thumb.querySelector('img')!);
    const after = document.querySelector('.rw-thumb')!;
    expect(after.className).toContain('rw-thumb--empty');
    expect(after.querySelector('img')).toBeNull();
  });

  it('never crops: no object-fit cover, the image keeps its ratio inside both limits', () => {
    const css = readFileSync(resolve(__dirname, '../src/rewind.css'), 'utf8');
    const rules = [...css.matchAll(/([^{}]*\.rw-thumb[^{}]*)\{([^}]*)\}/g)];
    expect(rules.length).toBeGreaterThan(0);
    for (const [, , body] of rules) expect(body).not.toMatch(/object-fit:\s*cover/);
    const media = /\.rw-thumb--media > img \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(media).toMatch(/width:\s*auto/);
    expect(media).toMatch(/height:\s*auto/);
    expect(media).toMatch(/max-width:\s*100%/);
    expect(media).toMatch(/max-height:\s*var\(--rw-thumb-max\)/);
    // The limit comes from the content box, so the slide fits at every stage height.
    expect(css).toMatch(/container-type:\s*size/);
    expect(css).toMatch(/--rw-thumb-max:\s*clamp\([^;]*cqh/);
  });
});
