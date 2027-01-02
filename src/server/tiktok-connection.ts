import "server-only";

import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";

import { errorCode, readTokens, signInProblemFor, type TikTokProblem } from "@/domain/tiktok";

import { pool } from "./db";

/**
 * Keeps the shop's TikTok sign-in working. Only tiktok.ts uses this, after checking who is asking.
 *
 * TikTok's access token lasts about two hours. Each refresh also replaces the refresh token, and the old one
 * stops working, so the newest has to be saved: a fixed value in the environment would work once.
 * TIKTOK_REFRESH_TOKEN is only the first one. The tokens are saved encrypted with a key made from
 * TIKTOK_CLIENT_SECRET, so a copy of the database alone doesn't give access.
 */

const TIMEOUT_MS = 8_000;
/** Refresh a little early, so a token doesn't run out between two requests. */
const EARLY_MS = 5 * 60_000;

export interface TikTokApp {
  key: string;
  secret: string;
  firstRefreshToken: string;
}

export class TikTokError extends Error {
  constructor(readonly problem: TikTokProblem) {
    super(`TikTok request failed: ${problem}`);
  }
}

/** TikTok's address. TIKTOK_BASE_URL is for tests, and only works for this machine. */
function address(path: string): string {
  const test = process.env.TIKTOK_BASE_URL;
  const base = test && URL.canParse(test) && new URL(test).hostname === "127.0.0.1" ? test.replace(/\/+$/, "") : "https://open.tiktokapis.com";
  return `${base}${path}`;
}

/** Sends one request. The answer comes back whatever TikTok said, and only no answer at all is an error here. */
export async function ask(path: string, options: { method: "GET" | "POST"; headers: Record<string, string>; body?: string }): Promise<{ status: number; body: unknown }> {
  try {
    const response = await fetch(address(path), { ...options, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
    return { status: response.status, body: await response.json().catch(() => null) };
  } catch {
    console.error("TikTok could not be reached");
    throw new TikTokError("unavailable");
  }
}

const keyFor = (app: TikTokApp) => Buffer.from(hkdfSync("sha256", app.secret, "", "tiktok-connection", 32));

function seal(app: TikTokApp, tokens: { access: string; refresh: string }): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(app), iv);
  const sealed = Buffer.concat([cipher.update(JSON.stringify(tokens), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString("base64");
}

/** Null when it can't be opened, such as after the app's secret changed. */
function open(app: TikTokApp, saved: string): { access: string; refresh: string } | null {
  try {
    const bytes = Buffer.from(saved, "base64");
    const decipher = createDecipheriv("aes-256-gcm", keyFor(app), bytes.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8"));
  } catch {
    return null;
  }
}

interface Row {
  first_token_hash: string;
  tokens: string | null;
  scopes: string[];
  access_until: Date | null;
}

/**
 * A working access token and what it may read. Pass the token TikTok just refused to get a new one.
 * The row stays locked while refreshing, so two servers can't use the same refresh token at once.
 */
export async function tiktokAccess(app: TikTokApp, refused?: string): Promise<{ token: string; scopes: string[] }> {
  const hash = createHash("sha256").update(`${app.key}:${app.firstRefreshToken}`).digest("hex");
  const client = await (await pool()).connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '10s'");
    await client.query("INSERT INTO tiktok_connection (id, first_token_hash) VALUES (1, $1) ON CONFLICT (id) DO NOTHING", [hash]);
    const row = (await client.query<Row>("SELECT first_token_hash, tokens, scopes, access_until FROM tiktok_connection WHERE id = 1 FOR UPDATE")).rows[0];
    // A different first token means the owner connected again, so what was saved before no longer counts.
    const saved = row?.tokens && row.first_token_hash === hash ? open(app, row.tokens) : null;
    if (row && saved && saved.access !== refused && row.access_until && row.access_until.getTime() > Date.now() + EARLY_MS) {
      await client.query("COMMIT");
      return { token: saved.access, scopes: row.scopes };
    }
    const used = saved?.refresh ?? app.firstRefreshToken;
    const { status, body } = await ask("/v2/oauth/token/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_key: app.key, client_secret: app.secret, grant_type: "refresh_token", refresh_token: used }).toString(),
    });
    const tokens = readTokens(body);
    if (status !== 200 || tokens === null) {
      const code = errorCode(body);
      console.error(`TikTok refused to sign in: status ${status}, code ${code ?? "none"}`);
      throw new TikTokError(signInProblemFor(status, code));
    }
    await client.query("UPDATE tiktok_connection SET first_token_hash = $1, tokens = $2, scopes = $3, access_until = $4, updated_at = now() WHERE id = 1", [
      hash,
      seal(app, { access: tokens.access, refresh: tokens.refresh ?? used }),
      tokens.scopes,
      new Date(Date.now() + tokens.seconds * 1000),
    ]);
    await client.query("COMMIT");
    return { token: tokens.access, scopes: tokens.scopes };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
