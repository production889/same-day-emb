import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const requireMarketing = vi.fn(async () => undefined);
vi.mock("./auth", () => ({ requireMarketing }));

/** Stands in for the one saved row. Undone when the site rolls back, as Postgres would. */
type Row = { tokens: string; scopes: string[]; access_until: Date; connected_at: Date };
let row: Row | undefined;
/** Someone else holds the row for too long. */
let stuck = false;
const answerTo = async (sql: string, values: unknown[] = []) => {
  if (sql === "BEGIN") before = row && { ...row };
  if (sql === "ROLLBACK") row = before;
  const saved = { tokens: String(values[0]), scopes: values[1] as string[], access_until: values[2] as Date };
  if (sql.startsWith("INSERT")) row = { ...saved, connected_at: new Date() };
  if (sql.startsWith("UPDATE") && row) row = { ...row, ...saved };
  if (stuck && sql.startsWith("DELETE")) throw Object.assign(new Error("canceling statement due to lock timeout"), { code: "55P03" });
  const found = row;
  if (sql.startsWith("DELETE")) row = undefined;
  return { rows: /^(SELECT|DELETE)/.test(sql) && found ? [found] : [] };
};
const query = vi.fn(answerTo);
let before: Row | undefined;
const release = vi.fn();
const listeners = new Set<(error: Error) => void>();
const client = { query, release, on: (_: string, listener: (error: Error) => void) => listeners.add(listener), off: (_: string, listener: (error: Error) => void) => listeners.delete(listener) };
const connect = vi.fn(async () => client);
vi.mock("./db", () => ({ pool: async () => ({ connect, query }) }));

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
let refresh = "none-yet";
let code = "one*time!code";
const normally = (url: URL, options: RequestInit) => {
  if (url.pathname === "/v2/oauth/token/") {
    const sent = new URLSearchParams(String(options.body));
    const good = sent.get("grant_type") === "authorization_code" ? sent.get("code") === code && sent.get("redirect_uri") === "https://shop.example.test/admin/marketing/tiktok/return" : sent.get("refresh_token") === refresh;
    if (!good) return answer({ error: "invalid_grant", error_description: "detail that must not be logged" }, 400);
    serial += 1;
    refresh = `refresh-${serial}`;
    return answer({ access_token: `access-${serial}`, refresh_token: refresh, expires_in: 7200, scope });
  }
  if (url.pathname === "/v2/oauth/revoke/") return new Response("", { status: new URLSearchParams(String(options.body)).get("token") === `access-${serial}` ? 200 : 400 });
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
/** The owner's sign-in, finished with the code TikTok sent back. */
const connectShop = async (sent = code) => {
  vi.resetModules();
  const { connectTikTok, tiktokApp } = await import("./tiktok-connection");
  await connectTikTok(tiktokApp()!, sent);
};
/** Access tokens last two hours. */
const later = () => vi.setSystemTime(new Date(Date.now() + 2 * 3_600_000));
const grants = () => request.mock.calls.filter(([url]) => url.endsWith("/token/")).map(([, options]) => new URLSearchParams(String(options.body)).get("refresh_token"));

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date("2027-01-02T12:00:00Z"), toFake: ["Date"] });
  row = undefined;
  stuck = false;
  query.mockReset().mockImplementation(answerTo);
  connect.mockReset().mockImplementation(async () => client);
  release.mockReset();
  serial = 0;
  scope = ALL;
  refresh = "none-yet";
  code = "one*time!code";
  tiktok.mockReset().mockImplementation(normally);
  log.mockReset().mockImplementation(() => {});
  vi.stubGlobal("fetch", request);
  vi.stubEnv("TIKTOK_CLIENT_KEY", "made-up-key");
  vi.stubEnv("TIKTOK_CLIENT_SECRET", "made-up-secret");
  vi.stubEnv("SITE_URL", "https://shop.example.test/");
  vi.stubEnv("TIKTOK_BASE_URL", "");
  await connectShop();
  for (const mock of [request, query, connect, release, requireMarketing]) mock.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("connecting", () => {
  it("sends the owner to TikTok's own page for the three read-only permissions, without the secret", async () => {
    vi.resetModules();
    const { tiktokApp, tiktokSignInUrl } = await import("./tiktok-connection");
    const url = new URL(tiktokSignInUrl(tiktokApp()!, "random-state"));
    expect(`${url.origin}${url.pathname}`).toBe("https://www.tiktok.com/v2/auth/authorize/");
    expect(Object.fromEntries(url.searchParams)).toEqual({ client_key: "made-up-key", response_type: "code", scope: ALL, redirect_uri: "https://shop.example.test/admin/marketing/tiktok/return", state: "random-state" });
  });

  it("saves the sign-in, with nothing readable", async () => {
    expect(row).toMatchObject({ scopes: ALL.split(","), access_until: new Date("2027-01-02T14:00:00Z") });
    expect(JSON.stringify(row)).not.toMatch(/access-1|refresh-1|one\*time|made-up/);
  });

  it("leaves the earlier connection alone when a new sign-in is refused", async () => {
    const saved = { ...row };
    await expect(connectShop("wrong")).rejects.toMatchObject({ problem: "expired" });
    expect(row).toEqual(saved);
  });

  it("refuses a sign-in with no refresh token, which would stop within hours", async () => {
    row = undefined;
    tiktok.mockImplementationOnce(() => answer({ access_token: "access-9", expires_in: 7200, scope: ALL }));
    await expect(connectShop()).rejects.toMatchObject({ problem: "unavailable" });
    expect(row).toBeUndefined();
  });

  it("never shows one account's kept numbers after connecting another", async () => {
    vi.resetModules();
    const { readTikTok } = await import("./tiktok");
    const { connectTikTok, tiktokApp } = await import("./tiktok-connection");
    await readTikTok();
    vi.setSystemTime(new Date("2027-01-02T12:01:00Z"));
    await connectTikTok(tiktokApp()!, code);
    request.mockClear();
    await readTikTok();
    expect(paths()).toEqual(["/v2/user/info/", "/v2/video/list/"]);
  });
});

