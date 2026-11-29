import { timingSafeEqual } from "node:crypto";

import type { NextRequest } from "next/server";

import { runConversationReview } from "@/server/ai/review";
import { sendOwnerReviewEmail } from "@/server/notify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

function isAuthorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  if (!secret || secret.length < 16) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Weekly conversation review, called by Vercel's scheduler (vercel.json).
 * Vercel sends "Authorization: Bearer <CRON_SECRET>". Without CRON_SECRET set, this route refuses every call.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorized(request)) return new Response("Unauthorized", { status: 401 });
  try {
    const result = await runConversationReview();
    if (result !== null) await sendOwnerReviewEmail(result.chatsReviewed, result.suggestionCount);
    return Response.json({ reviewed: result?.chatsReviewed ?? 0 });
  } catch (error) {
    console.error("scheduled review failed:", error instanceof Error ? error.message : "unknown error");
    return new Response("Review failed", { status: 500 });
  }
}
