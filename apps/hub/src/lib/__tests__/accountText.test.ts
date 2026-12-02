import { beforeAll, describe, expect, it } from 'vitest';
import { i18n } from '@mesaas/i18n';
import type { HubAccountSummary } from '../../types';
import { accountTexts, deltaText, platformLabel, syncText } from '../accountText';

const t = i18n.getFixedT('pt', 'hubHome');
const NOW = new Date('2026-11-10T12:00:00Z');
const base: HubAccountSummary = {
  platform: 'instagram',
  state: 'connected',
  username: 'clinica',
  followerCount: 1000,
  followersDelta: { value: -1200, since: '2026-10-11', fullWindow: true },
  lastSyncedAt: '2026-11-10T10:00:00Z',
};

describe('accountText', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('pt');
  });

  it('platformLabel names each platform', () => {
    expect(platformLabel(t, 'instagram')).toBe('Instagram');
    expect(platformLabel(t, 'tiktok')).toBe('TikTok');
  });

  it('syncText maps each sync line', () => {
    expect(syncText(t, null, 'pt-BR')).toBeNull();
    expect(syncText(t, { kind: 'hours', n: 2 }, 'pt-BR')).toBe('Atualizado há 2 h');
    expect(syncText(t, { kind: 'minutes', n: 5 }, 'pt-BR')).toBe('Atualizado há 5 min');
    expect(syncText(t, { kind: 'never' }, 'pt-BR')).toBe('Aguardando a primeira atualização');
  });

  it('deltaText signs the value and is null on a reconnect', () => {
    expect(deltaText(t, base, 'pt-BR')).toBe('-1.200 em 30 dias');
    expect(
      deltaText(
        t,
        { ...base, followersDelta: { value: 0, since: '2026-11-01', fullWindow: false } },
        'pt-BR',
      ),
    ).toBe('Sem variação desde 01/11');
    expect(deltaText(t, { ...base, state: 'needs_reconnect' }, 'pt-BR')).toBeNull();
  });

  it('accountTexts: connected has no footer; a reconnect picks stopped or never', () => {
    expect(accountTexts(t, base, 'pt-BR', NOW)).toMatchObject({
      footer: null,
      status: 'Conectada',
      platformName: 'Instagram',
      reconnect: false,
    });
    const stopped = accountTexts(
      t,
      { ...base, state: 'needs_reconnect', lastSyncedAt: '2026-10-20T10:00:00Z' },
      'pt-BR',
      NOW,
    );
    expect(stopped.status).toBe('Reconexão necessária');
    expect(stopped.sync).toBe('Última atualização em 20/10');
    expect(stopped.footer).toMatch(/^Os números pararam de atualizar em 20\/10/);
    const never = accountTexts(
      t,
      { ...base, state: 'needs_reconnect', lastSyncedAt: null },
      'pt-BR',
      NOW,
    );
    expect(never.sync).toBeNull();
    expect(never.footer).toMatch(/^Os números não estão sendo atualizados/);
  });
});
