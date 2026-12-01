import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { i18n } from '@mesaas/i18n';

vi.mock('../../../ui/openExternal', () => ({ openInNewTab: vi.fn(), downloadFile: vi.fn() }));

import { openInNewTab } from '../../../ui/openExternal';
import type { DashboardTopVideo } from '../../../../types';
import { TopRow } from '../TopRow';

const video = (id: string, shareUrl: string | null): DashboardTopVideo => ({
  id,
  coverUrl: null,
  shareUrl,
  postedAt: null,
  durationSeconds: 75,
  views: 48200,
  likes: 1,
  comments: 1,
  shares: 9,
  engagementRate: null,
});

describe('TopRow', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('pt');
  });
  afterEach(() => {
    cleanup();
    vi.mocked(openInNewTab).mockReset();
  });

  it('shows the empty texts', () => {
    render(<TopRow platform="instagram" posts={[]} />);
    expect(screen.getByText('Nenhum post no período selecionado.')).toBeInTheDocument();
    cleanup();
    render(<TopRow platform="tiktok" videos={[]} />);
    expect(screen.getByText('Nenhum vídeo no período selecionado.')).toBeInTheDocument();
  });

  it('a video opens its share url; one without a safe url is not a button', () => {
    render(
      <TopRow
        platform="tiktok"
        videos={[
          video('a', 'https://www.tiktok.com/@c/video/1'),
          video('b', null),
          video('c', 'javascript:alert(1)'),
        ]}
      />,
    );
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveTextContent('48,2 mil');
    expect(buttons[0]).toHaveTextContent('1:15');
    fireEvent.click(buttons[0]);
    expect(openInNewTab).toHaveBeenCalledWith('https://www.tiktok.com/@c/video/1');
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });
});
