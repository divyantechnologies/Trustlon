/**
 * Brand colours for Tailwind (navy, teal, cream, white, logo-accent), taken from the shared
 * theme in styles/tokens/theme.css (the --color-* and --palette-* variables), so every app
 * that imports @trustlon/design-system/index.css gets the same colours.
 */

/** Hex values of the shared palette, for places that need a plain colour (e.g. <meta theme-color>). */
export const defaultBrandColors = {
  navy: '#0E1330',
  navyDark: '#283878',
  navyLight: '#F3F4FA',
  teal: '#138A5E',
  tealDark: '#138A5E',
  tealLight: '#E3F1EB',
  cream: '#F8F7F5',
  logoAccent: '#E8A33D',
} as const;

export type BrandColor = keyof typeof defaultBrandColors;

/** Theme CSS variable behind each brand colour. */
export const themeColorVars: Record<BrandColor, string> = {
  navy: '--color-panel-deep',
  navyDark: '--color-primary',
  navyLight: '--color-primary-soft',
  teal: '--color-success',
  tealDark: '--color-success',
  tealLight: '--color-success-soft',
  cream: '--color-bg',
  logoAccent: '--color-accent',
};

/**
 * Variables the apps' Settings › Theme writes ("r g b"). Kept separate from the shared theme so
 * an older saved theme can't blank out the shared colours.
 */
export const brandColorVars: Record<BrandColor, string> = {
  navy: '--tl-navy',
  navyDark: '--tl-navy-700',
  navyLight: '--tl-navy-50',
  teal: '--tl-teal',
  tealDark: '--tl-teal-600',
  tealLight: '--tl-teal-50',
  cream: '--tl-cream',
  logoAccent: '--tl-logo-accent',
};

/**
 * A theme variable as a Tailwind colour. Tailwind fills in <alpha-value>, so opacity modifiers
 * like bg-white/10 or bg-navy/60 keep working.
 */
const fromVar = (name: string) =>
  `color-mix(in srgb, var(${name}) calc(<alpha-value> * 100%), transparent)`;

const v = (color: BrandColor) => fromVar(themeColorVars[color]);

export const colors = {
  navy: { DEFAULT: v('navy'), 700: v('navyDark'), 50: v('navyLight') },
  teal: { DEFAULT: v('teal'), 600: v('tealDark'), 50: v('tealLight') },
  cream: v('cream'),
  white: fromVar('--palette-white'),
  'logo-accent': v('logoAccent'),
};
