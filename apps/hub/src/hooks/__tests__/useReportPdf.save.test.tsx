import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchReportPdfUrl = vi.fn();
vi.mock('../../api', () => ({
  fetchReportPdfUrl: (...args: unknown[]) => fetchReportPdfUrl(...args),
}));

import { useReportPdf } from '../useReportPdf';

describe('useReportPdf with an injected save', () => {
  beforeEach(() => fetchReportPdfUrl.mockReset());
  afterEach(() => vi.restoreAllMocks());

  it('hands the signed url and the file name to save, never an anchor', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fetchReportPdfUrl.mockResolvedValue({ url: 'https://x.test/r.pdf' });
    const save = vi.fn().mockResolvedValue('cancelled');
    const { result } = renderHook(() => useReportPdf('tok', save));
    await act(async () => {
      await result.current.download('2026-11');
    });
    expect(save).toHaveBeenCalledWith('https://x.test/r.pdf', 'relatorio-2026-11.pdf');
    expect(click).not.toHaveBeenCalled();
    expect(result.current.pendingMonth).toBeNull();
  });

  it('keeps pendingMonth until save settles and rejects with its error', async () => {
    fetchReportPdfUrl.mockResolvedValue({ url: 'https://x.test/r.pdf' });
    let fail!: (e: Error) => void;
    const save = vi.fn(
      () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    );
    const { result } = renderHook(() => useReportPdf('tok', save));
    let done!: Promise<void>;
    await act(async () => {
      done = result.current.download('2026-11');
      await Promise.resolve();
    });
    expect(result.current.pendingMonth).toBe('2026-11');
    await act(async () => {
      fail(new Error('HTTP 403'));
      await expect(done).rejects.toThrow('HTTP 403');
    });
    expect(result.current.pendingMonth).toBeNull();
  });
});
