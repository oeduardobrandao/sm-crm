import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const updateWorkflowPost = vi.fn();
vi.mock('../../../store', () => ({
  updateWorkflowPost: (...a: unknown[]) => updateWorkflowPost(...a),
}));
const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => toastError(...a) } }));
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
import { i18n } from '@mesaas/i18n';
import { expressConfirmCopy, expressNetworksLabel } from '../expressCopy';

beforeEach(() => {
  toastError.mockReset();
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
    // The live region wraps the list (a list keeps its own role).
    const status = screen.getByRole('status');
    expect(status.tagName).toBe('DIV');
    expect(within(status).getByRole('list')).toBeInTheDocument();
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
    await waitFor(() =>
      expect(updateWorkflowPost).toHaveBeenCalledWith(7, {
        tiktok_settings: { privacy_level: 'SELF_ONLY' },
      }),
    );
    expect(onSettingsChange).toHaveBeenCalledWith({ privacy_level: 'SELF_ONLY' });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'panel' })).toHaveAttribute(
        'data-settings',
        '{"privacy_level":"SELF_ONLY"}',
      ),
    );
  });

  const renderSection = (extra: Record<string, unknown> = {}) =>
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
          onSettingsChange={vi.fn()}
          {...extra}
        />
      </QueryClientProvider>,
    );

  it('a rejected write toasts, reverts local state and re-reports', async () => {
    updateWorkflowPost.mockRejectedValueOnce(new Error('boom'));
    const onSettingsChange = vi.fn();
    renderSection({ onSettingsChange });
    fireEvent.click(screen.getByRole('button', { name: 'panel' }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('boom'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'panel' })).toHaveAttribute(
        'data-settings',
        'null',
      ),
    );
    expect(onSettingsChange).toHaveBeenLastCalledWith(null);
  });

  it('writes run in order and onSavingChange goes true then false', async () => {
    let release!: () => void;
    updateWorkflowPost.mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
    const onSavingChange = vi.fn();
    renderSection({ onSavingChange });
    const btn = screen.getByRole('button', { name: 'panel' });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(updateWorkflowPost).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(updateWorkflowPost).toHaveBeenCalledTimes(1);
    expect(onSavingChange.mock.calls).toEqual([[true]]);
    release();
    await waitFor(() => expect(updateWorkflowPost).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(onSavingChange.mock.calls).toEqual([[true], [false]]));
  });

  it('a throw inside the failure handler never stalls the chain or the saving flag', async () => {
    updateWorkflowPost.mockRejectedValueOnce(new Error('boom'));
    toastError.mockImplementationOnce(() => {
      throw new Error('toast quebrou');
    });
    const onSavingChange = vi.fn();
    renderSection({ onSavingChange });
    fireEvent.click(screen.getByRole('button', { name: 'panel' }));
    await waitFor(() => expect(onSavingChange).toHaveBeenLastCalledWith(false));
    fireEvent.click(screen.getByRole('button', { name: 'panel' }));
    await waitFor(() => expect(updateWorkflowPost).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(onSavingChange.mock.calls).toEqual([[true], [false], [true], [false]]),
    );
  });
});

describe('expressNetworksLabel', () => {
  it('reads "no Instagram" in pt and "on Instagram" in en, one phrase per combination', async () => {
    const t = i18n.getFixedT('pt');
    expect(expressNetworksLabel(['instagram'], t)).toBe('no Instagram');
    expect(expressNetworksLabel(['tiktok'], t)).toBe('no TikTok');
    expect(expressNetworksLabel(['instagram', 'tiktok'], t)).toBe('no Instagram e no TikTok');
    expect(t('posts:publish.note', { networks: expressNetworksLabel(['instagram'], t) })).toBe(
      'O post será publicado imediatamente no Instagram.',
    );
    expect(t('posts:toast.published', { networks: expressNetworksLabel(['tiktok'], t) })).toBe(
      'Post publicado no TikTok!',
    );
    await i18n.loadLanguages('en');
    const en = i18n.getFixedT('en');
    expect(expressNetworksLabel(['instagram', 'tiktok'], en)).toBe('on Instagram and TikTok');
    expect(en('posts:toast.published', { networks: expressNetworksLabel(['instagram'], en) })).toBe(
      'Post published on Instagram!',
    );
  });
});

describe('expressConfirmCopy', () => {
  it('after an Instagram failure, TikTok "may not have been sent" (the cron may have taken it)', async () => {
    const r = { kind: 'instagramFailed' as const, error: 'falhou' };
    const args = { mode: 'now' as const, publishing: false, publishResult: r };
    expect(
      expressConfirmCopy(i18n.getFixedT('pt'), { ...args, destinations: ['instagram', 'tiktok'] }),
    ).toEqual({
      title: 'Instagram: falhou',
      description: 'O TikTok pode não ter sido enviado. Confira em Entregas.',
    });
    await i18n.loadLanguages('en');
    expect(
      expressConfirmCopy(i18n.getFixedT('en'), { ...args, destinations: ['instagram', 'tiktok'] })
        .description,
    ).toBe('TikTok may not have been sent. Check it in Deliveries.');
    expect(
      expressConfirmCopy(i18n.getFixedT('pt'), { ...args, destinations: ['instagram'] })
        .description,
    ).toBeNull();
  });
});
