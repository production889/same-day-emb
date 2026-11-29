import "server-only";

/** Public address of the site, with no trailing slash. Used for links in emails and payment return pages. */
export function siteUrl(): string {
  const configured = process.env.SITE_URL;
  if (configured) return configured.replace(/\/+$/, "");
  // Vercel sets this to the project's production domain.
  const vercelDomain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return vercelDomain ? `https://${vercelDomain}` : "http://localhost:3000";
}

export function customerQuoteUrl(publicToken: string): string {
  return `${siteUrl()}/q/${publicToken}`;
}
