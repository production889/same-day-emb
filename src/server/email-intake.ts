import "server-only";

import { isFbnReportEmail } from "@/domain/fbn";
import { checkReading, mergeEmailItems } from "@/domain/invoice";

import { isEmailReaderConfigured, readOrderEmails } from "./ai/email-order";
import { fetchNewEmails, isGmailConfigured } from "./gmail";
import {
  findOrCreateCustomer,
  getInvoiceForThread,
  intakeStartedAt,
  isEmailHandled,
  listEmailsForThread,
  recordEmailOnThread,
  recordEmailOnly,
  recordIntakeRun,
  type IncomingEmail,
} from "./invoice-db";

/**
 * Turns new customer emails into invoice drafts. It only drafts: it never sets a price, never
 * finalizes and never sends. One draft per email thread; a later email on the thread updates it.
 *
 * Off unless EMAIL_INTAKE_ENABLED is "true" and the Gmail and OpenAI settings are present.
 */

export function isIntakeEnabled(): boolean {
  return process.env.EMAIL_INTAKE_ENABLED === "true";
}

export function intakeReadiness(): { ready: boolean; missing: string[] } {
  const missing = [
    ...(isIntakeEnabled() ? [] : ["EMAIL_INTAKE_ENABLED is not \"true\""]),
    ...(isGmailConfigured() ? [] : ["the Gmail connection (GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN)"]),
    ...(isEmailReaderConfigured() ? [] : ["OPENAI_API_KEY, which reads the emails"]),
  ];
  return { ready: missing.length === 0, missing };
}

export interface IntakeResult {
  created: number;
  updated: number;
  attached: number;
  ignored: number;
  unread: number;
}

/** Handles one email. Returns what happened to it; "unread" means it will be tried again next run. */
export async function handleEmail(email: IncomingEmail): Promise<"created" | "updated" | "attached" | "duplicate" | "ignored" | "unread"> {
  if (await isEmailHandled(email.messageId)) return "duplicate";
  // The county's daily FBN report is read by the Leads pipeline (fbn-leads.ts), never as an order.
  if (isFbnReportEmail(email.fromEmail, email.subject)) {
    await recordEmailOnly(email, "other");
    return "ignored";
  }
  const earlier = await listEmailsForThread(email.threadId);
  const thread = [...earlier.map((message) => ({ subject: message.subject, body: message.body ?? "" })), { subject: email.subject, body: email.body }];
  const raw = await readOrderEmails(thread);
  if (raw === null) return "unread";
  const reading = checkReading(raw, thread.map((message) => `${message.subject ?? ""}\n${message.body}`).join("\n"));

  const existing = await getInvoiceForThread(email.threadId);
  const placesOrder = reading.kind === "order" || reading.kind === "repeat-order" || reading.kind === "quote-request" || reading.kind === "change";
  if (existing === null && !placesOrder) {
    await recordEmailOnly(email, reading.kind);
    return "ignored";
  }
  const customerId = existing?.customer_id ?? (await findOrCreateCustomer({ name: email.fromName, company: null, email: email.fromEmail, phone: null }));
  const items = mergeEmailItems(existing?.status === "draft" ? existing.items : [], placesOrder ? reading.items : []).items;
  return recordEmailOnThread(email, {
    kind: reading.kind,
    customerId,
    items,
    deadline: reading.deadline,
    decoration: reading.decoration,
    fulfillment: reading.fulfillment,
  });
}

/** Fetches new mail and handles each message, oldest first. Returns null when the intake is not set up. */
export async function runEmailIntake(): Promise<IntakeResult | null> {
  if (!intakeReadiness().ready) return null;
  const since = await intakeStartedAt();
  const result: IntakeResult = { created: 0, updated: 0, attached: 0, ignored: 0, unread: 0 };
  try {
    const emails = await fetchNewEmails(since, isEmailHandled);
    for (const email of emails) {
      const outcome = await handleEmail(email);
      if (outcome !== "duplicate") result[outcome] += 1;
    }
    await recordIntakeRun(
      `${result.created} new draft(s), ${result.updated} updated, ${result.attached} added to a finalized invoice, ${result.ignored} with no order in them, ${result.unread} could not be read`,
    );
    return result;
  } catch (error) {
    console.error("email intake failed:", error instanceof Error ? error.message : "unknown error");
    await recordIntakeRun("The last check failed. See the server log.").catch(() => {});
    throw error;
  }
}
