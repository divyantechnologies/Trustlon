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
    const mo = new MutationObserver(run);
    mo.observe(root, { attributes: true, attributeFilter: ['data-ui-style'] });
    return () => {
      window.clearTimeout(timer);
      mo.disconnect();
      clear();
    };
  }, [pathname]);
  return null;
}
