/**
 * Imersão IA para Socials e Agências (sábado, 19/12/2026, com Débora Kristin).
 * Datas, lotes e link de pagamento ficam aqui, para mudar a regra num lugar só.
 * Sem imports e sem leitura de `window` no escopo do módulo: o prerender roda isto em Node.
 */

/** Fuso de Brasília, fixo (sem horário de verão desde 2019). */
const TZ = '-03:00';

export const IMERSAO_PATH = '/imersao-ia';

export const CHECKOUT_URL = 'https://pay.kiwify.com.br/xG5NiO7';

export interface Lot {
  n: number;
  price: number;
  /** Último instante do lote, em ms. */
  until: number;
  /** "sexta, 11/12" */
  label: string;
}

function at(iso: string): number {
  return Date.parse(iso + TZ);
}

export const LOTS: readonly Lot[] = [
  { n: 1, price: 47, until: at('2026-12-11T23:59:59'), label: 'sexta, 11/12' },
  { n: 2, price: 67, until: at('2026-12-16T23:59:59'), label: 'quarta, 16/12' },
  { n: 3, price: 97, until: at('2026-12-18T23:59:59'), label: 'sexta, 18/12' },
];

const YEAR_START = at('2026-01-01T00:00:00');
const YEAR_END = at('2027-01-01T00:00:00');

/** Lote vigente em `now`; null depois do fim das inscrições. */
export function currentLot(now: number): Lot | null {
  return LOTS.find((lot) => now <= lot.until) ?? null;
}

/** Lote seguinte ao vigente (para "Depois, R$ 67"). */
export function nextLot(lot: Lot): Lot | null {
  return LOTS.find((l) => l.n === lot.n + 1) ?? null;
}

/** Fração de 2026 já passada, entre 0 e 1. */
export function yearProgress(now: number): number {
  return Math.max(0, Math.min(1, (now - YEAR_START) / (YEAR_END - YEAR_START)));
}

export interface Countdown {
  days: string;
  hours: string;
  minutes: string;
  seconds: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Tempo até `until`, em partes com dois dígitos; null quando já passou. */
export function countdownTo(until: number, now: number): Countdown | null {
  const diff = until - now;
  if (diff <= 0) return null;
  const s = Math.floor(diff / 1000);
  return {
    days: pad(Math.floor(s / 86400)),
    hours: pad(Math.floor((s % 86400) / 3600)),
    minutes: pad(Math.floor((s % 3600) / 60)),
    seconds: pad(s % 60),
  };
}

/** "11/12" a partir de "sexta, 11/12". */
export function shortDate(lot: Lot): string {
  return lot.label.split(', ')[1] ?? lot.label;
}
