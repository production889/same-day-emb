import "server-only";

import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

import { pool } from "../db";
import { siteUrl } from "../site-url";
import { ALL_SCOPES, parseScopes, type Scope } from "./scopes";

/**
 * A small OAuth 2.1 authorization server for the owner's AI assistants, as the MCP authorization spec
 * asks (modelcontextprotocol.io/specification/2025-11-25/basic/authorization, read 2026-12-07):
 * dynamic client registration (RFC 7591), authorization code with PKCE S256 only, resource indicators
 * (RFC 8707), refresh tokens that rotate, and revocation. Tokens are random and stored only as hashes.
 */

export const ACCESS_TOKEN_SECONDS = 3600;
export const REFRESH_TOKEN_DAYS = 30;
const CODE_SECONDS = 300;

export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const token = (prefix: string) => `${prefix}_${randomBytes(32).toString("base64url")}`;

export function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** The resources a token may be used for: the MCP endpoint and the REST API, on this site. */
export function ourResources(): string[] {
  const site = siteUrl();
  return [`${site}/api/mcp`, `${site}/api/v1`, site];
}

export const isOurResource = (resource: string) => ourResources().includes(resource.replace(/\/+$/, ""));

// ---------- Clients ----------

export interface OAuthClient {
  id: string;
  name: string;
  redirect_uris: string[];
  secret_hash: string | null;
  auth_method: string;
  created_at: string;
}

/** A redirect address is accepted only over https, or http to this computer (for desktop apps). */
export function isAllowedRedirect(uri: string): boolean {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

export async function registerClient(input: { name: string; redirectUris: string[]; authMethod: string }): Promise<{ client: OAuthClient; secret: string | null }> {
  const id = `sdo_${randomBytes(16).toString("hex")}`;
  const secret = input.authMethod === "none" ? null : token("sdcs");
  await (await pool()).query("INSERT INTO oauth_clients (id, name, redirect_uris, secret_hash, auth_method) VALUES ($1, $2, $3, $4, $5)", [
    id,
    input.name,
    input.redirectUris,
    secret === null ? null : sha256(secret),
    input.authMethod,
  ]);
  const client = await getClient(id);
  if (client === null) throw new Error("client was not saved");
  return { client, secret };
}

export async function getClient(id: string): Promise<OAuthClient | null> {
  if (!/^sdo_[0-9a-f]{32}$/.test(id)) return null;
  const result = await (await pool()).query<OAuthClient>("SELECT id, name, redirect_uris, secret_hash, auth_method, created_at::text FROM oauth_clients WHERE id = $1", [id]);
  return result.rows[0] ?? null;
}

/** Checks a confidential client's secret. A public client (PKCE only) has none and passes. */
export function clientSecretMatches(client: OAuthClient, secret: string | null): boolean {
  if (client.secret_hash === null) return true;
  return secret !== null && sameHash(sha256(secret), client.secret_hash);
}

// ---------- Authorization codes ----------

export async function issueCode(input: { clientId: string; redirectUri: string; codeChallenge: string; scopes: Scope[]; resource: string | null }): Promise<string> {
  const code = token("sdac");
  await (await pool()).query(
    `INSERT INTO oauth_codes (code_hash, client_id, redirect_uri, code_challenge, scopes, resource, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(secs => $7))`,
    [sha256(code), input.clientId, input.redirectUri, input.codeChallenge, input.scopes, input.resource, CODE_SECONDS],
  );
  return code;
}

const s256 = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

/**
 * Trades a code for tokens. The code works once, within 5 minutes, for the same client and redirect
 * address, and only with the PKCE verifier that matches its challenge.
 */
export async function redeemCode(input: { code: string; clientId: string; redirectUri: string; codeVerifier: string; resource: string | null }): Promise<TokenSet | null> {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(input.codeVerifier)) return null;
  const result = await (await pool()).query<{ client_id: string; redirect_uri: string; code_challenge: string; scopes: string[]; resource: string | null }>(
    `UPDATE oauth_codes SET used_at = now()
      WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now()
      RETURNING client_id, redirect_uri, code_challenge, scopes, resource`,
    [sha256(input.code)],
  );
  const row = result.rows[0];
  if (!row || row.client_id !== input.clientId || row.redirect_uri !== input.redirectUri) return null;
  if (!sameHash(s256(input.codeVerifier), row.code_challenge)) return null;
  if (input.resource !== null && row.resource !== null && input.resource.replace(/\/+$/, "") !== row.resource) return null;
  const grantId = randomUUID();
  await (await pool()).query("INSERT INTO oauth_grants (id, client_id, scopes, resource) VALUES ($1, $2, $3, $4)", [grantId, row.client_id, parseScopes(row.scopes.join(" ")), row.resource]);
  return issueTokens(grantId, parseScopes(row.scopes.join(" ")));
}

// ---------- Tokens ----------

