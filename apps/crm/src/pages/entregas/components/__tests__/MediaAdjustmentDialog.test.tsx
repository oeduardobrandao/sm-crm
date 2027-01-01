import type * as React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MediaAdjustmentDialog } from '../MediaAdjustmentDialog';
import { replacePostMedia } from '@/services/mediaAdjustment';
import type { PostMedia } from '@/store';

vi.mock('@/services/mediaAdjustment', () => ({ replacePostMedia: vi.fn() }));
vi.mock('@/services/postMedia', () => ({
  probeImage: vi.fn(async () => ({ width: 1080, height: 1440 })),
  probeVideo: vi.fn(),
}));
vi.mock('../../media-editor/render', () => ({
  drawAdjustment: vi.fn(),
  adjustedFilename: () => 'adjusted.jpg',
  jpegFromCanvas: vi.fn(async () => new File(['jpeg'], 'adjusted.jpg', { type: 'image/jpeg' })),
}));

const media = {
  id: 1,
  post_id: 42,
  kind: 'image',
  original_filename: 'photo.jpg',
  url: null,
  width: 1080,
  height: 1440,
} as PostMedia;

describe('MediaAdjustmentDialog', () => {
  it('shows all agreed feed ratios and black apply action', () => {
    render(
      <MediaAdjustmentDialog
        media={media}
        forStories={false}
        onClose={vi.fn()}
        onUpdated={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: /3:4/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /1,91:1/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aplicar ajuste' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Aplicar ajuste' }).className).toContain(
      'bg-[#12151a]',
    );
  });
  it('offers background controls only for fit, and reset returns to crop', () => {
    render(
      <MediaAdjustmentDialog
        media={media}
        forStories={false}
        onClose={vi.fn()}
        onUpdated={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Encaixar' }));
    expect(screen.getByRole('button', { name: 'Desfocado' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Redefinir' }));
    expect(screen.queryByRole('button', { name: 'Desfocado' })).not.toBeInTheDocument();
  });
  it('uses the Story video size and duration independently of Reels', () => {
    render(
      <MediaAdjustmentDialog
        media={{ ...media, kind: 'video' }}
        forStories
        onClose={vi.fn()}
        onUpdated={vi.fn()}
      />,
    );
    expect(screen.getByText(/100 MB/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /9:16/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /3:4/ })).not.toBeInTheDocument();
  });
  it('locks a standalone video (Reel) to 9:16 but offers feed ratios once it is a carousel item', () => {
    const { rerender } = render(
      <MediaAdjustmentDialog
        media={{ ...media, kind: 'video' }}
        forStories={false}
        onClose={vi.fn()}
        onUpdated={vi.fn()}
      />,
    );
    expect(screen.getByText(/Instagram · Reel/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /9:16/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /3:4/ })).not.toBeInTheDocument();

    rerender(
      <MediaAdjustmentDialog
        media={{ ...media, kind: 'video' }}
        forStories={false}
        isCarousel
        onClose={vi.fn()}
        onUpdated={vi.fn()}
      />,
    );
    expect(screen.getByText(/Instagram · Feed \/ Carrossel/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /3:4/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /1,91:1/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^9:16/ })).not.toBeInTheDocument();
  });
  it.each([
    ['a lone video', false],
    ['a carousel item', true],
  ])('names no Instagram surface for %s when Instagram is not a destination', (_, isCarousel) => {
    const dialog = (targetsInstagram: boolean) => (
      <MediaAdjustmentDialog
        media={{ ...media, kind: 'video' }}
        forStories={false}
        isCarousel={isCarousel}
        targetsInstagram={targetsInstagram}
        onClose={vi.fn()}
        onUpdated={vi.fn()}
      />
    );
    const { rerender } = render(dialog(true));
    expect(screen.getByText(/^Instagram · /)).toBeInTheDocument();
    rerender(dialog(false));
    expect(screen.queryByText(/^Instagram · /)).toBeNull();
  });
  describe('initial ratio', () => {
    const renderDialog = (props: Partial<React.ComponentProps<typeof MediaAdjustmentDialog>>) =>
      render(
        <MediaAdjustmentDialog
          media={{ ...media, kind: 'video' }}
          forStories={false}
          onClose={vi.fn()}
          onUpdated={vi.fn()}
          {...props}
        />,
      );
    const pressed = () =>
      screen
        .getAllByRole('button', { pressed: true })
        .map((b) => b.textContent)
        .find((text) => text?.includes('×'));

    it('opens a video alone at 9:16 unless told otherwise', () => {
      renderDialog({});
      expect(pressed()).toBe('9:161080 × 1920');
    });
    it('opens at 16:9 when asked, and reset goes back to it', () => {
      renderDialog({ initialRatio: '16:9' });
      expect(pressed()).toBe('16:91920 × 1080');
      fireEvent.click(screen.getByRole('button', { name: /^1:1/ }));
      expect(pressed()).toBe('1:11080 × 1080');
      fireEvent.click(screen.getByRole('button', { name: 'Redefinir' }));
      expect(pressed()).toBe('16:91920 × 1080');
    });
    it('ignores a ratio the surface does not offer', () => {
      const { unmount } = renderDialog({ initialRatio: '16:9', forStories: true });
      expect(pressed()).toBe('9:161080 × 1920');
      unmount();
      renderDialog({ initialRatio: '16:9', isCarousel: true });
      expect(pressed()).toBe('4:51080 × 1350');
    });
  });
  it('shows a download percentage while the media streams in', async () => {
    let controllerRef: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controllerRef = controller;
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        headers: new Headers({ 'content-length': '10' }),
        body: stream,
      })),
    );
    render(
      <MediaAdjustmentDialog
        media={{ ...media, url: 'https://example.test/image.jpg' }}
        forStories={false}
        onClose={vi.fn()}
        onUpdated={vi.fn()}
      />,
    );
    expect(document.body.textContent).toContain('Carregando mídia…');
    controllerRef!.enqueue(new Uint8Array(5));
    await waitFor(() => expect(document.body.textContent).toContain('Carregando mídia (50%)'));
    controllerRef!.enqueue(new Uint8Array(5));
    controllerRef!.close();
  });
});

