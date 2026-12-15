import { describe, it, expect } from 'vitest';
import { mapEntitlementError } from '../entitlement-errors';

describe('mapEntitlementError', () => {
  it('maps a raised count-limit message', () => {
    const r = mapEntitlementError({ message: 'plan_limit_exceeded:max_clients' });
    expect(r).toEqual({ kind: 'limit', key: 'max_clients', label: 'clientes' });
  });
  it('maps a 403 feature_disabled JSON body', () => {
    const r = mapEntitlementError({ error: 'feature_disabled', feature: 'feature_leads' });
    expect(r).toEqual({ kind: 'feature', key: 'feature_leads', label: 'Leads' });
  });
  it('maps a raised feature_disabled message from the DB trigger', () => {
    const r = mapEntitlementError({ message: 'feature_disabled:feature_hub_portal' });
    expect(r).toEqual({ kind: 'feature', key: 'feature_hub_portal', label: 'Portal do Cliente' });
  });
  it('maps a quota_exceeded body', () => {
    const r = mapEntitlementError({ error: 'quota_exceeded', used: 9, quota: 10 });
    expect(r).toEqual({
      kind: 'quota',
      key: 'storage',
      label: 'armazenamento',
      used: 9,
      quota: 10,
    });
  });
  it('returns null for unrelated errors', () => {
    expect(mapEntitlementError({ message: 'network error' })).toBeNull();
    expect(mapEntitlementError(null)).toBeNull();
  });
});

describe('mapEntitlementError feature_post_processes', () => {
  it('rotula feature_post_processes em português', () => {
    expect(mapEntitlementError({ message: 'feature_disabled:feature_post_processes' })).toEqual({
      kind: 'feature',
      key: 'feature_post_processes',
      label: 'Processos individuais de produção',
    });
  });
});

describe('mapEntitlementError feature_agenda', () => {
  it('rotula feature_agenda em português', () => {
    expect(mapEntitlementError({ message: 'feature_disabled:feature_agenda' })).toEqual({
      kind: 'feature',
      key: 'feature_agenda',
      label: 'Agenda',
    });
  });
});

describe('mapEntitlementError feature_multiplatform', () => {
  it('rotula feature_multiplatform em português', () => {
    expect(mapEntitlementError({ message: 'feature_disabled:feature_multiplatform' })).toEqual({
      kind: 'feature',
      key: 'feature_multiplatform',
      label: 'Plataformas por fluxo',
    });
  });
});

describe('mapEntitlementError keys with digits', () => {
  it('reads the whole feature_financeiro_v2 key and labels it', () => {
    expect(
      mapEntitlementError({
        message: 'feature_disabled:feature_financeiro_v2',
      }),
    ).toEqual({
      kind: 'feature',
      key: 'feature_financeiro_v2',
      label: 'Financeiro v2 (rentabilidade)',
    });
  });

  it('labels feature_linha_editorial', () => {
    expect(mapEntitlementError({ message: 'feature_disabled:feature_linha_editorial' })).toEqual({
      kind: 'feature',
      key: 'feature_linha_editorial',
      label: 'Linha editorial',
    });
  });

  it('labels feature_acesso_por_cliente', () => {
    expect(mapEntitlementError({ message: 'feature_disabled:feature_acesso_por_cliente' })).toEqual(
      {
        kind: 'feature',
        key: 'feature_acesso_por_cliente',
        label: 'Acesso por cliente',
      },
    );
  });

  it('labels feature_instagram_comments_ai', () => {
    expect(
      mapEntitlementError({ message: 'feature_disabled:feature_instagram_comments_ai' }),
    ).toEqual({
      kind: 'feature',
      key: 'feature_instagram_comments_ai',
      label: 'Comentários com IA',
    });
  });

  it('labels feature_instagram_story_automation', () => {
    expect(
      mapEntitlementError({ message: 'feature_disabled:feature_instagram_story_automation' }),
    ).toEqual({
      kind: 'feature',
      key: 'feature_instagram_story_automation',
      label: 'Automação de resposta a story',
    });
  });

  it('reads a limit key with digits whole', () => {
    expect(mapEntitlementError({ message: 'plan_limit_exceeded:max_v2_items' })).toEqual({
      kind: 'limit',
      key: 'max_v2_items',
      label: 'max_v2_items',
    });
  });
});
