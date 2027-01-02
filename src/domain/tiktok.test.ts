import { describe, expect, it } from "vitest";

import { TIKTOK_PERIOD, TIKTOK_PROBLEMS, errorCode, problemFor, readReturn, readTokens, readUser, readVideos, signInProblemFor, tiktokNotice } from "./tiktok";

describe("what the connection page says", () => {
  it("never calls it disconnected while an account is connected", () => {
    expect(tiktokNotice("disconnected", true)).toBeNull();
    expect(tiktokNotice("already-disconnected", true)).toBeNull();
    // Another tab connected since. That TikTok didn't confirm ending the earlier one still matters.
    expect(tiktokNotice("disconnected-here", true)).toMatchObject({ good: false, text: expect.stringContaining("didn't confirm ending the earlier connection") });
  });

  it("never calls it connected when nothing is", () => {
    expect(tiktokNotice("connected", false)).toBeNull();
    expect(tiktokNotice("still-connected", false)?.text).toContain("nothing left to disconnect");
  });

  it("keeps the advice to remove the app when a second disconnect finds nothing", () => {
    expect(tiktokNotice("already-disconnected", false)).toMatchObject({ good: false, text: expect.stringContaining("also remove the app") });
  });

  it("says the rest as they are, and nothing for a made-up one", () => {
    expect(tiktokNotice("connected", true)?.text).toBe("TikTok is connected.");
    expect(tiktokNotice("disconnected", false)?.text).toBe("TikTok is disconnected.");
    expect(tiktokNotice("cancelled", true)?.text).toContain("Nothing was connected");
    for (const name of [undefined, "", "toString", "<b>"]) expect(tiktokNotice(name, false)).toBeNull();
  });
});

// Every account, id, token and number here is made up.
describe("reading the TikTok account", () => {
  const user = { display_name: "Shop Example", follower_count: 12, likes_count: 0, video_count: 3, following_count: 4 };

  it("takes the name and each total", () => {
    expect(readUser({ data: { user } })).toEqual({ name: "Shop Example", totals: { follower_count: 12, likes_count: 0, video_count: 3, following_count: 4 } });
  });

  it("never turns a missing or broken figure into zero", () => {
    for (const follower_count of [undefined, null, "12", -1, NaN]) expect(readUser({ data: { user: { ...user, follower_count } } })?.totals.follower_count).toBeNull();
  });

  it("refuses an answer with no account in it", () => {
    for (const body of [null, "text", {}, { data: {} }, { data: { user: [] } }]) expect(readUser(body)).toBeNull();
  });
});

describe("reading the videos", () => {
  const video = { id: "7000000000000000001", title: "Made-up hat", create_time: 1798787700, share_url: "https://www.tiktok.com/@shop.example/video/7000000000000000001", view_count: 50, like_count: 5, comment_count: 0, share_count: 1 };
  const read = (change: object) => readVideos({ data: { videos: [{ ...video, ...change }] } })?.[0];

  it("takes each video's counts and the day it was posted in the shop's time zone", () => {
    // 2027-01-01 07:15 UTC is still December 31 at the shop.
    expect(read({})).toEqual({ id: video.id, title: "Made-up hat", postedOn: "2026-12-31", link: video.share_url, counts: { view_count: 50, like_count: 5, comment_count: 0, share_count: 1 } });
  });

  it("gives no figure or date instead of making one up", () => {
    expect(read({ view_count: undefined })?.counts.view_count).toBeNull();
    for (const create_time of [undefined, 0, "1798787700", 1e300]) expect(read({ create_time })?.postedOn).toBeNull();
  });

  it("uses the description when there is no title", () => {
    expect(read({ title: " ", video_description: "From the floor" })?.title).toBe("From the floor");
    expect(read({ title: "" })?.title).toBe("Untitled video");
  });

  it("links only to TikTok", () => {
    for (const share_url of ["javascript:alert(1)", "http://www.tiktok.com/x", "https://tiktok.com.example.test/x", "https://nottiktok.com/x", "", 1]) expect(read({ share_url })?.link).toBeNull();
  });

  it("tells no videos from an answer that isn't a list", () => {
    expect(readVideos({ data: { videos: [] } })).toEqual([]);
    // Videos that can't be read must not look like an account without any.
    expect(readVideos({ data: { videos: [null, { title: "No id" }, { id: 7 }] } })).toBeNull();
    expect(readVideos({ data: { videos: [{ title: "No id" }, video] } })).toHaveLength(1);
    for (const body of [null, {}, { data: {} }, { data: { videos: {} } }]) expect(readVideos(body)).toBeNull();
  });
});

