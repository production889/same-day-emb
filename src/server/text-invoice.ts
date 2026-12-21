import "server-only";

import { randomUUID } from "node:crypto";

import { checkTextOrder, conversationText, type ConversationLine } from "@/domain/text-invoice";

import { readTextOrder } from "./ai/text-order";
import { customerForPhone } from "./customer-links";
import { createTextDraft, findOrCreateCustomer, getTextDraft } from "./invoice-db";
import { contextForPhone, listRecentMessages, type SmsKind } from "./sms-db";
import { listNotes } from "./team-notes";

/**
 * Turns a text conversation into a draft invoice when staff type "@invoice". It only drafts: staff check it,
 * and a person finalizes it. See docs/INVOICING.md.
 */

const MAX_CHARS = 24_000;

/** Texts a person at the shop wrote. Prices are taken only from these and from internal notes. */
const WRITTEN_BY_STAFF: ReadonlySet<SmsKind> = new Set(["reply", "new-text"]);

export type TextDraftResult = { result: "created" | "existing"; id: string } | { result: "unread" | "none" };

export async function draftInvoiceFromTexts(phone: string): Promise<TextDraftResult> {
  const existing = await getTextDraft(phone);
  if (existing !== null) return { result: "existing", id: existing.id };

  const [messages, notes] = await Promise.all([listRecentMessages(phone), listNotes(phone)]);
  const lines: ConversationLine[] = [
    // A text that never reached the customer isn't part of what was agreed.
    ...messages
      .filter((message) => message.status !== "failed")
      .map((message) => ({
        from: message.direction === "in" ? ("customer" as const) : WRITTEN_BY_STAFF.has(message.kind) ? ("team" as const) : ("auto" as const),
        at: new Date(message.created_at).toISOString(),
        body: message.body,
        pictures: message.media_count,
      })),
    ...notes.map((note) => ({ from: "note" as const, at: new Date(note.created_at).toISOString(), body: note.body, pictures: 0 })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  if (lines.length === 0) return { result: "none" };

  const raw = await readTextOrder(conversationText(lines, MAX_CHARS));
  if (raw === null) return { result: "unread" };
  const order = checkTextOrder(raw, lines);
  if (!order.items.some((item) => item.kind === "item")) return { result: "none" };

  const owner = await customerForPhone(phone);
  let customerId = owner.customer?.id ?? null;
  // When several customers share the number, staff pick the right one on the draft.
  if (customerId === null && owner.sharedBy === 0) {
    const context = await contextForPhone(phone);
    customerId = await findOrCreateCustomer({ name: context.name ?? order.customerName, company: null, email: context.quoteEmail ?? order.customerEmail, phone });
  }
  const id = randomUUID();
  const created = await createTextDraft(id, { phone, customer_id: customerId, items: order.items, fulfillment: order.fulfillment, deadline: order.deadline, decoration: order.decoration });
  if (created) return { result: "created", id };
  // Someone else asked for it in the same moment: open theirs.
  const theirs = await getTextDraft(phone);
  return theirs === null ? { result: "unread" } : { result: "existing", id: theirs.id };
}
