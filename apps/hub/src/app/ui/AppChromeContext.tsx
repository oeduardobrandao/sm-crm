import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export interface AppChrome {
  title?: string;
  trailing?: ReactNode;
  hideTabBar?: boolean;
  /** Full path the nav bar's back button goes to, overriding the route model. */
  backTo?: string;
  /**
   * Set only while leaving needs a question (unsaved work): the nav bar's back becomes a
   * button that calls this with the target it would have linked to. Unset, it stays a link.
   */
  onBack?: (backTo: string) => void;
}

type Setter = (next: AppChrome) => void;

// Two contexts on purpose: pages only read the (stable) setter, so a chrome update re-renders
// the shell and never the page that asked for it. A page passing a fresh `trailing` element on
// every render therefore cannot loop.
const SetChromeContext = createContext<Setter | null>(null);
const ChromeStateContext = createContext<AppChrome>({});

const EMPTY: AppChrome = {};

export function AppChromeProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppChrome>(EMPTY);
  const set = useMemo<Setter>(
    () => (next) =>
      setState((prev) =>
        prev.title === next.title &&
        prev.trailing === next.trailing &&
        prev.hideTabBar === next.hideTabBar &&
        prev.backTo === next.backTo &&
        prev.onBack === next.onBack
          ? prev
          : next,
      ),
    [],
  );
  return (
    <SetChromeContext.Provider value={set}>
      <ChromeStateContext.Provider value={state}>{children}</ChromeStateContext.Provider>
    </SetChromeContext.Provider>
  );
}

/** What the shell renders. Only the shell calls this. */
export function useAppChromeState(): AppChrome {
  return useContext(ChromeStateContext);
}

/** A page's say over the shell's nav bar and tab bar. A no-op outside the shell. */
export function useAppChrome(opts: AppChrome): void {
  const set = useContext(SetChromeContext);
  const { title, trailing, hideTabBar, backTo, onBack } = opts;
  // Every render: `trailing` is usually a new element and must stay current.
  useLayoutEffect(() => {
    set?.({ title, trailing, hideTabBar, backTo, onBack });
  });
  useLayoutEffect(
    () => () => {
      set?.(EMPTY);
    },
    [set],
  );
}
