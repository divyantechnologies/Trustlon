'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Lets page sections rise into view when a UI style is on. Sections already on screen animate
 * straight away; the rest wait until they scroll in. Does nothing with Reduce Motion.
 */
export function UiMotion() {
  const pathname = usePathname();
  useEffect(() => {
    const root = document.documentElement;
    let io: IntersectionObserver | null = null;
    let timer = 0;
    const clear = () => {
      io?.disconnect();
      io = null;
      document.querySelectorAll('[data-reveal]').forEach((el) => el.removeAttribute('data-reveal'));
    };
    const run = () => {
      clear();
      if (!root.dataset.uiStyle || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      io = new IntersectionObserver(
        (entries) =>
          entries.forEach((e) => {
            if (!e.isIntersecting) return;
            (e.target as HTMLElement).dataset.reveal = 'in';
            io?.unobserve(e.target);
          }),
        { rootMargin: '0px 0px -8% 0px' },
      );
      document.querySelectorAll<HTMLElement>('main > *').forEach((el) => {
        const top = el.getBoundingClientRect().top;
        if (top < innerHeight) el.dataset.reveal = 'in';
        else {
          el.dataset.reveal = 'wait';
          io?.observe(el);
        }
      });
    };
    // Wait a frame so the page has its sections.
    timer = window.setTimeout(run, 60);
    // Noir: a soft gold spotlight follows the pointer across product cards.
    const onMove = (e: PointerEvent) => {
      if (root.dataset.uiStyle !== 'noir' || e.pointerType !== 'mouse') return;
      const card = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-part="product-card"]');
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - r.left}px`);
      card.style.setProperty('--my', `${e.clientY - r.top}px`);
    };
    document.addEventListener('pointermove', onMove, { passive: true });
    const mo = new MutationObserver(run);
    mo.observe(root, { attributes: true, attributeFilter: ['data-ui-style'] });
    return () => {
      window.clearTimeout(timer);
      mo.disconnect();
      document.removeEventListener('pointermove', onMove);
      clear();
    };
  }, [pathname]);
  return null;
}
