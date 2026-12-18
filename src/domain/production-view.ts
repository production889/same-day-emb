/** What production staff see of a conversation: no quote, payment or invoice messages, and no dollar amounts. */

const MONEY_KINDS = new Set(["quote-link", "payment-link", "invoice-link", "payment-reminder"]);
/** Links that open a quote, a chat with an estimate in it, or a Stripe page, whoever sent them. */
const MONEY_LINK = /\/q\/[\w-]+|[?&]resume=|\bstripe\.com\//i;

export const isMoneyMessage = (message: { kind: string; body: string }): boolean => MONEY_KINDS.has(message.kind) || MONEY_LINK.test(message.body);

export const hideAmounts = (text: string): string => text.replace(/(?:US)?\$\s?\d[\d,]*(?:\.\d+)?(?:\s?k\b)?|\b\d[\d,]*(?:\.\d+)?\s?(?:dollars|bucks|usd)\b/gi, "[price hidden]");
