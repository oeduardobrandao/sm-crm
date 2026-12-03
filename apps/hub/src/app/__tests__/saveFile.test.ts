import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const anchor = vi.hoisted(() => vi.fn());
vi.mock('../../lib/webDownload', () => ({ downloadViaAnchor: anchor }));

import { fileNameFor, saveFiles } from '../saveFile';
import { installHubShell, removeHubShell } from './nativeTestShell';

const items = [
  { url: 'https://cdn.example.com/a.jpg', filename: '01.jpg' },
  { url: 'https://cdn.example.com/b.mp4', filename: '02.mp4' },
];

describe('saveFiles', () => {
  beforeEach(() => anchor.mockReset());
  afterEach(() => removeHubShell());

  it('in the shell passes the exact items to shareFiles and resolves shared', async () => {
    const shareFiles = vi.fn().mockResolvedValue({ completed: true });
    installHubShell({ shareFiles });
    const web = vi.fn();
    await expect(saveFiles(items, { web })).resolves.toBe('shared');
    expect(shareFiles).toHaveBeenCalledTimes(1);
    expect(shareFiles).toHaveBeenCalledWith({ files: items });
    expect(web).not.toHaveBeenCalled();
    expect(anchor).not.toHaveBeenCalled();
  });

  it('in the shell a closed sheet is cancelled, never an error', async () => {
    installHubShell({ shareFiles: vi.fn().mockResolvedValue({ completed: false }) });
    await expect(saveFiles(items)).resolves.toBe('cancelled');
  });

  it('in the shell rejects when the native download fails', async () => {
    installHubShell({ shareFiles: vi.fn().mockRejectedValue(new Error('HTTP 403')) });
    await expect(saveFiles(items)).rejects.toThrow('HTTP 403');
  });

  it('in a shell binary without shareFiles takes the browser path', async () => {
    installHubShell({ openUrl: vi.fn() });
    const web = vi.fn().mockResolvedValue(undefined);
    await expect(saveFiles(items, { web })).resolves.toBe('saved');
    expect(web).toHaveBeenCalledTimes(1);
    await expect(saveFiles(items)).resolves.toBe('saved');
    expect(anchor).toHaveBeenCalledTimes(2);
  });

  it('outside the shell runs opts.web when given', async () => {
    const web = vi.fn().mockResolvedValue(undefined);
    await expect(saveFiles(items, { web })).resolves.toBe('saved');
    expect(web).toHaveBeenCalledTimes(1);
    expect(anchor).not.toHaveBeenCalled();
  });

  it('outside the shell rejects when opts.web rejects', async () => {
    await expect(
      saveFiles(items, { web: () => Promise.reject(new Error('boom')) }),
    ).rejects.toThrow('boom');
  });

  it('outside the shell downloads one anchor per item without opts.web', async () => {
    await expect(saveFiles(items)).resolves.toBe('saved');
    expect(anchor.mock.calls).toEqual([
      ['https://cdn.example.com/a.jpg', '01.jpg'],
      ['https://cdn.example.com/b.mp4', '02.mp4'],
    ]);
  });

  it('an empty list resolves saved and calls nothing', async () => {
    const web = vi.fn();
    await expect(saveFiles([], { web })).resolves.toBe('saved');
    expect(web).not.toHaveBeenCalled();
    expect(anchor).not.toHaveBeenCalled();
    const shareFiles = vi.fn();
    installHubShell({ shareFiles });
    await expect(saveFiles([], { web })).resolves.toBe('saved');
    expect(shareFiles).not.toHaveBeenCalled();
  });
});

describe('fileNameFor', () => {
  it('keeps a name that already has an extension', () => {
    expect(fileNameFor('manual.pdf', 'https://x.com/f/abc.png')).toBe('manual.pdf');
  });

  it("adds the URL's extension when the name has none", () => {
    expect(fileNameFor('Manual da marca', 'https://x.com/f/abc.PDF?sig=1#p')).toBe(
      'Manual da marca.PDF',
    );
  });

  it('leaves the name alone when the URL has no extension either', () => {
    expect(fileNameFor('logo', 'https://x.com/f/abc')).toBe('logo');
    expect(fileNameFor('logo', 'not a url')).toBe('logo');
  });

  it('strips slashes, backslashes and colons', () => {
    expect(fileNameFor('a/b\\c:d.png', 'https://x.com/z.jpg')).toBe('abcd.png');
  });
});
