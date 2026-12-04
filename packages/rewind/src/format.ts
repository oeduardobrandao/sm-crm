import { intlLocale, rt, rtList, type RewindLang } from './i18n';

const intFmt: Record<RewindLang, Intl.NumberFormat> = {
  pt: new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 }),
  en: new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }),
};

/** "1.284" / "1,284". */
export function formatInt(lang: RewindLang, n: number): string {
  return intFmt[lang].format(Math.round(n));
}

/** Fixed decimals with the language's separator, trailing ",0" dropped: "3,5", "2". */
export function formatDecimal(lang: RewindLang, n: number, digits = 1): string {
  const fixed = Number(n.toFixed(digits));
  return new Intl.NumberFormat(intlLocale(lang), { maximumFractionDigits: digits }).format(fixed);
}

/** Compact from 1.000 up ("9,3 mil"), for small stat lines. */
export function formatShort(lang: RewindLang, n: number): string {
  return formatCompact(lang, n, 1000);
}

/**
 * Compact: under 10 thousand (or `from`) stays whole ("1.284"); then "12 mil", "312 mil", "1,2 mi",
 * "18,4 mi" in pt and "12K", "312K", "1.2M", "18.4M" in en.
 */
export function formatCompact(lang: RewindLang, n: number, from = 10_000): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs < Math.max(1000, from)) return sign + formatInt(lang, abs);
  if (abs < 1_000_000) {
    const k = abs / 1000;
    const v = formatDecimal(lang, k, k < 100 ? 1 : 0);
    return sign + (lang === 'pt' ? `${v} mil` : `${v}K`);
  }
  if (abs < 1_000_000_000) {
    const m = abs / 1_000_000;
    const v = formatDecimal(lang, m, m < 100 ? 1 : 0);
    return sign + (lang === 'pt' ? `${v} mi` : `${v}M`);
  }
  const b = abs / 1_000_000_000;
  const v = formatDecimal(lang, b, 1);
  return sign + (lang === 'pt' ? `${v} bi` : `${v}B`);
}

/** "+212 mil" / "-44". */
export function formatSigned(lang: RewindLang, n: number, compact = true): string {
  const body = compact ? formatCompact(lang, Math.abs(n)) : formatInt(lang, Math.abs(n));
  return `${n < 0 ? '-' : '+'}${body}`;
}

/** Minutes as "9 min", "5h", "6h 40", "2d 4h" (over 48 hours). */
export function formatDuration(lang: RewindLang, minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h >= 48) {
    const d = Math.floor(h / 24);
    const hh = h % 24;
    return hh ? `${d}d ${hh}h` : `${d}d`;
  }
  return rest ? `${h}h ${String(rest).padStart(2, '0')}` : `${h}h`;
}

/** "19h" / "7 PM". */
export function formatHour(lang: RewindLang, hour: number): string {
  const h = ((Math.round(hour) % 24) + 24) % 24;
  if (lang === 'pt') return `${h}h`;
  const suffix = h < 12 ? 'AM' : 'PM';
  const twelve = h % 12 === 0 ? 12 : h % 12;
  return `${twelve} ${suffix}`;
}

export function monthName(lang: RewindLang, month: number): string {
  return rtList(lang, 'month', month);
}

export function monthInitial(lang: RewindLang, month: number): string {
  return rtList(lang, 'monthInitial', month);
}

/** Capitalises the first letter (pt month names are lowercase mid-sentence). */
export function capitalize(s: string): string {
  return s ? s[0].toLocaleUpperCase() + s.slice(1) : s;
}

/** Month index (0-11) of a date-only string "2026-09-03", read by splitting (no timezone shift). */
export function monthOfDate(date: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  return m ? Number(m[2]) - 1 : 0;
}

/** Whole days from `from` to `to` inclusive, both "YYYY-MM-DD". */
export function daysInclusive(from: string, to: string): number {
  const parse = (d: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
  };
  const a = parse(from);
  const b = parse(to);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 1;
  return Math.round((b - a) / 86_400_000) + 1;
}

const SP_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  weekday: 'short',
  hour: 'numeric',
  hourCycle: 'h23',
  month: 'numeric',
});
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Weekday (0 = Sunday), hour and month of an instant, in America/Sao_Paulo. */
export function zonedParts(iso: string): { weekday: number; hour: number; month: number } {
  const parts = SP_PARTS.formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    weekday: Math.max(0, WEEKDAYS.indexOf(get('weekday'))),
    hour: Number(get('hour')) % 24,
    month: Number(get('month')) - 1,
  };
}

/** Truncates a display name with an ellipsis. */
export function clip(s: string, max: number): string {
  const chars = [...s];
  return chars.length > max
    ? `${chars
        .slice(0, max - 1)
        .join('')
        .trimEnd()}…`
    : s;
}

export { rt };
