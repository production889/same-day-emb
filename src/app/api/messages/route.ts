import { z } from "zod";

import { apiError, handle, isUuid, json } from "@/server/agent-api";
import { getQuote, isOverRateLimit } from "@/server/db";
import { textFromAssistant } from "@/server/texting";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAILY_TEXTS = 300;
const MAX_BODY = 1500;

const schema = z
  .object({
    to: z.string().regex(/^\+[1-9]\d{6,14}$/, "must be a phone number in E.164 form, such as +16265368495"),
    body: z.string().max(10_000),
    /** Optional: the quote this text is about. The text is then listed on that quote's page. */
    quoteId: z.string().optional(),
  })
  .strict();

/**
 * POST /api/messages: the assistant sends one plain text (no pictures) from the shop's Twilio number.
 * Returns Twilio's message id and status. A text Twilio refuses is an error, never a success.
 */
export async function POST(request: Request) {
  return handle(request, async () => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return apiError(400, "bad_request", parsed.error.issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`).join("; "));
    const { to, quoteId } = parsed.data;
    const body = parsed.data.body.replace(/\r/g, "").trim();
    if (body === "") return apiError(400, "bad_request", "body: write the message to send.");
    if (body.length > MAX_BODY) return apiError(400, "bad_request", `body: at most ${MAX_BODY} characters.`);
    if (quoteId !== undefined && (!isUuid(quoteId) || (await getQuote(quoteId)) === null)) return apiError(404, "not_found", "No quote with that quoteId. Nothing was sent.");
    if (await isOverRateLimit("agent-text", "all", DAILY_TEXTS, 86_400)) return apiError(429, "rate_limited", "Too many texts today. Try again tomorrow.");

    const result = await textFromAssistant({ to, body, quoteId: quoteId ?? null });
    if (result.ok) return json({ sid: result.sid, status: result.status, to }, 201);
    switch (result.reason) {
      case "off":
        return apiError(503, "texting_off", `Texting is not set up on the site. Missing or not valid: ${result.missing.join(", ")}. Nothing was sent.`);
      case "opted-out":
        return apiError(403, "opted_out", "This number replied STOP, so it cannot be texted until it replies START. Nothing was sent.");
      case "rejected":
        return json({ error: { code: "twilio_rejected", message: `Twilio refused the text${result.code ? ` (Twilio error ${result.code})` : ""}. Nothing was sent.`, twilioCode: result.code } }, result.status);
      case "unreachable":
        return apiError(502, "twilio_unreachable", "Twilio could not be reached, so the text may not have been sent. Check the Texts tab before trying again.");
    }
  });
}
