import "server-only";

import { claimOwnerNotification, getQuote, releaseOwnerNotification } from "./db";
import { isOwnerEmailConfigured, sendOwnerQuoteEmail } from "./notify";
import { siteUrl } from "./site-url";
import { alertOwnerByText } from "./texting";
import { isTwilioConfigured, ownerAlertPhone } from "./twilio";

/**
 * Tells the owner once per finished quote, by email and by text (whichever are set up). A failed alert
 * is logged and can be retried by the next turn.
 */
export async function alertOwnerQuoteReady(conversationId: string): Promise<void> {
  const byText = isTwilioConfigured() && ownerAlertPhone() !== null;
  if (!isOwnerEmailConfigured() && !byText) return;
  try {
    if (!(await claimOwnerNotification(conversationId))) return;
    const quote = await getQuote(conversationId);
    if (quote === null) {
      await releaseOwnerNotification(conversationId);
      return;
    }
    const emailed = isOwnerEmailConfigured() && (await sendOwnerQuoteEmail(quote));
    const texted =
      byText &&
      (await alertOwnerByText(
        `New quote waiting: ${[quote.quantity, quote.garment_color, quote.product].filter(Boolean).join(" ") || "a request"} for ${quote.customer_name ?? "a customer"}. ${siteUrl()}/admin/quotes/${quote.id}`,
      ));
    if (!emailed && !texted) await releaseOwnerNotification(conversationId);
  } catch (error) {
    await releaseOwnerNotification(conversationId).catch(() => undefined);
    console.error("owner alert failed:", error instanceof Error ? error.name : "unknown error");
  }
}

