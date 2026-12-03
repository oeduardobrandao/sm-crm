import { describe, expect, it } from 'vitest';
import { appTabs, backSegment, routeInfo } from '../navModel';

describe('appTabs', () => {
  it('has five tabs with mensagens', () => {
    expect(appTabs({ feature_mensagens: true })).toEqual([
      'inicio',
      'aprovacoes',
      'postagens',
      'mensagens',
      'mais',
    ]);
  });

  it('has four tabs without mensagens', () => {
    expect(appTabs({ feature_mensagens: false })).toEqual([
      'inicio',
      'aprovacoes',
      'postagens',
      'mais',
    ]);
  });
});

describe('routeInfo', () => {
  // One row per child route of /:workspace/hub/:token in router.tsx, plus mais.
  const table: [string, ReturnType<typeof routeInfo>][] = [
    ['', { tab: 'inicio', isTabRoot: true, titleKey: 'hubApp:tabs.inicio', parent: '' }],
    [
      'aprovacoes',
      { tab: 'aprovacoes', isTabRoot: true, titleKey: 'hubApp:tabs.aprovacoes', parent: '' },
    ],
    [
      'aprovacoes/42',
      { tab: 'aprovacoes', isTabRoot: false, titleKey: 'hubApp:nav.post', parent: 'aprovacoes' },
    ],
    [
      'postagens',
      { tab: 'postagens', isTabRoot: true, titleKey: 'hubApp:tabs.postagens', parent: '' },
    ],
    [
      'postagens/42',
      { tab: 'postagens', isTabRoot: false, titleKey: 'hubApp:nav.post', parent: 'postagens' },
    ],
    ['agenda', { tab: 'mais', isTabRoot: false, titleKey: 'hubApp:nav.agenda', parent: 'mais' }],
    ['marca', { tab: 'mais', isTabRoot: false, titleKey: 'hubApp:nav.marca', parent: 'mais' }],
    ['paginas', { tab: 'mais', isTabRoot: false, titleKey: 'hubApp:nav.paginas', parent: 'mais' }],
    [
      'paginas/7',
      { tab: 'mais', isTabRoot: false, titleKey: 'hubApp:nav.paginas', parent: 'paginas' },
    ],
    [
      'briefing',
      { tab: 'mais', isTabRoot: false, titleKey: 'hubApp:nav.briefing', parent: 'mais' },
    ],
    ['ideias', { tab: 'mais', isTabRoot: false, titleKey: 'hubApp:nav.ideias', parent: 'mais' }],
    [
      'relatorios',
      { tab: 'mais', isTabRoot: false, titleKey: 'hubApp:nav.relatorios', parent: 'mais' },
    ],
    [
      'relatorios/doc/abc',
      { tab: 'mais', isTabRoot: false, titleKey: 'hubApp:nav.relatorios', parent: 'relatorios' },
    ],
    [
      'relatorios/2026-10',
      { tab: 'mais', isTabRoot: false, titleKey: 'hubApp:nav.relatorios', parent: 'relatorios' },
    ],
    // A pushed screen (the tab bar is hidden there): back to Início.
    [
      'mensagens',
      { tab: 'mensagens', isTabRoot: false, titleKey: 'hubApp:tabs.mensagens', parent: '' },
    ],
    ['mais', { tab: 'mais', isTabRoot: true, titleKey: 'hubApp:tabs.mais', parent: '' }],
    // Opened from an Início account cell: a pushed screen with a back to Início.
    [
      'desempenho',
      { tab: 'inicio', isTabRoot: false, titleKey: 'hubApp:nav.desempenho', parent: '' },
    ],
  ];

  it.each(table)('%s', (subpath, expected) => {
    expect(routeInfo(subpath)).toEqual(expected);
  });

  it('treats desempenho with a platform as the same pushed screen', () => {
    expect(routeInfo('desempenho', '?plataforma=tiktok')).toEqual(routeInfo('desempenho'));
  });

  describe('aprovacoes with ?pedido=', () => {
    const material = {
      tab: 'aprovacoes',
      isTabRoot: false,
      titleKey: 'hubApp:nav.material',
      parent: 'aprovacoes?aba=material',
    };

    it('is a pushed screen whose back goes to the Material segment', () => {
      expect(routeInfo('aprovacoes', '?aba=material&pedido=42')).toEqual(material);
      expect(routeInfo('aprovacoes', 'pedido=42')).toEqual(material);
      expect(routeInfo('aprovacoes/', '?pedido=42')).toEqual(material);
    });

    it('stays the tab root without a numeric pedido', () => {
      const root = routeInfo('aprovacoes');
      expect(routeInfo('aprovacoes', '?aba=material')).toEqual(root);
      expect(routeInfo('aprovacoes', '?pedido=')).toEqual(root);
      expect(routeInfo('aprovacoes', '?pedido=abc')).toEqual(root);
    });

    it('does not change a post under aprovacoes', () => {
      expect(routeInfo('aprovacoes/42', '?pedido=7')).toEqual(routeInfo('aprovacoes/42'));
    });
  });

  it('ignores a trailing slash', () => {
    expect(routeInfo('agenda/')).toEqual(routeInfo('agenda'));
    expect(routeInfo('aprovacoes/')).toEqual(routeInfo('aprovacoes'));
  });

  it('falls back to the home tab root for an unknown section', () => {
    expect(routeInfo('desconhecida')).toEqual({
      tab: 'inicio',
      isTabRoot: true,
      titleKey: 'hubApp:tabs.inicio',
      parent: '',
    });
  });
});

describe('backSegment', () => {
  it('accepts a relative segment under the Hub base', () => {
    expect(backSegment({ back: 'mensagens' })).toBe('mensagens');
    expect(backSegment({ back: 'postagens/42' })).toBe('postagens/42');
  });

  it('ignores anything else', () => {
    expect(backSegment(null)).toBeNull();
    expect(backSegment({})).toBeNull();
    expect(backSegment({ back: '/x' })).toBeNull();
    expect(backSegment({ back: '../x' })).toBeNull();
    expect(backSegment({ back: 'a?b=1' })).toBeNull();
    expect(backSegment({ back: 3 })).toBeNull();
  });
});
