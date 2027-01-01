import "server-only";

import { isOverRateLimit } from "./db";

/**
 * Rate limits counted in the database, so they hold across every server
 * instance. Each limit also has a site-wide daily ceiling: the last line of
 * defence against a flood of requests running up the AI bill. Add a bot check
 * before running paid ads to the site.
 */

interface Limit {
  bucket: string;
  /** Per visitor (IP address). */
  perVisitor: { max: number; windowSeconds: number };
  /** For the whole site, per day. */
  dailyCeiling: number;
}

export const LIMITS = {
  chatTurn: { bucket: "chat", perVisitor: { max: 12, windowSeconds: 60 }, dailyCeiling: 5_000 },
  mockup: { bucket: "mockup", perVisitor: { max: 10, windowSeconds: 3_600 }, dailyCeiling: 300 },
  signIn: { bucket: "sign-in", perVisitor: { max: 5, windowSeconds: 900 }, dailyCeiling: 200 },
  // Separate from the owner's limit, so guesses at staff logins can't lock the owner out. Everyone in the shop shares one address.
  staffSignIn: { bucket: "staff-sign-in", perVisitor: { max: 20, windowSeconds: 900 }, dailyCeiling: 500 },
  pay: { bucket: "pay", perVisitor: { max: 10, windowSeconds: 600 }, dailyCeiling: 1_000 },
  quoteForm: { bucket: "quote-form", perVisitor: { max: 5, windowSeconds: 3_600 }, dailyCeiling: 300 },
  quoteStatus: { bucket: "quote-status", perVisitor: { max: 20, windowSeconds: 60 }, dailyCeiling: 50_000 },
} as const satisfies Record<string, Limit>;

export function clientKey(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

/** Counts this request and returns true when the visitor or the whole site is over the limit. */
export async function isLimited(limit: Limit, headers: Headers): Promise<boolean> {
  const overVisitor = await isOverRateLimit(limit.bucket, clientKey(headers), limit.perVisitor.max, limit.perVisitor.windowSeconds);
  if (overVisitor) return true;
  return isOverRateLimit(`${limit.bucket}:site`, "all", limit.dailyCeiling, 86_400);
}
