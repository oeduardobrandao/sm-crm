import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { HubPost } from '../../../../types';
import { PostMediaPager } from '../PostMediaPager';

function media(id: number, kind: 'image' | 'video' = 'image') {
  return {
    id,
    kind,
    url: `https://cdn.test/${id}.${kind === 'image' ? 'jpg' : 'mp4'}`,
    thumbnail_url: kind === 'video' ? `https://cdn.test/${id}-thumb.jpg` : null,
    width: 1080,
    height: 1350,
    blur_data_url: null,
    media_lost_at: null,
  };
}

function post(items: ReturnType<typeof media>[], tipo = 'carrossel'): HubPost {
  return { id: 7, tipo, media: items } as unknown as HubPost;
}

describe('PostMediaPager', () => {
  it('renders nothing for a post without media', () => {
    const { container } = render(<PostMediaPager post={post([])} onOpen={() => undefined} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows one dot per media item and the active one follows the scroll', () => {
    render(
      <PostMediaPager
        post={post([media(1), media(2, 'video'), media(3)])}
        onOpen={() => undefined}
      />,
    );
    const dots = screen.getAllByTestId('pager-dot');
    expect(dots).toHaveLength(3);
    expect(dots[0]).toHaveAttribute('data-active', 'true');

    const scroller = screen.getByTestId('pager-scroller');
    Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 300 });
    scroller.scrollLeft = 600;
    fireEvent.scroll(scroller);

    expect(dots[0]).toHaveAttribute('data-active', 'false');
    expect(screen.getAllByTestId('pager-dot')[2]).toHaveAttribute('data-active', 'true');
  });

  it('a zero-width scroller keeps the first dot', () => {
    render(<PostMediaPager post={post([media(1), media(2)])} onOpen={() => undefined} />);
    const scroller = screen.getByTestId('pager-scroller');
    scroller.scrollLeft = 400;
    fireEvent.scroll(scroller);
    expect(screen.getAllByTestId('pager-dot')[0]).toHaveAttribute('data-active', 'true');
  });

  it('no dots for a single item', () => {
    render(<PostMediaPager post={post([media(1)], 'feed')} onOpen={() => undefined} />);
    expect(screen.queryAllByTestId('pager-dot')).toHaveLength(0);
  });

  it('a video shows its thumbnail, and a tap opens the item', () => {
    const onOpen = vi.fn();
    render(<PostMediaPager post={post([media(1), media(2, 'video')])} onOpen={onOpen} />);
    const second = screen.getByRole('button', { name: /2/ });
    expect(second.querySelector('img')).toHaveAttribute('src', 'https://cdn.test/2-thumb.jpg');
    fireEvent.click(second);
    expect(onOpen).toHaveBeenCalledWith(1);
  });

  it('the video on the slide in view plays by itself, muted and looping', () => {
    const onOpen = vi.fn();
    render(<PostMediaPager post={post([media(1, 'video'), media(2, 'video')])} onOpen={onOpen} />);
    const videos = screen.getAllByTestId('pager-video') as HTMLVideoElement[];
    // Only the slide in view mounts a player; the other one stays a thumbnail.
    expect(videos).toHaveLength(1);
    expect(videos[0]).toHaveAttribute('src', 'https://cdn.test/1.mp4');
    expect(videos[0].autoplay).toBe(true);
    expect(videos[0].loop).toBe(true);
    expect(videos[0].muted).toBe(true);
    expect(videos[0]).toHaveAttribute('playsinline');
    expect(videos[0]).not.toHaveAttribute('controls');
    fireEvent.click(screen.getByRole('button', { name: /1/ }));
    expect(onOpen).toHaveBeenCalledWith(0);
  });

  it('the sound button unmutes and mutes the playing video', () => {
    render(<PostMediaPager post={post([media(1, 'video')], 'feed')} onOpen={() => undefined} />);
    const video = screen.getByTestId('pager-video') as HTMLVideoElement;
    fireEvent.click(screen.getByRole('button', { pressed: false }));
    expect(video.muted).toBe(false);
    fireEvent.click(screen.getByRole('button', { pressed: true }));
    expect(video.muted).toBe(true);
  });

  it('paused (the viewer is open) mounts no player and no sound button', () => {
    render(
      <PostMediaPager post={post([media(1, 'video')], 'feed')} onOpen={() => undefined} paused />,
    );
    expect(screen.queryByTestId('pager-video')).toBeNull();
    expect(screen.queryByRole('button', { pressed: false })).toBeNull();
  });

  it('a video that fails inline falls back to its thumbnail and still opens', () => {
    const onOpen = vi.fn();
    render(<PostMediaPager post={post([media(1, 'video')], 'feed')} onOpen={onOpen} />);
    fireEvent.error(screen.getByTestId('pager-video'));
    expect(screen.queryByTestId('pager-video')).toBeNull();
    const item = screen.getByRole('button', { name: /1/ });
    expect(item.querySelector('img')).toHaveAttribute('src', 'https://cdn.test/1-thumb.jpg');
    fireEvent.click(item);
    expect(onOpen).toHaveBeenCalledWith(0);
  });

  it('a media item that failed to load does not open on tap', () => {
    const onOpen = vi.fn();
    const lost = { ...media(1), media_lost_at: '2026-11-01T00:00:00Z' };
    render(<PostMediaPager post={post([lost, media(2)])} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: /1/ }));
    expect(onOpen).not.toHaveBeenCalled();
  });
});
