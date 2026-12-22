import { describe, expect, it } from "vitest";

import { groupByDay } from "./day-groups";

const group = (times: string[], now: string) => groupByDay(times, (time) => time, new Date(now)).map(({ day, label, items }) => [day, label, items.length]);

describe("groupByDay", () => {
  it("uses the shop's day, not UTC's", () => {
    // 11:30 PM on the 21st and 12:30 AM on the 22nd in California.
    expect(group(["2026-12-22T08:30:00Z", "2026-12-22T07:30:00Z"], "2026-12-22T20:00:00Z")).toEqual([
      ["2026-12-22", "Today", 1],
      ["2026-12-21", "Yesterday", 1],
    ]);
  });
  it("names older days, with the year only when it isn't this one", () => {
    expect(group(["2026-01-05T20:00:00Z", "2026-01-05T19:00:00Z", "2025-12-19T20:00:00Z"], "2026-01-09T20:00:00Z")).toEqual([
      ["2026-01-05", "Mon, Jan 5", 2],
      ["2025-12-19", "Fri, Dec 19, 2025", 1],
    ]);
  });
  it("still says Yesterday across a clock change", () => {
    expect(group(["2026-11-01T06:30:00Z"], "2026-11-02T07:30:00Z")).toEqual([["2026-10-31", "Yesterday", 1]]);
  });
});
