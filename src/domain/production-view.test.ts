import { describe, expect, it } from "vitest";

import { hideAmounts, isMoneyMessage } from "./production-view";

describe("isMoneyMessage", () => {
  it("catches the site's money messages, and any text with a quote or payment link", () => {
    for (const kind of ["quote-link", "payment-link", "invoice-link", "payment-reminder"]) expect(isMoneyMessage({ kind, body: "Hi" })).toBe(true);
    expect(isMoneyMessage({ kind: "follow-up", body: "See https://shop.test/q/abc123/pay" })).toBe(true);
    expect(isMoneyMessage({ kind: "inbound", body: "this? https://invoice.stripe.com/i/acct_1" })).toBe(true);
    expect(isMoneyMessage({ kind: "follow-up", body: "https://shop.test/?resume=1" })).toBe(true);
  });
  it("leaves ordinary messages", () => {
    expect(isMoneyMessage({ kind: "inbound", body: "Can you use this image? Q/A later" })).toBe(false);
  });
});

describe("hideAmounts", () => {
  it("hides dollar amounts and keeps other numbers", () => {
    expect(hideAmounts("24 hats for $1,350.50, or 12 at $ 9 each")).toBe("24 hats for [price hidden], or 12 at [price hidden] each");
    expect(hideAmounts("about 300 dollars. Size 11 x 14")).toBe("about [price hidden]. Size 11 x 14");
  });
});
