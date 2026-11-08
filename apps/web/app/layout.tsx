import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { APP_NAME, APP_TAGLINE } from "@/shared/brand";
import { THEME_INIT_SCRIPT } from "@/shared/ui/lib/theme-cookie";
import { ThemeProvider } from "@/shared/ui/ThemeProvider";
import "./globals.css";

// Self-hosted by next/font (downloaded at build time, no request to Google at runtime).
// UI text only: canvas text keeps the stacks in common elements/fonts.ts.
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s | ${APP_NAME}` },
  description: APP_TAGLINE,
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
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
