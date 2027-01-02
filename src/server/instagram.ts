import "server-only";

import { INSTAGRAM_DAYS, INSTAGRAM_METRICS, errorCode, isAccountId, problemFor, readProfile, readProfiles, readTotals, type InstagramProblem, type InstagramProfile, type InstagramSummary } from "@/domain/instagram";

import { requireMarketing } from "./auth";

/**
 * Reads the shop's own Instagram account totals (Instagram API with Unified Login). Read only: nothing here
 * posts, replies or changes anything on Instagram. Setup: docs/INSTAGRAM.md.
 *
 * Needs INSTAGRAM_ACCESS_TOKEN. It is sent from the server only, in a header so it stays out of addresses
 * and logs. INSTAGRAM_ACCOUNT_ID is optional: without it, Meta is asked which account the token is for.
 * INSTAGRAM_BASE_URL exists for tests only.
 */

const API_VERSION = "v27.0";
const TIMEOUT_MS = 8_000;
/** Meta's figures can be two days behind, so asking on every page load gains nothing. */
const KEEP_MS = 10 * 60_000;

export type InstagramResult = { ok: true; summary: InstagramSummary } | { ok: false; problem: InstagramProblem };

/** The last answer, kept in this server's memory only. Never written to the database. */
let kept: { token: string; accountId: string; until: number; result: InstagramResult } | null = null;

class InstagramError extends Error {
  constructor(readonly problem: InstagramProblem) {
    super(`Instagram request failed: ${problem}`);
  }
}

async function get(token: string, path: string, params: Record<string, string>): Promise<unknown> {
  const base = (process.env.INSTAGRAM_BASE_URL ?? "https://graph.facebook.com").replace(/\/+$/, "");
  let response: Response;
  let body: unknown;
  try {
    response = await fetch(`${base}/${API_VERSION}/${path}?${new URLSearchParams(params)}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    body = await response.json().catch(() => null);
  } catch {
    console.error("Instagram could not be reached");
    throw new InstagramError("unavailable");
  }
  const code = errorCode(body);
  if (!response.ok || code !== null) {
    // Numbers only: Meta's own message can carry details of the account or token.
    console.error(`Instagram refused a request: status ${response.status}, code ${code ?? "none"}`);
    throw new InstagramError(problemFor(response.status, code));
  }
  return body;
}

const FIELDS = "id,username,followers_count";

async function account(token: string, accountId: string): Promise<InstagramProfile> {
  if (accountId === "") {
    const found = readProfiles(await get(token, "me/assigned_instagram_accounts", { fields: FIELDS }));
    // None, or several: picking one could show the wrong account's numbers.
    if (found !== null && found.length !== 1) throw new InstagramError("no-account");
    const only = found?.[0];
    if (!only) throw new InstagramError("unavailable");
    return only;
  }
  if (!isAccountId(accountId)) throw new InstagramError("no-account");
  const profile = readProfile(await get(token, accountId, { fields: FIELDS }));
  if (profile === null) throw new InstagramError("unavailable");
  return profile;
}

async function load(token: string, accountId: string): Promise<InstagramResult> {
  try {
    const profile = await account(token, accountId);
    const until = Math.floor(Date.now() / 1000);
    const totals = readTotals(
      await get(token, `${profile.id}/insights`, {
        metric: INSTAGRAM_METRICS.map((metric) => metric.name).join(","),
        period: "day",
        metric_type: "total_value",
        since: String(until - INSTAGRAM_DAYS * 86_400),
        until: String(until),
      }),
    );
    if (totals === null) throw new InstagramError("unavailable");
    return { ok: true, summary: { username: profile.username, followers: profile.followers, totals } };
  } catch (error) {
    return { ok: false, problem: error instanceof InstagramError ? error.problem : "unavailable" };
  }
}

/** The account's totals, or why there are none. Never throws for a problem on Instagram's side. */
export async function readInstagram(): Promise<InstagramResult> {
  await requireMarketing();
  const token = process.env.INSTAGRAM_ACCESS_TOKEN?.trim();
  if (!token) return { ok: false, problem: "not-connected" };
  const accountId = process.env.INSTAGRAM_ACCOUNT_ID?.trim() ?? "";
  if (kept !== null && kept.token === token && kept.accountId === accountId && kept.until > Date.now()) return kept.result;
  const result = await load(token, accountId);
  // A limit is kept too, so reloading the page doesn't add to it.
  if (result.ok || result.problem === "busy") kept = { token, accountId, until: Date.now() + KEEP_MS, result };
  return result;
}
