import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchReportPdfUrl = vi.fn();
vi.mock('../../api', () => ({
  fetchReportPdfUrl: (...args: unknown[]) => fetchReportPdfUrl(...args),
}));

import { useReportPdf } from '../useReportPdf';

describe('useReportPdf', () => {
  let anchor: HTMLAnchorElement;
  beforeEach(() => {
    fetchReportPdfUrl.mockReset();
    anchor = document.createElement('a');
    vi.spyOn(anchor, 'click').mockImplementation(() => {});
    const real = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) =>
      tag === 'a' ? anchor : real(tag),
    );
  });
  afterEach(() => vi.restoreAllMocks());

  it('builds the anchor and clicks it', async () => {
    fetchReportPdfUrl.mockResolvedValue({ url: 'https://x.test/r.pdf' });
    const { result } = renderHook(() => useReportPdf('tok'));
    await act(async () => {
      await result.current.download('2026-11');
    });
    expect(fetchReportPdfUrl).toHaveBeenCalledWith('tok', '2026-11');
    expect(anchor.href).toBe('https://x.test/r.pdf');
    expect(anchor.download).toBe('relatorio-2026-11.pdf');
    expect(anchor.target).toBe('_blank');
    expect(anchor.rel).toBe('noopener noreferrer');
    expect(anchor.click).toHaveBeenCalledTimes(1);
    expect(result.current.pendingMonth).toBeNull();
  });

  it('rejects when the url fetch fails and clears pendingMonth', async () => {
    fetchReportPdfUrl.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useReportPdf('tok'));
    await act(async () => {
      await expect(result.current.download('2026-11')).rejects.toThrow('boom');
    });
    expect(result.current.pendingMonth).toBeNull();
    expect(anchor.click).not.toHaveBeenCalled();
  });
});
