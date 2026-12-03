import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubAgendaItem } from '../../../types';
import { MAX_MENSAGEM_REMARCAR, valoresAtuais, validarRemarcacao } from '../remarcar';

// Event tz (Manaus, UTC-4) differs from both UTC and America/Sao_Paulo device zones.
const TIMED: HubAgendaItem = {
  ocorrencia_id: 1,
  sequencia: 1,
  inicio: '2026-10-20T18:00:00+00:00', // 14:00 in Manaus
  fim: '2026-10-20T19:00:00+00:00',
  dia_inteiro: false,
  data_inicio_local: '2026-10-20',
  data_fim_local: '2026-10-20',
  tz: 'America/Manaus',
  titulo: 'Gravação',
  descricao: null,
  local: null,
  link_reuniao: null,
  resposta: null,
  remarcacao: null,
};

const ALLDAY: HubAgendaItem = {
  ...TIMED,
  dia_inteiro: true,
  inicio: '2026-10-20T04:00:00+00:00',
  fim: '2026-10-21T04:00:00+00:00',
  data_fim_local: '2026-10-21',
};

describe('remarcar', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 2026-10-10 12:00 in Manaus (16:00Z).
    vi.setSystemTime(new Date('2026-10-10T16:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('exposes the message limit', () => {
    expect(MAX_MENSAGEM_REMARCAR).toBe(1000);
  });

  it('valoresAtuais: wall time in the event tz, null time for all-day', () => {
    expect(valoresAtuais(TIMED)).toEqual({ data: '2026-10-20', hora: '14:00' });
    expect(valoresAtuais(ALLDAY)).toEqual({ data: '2026-10-20', hora: null });
  });

  it('requires a date, and a time on a timed event', () => {
    expect(validarRemarcacao(TIMED, '', '15:00')).toBe('obrigatorio');
    expect(validarRemarcacao(TIMED, '2026-10-21', '')).toBe('obrigatorio');
    expect(validarRemarcacao(ALLDAY, '', '')).toBe('obrigatorio');
  });

  it('refuses the current wall time in the event tz', () => {
    expect(validarRemarcacao(TIMED, '2026-10-20', '14:00')).toBe('igual');
    expect(validarRemarcacao(ALLDAY, '2026-10-20', '')).toBe('igual');
  });

  it('refuses a past time judged in the event tz, not the device zone', () => {
    // Now in Manaus is 2026-10-10 12:00.
    expect(validarRemarcacao(TIMED, '2026-10-10', '11:59')).toBe('passado');
    expect(validarRemarcacao(TIMED, '2026-10-09', '23:00')).toBe('passado');
    expect(validarRemarcacao(TIMED, '2026-10-10', '12:01')).toBeNull();
    // Today, all-day: already started.
    expect(validarRemarcacao(ALLDAY, '2026-10-10', '')).toBe('passado');
  });

  it('accepts a future date with no time on an all-day event, ignoring `hora`', () => {
    expect(validarRemarcacao(ALLDAY, '2026-10-22', '')).toBeNull();
    expect(validarRemarcacao(ALLDAY, '2026-10-22', '09:00')).toBeNull();
  });

  it('accepts a different future time on a timed event', () => {
    expect(validarRemarcacao(TIMED, '2026-10-21', '09:00')).toBeNull();
  });
});
