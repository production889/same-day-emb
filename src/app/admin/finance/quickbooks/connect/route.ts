import { randomBytes } from "node:crypto";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { requireOwner } from "@/server/auth";
import { isQuickBooksConfigured, quickBooksAuthorizeUrl } from "@/server/quickbooks";

import { STATE_COOKIE, STATE_COOKIE_PATH } from "../state";

/** The Connect QuickBooks button: sends the browser to Intuit to sign in and allow read access. */
export async function GET(): Promise<never> {
  await requireOwner();
  if (!isQuickBooksConfigured()) redirect("/admin/finance?quickbooks=not-configured");
  const state = randomBytes(24).toString("base64url");
  (await cookies()).set(STATE_COOKIE, state, {
    httpOnly: true,
    // Intuit sends the browser back with a top-level GET, which lax cookies allow.
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: STATE_COOKIE_PATH,
    maxAge: 600,
  });
  redirect(quickBooksAuthorizeUrl(state));
}
