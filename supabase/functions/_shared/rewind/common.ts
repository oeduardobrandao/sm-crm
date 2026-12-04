// Calendar and small numeric helpers for the Rewind compute modules. Pure.
//
// The year is the calendar year in America/Sao_Paulo. Brazil abolished DST in 2019, so São Paulo
// is a fixed UTC-3 and plain offset arithmetic is exact (same as _shared/sao-paulo-date.ts).

import type { PostTipo } from "./types.ts";
import { TITLE_MAX } from "./constants.ts";

const SP_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** SP calendar date (YYYY-MM-DD) of an ISO instant; null for a missing or unparseable value. */
export function spDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return new Date(t - SP_OFFSET_MS).toISOString().slice(0, 10);
}

/** First instant (ISO, UTC) of SP date D. */
export function spDayStartIso(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 3, 0, 0)).toISOString();
}

/** First instant after SP date D (exclusive end of a window that ends on D). */
export function spDayEndExclusiveIso(date: string): string {
  return new Date(Date.parse(spDayStartIso(date)) + DAY_MS).toISOString();
}

export function yearFirstDay(year: number): string {
  return `${year}-01-01`;
}

/** data_through: SP yesterday, capped at 31 Dec of the year. Null when the year has not started. */
export function dataThroughFor(now: Date, year: number): string | null {
  const yesterday = new Date(now.getTime() - SP_OFFSET_MS - DAY_MS).toISOString().slice(0, 10);
  const last = `${year}-12-31`;
  const through = yesterday < last ? yesterday : last;
  return through < yearFirstDay(year) ? null : through;
}

/** Generation opens on 1 December of the year (spec decision 1), SP wall clock. */
export function generationOpen(now: Date, year: number): boolean {
  return new Date(now.getTime() - SP_OFFSET_MS).toISOString().slice(0, 10) >= `${year}-12-01`;
}

/** Month index 0-11 of a YYYY-MM-DD date. */
export function monthOf(date: string): number {
  return Number(date.slice(5, 7)) - 1;
}

/** Whether SP date D lies in [first day of year, dataThrough]. */
export function inWindow(date: string | null, year: number, dataThrough: string): date is string {
  return date != null && date >= yearFirstDay(year) && date <= dataThrough;
}

/** The latest of the given dates, as a `since` value only when it is after 1 January. */
export function sinceOf(year: number, ...dates: (string | null | undefined)[]): string | undefined {
  let best: string | null = null;
  for (const d of dates) if (d && (best == null || d > best)) best = d;
  return best != null && best > yearFirstDay(year) ? best : undefined;
}

/** Monday-based week index of a YYYY-MM-DD date (1970-01-01 was a Thursday). */
function weekIndex(date: string): number {
  const days = Math.floor(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
  return Math.floor((days + 3) / 7);
}

/** Longest run of consecutive ISO weeks (Monday-Sunday) with at least one date. */
export function longestWeekStreak(dates: string[]): number {
  const weeks = [...new Set(dates.map(weekIndex))].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  for (let i = 0; i < weeks.length; i++) {
    run = i > 0 && weeks[i] === weeks[i - 1] + 1 ? run + 1 : 1;
    if (run > best) best = run;
  }
  return best;
}

/** Weekday (0 = domingo) and hour (0-23) of an instant on the SP wall clock. */
export function spWeekdayHour(iso: string): { weekday: number; hour: number } | null {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const local = new Date(t - SP_OFFSET_MS);
  return { weekday: local.getUTCDay(), hour: local.getUTCHours() };
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export const round1 = (n: number): number => Math.round(n * 10) / 10;
export const round3 = (n: number): number => Math.round(n * 1000) / 1000;

/** Finite non-negative number, else 0 (a NULL metric adds nothing to a sum). */
export function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** 1-2 uppercase letters from a name ("Clínica Vila Verde" -> "CV"). */
export function initialsOf(name: string): string {
  const words = name.normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^A-Za-z0-9]+/).filter(Boolean);
  const letters = words.length >= 2 ? words[0][0] + words[1][0] : (words[0] ?? "").slice(0, 2);
  return letters.toUpperCase() || "?";
}

/** First non-empty caption line, cut to TITLE_MAX characters on a word boundary when possible. */
export function titleFromCaption(caption: string | null | undefined): string {
  const line = (caption ?? "").split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0) ?? "";
  const chars = [...line];
  if (chars.length <= TITLE_MAX) return line;
  const cut = chars.slice(0, TITLE_MAX - 1).join("");
  const space = cut.lastIndexOf(" ");
  return (space > TITLE_MAX / 2 ? cut.slice(0, space) : cut).trimEnd() + "…";
}

/** Instagram media -> PostTipo. */
export function igTipo(mediaType: string | null, productType: string | null): PostTipo {
  if (productType === "REELS") return "reels";
  if (productType === "STORY") return "stories";
  if (mediaType === "CAROUSEL_ALBUM") return "carrossel";
  return "feed";
}

export const POST_TIPOS: readonly PostTipo[] = ["feed", "reels", "stories", "carrossel"];
