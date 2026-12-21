import { describe, expect, it } from "vitest";

import { checkTiming, findDate, readDeadline, type ProductionCalendar } from "./deadline-terms";

const TODAY = "2026-12-01";
const SHOP = "America/Los_Angeles";

describe("readDeadline", () => {
  it("keeps 'before Dec 25' exclusive: Dec 24 is the latest", () => {
    expect(readDeadline("need them before Dec 25", TODAY, SHOP)).toMatchObject({ kind: "before", namedDate: "2026-12-25", boundary: "exclusive", latestAcceptable: "2026-12-24", clarify: [] });
  });

  it("reads 'by Dec 25' as inclusive", () => {
    expect(readDeadline("by Dec 25", TODAY, SHOP)).toMatchObject({ kind: "by", boundary: "inclusive", latestAcceptable: "2026-12-25" });
  });

  it("keeps the customer's words", () => {
    expect(readDeadline("Before Dec. 25th please!", TODAY, SHOP).said).toBe("Before Dec. 25th please!");
  });

  it("asks for a latest date when they say ASAP", () => {
    const terms = readDeadline("ASAP", TODAY, SHOP);
    expect(terms).toMatchObject({ kind: "asap", latestAcceptable: null });
    expect(terms.clarify[0]).toMatch(/latest date/);
  });

  it("records a preferred date with a backup", () => {
    expect(readDeadline("ideally Dec 18, or Dec 22 at the latest", TODAY, SHOP)).toMatchObject({
      latestAcceptable: "2026-12-18",
      firmness: "preferred",
      backup: { latestAcceptable: "2026-12-22" },
    });
    expect(readDeadline("Dec 18, Dec 22 at the latest", TODAY, SHOP)).toMatchObject({ latestAcceptable: "2026-12-18", backup: { latestAcceptable: "2026-12-22" } });
  });

  it("does not read words that contain 'or' as a backup date", () => {
    expect(readDeadline("for Dec 12", TODAY, SHOP)).toMatchObject({ kind: "on", latestAcceptable: "2026-12-12", backup: null, firmness: "unknown" });
    expect(readDeadline("before Dec 12", TODAY, SHOP)).toMatchObject({ kind: "before", backup: null });
  });

  it("asks which date a holiday means", () => {
    const terms = readDeadline("before Christmas", TODAY, SHOP);
    expect(terms.latestAcceptable).toBeNull();
    expect(terms.clarify[0]).toMatch(/holiday/);
  });

  it("records a stated time zone and otherwise assumes the shop's", () => {
    expect(readDeadline("by 12/24 5pm Eastern", TODAY, SHOP)).toMatchObject({ timeZone: "America/New_York", timeZoneStated: true, latestAcceptable: "2026-12-24" });
    expect(readDeadline("by 12/24", TODAY, SHOP)).toMatchObject({ timeZone: SHOP, timeZoneStated: false });
  });

  it("marks a hard deadline", () => {
    expect(readDeadline("must have them by Dec 12, the event is that night", TODAY, SHOP).firmness).toBe("hard");
  });

  it("asks when it can't tell whether the date itself works", () => {
    expect(readDeadline("Dec 12", TODAY, SHOP).clarify.join(" ")).toMatch(/before it/);
  });
});

describe("findDate", () => {
  it("rolls a date with no year into next year once it has passed", () => {
    expect(findDate("Jan 5", "2026-12-20")).toBe("2027-01-05");
    expect(findDate("12/31", "2026-12-20")).toBe("2026-12-31");
    expect(findDate("Feb 30", "2026-12-20")).toBeNull();
  });
});

describe("checkTiming", () => {
  const unset: ProductionCalendar = { leadDays: { embroidery: null, dtf: null }, dailyCutoffHour: null, blankDeliveryDays: null, shippingDays: null, confirmedOn: null, staleAfterDays: 30 };
  // Synthetic numbers for the test only, not the shop's.
  const calendar: ProductionCalendar = { leadDays: { embroidery: 3, dtf: 2 }, dailyCutoffHour: 12, blankDeliveryDays: 2, shippingDays: 3, confirmedOn: "2026-11-25", staleAfterDays: 30 };
  const input = { terms: readDeadline("before Dec 10", TODAY, SHOP), methods: ["embroidery" as const], shopSupplies: true, fulfillment: "pickup" as const, stockConfirmed: true, todayIso: TODAY, hourNow: 9 };

  it("stays unconfirmed while the owner has not set the calendar", () => {
    const result = checkTiming(input, unset);
    expect(result.status).toBe("unconfirmed");
    if (result.status === "unconfirmed") expect(result.reasons).toContain("production calendar not set by the owner");
  });

  it("stays unconfirmed when stock is not confirmed", () => {
    expect(checkTiming({ ...input, stockConfirmed: false }, calendar)).toMatchObject({ status: "unconfirmed", reasons: ["garment stock not confirmed"] });
  });

  it("stays unconfirmed when the calendar is out of date", () => {
    expect(checkTiming({ ...input, todayIso: "2027-02-01", terms: readDeadline("by Feb 20", "2027-02-01", SHOP) }, calendar)).toMatchObject({ status: "unconfirmed", reasons: ["production calendar out of date"] });
  });

  it("checks against the exclusive boundary", () => {
    // Ready Dec 6 (3 lead + 2 blank days); before Dec 10 means Dec 9.
    expect(checkTiming(input, calendar)).toEqual({ status: "feasible", earliestReady: "2026-12-06", latestAcceptable: "2026-12-09" });
    // After the cutoff, with shipping: Dec 1 + 1 + 3 + 2 + 3 = Dec 10, one day too late for "before Dec 10".
    expect(checkTiming({ ...input, hourNow: 15, fulfillment: "shipping" }, calendar)).toEqual({ status: "not-feasible", earliestReady: "2026-12-10", latestAcceptable: "2026-12-09" });
  });
});
