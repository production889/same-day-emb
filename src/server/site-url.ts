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

/** The customer's page for a finished invoice, with its PDF and a way to pay. */
export function customerInvoiceUrl(publicToken: string): string {
  return `${siteUrl()}/i/${publicToken}`;
}

/** Opens the site with an unfinished chat restored. Sent to the customer in a follow-up message. */
export function resumeChatUrl(conversationId: string): string {
  return `${siteUrl()}/?resume=${conversationId}`;
}

/**
 * The customer's payment link. It never expires: each visit opens a fresh Stripe Checkout for the
 * approved total. It only works after the owner has sent it (see src/app/q/[token]/pay/route.ts).
 */
export function customerPayUrl(publicToken: string): string {
  return `${siteUrl()}/q/${publicToken}/pay`;
}
