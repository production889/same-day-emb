import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const requireMarketing = vi.fn(async () => undefined);
vi.mock("./auth", () => ({ requireMarketing }));

/** Stands in for the one saved row. Undone when the site rolls back, as Postgres would. */
type Row = { first_token_hash: string; tokens: string | null; scopes: string[]; access_until: Date | null };
let row: Row | undefined;
const query = vi.fn(async (sql: string, values: unknown[] = []) => {
  if (sql === "BEGIN") before = row && { ...row };
  if (sql === "ROLLBACK") row = before;
  if (sql.startsWith("INSERT")) row ??= { first_token_hash: String(values[0]), tokens: null, scopes: [], access_until: null };
  if (sql.startsWith("UPDATE")) row = { first_token_hash: String(values[0]), tokens: String(values[1]), scopes: values[2] as string[], access_until: values[3] as Date };
  return { rows: sql.startsWith("SELECT") && row ? [row] : [] };
});
let before: Row | undefined;
const release = vi.fn();
const connect = vi.fn(async () => ({ query, release }));
vi.mock("./db", () => ({ pool: async () => ({ connect }) }));

// Made-up app, tokens, account and numbers. Nothing here reaches TikTok.
const ALL = "user.info.basic,user.info.stats,video.list";
const user = { data: { user: { display_name: "Shop Example", follower_count: 12 } }, error: { code: "ok" } };
const videos = { data: { videos: [{ id: "7000000000000000001", title: "Made-up hat", view_count: 50 }] }, error: { code: "ok" } };
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const refusal = (code: string, status = 401) => answer({ data: {}, error: { code, message: "detail that must not be logged" } }, status);
const log = vi.spyOn(console, "error");

/** A made-up TikTok: each refresh replaces both tokens, and only the newest ones work. */
let serial = 0;
let scope = ALL;
let refresh = "first-refresh";
const normally = (url: URL, options: RequestInit) => {
  if (url.pathname === "/v2/oauth/token/") {
    if (new URLSearchParams(String(options.body)).get("refresh_token") !== refresh) return answer({ error: "invalid_grant", error_description: "detail that must not be logged" }, 400);
    serial += 1;
    refresh = `refresh-${serial}`;
    return answer({ access_token: `access-${serial}`, refresh_token: refresh, expires_in: 7200, scope });
  }
  if ((options.headers as Record<string, string>).Authorization !== `Bearer access-${serial}`) return refusal("access_token_invalid");
  return answer(url.pathname === "/v2/user/info/" ? user : videos);
};
const tiktok = vi.fn(normally);
const request = vi.fn(async (url: string, options: RequestInit) => tiktok(new URL(url), options));
const paths = () => request.mock.calls.map(([url]) => new URL(url).pathname);

