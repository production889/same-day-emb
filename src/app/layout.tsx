import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { connection } from "next/server";

import { HideOnHome } from "@/components/layout/hide-on-home";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { site } from "@/config/site";

import "./globals.css";

// Self-hosted variable font (weight + width axes). No third-party font requests.
const archivo = localFont({
  src: "../../node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2",
  variable: "--font-archivo",
  weight: "100 900",
  display: "swap",
  declarations: [{ prop: "font-stretch", value: "62% 125%" }],
});

export const metadata: Metadata = {
  title: {
    default: `${site.name} | Rush embroidery, printing, and custom decoration`,
    template: `%s | ${site.name}`,
  },
  description: site.description,
  applicationName: site.name,
  // Prototype: keep it out of search engines until launch (docs/ROADMAP.md).
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#0d1117",
  colorScheme: "dark",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Render per request so Next.js can attach the CSP nonce from src/proxy.ts
  // to its scripts. A nonce cannot be baked into prerendered HTML.
  await connection();

  return (
    <html lang="en" className={`${archivo.variable} dark h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-lime focus:px-4 focus:py-2.5 focus:font-semibold focus:text-ink"
        >
          Skip to main content
        </a>
        <HideOnHome>
          <SiteHeader />
        </HideOnHome>
        <main id="main" className="flex-1">
          {children}
        </main>
        <HideOnHome>
          <SiteFooter />
        </HideOnHome>
      </body>
    </html>
  );
}
