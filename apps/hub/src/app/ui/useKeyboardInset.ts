import { useEffect, useState } from 'react';

/**
 * Pixels the on-screen keyboard covers at the bottom of the layout viewport, from
 * `visualViewport`. 0 without it, and 0 where the layout viewport itself shrinks for the
 * keyboard (the Capacitor shell), because then the visual viewport still fills it.
 */
export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const layout = document.documentElement.clientHeight;
      setInset(Math.max(0, Math.round(layout - (vv.height + vv.offsetTop))));
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);
  return inset;
}
