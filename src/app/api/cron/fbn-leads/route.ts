import { timingSafeEqual } from "node:crypto";

import type { NextRequest } from "next/server";

import { runFbnLeads } from "@/server/fbn-leads";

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
 * Daily FBN leads run, called by Vercel's scheduler (vercel.json) after the county's 6:06 AM report.
 * Reads the report and texts the owner. It mails nothing unless the owner turned Auto-send on.
 * Without CRON_SECRET this route refuses every call.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorized(request)) return new Response("Unauthorized", { status: 401 });
  try {
    const result = await runFbnLeads("schedule");
    return Response.json({ reports: result.reports, filings: result.filings, added: result.added, picked: result.picked, sent: result.sent?.sent ?? 0 });
  } catch (error) {
    console.error("scheduled FBN leads run failed:", error instanceof Error ? error.message : "unknown error");
    return new Response("FBN leads run failed", { status: 500 });
  }
}
