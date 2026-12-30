/** The five Trustlon themes. Pick one with NEXT_PUBLIC_TRUSTLON_THEME; unset keeps today's look. */
export const TRUSTLON_THEMES = {
  'forest-ledger': { name: 'Forest Ledger', mode: 'light', fonts: 'family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Inter:wght@400;500;600' },
  'clay-linen': { name: 'Clay & Linen', mode: 'light', fonts: 'family=DM+Serif+Display&family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600' },
  'coastal-calm': { name: 'Coastal Calm', mode: 'light', fonts: 'family=Outfit:wght@500;600&family=Manrope:wght@400;500;600' },
  'midnight-grove': { name: 'Midnight Grove', mode: 'dark-sidebars', fonts: 'family=Space+Grotesk:wght@500;600&family=Inter:wght@400;500;600' },
  'trustlon-evolved': { name: 'Trustlon Evolved', mode: 'light', fonts: 'family=Sora:wght@500;600&family=Figtree:wght@400;500;600' },
} as const;

export type TrustlonThemeSlug = keyof typeof TRUSTLON_THEMES;
export type TrustlonAppKey = 'storefront' | 'seller' | 'admin' | 'logistics' | 'support';

/** The theme slug if it is one of the five, else undefined (today's look). */
export function trustlonTheme(value: string | undefined): TrustlonThemeSlug | undefined {
  return value && value in TRUSTLON_THEMES ? (value as TrustlonThemeSlug) : undefined;
}

/** Google Fonts stylesheet for a theme's heading and body fonts. */
export function trustlonThemeFontsUrl(slug: TrustlonThemeSlug): string {
  return `https://fonts.googleapis.com/css2?${TRUSTLON_THEMES[slug].fonts}&display=swap`;
}

export const THEME_STORAGE_KEY = 'trustlon.theme';

/**
 * Inline <head> script: applies ?theme=<slug> or the theme saved by the Theme picker before the
 * page paints. "default" clears it. Falls back to the build's NEXT_PUBLIC_TRUSTLON_THEME.
 */
export function themeBootScript(): string {
  const themes = JSON.stringify(
    Object.fromEntries(Object.entries(TRUSTLON_THEMES).map(([slug, t]) => [slug, t.fonts])),
  );
  return `(function(){try{var T=${themes},k='${THEME_STORAGE_KEY}',q=new URLSearchParams(location.search).get('theme');if(q){if(q==='default'||T[q])localStorage.setItem(k,q)}var s=localStorage.getItem(k);if(!s)return;var h=document.documentElement;if(s==='default'){h.removeAttribute('data-trustlon-theme');return}if(!T[s])return;h.setAttribute('data-trustlon-theme',s);var l=document.createElement('link');l.rel='stylesheet';l.id='tl-design-theme-fonts';l.href='https://fonts.googleapis.com/css2?'+T[s]+'&display=swap';document.head.appendChild(l)}catch(e){}})();`;
}
