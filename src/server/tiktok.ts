import "server-only";

import { TIKTOK_SCOPES, TIKTOK_TOTALS, TIKTOK_VIDEOS, TIKTOK_VIDEO_COUNTS, errorCode, problemFor, readUser, readVideos, type TikTokProblem, type TikTokSummary } from "@/domain/tiktok";

import { requireMarketing } from "./auth";
import { TikTokError, ask, tiktokAccess, tiktokApp, tiktokConnection, type TikTokApp } from "./tiktok-connection";

/**
 * Reads the shop's own TikTok account totals and newest public videos (TikTok's Display API). Read only: nothing
 * here posts, replies or changes anything on TikTok. Setup and limits: docs/TIKTOK.md.
 *
 * Needs TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET, and the owner to connect the account at /admin/marketing/tiktok.
 */

const KEEP_MS = 10 * 60_000;

export type TikTokResult = { ok: true; summary: TikTokSummary } | { ok: false; problem: TikTokProblem; name?: string | null };

/** The last answer, kept in this server's memory only. The numbers are never written to the database. */
let kept: { id: string; until: number; result: TikTokResult } | null = null;
/** People opening the page at the same moment share one read, so it holds one database connection at most. */
let reading: { id: string; result: Promise<TikTokResult> } | null = null;

async function get(token: string, method: "GET" | "POST", path: string, fields: string[], body?: object): Promise<unknown> {
  const answer = await ask(`${path}?${new URLSearchParams({ fields: fields.join(",") })}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const code = errorCode(answer.body);
  if (answer.status !== 200 || code !== "ok") {
    // The name only: TikTok's own message can carry details of the account.
    console.error(`TikTok refused a request: status ${answer.status}, code ${code ?? "none"}`);
    throw new TikTokError(problemFor(answer.status, code));
  }
  return answer.body;
}

/** One part of the numbers, or null when TikTok hasn't allowed that part. */
async function part<T>(allowed: boolean, read: () => Promise<T | null>): Promise<T | null> {
  if (!allowed) return null;
  try {
    const found = await read();
    if (found === null) throw new TikTokError("unavailable");
    return found;
  } catch (error) {
    if (error instanceof TikTokError && error.problem === "approval") return null;
    throw error;
  }
}

async function numbers({ token, scopes }: { token: string; scopes: string[] }): Promise<TikTokSummary> {
  // With no list of what was agreed to, ask, and let TikTok refuse.
  const may = (scope: string) => scopes.length === 0 || scopes.includes(scope);
  const name = may(TIKTOK_SCOPES.name) ? ["display_name"] : [];
  const account = (fields: string[]) => async () => readUser(await get(token, "GET", "/v2/user/info/", fields));
  const user = await part(may(TIKTOK_SCOPES.totals), account([...name, ...TIKTOK_TOTALS.map((total) => total.name)]));
  // The name shows the owner which account is connected, so it is read even when the totals aren't allowed. It is only
  // a label then: without it the videos still show. A token that stopped working still has to be replaced.
  const label = async () => {
    try {
      return await part(name.length > 0, account(name));
    } catch (error) {
      if (error instanceof TikTokError && error.problem !== "expired") return null;
      throw error;
    }
  };
  const newest = part(may(TIKTOK_SCOPES.videos), async () =>
    readVideos(await get(token, "POST", "/v2/video/list/", ["id", "title", "video_description", "create_time", "share_url", ...TIKTOK_VIDEO_COUNTS.map(({ name }) => name)], { max_count: TIKTOK_VIDEOS })),
  );
  const [named, videos] = await Promise.all([user ?? label(), newest]);
  return { name: named?.name ?? null, totals: user?.totals ?? null, videos };
}

const shown = (summary: TikTokSummary): TikTokResult => (summary.totals === null && summary.videos === null ? { ok: false, problem: "approval", name: summary.name } : { ok: true, summary });

async function load(app: TikTokApp): Promise<TikTokResult> {
  try {
    const access = await tiktokAccess(app);
    try {
      return shown(await numbers(access));
    } catch (error) {
      if (!(error instanceof TikTokError) || error.problem !== "expired") throw error;
      // The token can stop working early. Get a new one and try once more.
      return shown(await numbers(await tiktokAccess(app, access.token)));
    }
  } catch (error) {
    if (error instanceof TikTokError) return { ok: false, problem: error.problem };
    console.error("TikTok's saved connection could not be used");
    return { ok: false, problem: "unavailable" };
  }
}

/** The account's numbers, or why there are none. Never throws for a problem on TikTok's side. */
export async function readTikTok(): Promise<TikTokResult> {
  await requireMarketing();
  const app = tiktokApp();
  let connection: Awaited<ReturnType<typeof tiktokConnection>> = null;
  try {
    if (app !== null) connection = await tiktokConnection();
  } catch {
    // The video board has its own data, so this must not take the page down.
    console.error("TikTok's saved connection could not be read");
    return { ok: false, problem: "unavailable" };
  }
  if (app === null || connection === null) return { ok: false, problem: "not-connected" };
  // Connecting again makes a new id, so one account's numbers are never shown for another.
  const id = `${app.key} ${connection.connectedAt.getTime()}`;
  if (kept !== null && kept.id === id && kept.until > Date.now()) return kept.result;
  if (reading?.id !== id) {
    const started = {
      id,
      result: load(app).finally(() => {
        if (reading === started) reading = null;
      }),
    };
    reading = started;
  }
  const result = await reading.result;
  // A limit is kept too, so reloading the page doesn't add to it.
  if (result.ok || result.problem === "busy") kept = { id, until: Date.now() + KEEP_MS, result };
  return result;
}
