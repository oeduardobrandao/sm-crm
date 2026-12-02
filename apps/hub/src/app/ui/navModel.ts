/** Tabs and the place of each Hub route in the app's navigation. Pure, no React. */

export type AppTab = 'inicio' | 'aprovacoes' | 'postagens' | 'mensagens' | 'mais';

export interface RouteInfo {
  tab: AppTab;
  isTabRoot: boolean;
  /** i18n key (with namespace) of the title shown in the nav bar or the tab label. */
  titleKey: string;
  /** Subpath of the screen the back button goes to ('' is the Hub home). */
  parent: string;
}

export function appTabs(b: { feature_mensagens: boolean }): AppTab[] {
  return b.feature_mensagens
    ? ['inicio', 'aprovacoes', 'postagens', 'mensagens', 'mais']
    : ['inicio', 'aprovacoes', 'postagens', 'mais'];
}

// Sections reached from the Mais tab, keyed by their first path segment.
const MAIS_SECTIONS: Record<string, string> = {
  agenda: 'hubApp:nav.agenda',
  relatorios: 'hubApp:nav.relatorios',
  ideias: 'hubApp:nav.ideias',
  briefing: 'hubApp:nav.briefing',
  marca: 'hubApp:nav.marca',
  paginas: 'hubApp:nav.paginas',
};

const TAB_ROOT_SEGMENTS: AppTab[] = ['aprovacoes', 'postagens', 'mais'];

function tabRoot(tab: AppTab): RouteInfo {
  return { tab, isTabRoot: true, titleKey: `hubApp:tabs.${tab}`, parent: '' };
}

/** `subpath` is the part after `/:workspace/hub/:token`, without a leading slash ('' = home). */
export function routeInfo(subpath: string): RouteInfo {
  const parts = subpath.split('/').filter(Boolean);
  const [first, second] = parts;
  if (!first) return tabRoot('inicio');
  if ((first === 'aprovacoes' || first === 'postagens') && second) {
    return { tab: first, isTabRoot: false, titleKey: 'hubApp:nav.post', parent: first };
  }
  // Mensagens hides the tab bar, so it is a pushed screen with a back to Início (a tab root
  // there would draw the workspace header with no way out). The tab bar still shows it.
  if (first === 'mensagens') {
    return { tab: 'mensagens', isTabRoot: false, titleKey: 'hubApp:tabs.mensagens', parent: '' };
  }
  if ((TAB_ROOT_SEGMENTS as string[]).includes(first)) return tabRoot(first as AppTab);
  if (first === 'paginas' && second) {
    return { tab: 'mais', isTabRoot: false, titleKey: 'hubApp:nav.paginas', parent: 'paginas' };
  }
  // A report (legacy `relatorios/:month` or block `relatorios/doc/:docId`) goes back to the list.
  if (first === 'relatorios' && second) {
    return {
      tab: 'mais',
      isTabRoot: false,
      titleKey: 'hubApp:nav.relatorios',
      parent: 'relatorios',
    };
  }
  const maisKey = MAIS_SECTIONS[first];
  if (maisKey) return { tab: 'mais', isTabRoot: false, titleKey: maisKey, parent: 'mais' };
  return tabRoot('inicio');
}
