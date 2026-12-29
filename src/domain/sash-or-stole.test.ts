import { describe, expect, it } from "vitest";

import { estimateQuote } from "./pricing";
import { SASH_FOLLOW_UP, SASH_QUESTION, SASH_SETTLED, decideSashOrStole, pricedOwnItemKind, sashReply, type SashWorn } from "./sash-or-stole";
import type { OwnItemKind } from "./pricing";

const decide = (ownItemKind: OwnItemKind | null, customer: string[], worn: SashWorn | null = null, assistant: string[] = []) =>
  decideSashOrStole({ ownItemKind, worn, customerMessages: customer, assistantMessages: assistant });

/** What the customer is quoted for 2 items with one name each, after the decision. */
function quote(ownItemKind: OwnItemKind | null, customer: string[], worn: SashWorn | null = null) {
  const kind = pricedOwnItemKind(ownItemKind, decide(ownItemKind, customer, worn));
  return estimateQuote(
    { category: "other", decorationMethod: "embroidery", quantity: 2, requestedDate: null, ownItems: true, ownItemKind: kind, stolePlacements: kind === "stole" ? { text: 1, longText: 0, logo: 0 } : null },
    "2026-11-22",
  );
}

describe("a graduation stole the customer calls a sash", () => {
  it("is priced as a stole when their words say graduation, never at the $40 sash price", () => {
    for (const words of ["Names on 2 graduation sashes", "grad sash for my daughter", "Class of 2026 on a sash", "sash for commencement", "a sash for my cap and gown"]) {
      expect(decide("sash", [words])).toEqual({ kind: "stole" });
      expect(quote("sash", [words])).toMatchObject({ perPieceLow: 25, totalLow: 50 });
    }
  });

  it("is a stole when they said it hangs around the neck", () => {
    expect(decide("sash", ["2 sashes with names"], "around-neck")).toEqual({ kind: "stole" });
  });

  it("uses the stole rule when the model already said stole and they said stole", () => {
    expect(decide("stole", ["names on 2 stoles"])).toEqual({ kind: "stole" });
  });

  it("does not trust the model's own wording: only the customer's messages count", () => {
    expect(decide("sash", ["2 sashes please"], null, ["Is this for graduation?"])).toMatchObject({ kind: "unclear" });
  });
});

describe("a sash that is not a stole keeps the sash price", () => {
  it("is $40 flat when it is worn across the body", () => {
    expect(decide("sash", ["2 pageant sashes"], "across-body")).toEqual({ kind: "sash" });
    expect(quote("sash", ["2 pageant sashes"], "across-body")).toMatchObject({ perPieceLow: 40, totalLow: 80, setupFee: 0 });
  });

  it("leaves every other item alone", () => {
    expect(decide("shirt", ["graduation shirts"])).toEqual({ kind: "not-sash" });
    expect(pricedOwnItemKind("jacket", decide("jacket", ["grad jacket"]))).toBe("jacket");
    expect(pricedOwnItemKind(null, decide(null, ["sash"]))).toBeNull();
  });
});

describe("a sash that could be either", () => {
  it("gets no price and asks once", () => {
    expect(decide("sash", ["names on 2 sashes"])).toEqual({ kind: "unclear", ask: true });
    expect(quote("sash", ["names on 2 sashes"])).toBeNull();
    expect(decide("sash", ["names on 2 sashes", "not sure"], null, [SASH_QUESTION])).toEqual({ kind: "unclear", ask: false });
  });

  it("is not clear when graduation and across the body both come up", () => {
    expect(decide("sash", ["graduation sash"], "across-body")).toMatchObject({ kind: "unclear" });
    expect(quote("sash", ["graduation sash"], "across-body")).toBeNull();
  });

  it("is not clear when the model says stole but nothing the customer said backs it", () => {
    expect(decide("stole", ["names on 2 of them"])).toMatchObject({ kind: "unclear" });
  });
});

describe("the chat's reply about a sash or stole", () => {
  const modelAsks = "Is it a stole that hangs around the neck, or a sash that goes across the body?";

  it("asks the question the first time it is not clear, whatever the model wrote", () => {
    expect(sashReply(decide("sash", ["names on 2 sashes"]), "What color are they?")).toBe(SASH_QUESTION);
  });

  it("never asks again once asked, in our words or the model's own, and says the team will check", () => {
    const after = decide("sash", ["names on 2 sashes", "not sure"], null, [SASH_QUESTION]);
    expect(sashReply(after, SASH_QUESTION)).toBe(SASH_FOLLOW_UP);
    expect(sashReply(after, modelAsks)).toBe(SASH_FOLLOW_UP);
    expect(sashReply(after, "What date do you need them?")).toBe("What date do you need them?");
  });

  it("does not ask again once the answer settles it, either way", () => {
    const stole = decide("sash", ["names on 2 sashes", "for graduation"], null, [SASH_QUESTION]);
    const sash = decide("sash", ["names on 2 sashes", "pageant"], "across-body", [SASH_QUESTION]);
    expect(sashReply(stole, SASH_QUESTION)).toBe(SASH_SETTLED);
    expect(sashReply(sash, modelAsks)).toBe(SASH_SETTLED);
    expect(sashReply(stole, "What date do you need them?")).toBe("What date do you need them?");
  });

  it("leaves replies about anything else alone", () => {
    expect(sashReply(decide("shirt", ["shirts"]), "What color?")).toBe("What color?");
    expect(sashReply(decide(null, ["hi"]), "Hi! What can we make for you?")).toBe("Hi! What can we make for you?");
  });

  it("never puts a price in the question or the follow-ups", () => {
    for (const text of [SASH_QUESTION, SASH_FOLLOW_UP, SASH_SETTLED]) expect(text).not.toMatch(/\$\s?\d/);
  });
});