async function loadEditableImage(onClose = vi.fn(), onUpdated = vi.fn(), onReplaced = vi.fn()) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      headers: new Headers({ 'content-length': '6', 'content-type': 'image/jpeg' }),
      blob: async () => new Blob(['source'], { type: 'image/jpeg' }),
    })),
  );
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    {} as CanvasRenderingContext2D,
  );
  const view = render(
    <MediaAdjustmentDialog
      media={{ ...media, url: 'https://example.test/image.jpg' }}
      forStories={false}
      onClose={onClose}
      onUpdated={onUpdated}
      onReplaced={onReplaced}
    />,
  );
  await waitFor(() => expect(document.querySelector('img[src="blob:preview"]')).toBeTruthy());
  const image = document.querySelector('img[src="blob:preview"]')!;
  Object.defineProperties(image, { naturalWidth: { value: 1080 }, naturalHeight: { value: 1920 } });
  fireEvent.load(image);
  return { ...view, onClose, onUpdated, onReplaced };
}

it('closes and refreshes only after the adjusted file is saved', async () => {
  vi.mocked(replacePostMedia).mockResolvedValue(undefined);
  const { onClose, onUpdated } = await loadEditableImage();
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar ajuste' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(onUpdated).toHaveBeenCalledOnce();
  expect(vi.mocked(replacePostMedia).mock.calls.at(-1)?.[1].type).toBe('image/jpeg');
  // An image has no TikTok cover frame.
  expect(vi.mocked(replacePostMedia).mock.calls.at(-1)?.[5]).toBeNull();
});

it('keeps the editor open and offers another attempt when saving fails', async () => {
  vi.mocked(replacePostMedia).mockRejectedValue(new Error('Falha ao salvar'));
  const { onClose } = await loadEditableImage();
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar ajuste' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Falha ao salvar');
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Aplicar ajuste' })).toBeEnabled();
});

it('onReplaced fires once, only when the replacement was saved', async () => {
  vi.mocked(replacePostMedia).mockResolvedValue(undefined);
  const { onReplaced } = await loadEditableImage();
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar ajuste' }));
  await waitFor(() => expect(onReplaced).toHaveBeenCalledOnce());
});

it('a failed save still reconciles the cache (onUpdated) but never reports a replacement', async () => {
  vi.mocked(replacePostMedia).mockRejectedValue(new Error('Falha ao salvar'));
  const { onUpdated, onReplaced } = await loadEditableImage();
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar ajuste' }));
  await screen.findByRole('alert');
  expect(onUpdated).toHaveBeenCalled();
  expect(onReplaced).not.toHaveBeenCalled();
});