export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scopes: Scope[];
}

async function issueTokens(grantId: string, scopes: Scope[]): Promise<TokenSet> {
  const accessToken = token("sdat");
  const refreshToken = token("sdrt");
  const database = await pool();
  await database.query(
    `INSERT INTO oauth_tokens (token_hash, grant_id, kind, expires_at) VALUES
       ($1, $3, 'access', now() + make_interval(secs => $4)),
       ($2, $3, 'refresh', now() + make_interval(days => $5))`,
    [sha256(accessToken), sha256(refreshToken), grantId, ACCESS_TOKEN_SECONDS, REFRESH_TOKEN_DAYS],
  );
  // Expired tokens are cleared now and then.
  if (Math.random() < 0.05) await database.query("DELETE FROM oauth_tokens WHERE expires_at < now() - interval '1 day'");
  return { accessToken, refreshToken, expiresIn: ACCESS_TOKEN_SECONDS, scopes };
}

/**
 * Trades a refresh token for new tokens; the old refresh token stops working. Using a refresh token a
 * second time means it was copied, so the whole grant is revoked.
 */
export async function refresh(input: { refreshToken: string; clientId: string; scope: string | null }): Promise<TokenSet | null> {
  const database = await pool();
  const found = await database.query<{ grant_id: string; used_at: string | null; client_id: string; scopes: string[]; revoked_at: string | null }>(
    `SELECT t.grant_id, t.used_at, g.client_id, g.scopes, g.revoked_at FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id
      WHERE t.token_hash = $1 AND t.kind = 'refresh' AND t.expires_at > now()`,
    [sha256(input.refreshToken)],
  );
  const row = found.rows[0];
  if (!row || row.revoked_at !== null || row.client_id !== input.clientId) return null;
  if (row.used_at !== null) {
    await revokeGrant(row.grant_id);
    return null;
  }
  const claimed = await database.query("UPDATE oauth_tokens SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL", [sha256(input.refreshToken)]);
  if (claimed.rowCount !== 1) return null;
  const granted = parseScopes(row.scopes.join(" "));
  // A refresh may ask for fewer scopes, never more.
  const asked = input.scope === null ? granted : parseScopes(input.scope).filter((scope) => granted.includes(scope));
  return issueTokens(row.grant_id, asked);
}

export async function revokeGrant(grantId: string): Promise<void> {
  const database = await pool();
  await database.query("UPDATE oauth_grants SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL", [grantId]);
  await database.query("DELETE FROM oauth_tokens WHERE grant_id = $1", [grantId]);
}

/** Revokes the grant behind a token (RFC 7009). Unknown tokens are ignored, as the RFC asks. */
export async function revokeToken(tokenText: string): Promise<void> {
  const found = await (await pool()).query<{ grant_id: string }>("SELECT grant_id FROM oauth_tokens WHERE token_hash = $1", [sha256(tokenText)]);
  if (found.rows[0]) await revokeGrant(found.rows[0].grant_id);
}

export interface Caller {
  grantId: string;
  clientId: string;
  clientName: string;
  scopes: Scope[];
}

/** Checks an access token: known, not expired, not revoked, and meant for this site. */
export async function verifyAccessToken(tokenText: string): Promise<Caller | null> {
  if (!/^sdat_[A-Za-z0-9_-]{43}$/.test(tokenText)) return null;
  const database = await pool();
  const result = await database.query<{ grant_id: string; client_id: string; name: string; scopes: string[]; resource: string | null }>(
    `SELECT g.id AS grant_id, g.client_id, c.name, g.scopes, g.resource
       FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id JOIN oauth_clients c ON c.id = g.client_id
      WHERE t.token_hash = $1 AND t.kind = 'access' AND t.expires_at > now() AND g.revoked_at IS NULL`,
    [sha256(tokenText)],
  );
  const row = result.rows[0];
  if (!row || (row.resource !== null && !isOurResource(row.resource))) return null;
  await database.query("UPDATE oauth_grants SET last_used_at = now() WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute')", [row.grant_id]);
  return { grantId: row.grant_id, clientId: row.client_id, clientName: row.name, scopes: parseScopes(row.scopes.join(" ")) };
}

// ---------- The owner's view ----------

export interface Connection {
  grant_id: string;
  client_name: string;
  client_id: string;
  scopes: string[];
  created_at: string;
  last_used_at: string | null;
}

export async function listConnections(): Promise<Connection[]> {
  const result = await (await pool()).query<Connection>(
    `SELECT g.id AS grant_id, c.name AS client_name, c.id AS client_id, g.scopes, g.created_at::text, g.last_used_at::text
       FROM oauth_grants g JOIN oauth_clients c ON c.id = g.client_id
      WHERE g.revoked_at IS NULL ORDER BY g.created_at DESC`,
  );
  return result.rows;
}

export { ALL_SCOPES };
