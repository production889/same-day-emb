import "server-only";

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

import { parseAccountBalances, parseProfitAndLoss, type AccountBalance, type ProfitAndLoss } from "@/domain/quickbooks-report";

import { pool } from "./db";
import { siteUrl } from "./site-url";

/**
 * Read-only link to the business's QuickBooks Online company, for the Finance tab.
 *
 * The owner makes an app at developer.intuit.com and sets QUICKBOOKS_CLIENT_ID and QUICKBOOKS_CLIENT_SECRET.
 * Then the owner (or a co-owner) presses Connect QuickBooks once: Intuit asks them to sign in and allow it,
 * and sends them back to /admin/finance/quickbooks/callback. The tokens are kept in the database, encrypted
 * with a key made from the client secret, so changing the secret means connecting again.
 *
 * This file only reads reports and account balances. Nothing here writes to QuickBooks.
 */

const AUTHORIZE_URL = "https://appcenter.intuit.com/connect/oauth2";
const SCOPE = "com.intuit.quickbooks.accounting";
const MINOR_VERSION = "75";
const TIMEOUT_MS = 15_000;
/** Refresh a little before the hour is up, so a page load never uses a token that expires mid-request. */
const REFRESH_EARLY_MS = 5 * 60_000;

export const QUICKBOOKS_CALLBACK_PATH = "/admin/finance/quickbooks/callback";

const tokenUrl = () => process.env.QUICKBOOKS_TOKEN_URL ?? "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
const revokeUrl = () => process.env.QUICKBOOKS_REVOKE_URL ?? "https://developer.api.intuit.com/v2/oauth2/tokens/revoke";
/** Production by default. A sandbox company uses https://sandbox-quickbooks.api.intuit.com. */
const apiBaseUrl = () => (process.env.QUICKBOOKS_BASE_URL ?? "https://quickbooks.api.intuit.com").replace(/\/+$/, "");

export class QuickBooksError extends Error {
  constructor(
    message: string,
    /** True when the connection is gone (revoked or expired) and someone has to press Connect again. */
    readonly needsReconnect = false,
  ) {
    super(message);
    this.name = "QuickBooksError";
  }
}

interface Credentials {
  clientId: string;
  clientSecret: string;
}

