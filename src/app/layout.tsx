import type { Metadata, Viewport } from "next";
import { Open_Sans } from "next/font/google";
import { PwaClient } from "@/components/pwa/pwa-client";
import { APP_DESCRIPTION, APP_NAME } from "@/lib/config/app";
import { preferenceInitScript } from "@/lib/theme/preferences";
import "./globals.css";

// Self-hosted at build time by next/font. Exposed as --font-open-sans and
// prepended to the supplied --font-sans stack in globals.css.
const openSans = Open_Sans({
  variable: "--font-open-sans",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: APP_DESCRIPTION,
  applicationName: APP_NAME,
  // iOS home-screen app (spec §8): standalone, with the app's own status bar.
  appleWebApp: { capable: true, title: APP_NAME, statusBarStyle: "default" },
  formatDetection: { telephone: false },
  // Private financial application: keep every page out of search engines.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Lets content use the full screen; the shell pads with safe-area insets.
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: the inline script sets the theme class and
    // sidebar attribute on <html> before React hydrates.
    <html lang="en" className={openSans.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: preferenceInitScript }} />
      </head>
      <body className="min-h-dvh">
        <PwaClient />
        {children}
      </body>
    </html>
  );
}
