"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { ADMIN_SIGN_IN_PATH, endAdminSession, isCorrectPassword, requireAdmin, startAdminSession } from "@/server/auth";
import { decideQuote } from "@/server/db";
import { clientKey, createRateLimiter } from "@/server/rate-limit";

// Five password attempts per 15 minutes per address.
const isSignInLimited = createRateLimiter(5, 15 * 60_000);

const quoteId = z.uuid();
const approvalSchema = z.object({
  id: quoteId,
  perPiece: z.coerce.number().positive().max(10_000),
  setupFee: z.coerce.number().min(0).max(10_000),
});

export async function signInAction(formData: FormData): Promise<void> {
  if (isSignInLimited(clientKey(await headers()))) redirect(`${ADMIN_SIGN_IN_PATH}?error=limited`);

  const password = formData.get("password");
  if (typeof password !== "string" || !isCorrectPassword(password)) redirect(`${ADMIN_SIGN_IN_PATH}?error=wrong`);

  await startAdminSession();
  redirect("/admin");
}

export async function signOutAction(): Promise<void> {
  await endAdminSession();
  redirect(ADMIN_SIGN_IN_PATH);
}

export async function approveQuoteAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const parsed = approvalSchema.safeParse({
    id: formData.get("id"),
    perPiece: formData.get("perPiece"),
    setupFee: formData.get("setupFee"),
  });
  if (!parsed.success) {
    const id = quoteId.safeParse(formData.get("id"));
    redirect(id.success ? `/admin/quotes/${id.data}?error=price` : "/admin");
  }
  const saved = decideQuote(parsed.data.id, {
    approved: true,
    perPiece: parsed.data.perPiece,
    setupFee: parsed.data.setupFee,
  });
  redirect(`/admin/quotes/${parsed.data.id}${saved ? "" : "?error=state"}`);
}

export async function rejectQuoteAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = quoteId.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin");
  const saved = decideQuote(id.data, { approved: false });
  redirect(`/admin/quotes/${id.data}${saved ? "" : "?error=state"}`);
}
