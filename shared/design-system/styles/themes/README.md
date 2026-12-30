# Trustlon design themes

Five ready themes for every Trustlon app. Nothing changes until a theme is switched on, so
today's look stays the default.

```text
shared/design-system/
  themes.ts                    theme list + Google Fonts URL helper
  styles/themes/
    index.css                  imports every theme (exported as @trustlon/design-system/themes.css)
    README.md
    forest-ledger/             01 Forest Ledger    light  Fraunces + Inter
    clay-linen/                02 Clay & Linen     light  DM Serif Display + DM Sans
    coastal-calm/              03 Coastal Calm     light  Outfit + Manrope
    midnight-grove/            04 Midnight Grove   dark sidebars  Space Grotesk + Inter
    trustlon-evolved/          05 Trustlon Evolved light  Sora + Figtree
      tokens.css               colours, fonts and the Settings › Theme variables
      panels.css               sidebar + accent colour for each app (data-app)
      theme.json               the same values for code, emails and docs
      fonts.md                 fonts the theme loads
```

## Switch a theme on

Set one environment variable in each app (Vercel › Settings › Environment Variables, or `.env.local`):

```bash
NEXT_PUBLIC_TRUSTLON_THEME=forest-ledger   # or clay-linen, coastal-calm, midnight-grove, trustlon-evolved
```

Redeploy. Each app's root layout already sets:

```tsx
<html data-app="seller" data-trustlon-theme={theme}>
```

`data-app` is `storefront`, `seller`, `admin`, `logistics` or `support`, so every app gets its own
sidebar colour from `panels.css` while sharing one system. Remove the variable to go back.

## Rules every theme follows

- Off-white or dark grounds, never stark white on full screens.
- Every text colour passes WCAG AA (4.5:1).
- 16px body text, 1.5 line height.
- Two web fonts only, flat colour, no heavy images.
- Status always has a word, not only a colour.

## Midnight Grove and full dark mode

Many screens still use fixed classes such as `bg-white`, `text-white` and `text-navy`. Until those move to
semantic classes (`bg-surface`, `text-text`, `text-on-panel`), Midnight Grove gives the apps its dark
sidebars and mint/amber accents on a soft day ground. The live preview shows the full dark look.

## Adding a sixth theme

Copy a folder, change the values, add two `@import` lines to `index.css` and one entry to
`TRUSTLON_THEMES` in `themes.ts`.
