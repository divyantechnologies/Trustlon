import type { Metadata, Viewport } from 'next';
import { ToastProvider } from '@/components/ui';
import { defaultBrandColors } from '@/design-system/tokens';
import { AuthProvider } from '@/features/auth/auth-provider';
import { SiteConfigProvider } from '@/lib/site-config';
import { loadSiteConfig } from '@/lib/site-config.server';
import { fontsUrl, themeCss } from '@/lib/theme';
import './globals.css';
import { themeBootScript, trustlonTheme, trustlonThemeFontsUrl } from '@trustlon/design-system/themes';
import { ThemePicker } from '@trustlon/design-system/theme-picker';
import { trustlonAppUrls } from '@trustlon/shared/constants';

// One of the five design themes (see shared/design-system/styles/themes). Unset keeps today's look.
const theme = trustlonTheme(process.env.NEXT_PUBLIC_TRUSTLON_THEME);
// Floating Theme button for team review; set NEXT_PUBLIC_THEME_PICKER=off to hide it.
const showThemePicker = process.env.NEXT_PUBLIC_THEME_PICKER !== 'off';

export const metadata: Metadata = {
  title: {
    default: 'Trustlon Warehouse and Logistics',
    template: '%s · Trustlon Warehouse and Logistics',
  },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: defaultBrandColors.navy,
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Same brand colours, font and logo as the storefront (Settings › Theme).
  const config = await loadSiteConfig();
  return (
    <html lang="en-IN" data-app="logistics" data-trustlon-theme={theme} suppressHydrationWarning>
      <head>
        {theme && <link rel="stylesheet" href={trustlonThemeFontsUrl(theme)} />}
        <script dangerouslySetInnerHTML={{ __html: themeBootScript() }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link id="tl-theme-fonts" rel="stylesheet" href={fontsUrl(config.theme)} />
        <style id="tl-theme">{themeCss(config.theme)}</style>
      </head>
      <body>
        <SiteConfigProvider initial={config}>
          <AuthProvider>
            <ToastProvider>{children}</ToastProvider>
          </AuthProvider>
        </SiteConfigProvider>
        {showThemePicker && <ThemePicker carryTo={Object.values(trustlonAppUrls())} />}
      </body>
    </html>
  );
}
