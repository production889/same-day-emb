import { NextResponse } from "next/server";
import { z } from "zod";

import { saveContactDuringChat } from "@/server/db";
import { LIMITS, isLimited } from "@/server/rate-limit";

const requestSchema = z
  .object({
    conversationId: z.uuid(),
    phone: z
      .string()
      .trim()
      .max(30)
      .regex(/^\D*(\d\D*){10,15}$/),
  })
  .strict();

/**
 * Saves the phone number a customer gives partway through a chat, straight away, so it is on file even
 * if they leave before finishing. The conversation id is a random value only that visitor's browser holds.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  if (await isLimited(LIMITS.quoteStatus, request.headers)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });

  try {
    const saved = await saveContactDuringChat(parsed.data.conversationId, { name: null, email: null, phone: parsed.data.phone });
    return NextResponse.json({ saved });
  } catch (error) {
    console.error("contact save failed:", error instanceof Error ? error.name : "unknown error");
    return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  }
}