describe("disconnecting", () => {
  const disconnect = async () => {
    vi.resetModules();
    return (await import("./tiktok-connection")).disconnectTikTok();
  };

  it("tells TikTok and forgets the tokens", async () => {
    expect(await disconnect()).toBe("disconnected");
    expect(paths()).toEqual(["/v2/oauth/revoke/"]);
    expect(row).toBeUndefined();
    expect(await read()).toEqual({ ok: false, problem: "not-connected" });
  });

  it("forgets them even when TikTok can't be told, and says so", async () => {
    request.mockRejectedValueOnce(new Error("down"));
    expect(await disconnect()).toBe("disconnected-here");
    expect(row).toBeUndefined();
    await connectShop();
    vi.stubEnv("TIKTOK_CLIENT_SECRET", "");
    expect(await disconnect()).toBe("disconnected-here");
    expect(row).toBeUndefined();
  });

  it("gets a working token first when the saved one has run out", async () => {
    later();
    expect(await disconnect()).toBe("disconnected");
    expect(paths()).toEqual(["/v2/oauth/token/", "/v2/oauth/revoke/"]);
  });

  it("leaves alone a sign-in that finishes while TikTok is being told", async () => {
    vi.resetModules();
    const { connectTikTok, disconnectTikTok, tiktokApp } = await import("./tiktok-connection");
    request.mockImplementationOnce(async (url, options) => {
      await connectTikTok(tiktokApp()!, code);
      return tiktok(new URL(url), options);
    });
    tiktok.mockImplementation((url, options) => (url.pathname.endsWith("/revoke/") ? new Response("") : normally(url, options)));
    expect(await disconnectTikTok()).toBe("disconnected");
    expect(row).toBeDefined();
    expect(await read()).toMatchObject({ ok: true });
  });

  it("counts only an empty answer or a plain ok as confirmed", async () => {
    const answers: [string, number, string][] = [["", 200, "disconnected"], ['{"error":{"code":"ok"}}', 200, "disconnected"], ["<html>", 200, "disconnected-here"], ['{"error":{"code":"Invalid1"}}', 200, "disconnected-here"], ["{}", 200, "disconnected-here"], ["", 500, "disconnected-here"]];
    for (const [body, status, result] of answers) {
      tiktok.mockImplementation((url, options) => (url.pathname.endsWith("/revoke/") ? new Response(body, { status }) : normally(url, options)));
      await connectShop();
      expect([body, status, await disconnect()]).toEqual([body, status, result]);
    }
  });

  it("says so when there was nothing to disconnect, without asking TikTok", async () => {
    await disconnect();
    request.mockClear();
    expect(await disconnect()).toBe("already-disconnected");
    expect(request).not.toHaveBeenCalled();
  });

  it("never says it is disconnected when the saved tokens couldn't be removed", async () => {
    stuck = true;
    expect(await disconnect()).toBe("still-connected");
    expect(request).not.toHaveBeenCalled();
    expect(row).toBeDefined();
  });

  it("still tells TikTok when the tokens were removed and only the database's answer was lost", async () => {
    query.mockImplementationOnce(answerTo).mockImplementationOnce(answerTo).mockImplementationOnce(answerTo).mockImplementationOnce(answerTo);
    // BEGIN, two time limits and DELETE work. COMMIT is done, but its answer never comes; then the connection is gone.
    query.mockRejectedValueOnce(new Error("connection ended")).mockRejectedValueOnce(new Error("connection ended"));
    expect(await disconnect()).toBe("disconnected");
    expect(paths()).toEqual(["/v2/oauth/revoke/"]);
    expect(row).toBeUndefined();
  });

  it("doesn't tell TikTok when removing them was undone", async () => {
    query.mockImplementationOnce(answerTo).mockImplementationOnce(answerTo).mockImplementationOnce(answerTo).mockImplementationOnce(answerTo);
    query.mockRejectedValueOnce(new Error("could not commit"));
    expect(await disconnect()).toBe("still-connected");
    expect(request).not.toHaveBeenCalled();
    expect(row).toBeDefined();
  });
});