function credentials(): Credentials | null {
  const clientId = process.env.QUICKBOOKS_CLIENT_ID?.trim();
  const clientSecret = process.env.QUICKBOOKS_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function isQuickBooksConfigured(): boolean {
  return credentials() !== null;
}

function requireCredentials(): Credentials {
  const found = credentials();
  if (!found) throw new QuickBooksError("QUICKBOOKS_CLIENT_ID and QUICKBOOKS_CLIENT_SECRET are not set.");
  return found;
}

export function quickBooksRedirectUri(): string {
  return `${siteUrl()}${QUICKBOOKS_CALLBACK_PATH}`;
}

/** Where the Connect button sends the browser. `state` must come back unchanged to the callback. */
export function quickBooksAuthorizeUrl(state: string): string {
  const { clientId } = requireCredentials();
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", SCOPE);
  url.searchParams.set("redirect_uri", quickBooksRedirectUri());
  url.searchParams.set("state", state);
  return url.toString();
}

// ---- Token encryption ------------------------------------------------------------------------

function tokenKey(): Buffer {
  const { clientSecret } = requireCredentials();
  return Buffer.from(hkdfSync("sha256", clientSecret, "sde-quickbooks", "token-encryption-v1", 32));
}

function seal(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", tokenKey(), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

function open(sealed: string): string {
  const [version, iv, tag, body] = sealed.split(".");
  if (version !== "v1" || !iv || !tag || !body) throw new QuickBooksError("The saved QuickBooks connection can't be read. Connect again.", true);
  try {
    const decipher = createDecipheriv("aes-256-gcm", tokenKey(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    // The client secret changed since the tokens were saved.
    throw new QuickBooksError("The saved QuickBooks connection can't be read. Connect again.", true);
  }
}

// ---- Tokens ----------------------------------------------------------------------------------

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  x_refresh_token_expires_in?: number;
}

async function requestTokens(body: URLSearchParams): Promise<TokenResponse> {
  const { clientId, clientSecret } = requireCredentials();
  let response: Response;
  try {
    response = await fetch(tokenUrl(), {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new QuickBooksError("QuickBooks didn't answer. Try again in a minute.");
  }
  const data = (await response.json().catch(() => null)) as Partial<TokenResponse> & { error?: string } | null;
  if (!response.ok || !data?.access_token || !data.refresh_token || typeof data.expires_in !== "number") {
    // invalid_grant: the refresh token was revoked, expired, or already used.
    throw new QuickBooksError("QuickBooks refused the connection. Connect again.", data?.error === "invalid_grant" || response.status === 400 || response.status === 401);
  }
  return data as TokenResponse;
}

const expiresAt = (seconds: number | undefined) => (typeof seconds === "number" ? new Date(Date.now() + seconds * 1000) : null);

export interface QuickBooksConnection {
  realmId: string;
  companyName: string | null;
  connectedBy: string | null;
  connectedAt: string;
}

export async function getQuickBooksConnection(): Promise<QuickBooksConnection | null> {
  const result = await (await pool()).query<{ realm_id: string; company_name: string | null; connected_by: string | null; connected_at: Date }>(
    "SELECT realm_id, company_name, connected_by, connected_at FROM quickbooks_connection WHERE id = 1",
  );
  const row = result.rows[0];
  return row ? { realmId: row.realm_id, companyName: row.company_name, connectedBy: row.connected_by, connectedAt: row.connected_at.toISOString() } : null;
}

/** Finishes Connect: trades the one-time code for tokens and saves them, replacing any earlier connection. */
export async function completeQuickBooksConnection(code: string, realmId: string, connectedBy: string): Promise<void> {
  const tokens = await requestTokens(new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: quickBooksRedirectUri() }));
  await (await pool()).query(
    `INSERT INTO quickbooks_connection (id, realm_id, access_token, access_expires_at, refresh_token, refresh_expires_at, connected_by, connected_at, updated_at)
     VALUES (1, $1, $2, $3, $4, $5, $6, now(), now())
     ON CONFLICT (id) DO UPDATE SET realm_id = $1, company_name = NULL, access_token = $2, access_expires_at = $3, refresh_token = $4,
       refresh_expires_at = $5, connected_by = $6, connected_at = now(), updated_at = now()`,
    [realmId, seal(tokens.access_token), expiresAt(tokens.expires_in), seal(tokens.refresh_token), expiresAt(tokens.x_refresh_token_expires_in), connectedBy],
  );
  try {
    const info = (await quickBooksGet(`/companyinfo/${encodeURIComponent(realmId)}`)) as { CompanyInfo?: { CompanyName?: unknown } };
    const name = typeof info.CompanyInfo?.CompanyName === "string" ? info.CompanyInfo.CompanyName : null;
    if (name) await (await pool()).query("UPDATE quickbooks_connection SET company_name = $1 WHERE id = 1", [name]);
  } catch {
    // The name is only a label; the connection works without it.
  }
}

/** Forgets the connection here and asks Intuit to cancel the tokens. QuickBooks itself is not touched. */
export async function disconnectQuickBooks(): Promise<void> {
  const database = await pool();
  const result = await database.query<{ refresh_token: string }>("DELETE FROM quickbooks_connection WHERE id = 1 RETURNING refresh_token");
  const sealed = result.rows[0]?.refresh_token;
  if (!sealed || !credentials()) return;
  try {
    const { clientId, clientSecret } = requireCredentials();
    await fetch(revokeUrl(), {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ token: open(sealed) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    // Already forgotten here. An unrevoked token expires on its own and can be removed in QuickBooks under Apps.
  }
}

/** A valid access token, refreshing it (one request at a time, under a row lock) when it is about to expire. */
async function accessToken(): Promise<{ token: string; realmId: string }> {
  const client = await (await pool()).connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ realm_id: string; access_token: string; access_expires_at: Date; refresh_token: string }>(
      "SELECT realm_id, access_token, access_expires_at, refresh_token FROM quickbooks_connection WHERE id = 1 FOR UPDATE",
    );
    const row = result.rows[0];
    if (!row) {
      await client.query("ROLLBACK");
      throw new QuickBooksError("QuickBooks isn't connected.", true);
    }
    if (row.access_expires_at.getTime() - Date.now() > REFRESH_EARLY_MS) {
      await client.query("COMMIT");
      return { token: open(row.access_token), realmId: row.realm_id };
    }
    const tokens = await requestTokens(new URLSearchParams({ grant_type: "refresh_token", refresh_token: open(row.refresh_token) }));
    await client.query(
      `UPDATE quickbooks_connection SET access_token = $1, access_expires_at = $2, refresh_token = $3,
         refresh_expires_at = COALESCE($4, refresh_expires_at), updated_at = now() WHERE id = 1`,
      [seal(tokens.access_token), expiresAt(tokens.expires_in), seal(tokens.refresh_token), expiresAt(tokens.x_refresh_token_expires_in)],
    );
    await client.query("COMMIT");
    return { token: tokens.access_token, realmId: row.realm_id };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** GET a path under /v3/company/{realmId}. Read only. */
async function quickBooksGet(path: string, params: Record<string, string> = {}): Promise<unknown> {
  const { token, realmId } = await accessToken();
  const url = new URL(`${apiBaseUrl()}/v3/company/${encodeURIComponent(realmId)}${path}`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  url.searchParams.set("minorversion", MINOR_VERSION);
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new QuickBooksError("QuickBooks didn't answer. Try again in a minute.");
  }
  if (response.status === 401 || response.status === 403) throw new QuickBooksError("QuickBooks turned the request down. Connect again.", true);
  if (!response.ok) throw new QuickBooksError(`QuickBooks answered with an error (${response.status}). Try again in a minute.`);
  return response.json();
}

// ---- What the Finance tab reads ---------------------------------------------------------------

export interface FinanceSnapshot {
  pnl: ProfitAndLoss;
  accounts: AccountBalance[];
}

/** Profit and loss by month for the range, and today's bank and card balances. */
export async function getFinanceSnapshot(start: string, end: string): Promise<FinanceSnapshot> {
  const [report, accounts] = await Promise.all([
    quickBooksGet("/reports/ProfitAndLoss", { start_date: start, end_date: end, summarize_column_by: "Month" }),
    quickBooksGet("/query", { query: "select * from Account where AccountType in ('Bank', 'Credit Card') maxresults 200" }),
  ]);
  return { pnl: parseProfitAndLoss(report), accounts: parseAccountBalances(accounts) };
}