describe("TikTok's sign-in and errors", () => {
  it("reads a sign-in, with what was agreed to", () => {
    expect(readTokens({ access_token: "a", refresh_token: "r", expires_in: 7200, scope: "user.info.basic, video.list" })).toEqual({ access: "a", refresh: "r", seconds: 7200, scopes: ["user.info.basic", "video.list"] });
    expect(readTokens({ access_token: "a", expires_in: 7200 })).toEqual({ access: "a", refresh: null, seconds: 7200, scopes: [] });
    for (const body of [null, {}, { expires_in: 7200 }, { error: "invalid_grant" }]) expect(readTokens(body)).toBeNull();
  });

  it("keeps the tokens when TikTok leaves out how long they last", () => {
    for (const expires_in of [undefined, null, "7200", -1]) expect(readTokens({ access_token: "a", refresh_token: "r", expires_in })).toMatchObject({ refresh: "r", seconds: 0 });
    expect(readTokens({ access_token: "a", refresh_token: "r", expires_in: 1e300 })?.seconds).toBe(365 * 86_400);
  });

  it("finds the error's name in both of TikTok's shapes, and nothing that isn't a plain name", () => {
    expect(errorCode({ error: { code: "ok" } })).toBe("ok");
    expect(errorCode({ error: "invalid_grant" })).toBe("invalid_grant");
    for (const body of [null, {}, { error: { code: 1 } }, { error: { code: "token abc.123" } }]) expect(errorCode(body)).toBeNull();
  });

  it("sorts problems by what someone has to do", () => {
    expect(problemFor(401, "access_token_invalid")).toBe("expired");
    for (const code of ["scope_not_authorized", "scope_permission_missed"]) expect(problemFor(401, code)).toBe("approval");
    expect(problemFor(429, null)).toBe("busy");
    for (const code of ["internal_error", "ok", null]) expect(problemFor(500, code)).toBe("unavailable");
    expect(signInProblemFor(400, "invalid_grant")).toBe("expired");
    expect(signInProblemFor(401, "invalid_client")).toBe("app");
    expect(signInProblemFor(503, null)).toBe("unavailable");
  });
});

describe("coming back from TikTok", () => {
  const back = (query: string) => readReturn(new URLSearchParams(query));
  it("takes the code as TikTok meant it, decoded", () => expect(back("code=abc*1%21a&scopes=x")).toEqual({ code: "abc*1!a" }));
  it("tells saying no from being refused", () => {
    expect(back("error=access_denied&error_description=x&code=abc")).toEqual({ notice: "cancelled" });
    for (const query of ["error=invalid_scope", "error=", "", "code=", `code=${"a".repeat(2001)}`]) expect(back(query)).toEqual({ notice: "refused" });
  });
});

describe("what the page says", () => {
  it("never claims the totals cover a period", () => {
    expect(TIKTOK_PERIOD).toContain("not figures for a period");
    expect(TIKTOK_PERIOD).toContain("doesn't give this connection a 28-day view");
  });

  it("says approval is needed both before connecting and when a permission is missing", () => {
    expect(TIKTOK_PROBLEMS["not-connected"]).toContain("has to approve the shop's app first");
    expect(TIKTOK_PROBLEMS.approval).toContain("needs to approve");
  });
});
