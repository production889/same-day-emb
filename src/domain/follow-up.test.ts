import { describe, expect, it } from "vitest";

import { dialable, followUpStage, isUsableDraft, mailtoHref, smsHref, templateFollowUp, withLink } from "./follow-up";

describe("follow-up stage", () => {
  it("follows the status and whether the payment link went out", () => {
    expect(followUpStage({ status: "in-progress", paymentLinkSent: false })).toBe("unfinished");
    expect(followUpStage({ status: "awaiting-approval", paymentLinkSent: false })).toBe("reviewing");
    expect(followUpStage({ status: "approved", paymentLinkSent: false })).toBe("quote-sent");
    expect(followUpStage({ status: "approved", paymentLinkSent: true })).toBe("payment-due");
    expect(followUpStage({ status: "paid", paymentLinkSent: true })).toBe("paid");
  });

  it("offers no follow-up for a rejected request", () => {
    expect(followUpStage({ status: "rejected", paymentLinkSent: false })).toBeNull();
  });
});

describe("stock follow-up wording", () => {
  it("uses the name and the job when they are known", () => {
    const message = templateFollowUp("quote-sent", { firstName: "Adrian", job: "50 navy polos", link: null });
    expect(message.sms).toContain("Hi Adrian,");
    expect(message.sms).toContain("50 navy polos");
    expect(message.emailBody.endsWith("Same Day Embroidery")).toBe(true);
  });

  it("still reads properly with no name and no job", () => {
    const message = templateFollowUp("unfinished", { firstName: null, job: null, link: null });
    expect(message.sms.startsWith("Hi, this is Same Day Embroidery.")).toBe(true);
    expect(message.sms).toContain("your order");
  });

  it("never states a price", () => {
    for (const stage of ["unfinished", "reviewing", "quote-sent", "payment-due", "paid"] as const) {
      const message = templateFollowUp(stage, { firstName: "Ana", job: "24 hats", link: null });
      expect(message.sms + message.emailBody).not.toMatch(/\$/);
    }
  });

  it("adds the link to the text and above the email sign-off", () => {
    const message = withLink(templateFollowUp("payment-due", { firstName: "Ana", job: "24 hats", link: null }), "https://example.test/q/abc/pay");
    expect(message.sms.endsWith("https://example.test/q/abc/pay")).toBe(true);
    expect(message.emailBody).toMatch(/https:\/\/example\.test\/q\/abc\/pay\n\nSame Day Embroidery$/);
  });
});

describe("links that open the owner's apps", () => {
  it("normalizes US and international numbers", () => {
    expect(dialable("+1 323-534-9059")).toBe("+13235349059");
    expect(dialable("(323) 534-9059")).toBe("+13235349059");
    expect(dialable("12345")).toBeNull();
    expect(dialable(null)).toBeNull();
  });

  it("builds a text link with the message encoded", () => {
    expect(smsHref("323-534-9059", "Hi Ana & team?")).toBe("sms:+13235349059?&body=Hi%20Ana%20%26%20team%3F");
    expect(smsHref(null, "Hi")).toBeNull();
  });

  it("builds a mail link, and refuses an address that could smuggle in extra fields", () => {
    expect(mailtoHref("ana@example.test", "Your quote", "Line 1\nLine 2")).toBe("mailto:ana@example.test?subject=Your%20quote&body=Line%201%0ALine%202");
    expect(mailtoHref("ana@example.test?bcc=x@y.z", "s", "b")).toBeNull();
    expect(mailtoHref(null, "s", "b")).toBeNull();
  });
});

describe("AI draft check", () => {
  it("accepts plain wording", () => {
    expect(isUsableDraft("Hi Adrian, just checking in on your polos. Any questions?")).toBe(true);
  });

  it("rejects a price, a link, a placeholder or nothing at all", () => {
    expect(isUsableDraft("It will be $450 total.")).toBe(false);
    expect(isUsableDraft("Pay at https://evil.example")).toBe(false);
    expect(isUsableDraft("See samedayemb.com")).toBe(false);
    expect(isUsableDraft("Hi [Name], your order")).toBe(false);
    expect(isUsableDraft("   ")).toBe(false);
  });
});
