import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const { desktop } = vi.hoisted(() => ({ desktop: { value: true } }));
vi.mock('@/hooks/useIsDesktop', () => ({ useIsDesktop: () => desktop.value }));

const { toastErrorMock } = vi.hoisted(() => ({ toastErrorMock: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: toastErrorMock } }));

vi.mock('@/components/ui/switch', () => ({
  Switch: ({
    checked,
    onCheckedChange,
    disabled,
  }: {
    checked?: boolean;
    onCheckedChange?: (checked: boolean) => void;
    disabled?: boolean;
  }) => (
    <input
      type="checkbox"
      role="switch"
      aria-label="autoPublish"
      checked={checked ?? false}
      disabled={disabled}
      onChange={(event) => onCheckedChange?.(event.target.checked)}
    />
  ),
}));

vi.mock('@/lib/supabase');

import {
  __queueSupabaseResult,
  __resetSupabaseMock,
  __getSupabaseCalls,
  supabase,
} from '@/lib/supabase';
import { AutoPublishSetting } from '../AutoPublishSetting';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  __resetSupabaseMock();
});

describe('AutoPublishSetting', () => {
  it('reads and writes auto_publish_on_approval', async () => {
    __queueSupabaseResult('clientes', 'select', { data: { auto_publish_on_approval: false } });
    __queueSupabaseResult('clientes', 'update', { data: null });
    render(<AutoPublishSetting clienteId={42} visible />);

    const toggle = (await screen.findByRole('switch')) as HTMLInputElement;
    await waitFor(() => expect(toggle.disabled).toBe(false));
    fireEvent.click(toggle);

    await waitFor(() => expect(toggle.checked).toBe(true));
    const update = __getSupabaseCalls().find(
      (c) => c.table === 'clientes' && c.operation === 'update',
    );
    expect(update?.payload).toEqual({ auto_publish_on_approval: true });
  });

  it('reflects the stored preference on mount', async () => {
    __queueSupabaseResult('clientes', 'select', { data: { auto_publish_on_approval: true } });
    render(<AutoPublishSetting clienteId={42} visible />);
    const toggle = (await screen.findByRole('switch')) as HTMLInputElement;
    await waitFor(() => expect(toggle.checked).toBe(true));
  });

  it('keeps the stored value and toasts when the write returns an error', async () => {
    __queueSupabaseResult('clientes', 'select', { data: { auto_publish_on_approval: false } });
    __queueSupabaseResult('clientes', 'update', { data: null, error: { message: 'boom' } });
    render(<AutoPublishSetting clienteId={42} visible />);

    const toggle = (await screen.findByRole('switch')) as HTMLInputElement;
    await waitFor(() => expect(toggle.disabled).toBe(false));
    fireEvent.click(toggle);

    await waitFor(() =>
      expect(toastErrorMock).toHaveBeenCalledWith('Não foi possível salvar. Tente de novo.'),
    );
    await waitFor(() => expect(toggle.disabled).toBe(false));
    expect(toggle.checked).toBe(false);
  });

  it('keeps the stored value and toasts when the write throws, disabled while saving', async () => {
    __queueSupabaseResult('clientes', 'select', { data: { auto_publish_on_approval: true } });
    render(<AutoPublishSetting clienteId={42} visible />);
    const toggle = (await screen.findByRole('switch')) as HTMLInputElement;
    await waitFor(() => expect(toggle.checked).toBe(true));

    let rejectWrite: (e: Error) => void = () => {};
    const realFrom = supabase.from.bind(supabase);
    vi.spyOn(supabase, 'from').mockImplementation(((table: string) => ({
      update: () => ({
        eq: () =>
          new Promise((_, reject) => {
            rejectWrite = reject;
          }),
      }),
      select: realFrom(table).select,
    })) as never);

    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.disabled).toBe(true));
    rejectWrite(new Error('network'));

    await waitFor(() =>
      expect(toastErrorMock).toHaveBeenCalledWith('Não foi possível salvar. Tente de novo.'),
    );
    await waitFor(() => expect(toggle.disabled).toBe(false));
    expect(toggle.checked).toBe(true);
  });

  it('does not read clientes while not visible, and reads once it becomes visible', async () => {
    __queueSupabaseResult('clientes', 'select', { data: { auto_publish_on_approval: true } });
    const { rerender } = render(<AutoPublishSetting clienteId={42} visible={false} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(__getSupabaseCalls().filter((c) => c.table === 'clientes')).toEqual([]);
    rerender(<AutoPublishSetting clienteId={42} visible />);
    const toggle = (await screen.findByRole('switch')) as HTMLInputElement;
    await waitFor(() => expect(toggle.checked).toBe(true));
  });

  it('keeps the switch disabled when the read fails', async () => {
    __queueSupabaseResult('clientes', 'select', { data: null, error: { message: 'boom' } });
    render(<AutoPublishSetting clienteId={42} visible />);
    const toggle = (await screen.findByRole('switch')) as HTMLInputElement;
    await waitFor(() =>
      expect(__getSupabaseCalls().some((c) => c.table === 'clientes')).toBe(true),
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(toggle.disabled).toBe(true);
    expect(toggle.checked).toBe(false);
  });

  it('renders nothing when not visible', () => {
    render(<AutoPublishSetting clienteId={42} visible={false} />);
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  describe('no celular', () => {
    beforeEach(() => {
      desktop.value = false;
    });
    afterEach(() => {
      desktop.value = true;
    });

    it('shows the switch cell and writes on toggle', async () => {
      __queueSupabaseResult('clientes', 'select', { data: { auto_publish_on_approval: false } });
      __queueSupabaseResult('clientes', 'update', { data: null });
      render(<AutoPublishSetting clienteId={42} visible />);

      const toggle = screen.getByRole('switch', { name: /Publicar automaticamente/ });
      await waitFor(() => expect(toggle).not.toBeDisabled());
      expect(toggle).toHaveAttribute('aria-checked', 'false');
      fireEvent.click(toggle);
      await waitFor(() => {
        const update = __getSupabaseCalls().find(
          (c) => c.table === 'clientes' && c.operation === 'update',
        );
        expect(update?.payload).toEqual({ auto_publish_on_approval: true });
      });
    });
  });
});
