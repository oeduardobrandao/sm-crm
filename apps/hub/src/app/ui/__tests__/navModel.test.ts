import { describe, expect, it } from 'vitest';
import { appTabs, routeInfo } from '../navModel';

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
  ];

  it.each(table)('%s', (subpath, expected) => {
    expect(routeInfo(subpath)).toEqual(expected);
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
