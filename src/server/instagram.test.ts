import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const requireMarketing = vi.fn(async () => undefined);
vi.mock("./auth", () => ({ requireMarketing }));

// Made-up token, account and numbers. Nothing here reaches Instagram.
const TOKEN = "made-up-token";
const shop = { id: "17841400000000001", username: "shop.example", followers_count: 12 };
const accounts = { data: [shop] };
const insights = { data: [{ name: "reach", total_value: { value: 34 } }] };
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const request = vi.fn<typeof fetch>();
const log = vi.spyOn(console, "error");

/** A fresh copy each time, with nothing kept from the test before. */
const read = async () => {
  const { readInstagram } = await import("./instagram");
  return readInstagram();
};

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ now: new Date("2027-01-02T12:00:00Z"), toFake: ["Date"] });
  request.mockReset();
  requireMarketing.mockReset();
  log.mockReset().mockImplementation(() => {});
  vi.stubGlobal("fetch", request);
  vi.stubEnv("INSTAGRAM_ACCESS_TOKEN", TOKEN);
  vi.stubEnv("INSTAGRAM_ACCOUNT_ID", "");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("asking Instagram", () => {
  it("asks nothing without a token", async () => {
    for (const token of ["", "  "]) {
      vi.stubEnv("INSTAGRAM_ACCESS_TOKEN", token);
      expect(await read()).toEqual({ ok: false, problem: "not-connected" });
    }
    expect(request).not.toHaveBeenCalled();
  });

  it("asks nothing for someone who may not see it", async () => {
    requireMarketing.mockRejectedValue(new Error("sent away"));
    await expect(read()).rejects.toThrow("sent away");
    expect(request).not.toHaveBeenCalled();
  });

  it("finds the account, then asks for its last 28 days, with the token in the header only", async () => {
    request.mockResolvedValueOnce(answer(accounts)).mockResolvedValueOnce(answer(insights));
    expect(await read()).toMatchObject({ ok: true, summary: { username: "shop.example", followers: 12, totals: { reach: 34, views: null } } });
    const addresses = request.mock.calls.map(([url]) => new URL(String(url)));
    expect(addresses.map((url) => url.origin + url.pathname)).toEqual(["https://graph.facebook.com/v27.0/me/assigned_instagram_accounts", "https://graph.facebook.com/v27.0/17841400000000001/insights"]);
    const asked = addresses[1]?.searchParams;
    expect(Number(asked?.get("until")) - Number(asked?.get("since"))).toBe(28 * 86_400);
    expect(asked?.get("metric_type")).toBe("total_value");
    for (const [url, options] of request.mock.calls) {
      expect(String(url)).not.toContain(TOKEN);
      expect(options).toMatchObject({ headers: { Authorization: `Bearer ${TOKEN}` }, redirect: "error" });
    }
  });

  it("goes straight to the account when its id is set, without looking up accounts", async () => {
    vi.stubEnv("INSTAGRAM_ACCOUNT_ID", " 17841400000000001 ");
    request.mockResolvedValueOnce(answer(shop)).mockResolvedValueOnce(answer(insights));
    expect(await read()).toMatchObject({ ok: true, summary: { username: "shop.example" } });
    expect(request.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual(["/v27.0/17841400000000001", "/v27.0/17841400000000001/insights"]);
  });

  it("asks for the account's id when there is no account or more than one, and never guesses", async () => {
    for (const data of [[], [shop, { ...shop, id: "17841400000000002" }]]) {
      request.mockResolvedValueOnce(answer({ data }));
      expect(await read()).toEqual({ ok: false, problem: "no-account" });
    }
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("sends nothing for an account id that isn't one", async () => {
    vi.stubEnv("INSTAGRAM_ACCOUNT_ID", "@shop.example");
    expect(await read()).toEqual({ ok: false, problem: "no-account" });
    expect(request).not.toHaveBeenCalled();
  });

  it("doesn't show one account's kept numbers after the id changes", async () => {
    request.mockImplementation(async (url) => answer(String(url).includes("/insights") ? insights : accounts));
    await read();
    vi.stubEnv("INSTAGRAM_ACCOUNT_ID", "17841400000000002");
    request.mockImplementation(async (url) => answer(String(url).includes("/insights") ? insights : { ...shop, id: "17841400000000002", username: "other.example" }));
    expect(await read()).toMatchObject({ summary: { username: "other.example" } });
  });

  it("keeps good numbers for ten minutes, then asks again", async () => {
    request.mockImplementation(async (url) => answer(String(url).includes("/insights") ? insights : accounts));
    await read();
    await read();
    expect(request).toHaveBeenCalledTimes(2);
    vi.setSystemTime(new Date("2027-01-02T12:10:01Z"));
    await read();
    expect(request).toHaveBeenCalledTimes(4);
  });

  it("stops asking for a while when limited, but tries again at once after other problems or a new token", async () => {
    request.mockImplementation(async () => answer({ error: { code: 4 } }, 400));
    expect(await read()).toEqual({ ok: false, problem: "busy" });
    await read();
    expect(request).toHaveBeenCalledTimes(1);
    vi.stubEnv("INSTAGRAM_ACCESS_TOKEN", "another-made-up-token");
    request.mockImplementation(async () => answer({ error: { code: 190 } }, 400));
    expect(await read()).toEqual({ ok: false, problem: "expired" });
    await read();
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("gives a plain problem when Instagram is down or answers with something else", async () => {
    request.mockRejectedValueOnce(new Error(`failed with ${TOKEN}`));
    expect(await read()).toEqual({ ok: false, problem: "unavailable" });
    request.mockResolvedValueOnce(new Response("<html>", { status: 200 }));
    expect(await read()).toEqual({ ok: false, problem: "unavailable" });
    request.mockResolvedValueOnce(answer({ data: [{}] }));
    expect(await read()).toEqual({ ok: false, problem: "unavailable" });
    request.mockResolvedValueOnce(answer(accounts)).mockResolvedValueOnce(answer({}));
    expect(await read()).toEqual({ ok: false, problem: "unavailable" });
  });

  it("never logs the token or Meta's message", async () => {
    request.mockRejectedValueOnce(new Error(`failed with ${TOKEN}`));
    await read();
    request.mockResolvedValueOnce(answer({ error: { code: 190, message: `bad token ${TOKEN}` } }, 400));
    await read();
    expect(log).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(log.mock.calls)).not.toContain(TOKEN);
  });
});
