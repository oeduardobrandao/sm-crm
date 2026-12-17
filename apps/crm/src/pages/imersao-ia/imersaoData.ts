/**
 * Imersão IA para Socials e Agências (sábado, 19/12/2026, com Débora Kristin).
 * Data, preço e link de pagamento ficam aqui, para mudar a regra num lugar só.
 * Sem imports e sem leitura de `window` no escopo do módulo: o prerender roda isto em Node.
 */

/** Fuso de Brasília, fixo (sem horário de verão desde 2019). */
const TZ = '-03:00';

export const IMERSAO_PATH = '/imersao-ia';

export const CHECKOUT_URL = 'https://pay.kiwify.com.br/xG5NiO7';

/** Página para onde a Kiwify manda quem comprou (fora do sitemap, noindex pelo app.html). */
export const OBRIGADO_PATH = '/imersao-ia/obrigado';

/** Convite do grupo da turma no WhatsApp. */
export const WHATSAPP_GROUP_URL = 'https://chat.whatsapp.com/H5IwRTcjYA7G66MCdyH7Sb';

function at(iso: string): number {
  return Date.parse(iso + TZ);
}

/** Preço único da inscrição, em reais. */
export const PRICE = 47;

/** Último instante das inscrições, em ms. */
export const REGISTRATION_UNTIL = at('2026-12-18T23:59:59');

/** "sexta, 18/12" */
export const REGISTRATION_LABEL = 'sexta, 18/12';

const YEAR_START = at('2026-01-01T00:00:00');
const YEAR_END = at('2027-01-01T00:00:00');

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
