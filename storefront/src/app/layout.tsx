import type { Metadata, Viewport } from 'next';
import { AuthProvider } from '@/features/auth';
import { HomeProvider } from '@/features/home/home-provider';
import { LanguageProvider } from '@/lib/i18n/language-provider';
import { SiteConfigProvider } from '@/lib/site-config';
import { loadEnglishContent, loadSiteConfig } from '@/lib/site-config.server';
import { fontsUrl, themeCss } from '@/lib/theme';
import { defaultBrandColors } from '@/design-system/tokens';
import './globals.css';
import { themeBootScript, trustlonTheme, trustlonThemeFontsUrl } from '@trustlon/design-system/themes';
import { ThemePicker } from '@trustlon/design-system/theme-picker';
import { trustlonAppUrls } from '@trustlon/shared/constants';
import { UiMotion } from '@/components/UiMotion';
import { UI_STYLES, uiBootScript, uiStyle } from '@/lib/ui-style';

// One of the five design themes (see shared/design-system/styles/themes). Unset keeps today's look.
const theme = trustlonTheme(process.env.NEXT_PUBLIC_TRUSTLON_THEME);
// Floating Theme button for team review; set NEXT_PUBLIC_THEME_PICKER=off to hide it.
const showThemePicker = process.env.NEXT_PUBLIC_THEME_PICKER !== 'off';
// Storefront UI style (Atelier, Aura, Swift). Unset keeps today's UI.
const ui = uiStyle(process.env.NEXT_PUBLIC_TRUSTLON_UI);

export const metadata: Metadata = {
  title: { default: 'Trustlon', template: '%s | Trustlon' },
  description: 'Shop from Trustlon and verified dealers with escrow-protected payments.',
};

export const viewport: Viewport = {
  themeColor: defaultBrandColors.navy,
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Theme, switches and edited text from the admin panel. Falls back to the defaults if the API is down.
  const [config, englishContent] = await Promise.all([loadSiteConfig(), loadEnglishContent()]);

  return (
    <html lang="en" data-app="storefront" data-trustlon-theme={theme} data-ui-style={ui} suppressHydrationWarning>
      <head>
        {theme && <link rel="stylesheet" href={trustlonThemeFontsUrl(theme)} />}
        <script dangerouslySetInnerHTML={{ __html: themeBootScript() }} />
        <script dangerouslySetInnerHTML={{ __html: uiBootScript() }} />
        {ui && (
          <link
            rel="stylesheet"
            href={`https://fonts.googleapis.com/css2?${UI_STYLES.find((s) => s.slug === ui)?.fonts}&display=swap`}
          />
        )}
        {/* Font availability must not block compilation of the root layout. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link id="tl-theme-fonts" rel="stylesheet" href={fontsUrl(config.theme)} />
        <style id="tl-theme">{themeCss(config.theme)}</style>
      </head>
      <body>
        <SiteConfigProvider initial={config}>
          <LanguageProvider
            initialOverrides={englishContent}
            contentVersion={config.contentVersion}
          >
            <AuthProvider>
              <HomeProvider>{children}</HomeProvider>
            </AuthProvider>
          </LanguageProvider>
        </SiteConfigProvider>
        <UiMotion />
        {showThemePicker && (
          <ThemePicker carryTo={Object.values(trustlonAppUrls())} uiStyles={UI_STYLES} />
        )}
      </body>
    </html>
  );
}
