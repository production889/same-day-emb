import "server-only";

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

import { TIKTOK_PERMISSIONS, errorCode, readTokens, signInProblemFor, type TikTokProblem, type TikTokTokens } from "@/domain/tiktok";

import { pool } from "./db";
import { siteUrl } from "./site-url";

/**
 * Connects the shop's TikTok account and keeps the sign-in working. These functions don't check who is asking:
 * tiktok.ts and the owner's connection page do that first.
 *
 * TikTok's access token lasts about two hours. Each refresh also replaces the refresh token, and the old one
 * stops working, so the newest has to be saved. The tokens are encrypted with a key made from
 * TIKTOK_CLIENT_SECRET, so a copy of the database alone doesn't give access.
 */

const TIMEOUT_MS = 8_000;
/** Refresh a little early, so a token doesn't run out between two requests. */
const EARLY_MS = 5 * 60_000;

export interface TikTokApp {
  key: string;
  secret: string;
}

/** The shop's app on TikTok, or null until both settings are there. */
export function tiktokApp(): TikTokApp | null {
  const key = process.env.TIKTOK_CLIENT_KEY?.trim();
  const secret = process.env.TIKTOK_CLIENT_SECRET?.trim();
  return key && secret ? { key, secret } : null;
}

export class TikTokError extends Error {
  constructor(readonly problem: TikTokProblem) {
    super(`TikTok request failed: ${problem}`);
  }
}

/** TikTok's address. TIKTOK_BASE_URL is for tests, and only works for this machine. */
function address(path: string, site = "https://open.tiktokapis.com"): string {
  const test = process.env.TIKTOK_BASE_URL;
  return `${test && URL.canParse(test) && new URL(test).hostname === "127.0.0.1" ? test.replace(/\/+$/, "") : site}${path}`;
}

/** Where TikTok sends the owner back. It has to match the address registered in the app exactly. */
export const tiktokReturnUrl = () => `${siteUrl()}/admin/marketing/tiktok/return`;

/** TikTok's own page, where the owner agrees to the read-only permissions. `state` proves the sign-in began here. */
export function tiktokSignInUrl(app: TikTokApp, state: string): string {
  const scope = TIKTOK_PERMISSIONS.map((permission) => permission.scope).join(",");
  return `${address("/v2/auth/authorize/", "https://www.tiktok.com")}?${new URLSearchParams({ client_key: app.key, response_type: "code", scope, redirect_uri: tiktokReturnUrl(), state })}`;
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
  tokens: string;
  scopes: string[];
  access_until: Date;
}

/** Asks TikTok for tokens, with either the owner's one-time code or the newest refresh token. */
async function signIn(app: TikTokApp, grant: Record<string, string>): Promise<TikTokTokens> {
  const { status, body } = await ask("/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_key: app.key, client_secret: app.secret, ...grant }).toString(),
  });
  const tokens = readTokens(body);
  if (status === 200 && tokens !== null) return tokens;
  const code = errorCode(body);
  console.error(`TikTok refused to sign in: status ${status}, code ${code ?? "none"}`);
  throw new TikTokError(signInProblemFor(status, code));
}

const until = (tokens: TikTokTokens) => new Date(Date.now() + tokens.seconds * 1000);

/** When it was connected and what was agreed to. Null while it isn't connected. No request to TikTok. */
export async function tiktokConnection(): Promise<{ connectedAt: Date; scopes: string[] } | null> {
  const row = (await (await pool()).query<{ connected_at: Date; scopes: string[] }>("SELECT connected_at, scopes FROM tiktok_connection WHERE id = 1")).rows[0];
  return row ? { connectedAt: row.connected_at, scopes: row.scopes } : null;
}

/** Finishes the owner's sign-in with the one-time code TikTok sent back. Replaces any earlier connection. */
export async function connectTikTok(app: TikTokApp, code: string): Promise<void> {
  const tokens = await signIn(app, { grant_type: "authorization_code", code, redirect_uri: tiktokReturnUrl() });
  // Without a refresh token it would stop working within hours.
  if (tokens.refresh === null) throw new TikTokError("unavailable");
  await (await pool()).query(
    `INSERT INTO tiktok_connection (id, tokens, scopes, access_until) VALUES (1, $1, $2, $3)
     ON CONFLICT (id) DO UPDATE SET tokens = EXCLUDED.tokens, scopes = EXCLUDED.scopes, access_until = EXCLUDED.access_until, connected_at = now(), updated_at = now()`,
    [seal(app, { access: tokens.access, refresh: tokens.refresh }), tokens.scopes, until(tokens)],
  );
}

/** Ends the connection at TikTok and forgets the tokens. False when TikTok didn't confirm; they are forgotten anyway. */
export async function disconnectTikTok(): Promise<boolean> {
  const app = tiktokApp();
  let confirmed = false;
  try {
    if (app !== null) {
      const { token } = await tiktokAccess(app);
      const { status, body } = await ask("/v2/oauth/revoke/", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_key: app.key, client_secret: app.secret, token }).toString(),
      });
      const code = errorCode(body);
      confirmed = status === 200 && (code === null || code === "ok");
      if (!confirmed) console.error(`TikTok refused to disconnect: status ${status}, code ${code ?? "none"}`);
    }
  } catch (error) {
    if (!(error instanceof TikTokError)) throw error;
  }
  await (await pool()).query("DELETE FROM tiktok_connection WHERE id = 1");
  return confirmed;
}

/**
 * A working access token and what it may read. Pass the token TikTok just refused to get a new one.
 * The row stays locked while refreshing, so two servers can't use the same refresh token at once.
 */
export async function tiktokAccess(app: TikTokApp, refused?: string): Promise<{ token: string; scopes: string[] }> {
  const client = await (await pool()).connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '10s'");
    const row = (await client.query<Row>("SELECT tokens, scopes, access_until FROM tiktok_connection WHERE id = 1 FOR UPDATE")).rows[0];
    if (!row) throw new TikTokError("not-connected");
    const saved = open(app, row.tokens);
    // The app's secret changed, so what was saved can't be read any more.
    if (saved === null) throw new TikTokError("expired");
    if (saved.access !== refused && row.access_until.getTime() > Date.now() + EARLY_MS) {
      await client.query("COMMIT");
      return { token: saved.access, scopes: row.scopes };
    }
    const tokens = await signIn(app, { grant_type: "refresh_token", refresh_token: saved.refresh });
    await client.query("UPDATE tiktok_connection SET tokens = $1, scopes = $2, access_until = $3, updated_at = now() WHERE id = 1", [
      seal(app, { access: tokens.access, refresh: tokens.refresh ?? saved.refresh }),
      tokens.scopes,
      until(tokens),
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
