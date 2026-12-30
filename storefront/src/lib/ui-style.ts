/** Storefront UI styles: shape, type, buttons, popups and motion (see styles/ui-styles.css). Noir is dark. */
export const UI_STYLES = [
  {
    slug: 'atelier',
    name: 'Atelier',
    note: 'Editorial luxury: sharp edges, serif headings, slow fades',
    fonts: 'family=Playfair+Display:wght@500;600',
  },
  {
    slug: 'aura',
    name: 'Aura',
    note: 'Soft and glassy: rounded, light shadows, springy popups',
    fonts: 'family=Plus+Jakarta+Sans:wght@400;500;600;700',
  },
  {
    slug: 'swift',
    name: 'Swift',
    note: 'Crisp marketplace pro: dense, quick, clear states',
    fonts: 'family=Inter:wght@400;500;600;700',
  },
  {
    slug: 'noir',
    name: 'Noir',
    note: 'Dark luxury: black and gold, spotlight cards, Bodoni type',
    fonts: 'family=Bodoni+Moda:opsz,wght@6..96,500;6..96,600&family=Manrope:wght@400;500;600;700',
  },
  {
    slug: 'bloom',
    name: 'Bloom',
    note: 'Organic eco: leaf shapes, soft colour washes, gentle bounce',
    fonts: 'family=Fraunces:opsz,wght,SOFT@9..144,500..600,100&family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600',
  },
] as const;

export type UiStyleSlug = (typeof UI_STYLES)[number]['slug'];
export const UI_STORAGE_KEY = 'trustlon.ui';

export function uiStyle(value: string | undefined): UiStyleSlug | undefined {
  return UI_STYLES.find((s) => s.slug === value)?.slug;
}

/** Applies ?ui=<slug> or the saved UI style before the page paints ("default" clears it). */
export function uiBootScript(): string {
  const fonts = JSON.stringify(Object.fromEntries(UI_STYLES.map((s) => [s.slug, s.fonts])));
  return `(function(){try{var U=${fonts},k='${UI_STORAGE_KEY}',q=new URLSearchParams(location.search).get('ui');if(q&&(q==='default'||U[q]))localStorage.setItem(k,q);var s=localStorage.getItem(k),h=document.documentElement;if(s==='default'){h.removeAttribute('data-ui-style');return}if(!s||!U[s])return;h.setAttribute('data-ui-style',s);var l=document.createElement('link');l.rel='stylesheet';l.id='tl-ui-fonts';l.href='https://fonts.googleapis.com/css2?'+U[s]+'&display=swap';document.head.appendChild(l)}catch(e){}})();`;
}
