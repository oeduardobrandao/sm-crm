import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalendarDeniedError, addToCalendar, calendarErrorKey } from '../calendar';
import type { AgendaItemBase } from '../../types';
import { installHubShell, removeHubShell } from './nativeTestShell';

function item(over: Partial<AgendaItemBase> = {}): AgendaItemBase {
  return {
    ocorrencia_id: 10,
    sequencia: 0,
    inicio: '2026-12-03T13:00:00.000Z',
    fim: '2026-12-03T14:00:00.000Z',
    dia_inteiro: false,
    data_inicio_local: '2026-12-03',
    data_fim_local: '2026-12-03',
    tz: 'America/Sao_Paulo',
    titulo: 'Reunião de pauta',
    descricao: ' Revisar o mês ',
    local: ' Sala 2 ',
    link_reuniao: 'https://meet.example.com/abc',
    resposta: null,
    ...over,
  };
}

describe('addToCalendar', () => {
  afterEach(() => removeHubShell());

  it('maps a timed occurrence onto addCalendarEvent', async () => {
    const addCalendarEvent = vi.fn().mockResolvedValue({ saved: true });
    installHubShell({ addCalendarEvent });
    const fallback = vi.fn();
    await expect(addToCalendar(item(), fallback, 'Link da reunião')).resolves.toBe('added');
    expect(addCalendarEvent).toHaveBeenCalledWith({
      title: 'Reunião de pauta',
      notes: 'Revisar o mês\n\nLink da reunião: https://meet.example.com/abc',
      location: 'Sala 2',
      url: 'https://meet.example.com/abc',
      allDay: false,
      start: '2026-12-03T13:00:00.000Z',
      end: '2026-12-03T14:00:00.000Z',
    });
    expect(fallback).not.toHaveBeenCalled();
  });

  it('maps an all-day occurrence by local days, keeping the exclusive end', async () => {
    const addCalendarEvent = vi.fn().mockResolvedValue({ saved: true });
    installHubShell({ addCalendarEvent });
    await addToCalendar(
      item({
        dia_inteiro: true,
        data_inicio_local: '2026-12-03',
        data_fim_local: '2026-12-05',
        descricao: null,
        local: null,
        link_reuniao: null,
      }),
      vi.fn(),
      'Meeting link',
    );
    expect(addCalendarEvent).toHaveBeenCalledWith({
      title: 'Reunião de pauta',
      notes: undefined,
      location: undefined,
      url: undefined,
      allDay: true,
      startDay: '2026-12-03',
      endDay: '2026-12-05',
    });
  });

  it('never passes a non-http meeting link as the URL', async () => {
    const addCalendarEvent = vi.fn().mockResolvedValue({ saved: true });
    installHubShell({ addCalendarEvent });
    await addToCalendar(item({ link_reuniao: 'javascript:alert(1)' }), vi.fn(), 'Link');
    expect(addCalendarEvent.mock.calls[0][0].url).toBeUndefined();
  });

  it('a closed screen without saving is cancelled', async () => {
    installHubShell({ addCalendarEvent: vi.fn().mockResolvedValue({ saved: false }) });
    await expect(addToCalendar(item(), vi.fn(), 'Link')).resolves.toBe('cancelled');
  });

  it('a DENIED refusal rejects with CalendarDeniedError (page toasts calendar.denied)', async () => {
    installHubShell({
      addCalendarEvent: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error('no'), { code: 'DENIED' })),
    });
    const err = await addToCalendar(item(), vi.fn(), 'Link').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CalendarDeniedError);
    expect(calendarErrorKey(err)).toBe('calendar.denied');
  });

  it('any other failure rejects as is (page toasts calendar.failed)', async () => {
    installHubShell({ addCalendarEvent: vi.fn().mockRejectedValue(new Error('bridge')) });
    const err = await addToCalendar(item(), vi.fn(), 'Link').catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(CalendarDeniedError);
    expect(calendarErrorKey(err)).toBe('calendar.failed');
  });

  it('outside the shell calls the fallback', async () => {
    const fallback = vi.fn().mockResolvedValue(undefined);
    await expect(addToCalendar(item(), fallback, 'Link')).resolves.toBe('fallback');
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it('in a shell binary without addCalendarEvent calls the fallback', async () => {
    installHubShell({ openUrl: vi.fn() });
    const fallback = vi.fn().mockResolvedValue(undefined);
    await expect(addToCalendar(item(), fallback, 'Link')).resolves.toBe('fallback');
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it('a failing fallback rejects', async () => {
    await expect(
      addToCalendar(item(), () => Promise.reject(new Error('ics')), 'Link'),
    ).rejects.toThrow('ics');
  });
});
