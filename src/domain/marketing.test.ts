import { describe, expect, it } from "vitest";

import { byDue, byMonth, isLate, monthLabel, monthOf, nextStatus, onlyNew, readPlanner, sameName, sheetDate, splitList, timeInStage, webLink } from "./marketing";

const HEAD = "r,video links,Style,Actors ,Status,Date Posted,Platforms,Bottom captions,on screen captions";
const plan = (...lines: string[]) => readPlanner([HEAD, ...lines].join("\r\n"));

describe("stages", () => {
  it("go in order and stop at posted", () => {
    expect([nextStatus("not-started"), nextStatus("filming"), nextStatus("editing"), nextStatus("scheduled"), nextStatus("posted")]).toEqual(["filming", "editing", "scheduled", "posted", null]);
  });
});

describe("months", () => {
  it("count a posted video when it went out, and any other when it is planned", () => {
    expect(monthOf({ month: "2026-11", postedOn: "2026-12-02" })).toBe("2026-12");
    expect(monthOf({ month: "2026-11", postedOn: null })).toBe("2026-11");
  });
  it("are listed oldest first, with older posts at the top and empty ones kept when asked", () => {
    const rows = byMonth([{ status: "filming", month: "2026-12", postedOn: null }, { status: "posted", month: null, postedOn: null }], ["2027-01"]);
    expect(rows.map((row) => [monthLabel(row.month), row.total])).toEqual([["Older posts", 1], ["December 2026", 1], ["January 2027", 0]]);
    expect(rows[1]?.counts.filming).toBe(1);
  });
});

describe("due dates", () => {
  it("make a video late the day after, unless it is posted", () => {
    expect(isLate({ status: "editing", due: "2026-12-24" }, "2026-12-24")).toBe(false);
    expect(isLate({ status: "editing", due: "2026-12-24" }, "2026-12-25")).toBe(true);
    expect(isLate({ status: "posted", due: "2026-12-24" }, "2026-12-25")).toBe(false);
    expect(isLate({ status: "editing", due: null }, "2026-12-25")).toBe(false);
  });
  it("sort soonest first, with undated ones last in their own order", () => {
    expect(byDue([{ id: 1, due: null }, { id: 2, due: "2027-01-02" }, { id: 3, due: null }, { id: 4, due: "2026-12-30" }]).map((video) => video.id)).toEqual([4, 2, 1, 3]);
  });
});

describe("timeInStage", () => {
  const now = new Date("2026-12-25T20:00:00Z");
  const say = (stageSince: string, stageExact = true, status: "editing" | "posted" = "editing") => timeInStage({ status, stageSince, stageExact }, now);
  it("counts days on the shop's calendar", () => {
    expect(say("2026-12-25T18:00:00Z")).toBe("In this stage since today");
    // 11 pm the evening before in California.
    expect(say("2026-12-25T07:00:00Z")).toBe("1 day in this stage");
    expect(say("2026-12-13T20:00:00Z")).toBe("12 days in this stage");
  });
  it("only claims a minimum when the start wasn't recorded, and nothing once posted", () => {
    expect(say("2026-12-22T20:00:00Z", false)).toBe("3+ days in this stage");
    expect(say("2026-12-25T18:00:00Z", false)).toBeNull();
    expect(say("2026-12-13T20:00:00Z", true, "posted")).toBeNull();
  });
});

describe("sameName", () => {
  it("keeps one spelling per person", () => {
    expect(sameName(" juliet ", ["JR", "Juliet"])).toBe("Juliet");
    expect(sameName("Ale", ["JR"])).toBe("Ale");
    expect([sameName(" ", []), sameName("-", [])]).toEqual([null, null]);
  });
});

describe("webLink", () => {
  it("only accepts web addresses", () => {
    expect(webLink(" https://example.test/reel/1 ")).toBe("https://example.test/reel/1");
    for (const bad of ["", "javascript:alert(1)", "data:text/html,x", "reel 1"]) expect(webLink(bad)).toBeNull();
  });
});

describe("splitList", () => {
  it("drops blanks and repeats", () => expect(splitList("JR, Juliet,, jr")).toEqual(["JR", "Juliet"]));
});

describe("sheetDate", () => {
  it("reads the ways a sheet writes a date", () => {
    for (const text of ["12/5/2026", "2026-12-05", "Dec 5, 2026", "December 5 2026"]) expect(sheetDate(text)).toBe("2026-12-05");
  });
  it("refuses what isn't a real date", () => {
    for (const text of ["", "soon", "2/30/2026", "13/1/2026", "Foo 5, 2026"]) expect(sheetDate(text)).toBeNull();
  });
});

describe("readPlanner", () => {
  it("puts rows under the month heading above them", () => {
    const result = plan(
      "Insta Downloader https://example.test,Tiktok downloader https://example.test,,,,,,,",
      '"OLDER POSTS  —  add the Date Posted, then drag each row down under its month",,,,,,,,',
      'Old one,,BTS,JAvier,Posted. ,,"Tiktok, YT, Same Day Facebook",,',
      "🎄  DECEMBER 2026,,,,,,,,",
      'New one,https://example.test/a,Trendy,"JR, juliet",schedule post,,Instagram,"Line one\nLine two",',
      ",https://example.test/b,\u200B,\u200B,\u200B,,\u200B,,",
      ",,\u200B,\u200B,\u200B,,\u200B,,",
      "December plans,,,,,,,,",
    );
    expect(result?.warnings).toEqual([]);
    expect(result?.videos.map((video) => [video.title, video.month, video.status])).toEqual([
      ["Old one", null, "posted"],
      ["New one", "2026-12", "scheduled"],
      ["Untitled video", "2026-12", "not-started"],
      ["December plans", "2026-12", "not-started"],
    ]);
    expect(result?.videos[0]).toMatchObject({ people: ["Javier"], platforms: ["TikTok", "YouTube", "SDE Facebook"], postedOn: null });
    expect(result?.videos[1]).toMatchObject({ people: ["JR", "Juliet"], caption: "Line one\nLine two" });
  });
  it("says what it left out", () => {
    const result = plan("A,not a link,,,On hold,,,,", "B,,,,Posted,soon,,,", "C,,,,Filming,12/5/2026,,,", "D,,,,Posted,12/5/2026,,,");
    expect(result?.warnings).toHaveLength(4);
    expect(result?.videos.map((video) => [video.status, video.postedOn])).toEqual([["not-started", null], ["posted", null], ["filming", null], ["posted", "2026-12-05"]]);
  });
  it("refuses a file that isn't the planner", () => expect(readPlanner("Date,Occasion\n1,2")).toBeNull());
});

describe("onlyNew", () => {
  it("knows a video by its link, or by its name without one", () => {
    const known = [{ title: "Renamed", link: "https://example.test/a" }, { title: "Puff", link: null }];
    const incoming = [{ title: "First name", link: "https://example.test/a" }, { title: "puff", link: null }, { title: "Puff", link: "https://example.test/b" }, { title: "Twice", link: null }, { title: "twice", link: null }];
    expect(onlyNew(incoming, known).map((video) => video.link ?? video.title)).toEqual(["https://example.test/b", "Twice"]);
  });
});
