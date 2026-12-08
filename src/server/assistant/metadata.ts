import "server-only";

import { siteUrl } from "../site-url";
import { ALL_SCOPES } from "./scopes";

/** Open to any origin: these OAuth endpoints are protected by PKCE and client checks, not by cookies. */
export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, MCP-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

export const preflight = () => new Response(null, { status: 204, headers: CORS });

/** RFC 9728: tells an MCP client which authorization server issues tokens for this API. */
export function protectedResource(path: "/api/mcp" | "/api/v1"): Response {
  const site = siteUrl();
  return Response.json(
    {
      resource: `${site}${path}`,
      authorization_servers: [site],
      scopes_supported: ALL_SCOPES,
      bearer_methods_supported: ["header"],
      resource_name: "Same Day OS",
    },
    { headers: { ...CORS, "Cache-Control": "public, max-age=300" } },
  );
}

/** RFC 8414: where to register, sign in and get tokens. */
export function authorizationServer(): Response {
  const site = siteUrl();
  return Response.json(
    {
      issuer: site,
      authorization_endpoint: `${site}/admin/oauth/authorize`,
      token_endpoint: `${site}/oauth/token`,
      registration_endpoint: `${site}/oauth/register`,
      revocation_endpoint: `${site}/oauth/revoke`,
      scopes_supported: ALL_SCOPES,
      response_types_supported: ["code"],
      response_modes_supported: ["query"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
      revocation_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
      authorization_response_iss_parameter_supported: true,
    },
    { headers: { ...CORS, "Cache-Control": "public, max-age=300" } },
  );
}
