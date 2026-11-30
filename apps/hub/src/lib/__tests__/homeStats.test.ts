import { describe, expect, it } from 'vitest';
import type { HubPost } from '../../types';
import { agendaWithin48h, greetingName, homeStats } from '../homeStats';

const post = (id: number, status: string, scheduled_at: string | null): HubPost =>
  ({ id, titulo: `p${id}`, status, scheduled_at }) as unknown as HubPost;

const NOW = new Date(2026, 10, 15, 12, 0, 0);
const iso = (y: number, m: number, d: number, h = 12) => new Date(y, m, d, h).toISOString();

describe('homeStats', () => {
  it('counts pending, this month, rate and next post', () => {
    const posts = [
      post(1, 'enviado_cliente', iso(2026, 10, 20)),
      post(2, 'aprovado_cliente', iso(2026, 10, 1)),
      post(3, 'correcao_cliente', iso(2026, 9, 31)),
      post(4, 'aprovado_cliente', iso(2026, 11, 1)),
      post(5, 'agendado', iso(2026, 10, 16)),
      post(6, 'rascunho', null),
    ];
    const s = homeStats(posts, NOW);
    expect(s.pendingCount).toBe(1);
    expect(s.thisMonthCount).toBe(3);
    expect(s.approvalRate).toBe(67);
    expect(s.nextPost?.id).toBe(5);
    expect(s.upcoming.map((p) => p.id)).toEqual([5, 1, 4]);
  });
  it('rate is null with no decisions, next post null with none upcoming', () => {
    const s = homeStats([post(1, 'enviado_cliente', iso(2026, 10, 1))], NOW);
    expect(s.approvalRate).toBeNull();
    expect(s.nextPost).toBeNull();
    expect(s.upcoming).toEqual([]);
  });
  it('upcoming is capped at five', () => {
    const posts = Array.from({ length: 8 }, (_, i) => post(i, 'agendado', iso(2026, 10, 20 + i)));
    expect(homeStats(posts, NOW).upcoming).toHaveLength(5);
  });
});

describe('greetingName', () => {
  it('uses the first word of the person name', () => {
    expect(greetingName({ nome: 'Ana Souza', email: 'a@b.c' }, 'Clínica X')).toBe('Ana');
  });
  it('falls back to the client name when empty or absent', () => {
    expect(greetingName({ nome: '  ', email: 'a@b.c' }, 'Clínica Bela')).toBe('Clínica');
    expect(greetingName(null, 'Clínica Bela')).toBe('Clínica');
    expect(greetingName(undefined, 'Solo')).toBe('Solo');
  });
});

describe('agendaWithin48h', () => {
  const ev = (id: number, inicio: number, fim: number) =>
    ({
      ocorrencia_id: id,
      inicio: new Date(inicio).toISOString(),
      fim: new Date(fim).toISOString(),
    }) as never;
  const now = NOW.getTime();
  const H = 3600_000;
  it('keeps events starting up to 48h ahead, and ongoing ones', () => {
    const items = [
      ev(1, now + 48 * H, now + 49 * H),
      ev(2, now + 48 * H + 1, now + 50 * H),
      ev(3, now - H, now + H),
      ev(4, now - 3 * H, now - 2 * H),
    ];
    expect(agendaWithin48h(items, NOW).map((i) => i.ocorrencia_id)).toEqual([3, 1]);
  });
});
