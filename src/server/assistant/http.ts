import "server-only";

import { isOverRateLimit } from "../db";
import { clientKey } from "../rate-limit";
import { siteUrl } from "../site-url";
import { audit } from "./audit";
import { ApiError } from "./errors";
import { verifyAccessToken, type Caller } from "./oauth";

/** Calls per connected assistant per minute, and for the whole API per day. */
const PER_MINUTE = 120;
const PER_DAY = 20_000;

export const resourceMetadataUrl = (path: "/api/mcp" | "/api/v1") => `${siteUrl()}/.well-known/oauth-protected-resource${path}`;

const headersFor = (status: number, extra: Record<string, string> = {}) => ({
  status,
  headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra },
});

/** The 401 an MCP client reads to find where to sign in (RFC 9728, section 5.1). */
export function unauthorized(path: "/api/mcp" | "/api/v1", reason: "missing" | "invalid"): Response {
  const challenge = `Bearer resource_metadata="${resourceMetadataUrl(path)}"${reason === "invalid" ? ', error="invalid_token", error_description="The access token is missing, expired or revoked."' : ""}`;
  return Response.json(
    { error: { code: reason === "missing" ? "unauthorized" : "invalid_token", message: "Connect with OAuth first. See the resource metadata in the WWW-Authenticate header." } },
    headersFor(401, { "WWW-Authenticate": challenge }),
  );
}

export function errorResponse(error: unknown, path: "/api/mcp" | "/api/v1"): Response {
  if (error instanceof ApiError) {
    const extra: Record<string, string> =
      error.code === "insufficient_scope"
        ? { "WWW-Authenticate": `Bearer error="insufficient_scope", scope="${(error.details as { required_scope?: string })?.required_scope ?? ""}", resource_metadata="${resourceMetadataUrl(path)}"` }
        : {};
    return Response.json({ error: { code: error.code, message: error.message, details: error.details } }, headersFor(error.status, extra));
  }
  console.error("assistant API error:", error instanceof Error ? error.message : "unknown error");
  return Response.json({ error: { code: "server_error", message: "Something went wrong on our side. Nothing was sent. Try again in a minute." } }, headersFor(500));
}

export const json = (body: unknown, status = 200) => Response.json(body, headersFor(status));

/** The caller behind the request's bearer token, or a ready-made 401/429 response. */
export async function authenticate(request: Request, path: "/api/mcp" | "/api/v1"): Promise<Caller | Response> {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  if (!match?.[1]) return unauthorized(path, "missing");
  const caller = await verifyAccessToken(match[1]);
  if (caller === null) {
    await audit({ caller: null, surface: path === "/api/mcp" ? "mcp" : "rest", action: "authenticate", outcome: "invalid_token", ip: clientKey(request.headers) });
    return unauthorized(path, "invalid");
  }
  if ((await isOverRateLimit("assistant-api", caller.grantId, PER_MINUTE, 60)) || (await isOverRateLimit("assistant-api:site", "all", PER_DAY, 86_400))) {
    await audit({ caller, surface: path === "/api/mcp" ? "mcp" : "rest", action: "rate_limit", outcome: "rate_limited", ip: clientKey(request.headers) });
    return Response.json({ error: { code: "rate_limited", message: "Too many requests. Wait a minute and try again." } }, headersFor(429, { "Retry-After": "60" }));
  }
  return caller;
}

/** Runs one REST operation: sign-in check, the operation, an audit line, and a JSON answer. */
export async function rest(
  request: Request,
  action: string,
  run: (caller: Caller) => Promise<{ body: unknown; status?: number; targetId?: string | null }>,
): Promise<Response> {
  const caller = await authenticate(request, "/api/v1");
  if (caller instanceof Response) return caller;
  try {
    const result = await run(caller);
    await audit({ caller, surface: "rest", action, targetId: result.targetId ?? null, outcome: "ok", ip: clientKey(request.headers) });
    return json(result.body, result.status ?? 200);
  } catch (error) {
    await audit({ caller, surface: "rest", action, outcome: error instanceof ApiError ? error.code : "server_error", ip: clientKey(request.headers) });
    return errorResponse(error, "/api/v1");
  }
}

/** Reads a JSON body, or throws a clear 400. Bodies over 64 KB are refused. */
export async function readJson(request: Request): Promise<unknown> {
  const textBody = await request.text();
  if (textBody.length > 65_536) throw new ApiError(413, "too_large", "The request body is too large.");
  if (textBody.trim() === "") return {};
  try {
    return JSON.parse(textBody);
  } catch {
    throw new ApiError(400, "invalid_json", "The body isn't valid JSON.");
  }
}
