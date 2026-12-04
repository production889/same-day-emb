import { timingSafeEqual } from "node:crypto";

import type { NextRequest } from "next/server";

import { runEmailIntake } from "@/server/email-intake";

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
 * Checks the mailbox for new order emails and drafts invoices from them. Meant for a scheduler that
 * sends "Authorization: Bearer <CRON_SECRET>". It is not on a schedule yet: see docs/INVOICING.md.
 * Without CRON_SECRET this route refuses every call, and without the intake settings it does nothing.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorized(request)) return new Response("Unauthorized", { status: 401 });
  try {
    const result = await runEmailIntake();
    return Response.json(result ?? { skipped: "email intake is not set up" });
  } catch {
    return new Response("Email intake failed", { status: 500 });
  }
}
