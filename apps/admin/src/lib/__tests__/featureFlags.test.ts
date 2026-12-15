import { describe, expect, it } from 'vitest';
import { FEATURE_FLAG_KEYS, FEATURE_FLAG_LABELS } from '../api';

describe('flags de plano no Admin', () => {
  it('conhece feature_post_processes e feature_agenda e tem rótulo para cada flag', () => {
    expect(FEATURE_FLAG_KEYS).toContain('feature_post_processes');
    expect(FEATURE_FLAG_KEYS).toContain('feature_agenda');
    expect(FEATURE_FLAG_LABELS.feature_agenda).toBe('Agenda');
    expect(FEATURE_FLAG_KEYS).toContain('feature_multiplatform');
    expect(FEATURE_FLAG_KEYS).toContain('feature_hub_pauta');
    expect(FEATURE_FLAG_LABELS.feature_hub_pauta).toBe('Hub: visual Pauta');
    expect(FEATURE_FLAG_KEYS).toContain('feature_crm_vidro');
    expect(FEATURE_FLAG_LABELS.feature_crm_vidro).toBe('Visual vidro (CRM desktop)');
    expect(FEATURE_FLAG_KEYS).toContain('feature_financeiro_v2');
    expect(FEATURE_FLAG_LABELS.feature_financeiro_v2).toBe('Financeiro v2 (rentabilidade)');
    expect(FEATURE_FLAG_KEYS).toContain('feature_linha_editorial');
    expect(FEATURE_FLAG_LABELS.feature_linha_editorial).toBe('Linha editorial');
    expect(FEATURE_FLAG_KEYS).toContain('feature_acesso_por_cliente');
    expect(FEATURE_FLAG_LABELS.feature_acesso_por_cliente).toBe('Acesso por cliente');
    expect(FEATURE_FLAG_KEYS).toContain('feature_instagram_comments_ai');
    expect(FEATURE_FLAG_LABELS.feature_instagram_comments_ai).toBe('Comentários com IA');
    expect(FEATURE_FLAG_KEYS).toContain('feature_instagram_story_automation');
    expect(FEATURE_FLAG_LABELS.feature_instagram_story_automation).toBe(
      'Automação de resposta a story',
    );
    for (const key of FEATURE_FLAG_KEYS) {
      expect(FEATURE_FLAG_LABELS[key], `sem rótulo para ${key}`).toBeTruthy();
    }
  });
});
