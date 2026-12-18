import "server-only";

import { MOCKUP_FAILED, mockupText, type DoneMockup, type PictureKind, type TextedPicture, type WantedMockup } from "@/domain/text-mockups";

import { productByKey, productName } from "@/domain/products";

import { generateMockup, type SourceImage } from "./ai/mockup";
import { readPictureKinds } from "./ai/picture-reader";
import { addMockupFile, isOverRateLimit, pool } from "./db";
import { findProduct, productPhoto } from "./products";
import { LIMITS } from "./rate-limit";
import { siteUrl } from "./site-url";
import { getTextPicture } from "./sms-db";
import { alertOwnerByText, textCustomer } from "./texting";

/**
 * Mockups by text. The AI's reply goes out first and leaves a note of what to draw on the conversation
 * (mockup_wanted); the drawing takes a minute or two and is texted when it is ready.
 */

/** How long one drawing may hold the conversation. Longer than the image model's own time limit. */
const DRAWING_HOLD = "170 seconds";
const WAIT_FOR_TURN_MS = 100_000;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Works out what the pictures on one incoming text show, then marks the text as read so the AI can answer
 * it. Never throws: a picture that can't be read keeps no kind.
 */
export async function readTextPictures(messageSid: string, quoteId: string | null): Promise<void> {
  const database = await pool();
  try {
    const pictures = (await database.query<{ id: string; content_type: string; bytes: Buffer }>(
      "SELECT id::text, content_type, bytes FROM sms_media WHERE message_sid = $1 AND picture_kind IS NULL ORDER BY created_at, media_sid",
      [messageSid],
    )).rows;
    if (pictures.length > 0) {
      const kinds = await readPictureKinds(pictures.map((picture) => ({ contentType: picture.content_type, bytes: picture.bytes })), quoteId);
      for (const [index, picture] of pictures.entries()) await database.query("UPDATE sms_media SET picture_kind = $2 WHERE id = $1", [picture.id, kinds[index]]);
    }
  } catch (error) {
    console.error("could not read a text's pictures:", error instanceof Error ? error.message : "unknown error");
  }
  await database.query("UPDATE sms_messages SET media_read_at = now() WHERE twilio_sid = $1", [messageSid]);
}

/** The pictures texted in a conversation since its request began, oldest first. */
export async function listTextedPictures(phone: string, firstMessageId: string): Promise<Array<TextedPicture & { messageSid: string }>> {
  const result = await (await pool()).query<{ id: string; message_sid: string; content_type: string; picture_kind: PictureKind | null }>(
    `SELECT p.id::text, p.message_sid, p.content_type, p.picture_kind FROM sms_media p JOIN sms_messages m ON m.twilio_sid = p.message_sid
      WHERE m.phone = $1 AND m.direction = 'in' AND m.id >= $2 ORDER BY m.id, p.created_at, p.media_sid`,
    [phone, firstMessageId],
  );
  return result.rows.map((row) => ({ id: row.id, messageSid: row.message_sid, contentType: row.content_type, kind: row.picture_kind }));
}

export async function listDoneMockups(phone: string): Promise<DoneMockup[]> {
  const result = await (await pool()).query<{ mockups_done: DoneMockup[] }>("SELECT mockups_done FROM sms_agent_sessions WHERE phone = $1", [phone]);
  return result.rows[0]?.mockups_done ?? [];
}

/** Leaves mockups to be drawn by drawWantedMockups. */
export async function askForMockups(phone: string, quoteId: string, wanted: WantedMockup[]): Promise<void> {
  await (await pool()).query(
    `UPDATE sms_agent_sessions SET mockup_wanted = coalesce(mockup_wanted, '[]'::jsonb) || $3::jsonb, mockups_done = mockups_done || $4::jsonb
      WHERE phone = $1 AND quote_id = $2`,
    [phone, quoteId, JSON.stringify(wanted), JSON.stringify(wanted.map(({ target, source }) => ({ target, source })))],
  );
}

/** Takes the waiting mockups once no other drawing is running for this number. Null when there are none. */
async function takeWanted(phone: string): Promise<{ quoteId: string; wanted: WantedMockup[] } | null> {
  const database = await pool();
  for (const started = Date.now(); Date.now() - started < WAIT_FOR_TURN_MS; await pause(2_000)) {
    const taken = await database.query<{ quote_id: string; wanted: WantedMockup[] }>(
      `UPDATE sms_agent_sessions s SET mockup_wanted = NULL, mockup_busy_until = now() + interval '${DRAWING_HOLD}'
         FROM (SELECT phone, mockup_wanted FROM sms_agent_sessions WHERE phone = $1 FOR UPDATE) before
        WHERE s.phone = before.phone AND before.mockup_wanted IS NOT NULL AND (s.mockup_busy_until IS NULL OR s.mockup_busy_until < now())
        RETURNING s.quote_id, before.mockup_wanted AS wanted`,
      [phone],
    );
    const row = taken.rows[0];
    // When the customer changed something twice, only the newest drawing of each item matters.
    if (row) return { quoteId: row.quote_id, wanted: row.wanted.filter((mockup, index) => !row.wanted.slice(index + 1).some((later) => later.target === mockup.target)) };
    const waiting = await database.query("SELECT 1 FROM sms_agent_sessions WHERE phone = $1 AND mockup_wanted IS NOT NULL", [phone]);
    if (waiting.rowCount === 0) return null;
  }
  return null;
}

