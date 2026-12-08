import { audit } from "@/server/assistant/audit";
import { CORS, preflight } from "@/server/assistant/metadata";
import { clientSecretMatches, getClient, isOurResource, redeemCode, refresh, type TokenSet } from "@/server/assistant/oauth";
import { isOverRateLimit } from "@/server/db";
import { clientKey } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

const oauthError = (status: number, error: string, description: string) =>
  Response.json({ error, error_description: description }, { status, headers: { ...CORS, "Cache-Control": "no-store", Pragma: "no-cache" } });

/** The client id and secret from the Basic header or the form (RFC 6749, section 2.3.1). */
function clientCredentials(request: Request, form: URLSearchParams): { id: string | null; secret: string | null } {
  const basic = /^Basic\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "");
  if (basic?.[1]) {
    const decoded = Buffer.from(basic[1], "base64").toString("utf8");
    const split = decoded.indexOf(":");
    if (split > 0) return { id: decodeURIComponent(decoded.slice(0, split)), secret: decodeURIComponent(decoded.slice(split + 1)) };
  }
  return { id: form.get("client_id"), secret: form.get("client_secret") };
}

const tokens = (set: TokenSet) =>
  Response.json(
    { access_token: set.accessToken, token_type: "Bearer", expires_in: set.expiresIn, refresh_token: set.refreshToken, scope: set.scopes.join(" ") },
    { headers: { ...CORS, "Cache-Control": "no-store", Pragma: "no-cache" } },
  );

/** The token endpoint: authorization_code (with PKCE) and refresh_token grants. */
export async function POST(request: Request): Promise<Response> {
  const ip = clientKey(request.headers);
  if (await isOverRateLimit("oauth-token", ip, 60, 60)) return oauthError(429, "temporarily_unavailable", "Too many requests.");
  const form = new URLSearchParams(await request.text().catch(() => ""));
  const credentials = clientCredentials(request, form);
  const client = credentials.id ? await getClient(credentials.id) : null;
  if (client === null || !clientSecretMatches(client, credentials.secret)) {
    await audit({ caller: null, surface: "oauth", action: "token", targetId: credentials.id, outcome: "invalid_client", ip });
    return oauthError(401, "invalid_client", "Unknown client or wrong secret.");
  }
  const resource = form.get("resource");
  if (resource !== null && !isOurResource(resource)) return oauthError(400, "invalid_target", "This server only issues tokens for its own API.");

  const grant = form.get("grant_type");
  if (grant === "authorization_code") {
    const set = await redeemCode({
      code: form.get("code") ?? "",
      clientId: client.id,
      redirectUri: form.get("redirect_uri") ?? "",
      codeVerifier: form.get("code_verifier") ?? "",
      resource,
    });
    await audit({ caller: null, surface: "oauth", action: "token_code", targetId: client.id, outcome: set ? "ok" : "invalid_grant", ip });
    return set ? tokens(set) : oauthError(400, "invalid_grant", "The code is invalid, expired, already used, or the PKCE verifier doesn't match.");
  }
  if (grant === "refresh_token") {
    const set = await refresh({ refreshToken: form.get("refresh_token") ?? "", clientId: client.id, scope: form.get("scope") });
    await audit({ caller: null, surface: "oauth", action: "token_refresh", targetId: client.id, outcome: set ? "ok" : "invalid_grant", ip });
    return set ? tokens(set) : oauthError(400, "invalid_grant", "The refresh token is invalid, expired or already used.");
  }
  return oauthError(400, "unsupported_grant_type", "Use authorization_code or refresh_token.");
}
