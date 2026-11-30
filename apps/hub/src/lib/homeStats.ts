import type { AgendaItemBase, HubPost } from '../types';
import { proximosEventos } from '../pages/agenda/formatar';

export interface HomeStats {
  pendingCount: number;
  thisMonthCount: number;
  /** Whole percent (0 to 100) of approved among approved + correction; null when none decided. */
  approvalRate: number | null;
  nextPost: HubPost | null;
  /** Next five posts by scheduled_at, from `now`. */
  upcoming: HubPost[];
}

/** The numbers the Início shows, shared by the web page and the app screen. */
export function homeStats(posts: HubPost[], now: Date): HomeStats {
  const pendingCount = posts.filter((p) => p.status === 'enviado_cliente').length;
  const thisMonthCount = posts.filter((p) => {
    if (!p.scheduled_at) return false;
    const d = new Date(p.scheduled_at);
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  }).length;
  const decided = posts.filter(
    (p) => p.status === 'aprovado_cliente' || p.status === 'correcao_cliente',
  );
  const approved = decided.filter((p) => p.status === 'aprovado_cliente').length;
  const approvalRate = decided.length === 0 ? null : Math.round((approved / decided.length) * 100);
  const future = posts
    .filter((p) => p.scheduled_at && new Date(p.scheduled_at) >= now)
    .sort((a, b) => (a.scheduled_at ?? '').localeCompare(b.scheduled_at ?? ''));
  return {
    pendingCount,
    thisMonthCount,
    approvalRate,
    nextPost: future[0] ?? null,
    upcoming: future.slice(0, 5),
  };
}

/** App greeting: the person's first name; staff (no person) and empty names get the client's. */
export function greetingName(
  person: { nome: string } | null | undefined,
  clienteNome: string,
): string {
  const own = person?.nome?.trim().split(/\s+/)[0];
  return own || clienteNome.trim().split(/\s+/)[0] || '';
}

const H48 = 48 * 3600_000;

/** Shared events that have not ended and start within 48 hours of `now`. */
export function agendaWithin48h<T extends AgendaItemBase>(itens: readonly T[], now: Date): T[] {
  const t = now.getTime();
  return proximosEventos(itens, t).filter((i) => Date.parse(i.inicio) <= t + H48);
}
