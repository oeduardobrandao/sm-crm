import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePostHistory } from '../usePostHistory';
import { fetchPostHistory, submitApproval } from '../../api';
import type { PostHistoryResponse } from '../../types';

vi.mock('../../api', () => ({
  fetchPostHistory: vi.fn(),
  submitApproval: vi.fn(),
}));

const mockedFetch = vi.mocked(fetchPostHistory);
const mockedSubmit = vi.mocked(submitApproval);

const data: PostHistoryResponse = { events: [], approvals: [] };

describe('usePostHistory', () => {
  beforeEach(() => {
    mockedFetch.mockReset();
    mockedSubmit.mockReset();
  });

  it('loads the history', async () => {
    mockedFetch.mockResolvedValue(data);
    const { result } = renderHook(() => usePostHistory('tok', 5));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.data).toBe(data));
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBe(false);
    expect(mockedFetch).toHaveBeenCalledWith('tok', 5);
  });

  it('reports a failed load', async () => {
    mockedFetch.mockRejectedValue(new Error('x'));
    const { result } = renderHook(() => usePostHistory('tok', 5));
    await waitFor(() => expect(result.current.error).toBe(true));
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toBeNull();
  });

  it('does not fetch while disabled', () => {
    const { result } = renderHook(() => usePostHistory('tok', 5, false));
    expect(mockedFetch).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toBeNull();
  });

  it('reload fetches again', async () => {
    mockedFetch.mockResolvedValue(data);
    const { result } = renderHook(() => usePostHistory('tok', 5));
    await waitFor(() => expect(result.current.data).toBe(data));
    act(() => result.current.reload());
    await waitFor(() => expect(mockedFetch).toHaveBeenCalledTimes(2));
  });

  it('send success posts a mensagem and reloads', async () => {
    mockedFetch.mockResolvedValue(data);
    mockedSubmit.mockResolvedValue({});
    const { result } = renderHook(() => usePostHistory('tok', 5));
    await waitFor(() => expect(result.current.data).toBe(data));
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.send('oi');
    });
    expect(ok).toBe(true);
    expect(mockedSubmit).toHaveBeenCalledWith('tok', 5, 'mensagem', 'oi');
    await waitFor(() => expect(mockedFetch).toHaveBeenCalledTimes(2));
    expect(result.current.sending).toBe(false);
  });

  it('send failure resolves false and does not reload', async () => {
    mockedFetch.mockResolvedValue(data);
    mockedSubmit.mockRejectedValue(new Error('x'));
    const { result } = renderHook(() => usePostHistory('tok', 5));
    await waitFor(() => expect(result.current.data).toBe(data));
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.send('oi');
    });
    expect(ok).toBe(false);
    expect(mockedFetch).toHaveBeenCalledTimes(1);
    expect(result.current.sending).toBe(false);
  });

  it('send ignores an empty body', async () => {
    mockedFetch.mockResolvedValue(data);
    const { result } = renderHook(() => usePostHistory('tok', 5));
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.send('');
    });
    expect(ok).toBe(false);
    expect(mockedSubmit).not.toHaveBeenCalled();
  });
});
