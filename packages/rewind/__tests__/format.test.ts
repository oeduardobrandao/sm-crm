import { describe, expect, it } from 'vitest';
import pt from '../../i18n/locales/pt/rewind.json';
import en from '../../i18n/locales/en/rewind.json';
import {
  daysInclusive,
  formatCompact,
  formatDuration,
  formatHour,
  monthOfDate,
  zonedParts,
} from '../src/format';
import { rt } from '../src/i18n';

describe('formatCompact', () => {
  const cases: [number, string, string][] = [
    [999, '999', '999'],
    [1000, '1.000', '1,000'],
    [9999, '9.999', '9,999'],
    [12_000, '12 mil', '12K'],
    [312_000, '312 mil', '312K'],
    [1_200_000, '1,2 mi', '1.2M'],
    [18_400_000, '18,4 mi', '18.4M'],
  ];
  for (const [n, p, e] of cases) {
    it(`${n}`, () => {
      expect(formatCompact('pt', n)).toBe(p);
      expect(formatCompact('en', n)).toBe(e);
    });
  }
});

describe('formatDuration', () => {
  it('minutes, hours and hours with minutes', () => {
    expect(formatDuration('pt', 9)).toBe('9 min');
    expect(formatDuration('pt', 60)).toBe('1h');
    expect(formatDuration('pt', 300)).toBe('5h');
    expect(formatDuration('pt', 400)).toBe('6h 40');
  });
});

describe('dates', () => {
  it('reads São Paulo weekday, hour and month', () => {
    expect(zonedParts('2026-08-11T22:00:00Z')).toEqual({ weekday: 2, hour: 19, month: 7 });
  });
  it('date-only strings never shift to the previous month', () => {
    expect(monthOfDate('2026-09-01')).toBe(8);
    expect(daysInclusive('2026-01-01', '2026-12-27')).toBe(361);
  });
  it('hours per language', () => {
    expect(formatHour('pt', 22)).toBe('22h');
    expect(formatHour('en', 22)).toBe('10 PM');
    expect(formatHour('en', 0)).toBe('12 AM');
  });
});

type Json = { [k: string]: string | string[] | Json };
function flatten(obj: Json, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === 'object' && !Array.isArray(v) ? flatten(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}
function values(obj: Json): string[] {
  return Object.values(obj).flatMap((v) =>
    typeof v === 'string' ? [v] : Array.isArray(v) ? v : values(v),
  );
}

describe('rewind locale', () => {
  it('pt and en have the same keys', () => {
    expect(flatten(en as Json).sort()).toEqual(flatten(pt as Json).sort());
  });
  it('lists have the same length in both languages', () => {
    for (const key of ['weekday', 'weekdayIn', 'weekdayOn', 'month', 'monthInitial'] as const) {
      expect((en as Json)[key]).toHaveLength(((pt as Json)[key] as string[]).length);
    }
  });
  it('no em dash and no emoji', () => {
    for (const v of [...values(pt as Json), ...values(en as Json)]) {
      expect(v).not.toMatch(/—/);
      expect(v).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });
  it('never calls it Wrapped or Retrospectiva', () => {
    for (const v of [...values(pt as Json), ...values(en as Json)]) {
      expect(v).not.toMatch(/wrapped|retrospectiva/i);
    }
  });
  it('picks the singular with count 1', () => {
    expect(rt('pt', 'cl.approvals.unit', { count: 1 })).toBe('post');
    expect(rt('pt', 'cl.approvals.unit', { count: 2 })).toBe('posts');
  });
});