describe("who and when", () => {
  it("asks nothing until the settings are there and the owner has connected", async () => {
    for (const name of ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"]) {
      vi.stubEnv(name, " ");
      expect(await read()).toEqual({ ok: false, problem: "not-connected" });
      vi.stubEnv(name, "made-up");
    }
    row = undefined;
    expect(await read()).toEqual({ ok: false, problem: "not-connected" });
    expect(request).not.toHaveBeenCalled();
  });

  it("asks nothing for someone who may not see it", async () => {
    requireMarketing.mockRejectedValueOnce(new Error("sent away"));
    await expect(read()).rejects.toThrow("sent away");
    expect(request).not.toHaveBeenCalled();
  });
});

describe("reading the numbers", () => {
  it("reads the account and its newest videos, asking for no dates", async () => {
    expect(await read()).toMatchObject({ ok: true, summary: { name: "Shop Example", totals: { follower_count: 12, likes_count: null }, videos: [{ title: "Made-up hat", counts: { view_count: 50, like_count: null } }] } });
    expect(request.mock.calls.map(([url, options]) => `${options.method} ${new URL(url).origin}${new URL(url).pathname}`)).toEqual(["GET https://open.tiktokapis.com/v2/user/info/", "POST https://open.tiktokapis.com/v2/video/list/"]);
    expect(new URL(request.mock.calls[0]![0]).searchParams.get("fields")).toBe("display_name,follower_count,likes_count,video_count,following_count");
    expect(request.mock.calls[1]![1].body).toBe('{"max_count":5}');
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("keeps secrets and tokens out of addresses", async () => {
    later();
    await read();
    expect(request).toHaveBeenCalledTimes(3);
    for (const [url, options] of request.mock.calls) {
      expect(url).not.toMatch(/made-up|access-|refresh-/);
      expect(options.redirect).toBe("error");
    }
  });

  it("shows the part that is allowed when the other isn't", async () => {
    scope = "user.info.basic,user.info.stats";
    await connectShop();
    expect(await read()).toMatchObject({ ok: true, summary: { totals: { follower_count: 12 }, videos: null } });
    expect(paths()).not.toContain("/v2/video/list/");
    scope = ALL;
    await connectShop();
    tiktok.mockImplementation((url, options) => (url.pathname === "/v2/user/info/" ? refusal("scope_not_authorized") : normally(url, options)));
    expect(await read()).toMatchObject({ ok: true, summary: { totals: null, videos: [{ title: "Made-up hat" }] } });
  });

  it("says approval is needed when neither part is allowed", async () => {
    scope = "user.info.basic";
    await connectShop();
    request.mockClear();
    // The name still comes back, so the owner can tell which account it is.
    expect(await read()).toEqual({ ok: false, problem: "approval", name: "Shop Example" });
    expect(request.mock.calls.map(([url]) => url)).toEqual(["https://open.tiktokapis.com/v2/user/info/?fields=display_name"]);
  });

  it("reads the account's name when only the name and videos are allowed", async () => {
    scope = "user.info.basic,video.list";
    await connectShop();
    expect(await read()).toMatchObject({ ok: true, summary: { name: "Shop Example", totals: null, videos: [{ title: "Made-up hat" }] } });
  });

  it("still shows the videos, or that approval is needed, when only the name can't be read", async () => {
    const noName = (problem: () => Response) => tiktok.mockImplementation((url, options) => (url.pathname === "/v2/user/info/" ? problem() : normally(url, options)));
    for (const problem of [() => refusal("internal_error", 500), () => refusal("rate_limit_exceeded", 429), () => new Response("<html>")]) {
      noName(problem);
      scope = "user.info.basic,video.list";
      await connectShop();
      expect(await read()).toMatchObject({ ok: true, summary: { name: null, totals: null, videos: [{ title: "Made-up hat" }] } });
      scope = "user.info.basic";
      await connectShop();
      expect(await read()).toEqual({ ok: false, problem: "approval", name: null });
    }
  });

  it("gets a new token when the name is what shows the saved one stopped working", async () => {
    scope = "user.info.basic";
    await connectShop();
    request.mockClear();
    tiktok.mockImplementationOnce(() => refusal("access_token_invalid"));
    expect(await read()).toEqual({ ok: false, problem: "approval", name: "Shop Example" });
    expect(grants()).toHaveLength(1);
  });

  it("never asks for a field its permissions don't cover", async () => {
    // TikTok moved these out of user.info.basic. The profile ones need user.info.profile, which the site never asks for.
    const PROFILE = ["username", "profile_deep_link", "profile_web_link", "bio_description", "is_verified"];
    const STATS = ["follower_count", "following_count", "likes_count", "video_count"];
    const { TIKTOK_PERMISSIONS } = await import("@/domain/tiktok");
    expect(TIKTOK_PERMISSIONS.map((permission) => permission.scope)).toEqual(["user.info.basic", "user.info.stats", "video.list"]);
    const asked: Record<string, string[]> = {};
    for (scope of [ALL, "user.info.basic", "user.info.basic,user.info.stats", "user.info.stats", "user.info.basic,video.list", "video.list", ""]) {
      await connectShop();
      request.mockClear();
      await read();
      const fields = request.mock.calls.filter(([url]) => url.includes("/user/info/")).flatMap(([url]) => new URL(url).searchParams.get("fields")!.split(","));
      asked[scope] = fields;
      expect(fields.filter((field) => PROFILE.includes(field))).toEqual([]);
      if (scope !== "" && !scope.includes("user.info.stats")) expect(fields.filter((field) => STATS.includes(field))).toEqual([]);
      if (scope !== "" && !scope.includes("user.info.basic")) expect(fields).not.toContain("display_name");
    }
    expect(asked[ALL]!.toSorted()).toEqual(["display_name", ...STATS].toSorted());
  });

  it("keeps good numbers for ten minutes, and shares one read between people arriving together", async () => {
    vi.resetModules();
    const { readTikTok } = await import("./tiktok");
    const both = await Promise.all([readTikTok(), readTikTok()]);
    expect(both[0]).toEqual(both[1]);
    await readTikTok();
    expect(request).toHaveBeenCalledTimes(2);
    vi.setSystemTime(new Date("2027-01-02T12:10:01Z"));
    await readTikTok();
    expect(paths().slice(2)).toEqual(["/v2/user/info/", "/v2/video/list/"]);
  });

  it("ignores a test address that isn't this machine", async () => {
    vi.stubEnv("TIKTOK_BASE_URL", "https://stand-in.example.test");
    await read();
    expect(new URL(request.mock.calls[0]![0]).origin).toBe("https://open.tiktokapis.com");
  });
});

describe("keeping the sign-in", () => {
  it("saves each replacement refresh token and uses it next time", async () => {
    later();
    await read();
    later();
    expect(await read()).toMatchObject({ ok: true });
    expect(grants()).toEqual(["refresh-1", "refresh-2"]);
  });

  it("uses the saved access token while it lasts", async () => {
    await read();
    await read();
    expect(grants()).toEqual([]);
  });

  it("gets a new token once when TikTok refuses a saved one early", async () => {
    tiktok.mockImplementationOnce(() => refusal("access_token_invalid"));
    expect(await read()).toMatchObject({ ok: true });
    expect(serial).toBe(2);
    tiktok.mockImplementation((url, options) => (url.pathname.endsWith("/token/") ? normally(url, options) : refusal("access_token_invalid")));
    expect(await read()).toEqual({ ok: false, problem: "expired" });
    expect(serial).toBe(3);
  });

  it("keeps the replacement when TikTok leaves out how long it lasts", async () => {
    later();
    tiktok.mockImplementationOnce(() => {
      serial = 2;
      refresh = "refresh-2";
      return answer({ access_token: "access-2", refresh_token: "refresh-2", scope: ALL });
    });
    expect(await read()).toMatchObject({ ok: true });
    expect(await read()).toMatchObject({ ok: true });
    expect(grants()).toEqual(["refresh-1", "refresh-2"]);
  });

  it("uses one database connection at a time, and survives losing it while waiting on TikTok", async () => {
    vi.resetModules();
    const { tiktokAccess, tiktokApp } = await import("./tiktok-connection");
    later();
    let open = 0;
    let most = 0;
    connect.mockImplementation(async () => {
      most = Math.max(most, ++open);
      return client;
    });
    release.mockImplementation(() => void (open -= 1));
    const lost = new Error("connection ended");
    request.mockImplementationOnce(async (url, options) => {
      expect(listeners.size).toBe(1);
      for (const listener of listeners) listener(lost);
      return tiktok(new URL(url), options);
    });
    await Promise.all([1, 2, 3].map(() => tiktokAccess(tiktokApp()!)));
    expect(most).toBe(1);
    expect(grants()).toEqual(["refresh-1"]);
    expect(release.mock.calls[0]).toEqual([lost]);
    expect(listeners.size).toBe(0);
  });

  it("locks the row before using the refresh token, and limits each wait so the longer ones outlast the shorter", async () => {
    later();
    request.mockImplementationOnce(async (url, options) => {
      const asked = query.mock.calls.map(([sql]) => sql);
      expect(asked.at(-1)).toMatch(/^SELECT .* FROM tiktok_connection WHERE id = 1 FOR UPDATE$/);
      const limit = (name: string) => Number(asked.find((sql) => sql.startsWith(`SET LOCAL ${name} = `))?.split(" = ")[1]);
      const tiktokMs = timeout.mock.calls.at(-1)![0];
      // A server that stopped mid-refresh is cut off before anyone waiting for the row gives up.
      expect(limit("idle_in_transaction_session_timeout")).toBeGreaterThan(tiktokMs);
      expect(limit("lock_timeout")).toBeGreaterThan(limit("idle_in_transaction_session_timeout"));
      expect(limit("lock_timeout")).toBeLessThan(20_000);
      return tiktok(new URL(url), options);
    });
    const timeout = vi.spyOn(AbortSignal, "timeout");
    expect(await read()).toMatchObject({ ok: true });
    expect(grants()).toEqual(["refresh-1"]);
    timeout.mockRestore();
  });

  it("gives up on a database that never answers, so whoever is waiting behind it gets a turn", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.resetModules();
    const { disconnectTikTok, tiktokAccess, tiktokApp } = await import("./tiktok-connection");
    query.mockReturnValueOnce(new Promise(() => {}));
    const hung = expect(tiktokAccess(tiktokApp()!)).rejects.toThrow("took too long");
    const waiting = disconnectTikTok();
    await vi.advanceTimersByTimeAsync(39_000);
    expect(connect).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    await hung;
    expect(await waiting).toBe("disconnected");
    // The connection that never answered is closed, not handed back for someone else to use.
    expect(release.mock.calls[0]![0]).toBeInstanceOf(Error);
    expect(listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("hands back a connection that arrives after it gave up", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.resetModules();
    const { tiktokAccess, tiktokApp } = await import("./tiktok-connection");
    let arrive: (value: typeof client) => void = () => {};
    connect.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
    const late = expect(tiktokAccess(tiktokApp()!)).rejects.toThrow("took too long");
    await vi.advanceTimersByTimeAsync(41_000);
    await late;
    arrive(client);
    await vi.advanceTimersByTimeAsync(0);
    expect(release.mock.calls).toEqual([[]]);
    expect(query).not.toHaveBeenCalled();
  });

  it("asks the owner to connect again when the app's secret has changed", async () => {
    vi.stubEnv("TIKTOK_CLIENT_SECRET", "another-made-up-secret");
    expect(await read()).toEqual({ ok: false, problem: "expired" });
    expect(request).not.toHaveBeenCalled();
  });

  it("says the connection has expired when TikTok refuses the refresh token, and leaves what was saved", async () => {
    const saved = { ...row };
    refresh = "something-else";
    later();
    expect(await read()).toEqual({ ok: false, problem: "expired" });
    expect(row).toEqual(saved);
    expect(release).toHaveBeenCalledTimes(1);
  });
});

describe("when something is wrong", () => {
  it("gives a plain problem for a limit, an outage, a broken answer, refused app details and a database problem", async () => {
    later();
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
    request.mockRejectedValueOnce(new Error("failed with refresh-1"));
    expect(await problem()).toBe("unavailable");
    connect.mockRejectedValueOnce(new Error("failed with refresh-1"));
    expect(await problem()).toBe("unavailable");
  });

  it("keeps a database problem to itself, even before TikTok is asked", async () => {
    query.mockRejectedValueOnce(new Error("relation does not exist"));
    expect(await read()).toEqual({ ok: false, problem: "unavailable" });
    expect(request).not.toHaveBeenCalled();
  });

  it("never logs a token, the secret or TikTok's message", async () => {
    later();
    request.mockRejectedValueOnce(new Error("failed with refresh-1"));
    await read();
    refresh = "something-else";
    await read();
    refresh = "refresh-1";
    tiktok.mockImplementation((url, options) => (url.pathname.endsWith("/token/") ? normally(url, options) : refusal("internal_error", 500)));
    await read();
    expect(log).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/made-up|access-|refresh-|detail/);
  });
});
