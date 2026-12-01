/**
 * Follow-up messages from the owner to a customer: which kind fits where the request stands, a
 * ready-made wording for each, and the links that open the owner's own text and mail apps with the
 * message filled in. Nothing here sends anything.
 */

export const FOLLOW_UP_STAGES = ["unfinished", "reviewing", "quote-sent", "payment-due", "paid"] as const;
export type FollowUpStage = (typeof FOLLOW_UP_STAGES)[number];

export const FOLLOW_UP_STAGE_LABELS: Record<FollowUpStage, string> = {
  unfinished: "They started a chat and did not finish it",
  reviewing: "Their request is in and you have not priced it yet",
  "quote-sent": "You sent a quote and no payment link yet",
  "payment-due": "You sent the payment link and it is not paid",
  paid: "They paid",
};

export interface FollowUpFacts {
  status: string;
  paymentLinkSent: boolean;
}

/** Where the request stands, for follow-up purposes. A rejected request gets no follow-up. */
export function followUpStage(facts: FollowUpFacts): FollowUpStage | null {
  switch (facts.status) {
    case "in-progress":
      return "unfinished";
    case "awaiting-approval":
      return "reviewing";
    case "approved":
      return facts.paymentLinkSent ? "payment-due" : "quote-sent";
    case "paid":
      return "paid";
    default:
      return null;
  }
}

export interface FollowUpMessage {
  sms: string;
  emailSubject: string;
  emailBody: string;
}

export interface FollowUpDetails {
  /** Customer's first name, or null. */
  firstName: string | null;
  /** Short description of the job, such as "50 navy polos", or null when the chat did not get that far. */
  job: string | null;
  /** The link that fits the stage: the site, the quote page, or the payment link. Null when none fits. */
  link: string | null;
}

const SIGN_OFF = "Same Day Embroidery";

/** The stock wording for each stage. Used when the AI is unavailable or its draft is not usable. */
export function templateFollowUp(stage: FollowUpStage, details: FollowUpDetails): FollowUpMessage {
  const hi = details.firstName ? `Hi ${details.firstName},` : "Hi,";
  const job = details.job ? `your ${details.job}` : "your order";
  const core: Record<FollowUpStage, { subject: string; line: string; ask: string }> = {
    unfinished: {
      subject: "Still need help with your order?",
      line: `this is ${SIGN_OFF}. You started a request with us for ${job} and we did not get all the details.`,
      ask: "Want to pick it back up? Reply here and we will help you finish it.",
    },
    reviewing: {
      subject: "We have your request",
      line: `this is ${SIGN_OFF}. We have your request for ${job} and our team is reviewing it now.`,
      ask: "Is there anything you would like to add or change before we send your quote?",
    },
    "quote-sent": {
      subject: "Your quote is ready",
      line: `this is ${SIGN_OFF}. Your quote for ${job} is ready.`,
      ask: "Have a look and let us know if you have questions or want any changes.",
    },
    "payment-due": {
      subject: "Your order is ready for payment",
      line: `this is ${SIGN_OFF}. ${job.charAt(0).toUpperCase()}${job.slice(1)} is approved and ready to go as soon as payment is in.`,
      ask: "Let us know if you have any questions before you pay.",
    },
    paid: {
      subject: "Thank you for your order",
      line: `this is ${SIGN_OFF}. Thank you, we received your payment for ${job}.`,
      ask: "We will be in touch with your proof. Reply here if anything comes up.",
    },
  };
  const { subject, line, ask } = core[stage];
  return {
    sms: `${hi} ${line} ${ask}`,
    emailSubject: subject,
    emailBody: `${hi}\n\n${line.charAt(0).toUpperCase()}${line.slice(1)}\n\n${ask}\n\n${SIGN_OFF}`,
  };
}

/** Adds the stage's link. The link is always added here, never written by the AI. */
export function withLink(message: FollowUpMessage, link: string | null): FollowUpMessage {
  if (link === null) return message;
  const signOffAt = message.emailBody.lastIndexOf(`\n\n${SIGN_OFF}`);
  const body = signOffAt === -1 ? message.emailBody : message.emailBody.slice(0, signOffAt);
  const tail = signOffAt === -1 ? "" : message.emailBody.slice(signOffAt);
  return { sms: `${message.sms} ${link}`, emailSubject: message.emailSubject, emailBody: `${body}\n\n${link}${tail}` };
}

/** "+1 323-534-9059" or "(323) 534-9059" to "+13235349059". Null when it is not a dialable number. */
export function dialable(phone: string | null): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return `+${digits}`;
  return null;
}

/** Opens the owner's text app with the message filled in. The `?&body=` form works on iPhone, Mac and Android. */
export function smsHref(phone: string | null, body: string): string | null {
  const number = dialable(phone);
  return number === null ? null : `sms:${number}?&body=${encodeURIComponent(body)}`;
}

/** Opens the owner's mail app with the message filled in. */
export function mailtoHref(email: string | null, subject: string, body: string): string | null {
  if (!email || !/^[^\s@?&]+@[^\s@?&]+\.[^\s@?&]+$/.test(email)) return null;
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** A draft from the AI is only used if it carries no price, no link and no placeholder left unfilled. */
export function isUsableDraft(text: string): boolean {
  const price = /\$\s?\d|\b\d+(\.\d+)?\s?(dollars|usd|bucks|percent off|% off)\b/i;
  const link = /https?:|www\.|\.com\b|\.app\b/i;
  const placeholder = /\[[^\]]*\]|\{[^}]*\}|<[^>]*>/;
  return text.trim() !== "" && !price.test(text) && !link.test(text) && !placeholder.test(text);
}
