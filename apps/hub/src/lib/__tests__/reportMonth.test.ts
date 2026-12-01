import { describe, expect, it } from 'vitest';
import { formatMonth, reportYear } from '../reportMonth';

describe('reportMonth', () => {
  it('capitalises the month in pt-BR', () => {
    expect(formatMonth('2026-11')).toBe('Novembro de 2026');
  });
  it('capitalises the month in en-US', () => {
    expect(formatMonth('2026-11', 'en-US')).toBe('November 2026');
  });
  it('extracts the year', () => {
    expect(reportYear('2026-11')).toBe('2026');
  });
});
