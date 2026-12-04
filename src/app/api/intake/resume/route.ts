import { NextResponse } from "next/server";
import { z } from "zod";

import { getQuote, listQuoteFiles } from "@/server/db";
import { LIMITS, isLimited } from "@/server/rate-limit";

const MAX_TURNS = 30;

/**
 * Lets a customer pick an unfinished chat back up from the link in a follow-up message.
 * The conversation id in that link is a random value sent only to that customer. This returns their
 * own conversation and first name; their email and phone stay on the server and are added back there.
 */
export async function GET(request: Request) {
  const id = z.uuid().safeParse(new URL(request.url).searchParams.get("conversationId"));
  if (!id.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  if (await isLimited(LIMITS.quoteStatus, request.headers)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });

  try {
    const quote = await getQuote(id.data);
    // Only a chat that is still open can be continued. Anything else is handled by the status check.
    if (quote === null || quote.status !== "in-progress") return NextResponse.json({ resumable: false });
    const files = await listQuoteFiles(quote.id);
    const messages = (quote.transcript ?? [])
      .filter((turn) => (turn.role === "user" || turn.role === "assistant") && typeof turn.content === "string" && turn.content.trim() !== "")
      .slice(-MAX_TURNS)
      .map((turn) => ({ role: turn.role, content: turn.content.slice(0, 1000) }));
    return NextResponse.json({
      resumable: true,
      messages,
      name: quote.customer_name,
      hasPhone: quote.customer_phone !== null,
      artworkAttached: files.some((file) => file.kind === "logo"),
      itemPhotoAttached: files.some((file) => file.kind === "item"),
      mockupShown: files.some((file) => file.kind === "mockup"),
    });
  } catch (error) {
    console.error("resume failed:", error instanceof Error ? error.name : "unknown error");
    return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  }
}
