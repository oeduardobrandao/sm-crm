import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IdeiaImage } from '../../types';

vi.mock('../../api', () => ({ deleteIdeiaImage: vi.fn() }));
vi.mock('../../services/ideiaMedia', () => ({ uploadIdeiaImage: vi.fn() }));

import { deleteIdeiaImage } from '../../api';
import { uploadIdeiaImage } from '../../services/ideiaMedia';
import { useIdeiaImages } from '../useIdeiaImages';

const mockedUpload = vi.mocked(uploadIdeiaImage);
const mockedDelete = vi.mocked(deleteIdeiaImage);

function image(i: number): IdeiaImage {
  return {
    id: i,
    file_id: 100 + i,
    url: `https://cdn.x/${i}.png`,
    thumbnail_url: null,
    blur_data_url: null,
    width: 10,
    height: 10,
    sort_order: i,
  } as IdeiaImage;
}

function file(name: string): File {
  return new File(['x'], name, { type: 'image/png' });
}

function setup(images: IdeiaImage[]) {
  const onChanged = vi.fn();
  const hook = renderHook(() => useIdeiaImages({ token: 'tok', ideiaId: 'i1', images, onChanged }));
  return { hook, onChanged };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedUpload.mockResolvedValue(image(0));
  mockedDelete.mockResolvedValue({ ok: true });
});

describe('useIdeiaImages', () => {
  it('uploads only the free slots, with sort orders continuing from the existing images', async () => {
    const images = Array.from({ length: 7 }, (_, i) => image(i));
    const { hook, onChanged } = setup(images);
    expect(hook.result.current.atCap).toBe(false);

    await act(async () => {
      await hook.result.current.addFiles(['a', 'b', 'c', 'd', 'e'].map((n) => file(`${n}.png`)));
    });

    expect(mockedUpload).toHaveBeenCalledTimes(3);
    expect(mockedUpload.mock.calls.map((c) => c[0].sortOrder)).toEqual([7, 8, 9]);
    expect(mockedUpload.mock.calls.map((c) => c[0].file.name)).toEqual(['a.png', 'b.png', 'c.png']);
    expect(mockedUpload.mock.calls[0][0]).toMatchObject({ token: 'tok', ideiaId: 'i1' });
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(hook.result.current.busy).toBe(false);
    expect(hook.result.current.error).toBeNull();
  });

  it('is at cap with 10 images', () => {
    const { hook } = setup(Array.from({ length: 10 }, (_, i) => image(i)));
    expect(hook.result.current.atCap).toBe(true);
  });

  it('ignores an empty pick', async () => {
    const { hook, onChanged } = setup([]);
    await act(async () => {
      await hook.result.current.addFiles(null);
      await hook.result.current.addFiles([]);
    });
    expect(mockedUpload).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('an upload error sets error from the message and still clears busy', async () => {
    mockedUpload.mockRejectedValueOnce(new Error('Formato não suportado.'));
    const { hook, onChanged } = setup([]);

    await act(async () => {
      await hook.result.current.addFiles([file('a.png')]);
    });

    expect(hook.result.current.error).toBe('Formato não suportado.');
    expect(hook.result.current.busy).toBe(false);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('a failure midway still refreshes, so the images that did upload show up', async () => {
    mockedUpload
      .mockResolvedValueOnce(image(0))
      .mockResolvedValueOnce(image(1))
      .mockRejectedValueOnce(new Error('Falha de rede.'));
    const { hook, onChanged } = setup([]);

    await act(async () => {
      await hook.result.current.addFiles(['a', 'b', 'c', 'd'].map((n) => file(`${n}.png`)));
    });

    // Stops at the failing file: the fourth is never tried.
    expect(mockedUpload).toHaveBeenCalledTimes(3);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(hook.result.current.error).toBe('Falha de rede.');
    expect(hook.result.current.busy).toBe(false);
  });

  it('after a partial failure, the refreshed images drive the next sort order and the cap', async () => {
    mockedUpload.mockResolvedValueOnce(image(8)).mockRejectedValueOnce(new Error('Falhou.'));
    const onChanged = vi.fn();
    let images = Array.from({ length: 8 }, (_, i) => image(i));
    const hook = renderHook(() =>
      useIdeiaImages({ token: 'tok', ideiaId: 'i1', images, onChanged }),
    );

    await act(async () => {
      await hook.result.current.addFiles([file('a.png'), file('b.png')]);
    });
    expect(onChanged).toHaveBeenCalledTimes(1);

    // What the refetch triggered by onChanged brings back: the one image that went through.
    images = [...images, image(8)];
    hook.rerender();
    mockedUpload.mockClear();
    mockedUpload.mockResolvedValue(image(9));

    await act(async () => {
      await hook.result.current.addFiles([file('c.png'), file('d.png')]);
    });
    expect(mockedUpload).toHaveBeenCalledTimes(1);
    expect(mockedUpload.mock.calls[0][0].sortOrder).toBe(9);
  });

  it('remove calls deleteIdeiaImage and onChanged', async () => {
    const { hook, onChanged } = setup([image(0)]);
    await act(async () => {
      await hook.result.current.remove(100);
    });
    expect(mockedDelete).toHaveBeenCalledWith('tok', 'i1', 100);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(hook.result.current.busy).toBe(false);
  });

  it('a remove error sets error and does not call onChanged', async () => {
    mockedDelete.mockRejectedValueOnce(new Error('Falhou.'));
    const { hook, onChanged } = setup([image(0)]);
    await act(async () => {
      await hook.result.current.remove(100);
    });
    expect(hook.result.current.error).toBe('Falhou.');
    expect(onChanged).not.toHaveBeenCalled();
  });
});