/**
 * S&S photos of the garment in the mockup's color, front first, then the back when the logo goes there. None
 * when S&S can't be reached or has no such color: the mockup is then drawn from a description.
 */
async function garmentPhotos(wanted: WantedMockup): Promise<{ photos: SourceImage[]; shownOn: string | null }> {
  const none = { photos: [], shownOn: null };
  const product = productByKey(wanted.product ?? null);
  if (product === null || wanted.spec.kind !== "our-garment") return none;
  try {
    const found = await findProduct({ key: product.key, color: wanted.spec.color });
    if (found === null || !found.colorMatched) return none;
    const front = await productPhoto(found.frontImage);
    if (front === null) return none;
    const back = /\bback\b/i.test(wanted.spec.placement ?? "") && found.backImage !== null ? await productPhoto(found.backImage) : null;
    return { photos: back === null ? [front] : [front, back], shownOn: `${productName(product)} in ${found.colorName}` };
  } catch (error) {
    console.error("no S&S photo for a mockup:", error instanceof Error ? error.message : "unknown error");
    return none;
  }
}

async function draw(phone: string, quoteId: string, wanted: WantedMockup): Promise<{ bytes: Buffer; shownOn: string | null }> {
  const { perVisitor, dailyCeiling, bucket } = LIMITS.mockup;
  if (await isOverRateLimit(bucket, phone, perVisitor.max, perVisitor.windowSeconds)) throw new Error("over the mockup limit for this number");
  if (await isOverRateLimit(`${bucket}:site`, "all", dailyCeiling, 86_400)) throw new Error("over the day's mockup limit");
  const logo = await getTextPicture(wanted.logoId);
  const item = wanted.itemId === null ? null : await getTextPicture(wanted.itemId);
  if (logo === null || (wanted.itemId !== null && item === null)) throw new Error("a texted picture is missing");
  const { photos, shownOn } = item === null ? await garmentPhotos(wanted) : { photos: [item], shownOn: null };
  return { bytes: Buffer.from(await generateMockup(logo, wanted.spec, photos, quoteId), "base64"), shownOn };
}

/** Draws the mockups a conversation is waiting for and texts them. Safe to call when there are none. */
export async function drawWantedMockups(phone: string): Promise<void> {
  const database = await pool();
  const job = await takeWanted(phone);
  if (job === null) return;
  try {
    const results = await Promise.allSettled(job.wanted.map((mockup) => draw(phone, job.quoteId, mockup)));
    const drawn: Array<{ mockup: WantedMockup; bytes: Buffer; shownOn: string | null }> = [];
    for (const [index, result] of results.entries()) {
      const mockup = job.wanted[index];
      if (mockup === undefined) continue;
      if (result.status === "rejected") {
        console.error("text mockup failed:", result.reason instanceof Error ? result.reason.message : "unknown error");
        continue;
      }
      await addMockupFile(job.quoteId, result.value.bytes);
      drawn.push({ mockup, ...result.value });
    }
    if (drawn.length < job.wanted.length) {
      await alertOwnerByText(`A mockup for ${phone} couldn't be drawn. Please send them a proof: ${siteUrl()}/admin/texts?phone=${encodeURIComponent(phone)}`);
    }
    // Someone may have taken over, or a new request may have started, while this was being drawn.
    const current = await database.query("SELECT 1 FROM sms_agent_sessions WHERE phone = $1 AND quote_id = $2 AND ai_on", [phone, job.quoteId]);
    if (current.rowCount === 0) return;
    await textCustomer({
      phone,
      body: drawn.length === 0 ? MOCKUP_FAILED : mockupText(drawn.map(({ mockup, shownOn }) => ({ assumedColor: mockup.assumedColor, shownOn }))),
      kind: "ai-mockup",
      quoteId: job.quoteId,
      pictures: drawn.map(({ bytes }, index) => ({ name: `mockup-${index + 1}.jpg`, contentType: "image/jpeg" as const, bytes })),
    });
  } finally {
    await database.query("UPDATE sms_agent_sessions SET mockup_busy_until = NULL WHERE phone = $1", [phone]).catch(() => undefined);
  }
}
