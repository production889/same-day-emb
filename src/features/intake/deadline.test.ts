import { describe, expect, it } from "vitest";

import { formatDeadline, isRealIsoDate, resolveDeadlineDate, toIsoDate } from "./deadline";

const today = new Date(2026, 11, 30, 23, 30); // 30 Dec 2026, late evening

describe("deadline helpers", () => {
  it("resolves presets on the local calendar, across month and year ends", () => {
    expect(resolveDeadlineDate("today", "", today)).toBe("2026-12-30");
    expect(resolveDeadlineDate("tomorrow", "", today)).toBe("2026-12-31");
    expect(resolveDeadlineDate("three-days", "", today)).toBe("2027-01-02");
  });

  it("returns null for an unusable custom date", () => {
    expect(resolveDeadlineDate("custom", "", today)).toBeNull();
    expect(resolveDeadlineDate("custom", "2027-02-29", today)).toBeNull();
    expect(resolveDeadlineDate("custom", "2027-01-15", today)).toBe("2027-01-15");
  });

  it("recognises real calendar dates only", () => {
    expect(isRealIsoDate("2028-02-29")).toBe(true);
    expect(isRealIsoDate("2026-13-01")).toBe(false);
    expect(isRealIsoDate("11/22/2026")).toBe(false);
  });

  it("formats for display", () => {
    expect(toIsoDate(today)).toBe("2026-12-30");
    expect(formatDeadline("2026-11-23", "morning")).toBe("Monday, November 23, morning");
    expect(formatDeadline("2026-11-23", null)).toBe("Monday, November 23");
  });
});
