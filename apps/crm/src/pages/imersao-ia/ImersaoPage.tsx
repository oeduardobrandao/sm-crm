import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePageMeta } from '../../lib/usePageMeta';
import ImersaoContent from './ImersaoContent';
import { IMERSAO_PATH } from './imersaoData';
import './imersao.css';

/** Classe no root que liga o estado escondido dos elementos com `data-reveal`. Sem JS (o HTML
 * pré-renderizado) ou com movimento reduzido, nada fica escondido. */
const ANIM_CLASS = 'imx--anim';

/**
 * Landing da Imersão IA para Socials e Agências. O corpo é o ImersaoContent (também usado no
 * prerender); aqui ficam o relógio da contagem regressiva e as entradas ao rolar.
 */
export default function ImersaoPage() {
  usePageMeta(IMERSAO_PATH);
  const [now, setNow] = useState(() => Date.now());
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Antes da primeira pintura: marca como visível o que já está na tela, para o topo não piscar.
  useLayoutEffect(() => {
    // A classe vai no wrapper (fora do que o React re-renderiza a cada segundo).
    const root = rootRef.current;
    if (!root) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce || typeof IntersectionObserver === 'undefined') return;

    const items = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal]'));
    const vh = window.innerHeight;
    for (const el of items) {
      if (el.getBoundingClientRect().top < vh) el.classList.add('is-in');
    }
    root.classList.add(ANIM_CLASS);

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add('is-in');
          io.unobserve(entry.target);
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
    );
    for (const el of items) if (!el.classList.contains('is-in')) io.observe(el);
    return () => {
      io.disconnect();
      root.classList.remove(ANIM_CLASS);
    };
  }, []);

  return (
    <div ref={rootRef}>
      <ImersaoContent now={now} />
    </div>
  );
}
