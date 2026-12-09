import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const updateWorkflowPost = vi.fn();
vi.mock('../../../store', () => ({
  updateWorkflowPost: (...a: unknown[]) => updateWorkflowPost(...a),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('../../entregas/components/TikTokSettingsPanel', () => ({
  TikTokSettingsPanel: (p: {
    post: { tiktok_settings: unknown };
    onFieldChange: (f: string, v: unknown) => void;
  }) => (
    <button
      type="button"
      data-settings={JSON.stringify(p.post.tiktok_settings)}
      onClick={() => p.onFieldChange('tiktok_settings', { privacy_level: 'SELF_ONLY' })}
    >
      panel
    </button>
  ),
}));

import { ExpressDestinationChips } from '../ExpressDestinationChips';
import { ExpressPublishProgress } from '../ExpressPublishProgress';
import { ExpressTikTokSection } from '../ExpressTikTokSection';

beforeEach(() => {
  updateWorkflowPost.mockReset();
  updateWorkflowPost.mockResolvedValue(undefined);
});

describe('ExpressDestinationChips', () => {
  const base = {
    available: ['instagram', 'tiktok'] as ('instagram' | 'tiktok')[],
    selected: ['instagram', 'tiktok'] as ('instagram' | 'tiktok')[],
    isStory: false,
    disabled: false,
    variant: 'classic' as const,
    onChange: vi.fn(),
  };

  it('TikTok disabled under Stories with the stories reason', () => {
    render(<ExpressDestinationChips {...base} isStory selected={['instagram']} />);
    const tt = screen.getByRole('button', { name: /TikTok/ });
    expect(tt).toBeDisabled();
    expect(tt).toHaveAttribute('title', 'Stories não são suportados no TikTok');
  });

  it('last selected chip is disabled', () => {
    render(<ExpressDestinationChips {...base} selected={['instagram']} />);
    const ig = screen.getByRole('button', { name: /Instagram/ });
    expect(ig).toBeDisabled();
    expect(ig).toHaveAttribute('title', 'Escolha pelo menos um destino.');
    expect(ig).toHaveAttribute('aria-pressed', 'true');
  });

  it('clicking TikTok calls onChange(["instagram","tiktok"])', () => {
    const onChange = vi.fn();
    render(<ExpressDestinationChips {...base} selected={['instagram']} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /TikTok/ }));
    expect(onChange).toHaveBeenCalledWith(['instagram', 'tiktok']);
  });
});

describe('ExpressPublishProgress', () => {
  it('renders one row per destination with its status word', () => {
    render(
      <ExpressPublishProgress
        rows={[
          { destination: 'instagram', progress: 'published' },
          { destination: 'tiktok', progress: 'publishing' },
        ]}
      />,
    );
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('Publicado')).toBeInTheDocument();
    expect(screen.getByText('Publicando')).toBeInTheDocument();
  });
});

describe('ExpressTikTokSection', () => {
  it('panel writes go to updateWorkflowPost and settings are reported up', async () => {
    const onSettingsChange = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ExpressTikTokSection
          clientId={1}
          postId={7}
          tipo="feed"
          platform="tiktok"
          caption="oi"
          media={undefined}
          layout="default"
          onReadinessChange={vi.fn()}
          onSettingsChange={onSettingsChange}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'panel' }));
    expect(updateWorkflowPost).toHaveBeenCalledWith(7, {
      tiktok_settings: { privacy_level: 'SELF_ONLY' },
    });
    expect(onSettingsChange).toHaveBeenCalledWith({ privacy_level: 'SELF_ONLY' });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'panel' })).toHaveAttribute(
        'data-settings',
        '{"privacy_level":"SELF_ONLY"}',
      ),
    );
  });
});
