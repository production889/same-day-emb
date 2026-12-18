import { z } from "zod";

import { audit } from "@/server/assistant/audit";
import { CORS, preflight } from "@/server/assistant/metadata";
import { isAllowedRedirect, registerClient } from "@/server/assistant/oauth";
import { isOverRateLimit } from "@/server/db";
import { clientKey } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

const oauthError = (status: number, error: string, description: string) =>
  Response.json({ error, error_description: description }, { status, headers: { ...CORS, "Cache-Control": "no-store" } });

const registration = z.object({
  redirect_uris: z.array(z.string().max(500)).min(1).max(10),
  client_name: z.string().trim().max(80).optional(),
  token_endpoint_auth_method: z.enum(["none", "client_secret_post", "client_secret_basic"]).default("none"),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  scope: z.string().max(500).optional(),
});

/**
 * Dynamic client registration (RFC 7591). Anyone may register, but a registered client can do nothing
 * until the owner signs in and approves it on the consent page.
 */
export async function POST(request: Request): Promise<Response> {
  const ip = clientKey(request.headers);
  if ((await isOverRateLimit("oauth-register", ip, 20, 3600)) || (await isOverRateLimit("oauth-register:site", "all", 500, 86_400))) {
    return oauthError(429, "temporarily_unavailable", "Too many registrations. Try again later.");
  }
  const body = await request.json().catch(() => null);
  const parsed = registration.safeParse(body);
  if (!parsed.success) return oauthError(400, "invalid_client_metadata", "redirect_uris is required (1 to 10 addresses).");
  const meta = parsed.data;
  if (!meta.redirect_uris.every(isAllowedRedirect)) return oauthError(400, "invalid_redirect_uri", "Redirect addresses must use https, or http on localhost.");
  if (meta.grant_types && !meta.grant_types.every((grant) => grant === "authorization_code" || grant === "refresh_token")) {
    return oauthError(400, "invalid_client_metadata", "Only authorization_code and refresh_token grants are supported.");
  }
  if (meta.response_types && !meta.response_types.every((type) => type === "code")) return oauthError(400, "invalid_client_metadata", "Only the code response type is supported.");
  const name = (meta.client_name ?? "").replace(/[^\p{L}\p{N} .,'()&:_-]/gu, "").trim() || "Unnamed assistant";
  const { client, secret } = await registerClient({ name, redirectUris: meta.redirect_uris, authMethod: meta.token_endpoint_auth_method });
  await audit({ caller: null, surface: "oauth", action: "register_client", targetId: client.id, outcome: "ok", ip });
  return Response.json(
    {
      client_id: client.id,
      client_id_issued_at: Math.floor(Date.parse(client.created_at) / 1000),
      ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
      client_name: client.name,
      redirect_uris: client.redirect_uris,
      token_endpoint_auth_method: client.auth_method,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
    { status: 201, headers: { ...CORS, "Cache-Control": "no-store" } },
  );
}
