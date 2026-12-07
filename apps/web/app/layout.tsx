import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { APP_NAME, APP_TAGLINE } from "@/shared/brand";
import { THEME_COLORS } from "@/shared/brand-icons";
import { THEME_INIT_SCRIPT } from "@/shared/ui/lib/theme-cookie";
import { ThemeProvider } from "@/shared/ui/ThemeProvider";
import { ToastViewport } from "@/shared/ui/ToastViewport";
import "./globals.css";

// Self-hosted by next/font (downloaded at build time, no request to Google at runtime).
// UI text only: canvas text keeps the stacks in common elements/fonts.ts.
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s | ${APP_NAME}` },
  description: APP_TAGLINE,
  // Favicons follow the system scheme (U8). The apple-touch-icon is app/apple-icon.tsx; it is
  // listed here because an icons entry replaces the link Next would add for that file.
  icons: {
    icon: [
      { url: "/icons/light.svg", type: "image/svg+xml", media: "(prefers-color-scheme: light)" },
      { url: "/icons/dark.svg", type: "image/svg+xml", media: "(prefers-color-scheme: dark)" },
    ],
    apple: [{ url: "/apple-icon", sizes: "180x180", type: "image/png" }],
  },
};

// Before hydration the browser picks by system scheme; ThemeProvider then sets both to the
// theme actually applied (a cookie preference can differ from the system).
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
  ],
};

// Theme (UI-PLAN U1.1): the static inline script sets data-theme before the first paint
// from the "theme" cookie, so cookies() is never read here and pages stay static.
// suppressHydrationWarning: <html> gets data-theme on the client only.
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <ThemeProvider>
          {children}
          <ToastViewport />
        </ThemeProvider>
      </body>
    </html>
  );
}
