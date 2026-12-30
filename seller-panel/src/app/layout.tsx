import type { Metadata } from "next";
import "./globals.css";
import { themeBootScript, trustlonTheme, trustlonThemeFontsUrl } from '@trustlon/design-system/themes';
import { ThemePicker } from '@trustlon/design-system/theme-picker';
import { trustlonAppUrls } from '@trustlon/shared/constants';

// One of the five design themes (see shared/design-system/styles/themes). Unset keeps today's look.
const theme = trustlonTheme(process.env.NEXT_PUBLIC_TRUSTLON_THEME);
// Floating Theme button for team review; set NEXT_PUBLIC_THEME_PICKER=off to hide it.
const showThemePicker = process.env.NEXT_PUBLIC_THEME_PICKER !== 'off';

export const metadata: Metadata = {
  title: "Trustlon · Seller onboarding",
  description: "Set up your Trustlon seller account.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full" data-app="seller" data-trustlon-theme={theme} suppressHydrationWarning>
      <head>
        {theme && <link rel="stylesheet" href={trustlonThemeFontsUrl(theme)} />}
        <script dangerouslySetInnerHTML={{ __html: themeBootScript() }} />
      </head>
      <body className="min-h-full">
        {children}
        {showThemePicker && <ThemePicker carryTo={Object.values(trustlonAppUrls())} />}
      </body>
    </html>
  );
}