/** A fresh copy of the site, as after a restart: what it kept in memory is gone, the saved row is not. */
const read = async () => {
  vi.resetModules();
  return (await import("./tiktok")).readTikTok();
};

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2027-01-02T12:00:00Z"), toFake: ["Date"] });
  row = undefined;
  serial = 0;
  scope = ALL;
  refresh = "first-refresh";
  tiktok.mockReset().mockImplementation(normally);
  for (const mock of [request, query, connect, release, requireMarketing]) mock.mockClear();
  log.mockReset().mockImplementation(() => {});
  vi.stubGlobal("fetch", request);
  vi.stubEnv("TIKTOK_CLIENT_KEY", "made-up-key");
  vi.stubEnv("TIKTOK_CLIENT_SECRET", "made-up-secret");
  vi.stubEnv("TIKTOK_REFRESH_TOKEN", "first-refresh");
  vi.stubEnv("TIKTOK_BASE_URL", "");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("who and when", () => {
  it("asks nothing, and opens no database connection, until all three settings are there", async () => {
    for (const name of ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "TIKTOK_REFRESH_TOKEN"]) {
      vi.stubEnv(name, " ");
      expect(await read()).toEqual({ ok: false, problem: "not-connected" });
      vi.stubEnv(name, name === "TIKTOK_REFRESH_TOKEN" ? "first-refresh" : "made-up");
    }
    expect(request).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it("asks nothing for someone who may not see it", async () => {
    requireMarketing.mockRejectedValueOnce(new Error("sent away"));
    await expect(read()).rejects.toThrow("sent away");
    expect(request).not.toHaveBeenCalled();
  });
});

describe("reading the numbers", () => {
  it("signs in, then reads the account and its newest videos, asking for no dates", async () => {
    expect(await read()).toMatchObject({ ok: true, summary: { name: "Shop Example", totals: { follower_count: 12, likes_count: null }, videos: [{ title: "Made-up hat", counts: { view_count: 50, like_count: null } }] } });
    expect(request.mock.calls.map(([url, options]) => `${options.method} ${new URL(url).origin}${new URL(url).pathname}`)).toEqual(["POST https://open.tiktokapis.com/v2/oauth/token/", "GET https://open.tiktokapis.com/v2/user/info/", "POST https://open.tiktokapis.com/v2/video/list/"]);
    expect(new URL(request.mock.calls[1]![0]).searchParams.get("fields")).toBe("display_name,follower_count,likes_count,video_count,following_count");
    expect(request.mock.calls[2]![1].body).toBe('{"max_count":5}');
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("keeps secrets and tokens out of addresses", async () => {
    await read();
    for (const [url, options] of request.mock.calls) {
      expect(url).not.toMatch(/made-up|first-refresh|access-|refresh-/);
      expect(options.redirect).toBe("error");
    }
  });

  it("shows the part that is allowed when the other isn't", async () => {
    scope = "user.info.basic,user.info.stats";
    expect(await read()).toMatchObject({ ok: true, summary: { totals: { follower_count: 12 }, videos: null } });
    expect(paths()).not.toContain("/v2/video/list/");
    row = undefined;
    scope = ALL;
    refresh = "first-refresh";
    tiktok.mockImplementation((url, options) => (url.pathname === "/v2/user/info/" ? refusal("scope_not_authorized") : normally(url, options)));
    expect(await read()).toMatchObject({ ok: true, summary: { totals: null, videos: [{ title: "Made-up hat" }] } });
  });

  it("says approval is needed when neither part is allowed", async () => {
    scope = "user.info.basic";
    expect(await read()).toEqual({ ok: false, problem: "approval" });
    expect(paths()).toEqual(["/v2/oauth/token/"]);
  });

  it("keeps good numbers for ten minutes, and shares one read between people arriving together", async () => {
    vi.resetModules();
    const { readTikTok } = await import("./tiktok");
    const both = await Promise.all([readTikTok(), readTikTok()]);
    expect(both[0]).toEqual(both[1]);
    await readTikTok();
    expect(request).toHaveBeenCalledTimes(3);
    vi.setSystemTime(new Date("2027-01-02T12:10:01Z"));
    await readTikTok();
    expect(paths().slice(3)).toEqual(["/v2/user/info/", "/v2/video/list/"]);
  });

  it("ignores a test address that isn't this machine", async () => {
    vi.stubEnv("TIKTOK_BASE_URL", "https://stand-in.example.test");
    await read();
    expect(new URL(request.mock.calls[0]![0]).origin).toBe("https://open.tiktokapis.com");
  });
});

describe("keeping the sign-in", () => {
  it("saves the replacement refresh token and uses it next time, not the first one", async () => {
    await read();
    vi.setSystemTime(new Date("2027-01-02T14:00:00Z"));
    expect(await read()).toMatchObject({ ok: true });
    const used = request.mock.calls.filter(([url]) => url.endsWith("/token/")).map(([, options]) => new URLSearchParams(String(options.body)).get("refresh_token"));
    expect(used).toEqual(["first-refresh", "refresh-1"]);
  });

  it("uses the saved access token while it lasts", async () => {
    await read();
    await read();
    expect(paths().filter((path) => path.endsWith("/token/"))).toHaveLength(1);
  });

  it("saves nothing readable", async () => {
    await read();
    expect(JSON.stringify(row)).not.toMatch(/access-1|refresh-1|first-refresh|made-up/);
  });

  it("gets a new token once when TikTok refuses a saved one early", async () => {
    await read();
    tiktok.mockImplementationOnce(() => refusal("access_token_invalid"));
    expect(await read()).toMatchObject({ ok: true });
    expect(serial).toBe(2);
    tiktok.mockImplementation((url, options) => (url.pathname.endsWith("/token/") ? normally(url, options) : refusal("access_token_invalid")));
    expect(await read()).toEqual({ ok: false, problem: "expired" });
    expect(serial).toBe(3);
  });

  it("starts again from a new first token after the owner connects again", async () => {
    await read();
    refresh = "second-first-refresh";
    vi.stubEnv("TIKTOK_REFRESH_TOKEN", "second-first-refresh");
    expect(await read()).toMatchObject({ ok: true });
  });

  it("says the connection has expired when TikTok refuses the refresh token, and leaves what was saved", async () => {
    await read();
    const saved = { ...row };
    refresh = "something-else";
    vi.setSystemTime(new Date("2027-01-02T14:00:00Z"));
    expect(await read()).toEqual({ ok: false, problem: "expired" });
    expect(row).toEqual(saved);
    expect(release).toHaveBeenCalledTimes(2);
  });
});

describe("when something is wrong", () => {
  it("gives a plain problem for a limit, an outage, a broken answer, refused app details and a database problem", async () => {
    const problem = async () => {
      const result = await read();
      return result.ok ? "ok" : result.problem;
    };
    tiktok.mockImplementationOnce(() => refusal("rate_limit_exceeded", 429));
    expect(await problem()).toBe("busy");
    tiktok.mockImplementationOnce(() => answer({ error: "invalid_client" }, 401));
    expect(await problem()).toBe("app");
    tiktok.mockImplementationOnce(() => new Response("<html>", { status: 200 }));
    expect(await problem()).toBe("unavailable");
    request.mockRejectedValueOnce(new Error("failed with first-refresh"));
    expect(await problem()).toBe("unavailable");
    connect.mockRejectedValueOnce(new Error("failed with first-refresh"));
    expect(await problem()).toBe("unavailable");
  });

  it("never logs a token, the secret or TikTok's message", async () => {
    request.mockRejectedValueOnce(new Error("failed with first-refresh"));
    await read();
    refresh = "something-else";
    await read();
    refresh = "first-refresh";
    tiktok.mockImplementation((url, options) => (url.pathname.endsWith("/token/") ? normally(url, options) : refusal("internal_error", 500)));
    await read();
    expect(log).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/made-up|first-refresh|access-|refresh-|detail/);
  });
});
