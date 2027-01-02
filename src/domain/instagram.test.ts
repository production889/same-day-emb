import { describe, expect, it } from "vitest";

import { INSTAGRAM_PERIOD, errorCode, isAccountId, problemFor, readProfile, readProfiles, readTotals } from "./instagram";

// Every account, id and number here is made up.
describe("reading the Instagram account", () => {
  const account = { id: "17841400000000001", username: "shop.example", followers_count: 1234 };
  const expected = { id: "17841400000000001", username: "shop.example", followers: 1234 };

  it("reads one account, or each in a list", () => {
    expect(readProfile(account)).toEqual(expected);
    expect(readProfiles({ data: [account, {}] })).toEqual([expected, null]);
    expect(readProfiles({ data: [] })).toEqual([]);
  });

  it("tells an answer that isn't a list from an empty one", () => {
    for (const body of [null, {}, { data: {} }, account]) expect(readProfiles(body)).toBeNull();
  });

  it("takes only digits as an account id", () => {
    expect(isAccountId("17841400000000001")).toBe(true);
    for (const value of ["", "1/insights", "me", " 1", 1, null]) expect(isAccountId(value)).toBe(false);
  });

  it("keeps a missing follower count apart from zero", () => {
    expect(readProfile({ ...account, followers_count: undefined })?.followers).toBeNull();
    expect(readProfile({ ...account, followers_count: 0 })?.followers).toBe(0);
  });

  it("refuses anything that isn't an account, or an id that could change the address asked for", () => {
    for (const body of [null, "text", [], {}, { data: [] }, { ...account, id: "1/../me" }, { ...account, id: 17841400000000001 }, { ...account, username: "" }]) expect(readProfile(body)).toBeNull();
  });
});

describe("reading the totals", () => {
  it("takes each total by name, whatever the order", () => {
    const totals = readTotals({ data: [{ name: "views", total_value: { value: 50 } }, { name: "reach", total_value: { value: 20 } }, { name: "something_new", total_value: { value: 9 } }] });
    expect(totals).toEqual({ reach: 20, views: 50, accounts_engaged: null, total_interactions: null, profile_links_taps: null });
  });

  it("never turns a missing or broken figure into zero", () => {
    expect(readTotals({ data: [] })?.reach).toBeNull();
    for (const row of [{ name: "reach" }, { name: "reach", total_value: {} }, { name: "reach", total_value: { value: "20" } }, { name: "reach", total_value: { value: -1 } }]) expect(readTotals({ data: [row, null] })?.reach).toBeNull();
    expect(readTotals({ data: [{ name: "reach", total_value: { value: 0 } }] })?.reach).toBe(0);
  });

  it("refuses an answer with no list", () => {
    for (const body of [null, {}, { data: {} }, "text"]) expect(readTotals(body)).toBeNull();
  });
});

describe("the period shown", () => {
  it("says what was asked for, and never that the totals cover it", () => {
    expect(INSTAGRAM_PERIOD.short).toBe("28 days requested");
    expect(INSTAGRAM_PERIOD.note).toContain("requested for the last 28 days");
    expect(INSTAGRAM_PERIOD.note).toContain("may cover less");
  });

  it("can't tell a shortened answer from a full one", () => {
    // The same made-up total, with links for 28 days, for one day, and with none.
    const row = { name: "reach", period: "day", total_value: { value: 20 } };
    const links = (since: number, until: number) => ({ previous: `https://example.test/insights?since=${since}&until=${until}` });
    const [full, short, bare] = [{ data: [row], paging: links(0, 28 * 86_400) }, { data: [row], paging: links(0, 86_400) }, { data: [row] }].map(readTotals);
    expect(full?.reach).toBe(20);
    expect(short).toEqual(full);
    expect(bare).toEqual(full);
  });
});

describe("Instagram's errors", () => {
  it("finds Meta's error number", () => {
    expect(errorCode({ error: { code: 190 } })).toBe(190);
    for (const body of [null, {}, { error: "no" }, { error: { code: "190" } }]) expect(errorCode(body)).toBeNull();
  });

  it("sorts them by what someone has to do", () => {
    expect(problemFor(400, 190)).toBe("expired");
    expect(problemFor(401, null)).toBe("expired");
    for (const code of [10, 200, 299]) expect(problemFor(400, code)).toBe("no-permission");
    expect(problemFor(403, null)).toBe("no-permission");
    for (const code of [4, 17, 32, 613, 80002]) expect(problemFor(400, code)).toBe("busy");
    expect(problemFor(403, 4)).toBe("busy");
    expect(problemFor(429, null)).toBe("busy");
    for (const code of [1, 2, 100, 300, null]) expect(problemFor(500, code)).toBe("unavailable");
  });
});
