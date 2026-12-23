import { describe, expect, it } from "vitest";

import { ORDER_STATUSES, autoTitle, digitizerCanSee, mayDo, missingToSend, parseInches, sizeText, versionedName, type OrderAction } from "./digitizing";

const ACTIONS: OrderAction[] = ["edit", "send", "submit", "note", "revise", "approve", "cancel", "reopen", "reuse"];

describe("mayDo", () => {
  it("lets a digitizer only send designs and notes, while the order is out", () => {
    const allowed = ORDER_STATUSES.flatMap((status) => ACTIONS.filter((action) => mayDo("digitizer", action, status)).map((action) => `${status}:${action}`));
    expect(allowed.sort()).toEqual(["review:note", "review:submit", "revision:note", "revision:submit", "sent:note", "sent:submit"]);
  });
  it("gives production staff nothing", () => {
    expect(ORDER_STATUSES.some((status) => ACTIONS.some((action) => mayDo("production", action, status)))).toBe(false);
  });
  it("lets the office approve only what came in for review", () => {
    expect(ORDER_STATUSES.filter((status) => mayDo("front-office", "approve", status))).toEqual(["review"]);
    expect(ORDER_STATUSES.filter((status) => mayDo("owner", "send", status))).toEqual(["new"]);
  });
});

describe("digitizerCanSee", () => {
  it("is only their own orders, once sent and not cancelled", () => {
    expect(ORDER_STATUSES.filter((status) => digitizerCanSee({ status, digitizerId: "ana" }, "ana"))).toEqual(["sent", "review", "revision", "approved"]);
    expect(digitizerCanSee({ status: "sent", digitizerId: "ben" }, "ana")).toBe(false);
    expect(digitizerCanSee({ status: "sent", digitizerId: null }, null)).toBe(false);
  });
});

describe("order fields", () => {
  it("names an order after the company, never a person", () => {
    expect(autoTitle(" Sample  Bakery ", "A1B2C3")).toBe("Sample Bakery logo");
    expect(autoTitle(null, "A1B2C3")).toBe("Logo for job A1B2C3");
    expect(autoTitle("  ", "A1B2C3")).toBe("Logo for job A1B2C3");
  });
  it("reads sizes in inches", () => {
    expect([parseInches("3.5"), parseInches(' 3.5 in '), parseInches('4"'), parseInches(".75"), parseInches("")]).toEqual([3.5, 3.5, 4, 0.75, null]);
    for (const bad of ["0", "-3", "41", "wide", "3,5", ".", "1e1"]) expect(parseInches(bad)).toBe("bad");
  });
  it("writes sizes", () => {
    expect([sizeText(3.5, 2), sizeText(3.5, null), sizeText(null, 2), sizeText(null, null)]).toEqual(["3.5 × 2 in", "3.5 in wide", "2 in tall", null]);
  });
  it("says what is missing before sending", () => {
    expect(missingToSend({ digitizerId: null, widthIn: null, heightIn: null }, 0)).toHaveLength(3);
    expect(missingToSend({ digitizerId: "ana", widthIn: null, heightIn: 2 }, 1)).toEqual([]);
  });
  it("keeps versions apart by name", () => {
    expect([versionedName("Bakery.dst", 1), versionedName("Bakery.dst", 2), versionedName("a.b.dst", 3)]).toEqual(["Bakery.dst", "Bakery v2.dst", "a.b v3.dst"]);
  });
});
