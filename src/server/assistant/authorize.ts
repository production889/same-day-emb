import "server-only";

import { siteUrl } from "../site-url";
import { getClient, isOurResource, type OAuthClient } from "./oauth";
import { ALL_SCOPES, parseScopes, type Scope } from "./scopes";

/** A checked authorization request (RFC 6749 section 4.1.1, with PKCE and resource indicators). */
export interface AuthorizeRequest {
  client: OAuthClient;
  redirectUri: string;
  state: string | null;
  codeChallenge: string;
  scopes: Scope[];
  resource: string | null;
}

/**
 * Checks the request. "show" errors are shown on the page, because the client or redirect address can't
 * be trusted; "redirect" errors go back to the client, as the RFC asks.
 */
export async function checkAuthorizeRequest(
  params: Record<string, string | undefined>,
): Promise<{ ok: AuthorizeRequest } | { show: string } | { redirect: string }> {
  const client = params.client_id ? await getClient(params.client_id) : null;
  if (client === null) return { show: "This app isn't registered with Same Day OS. Start connecting again from the app." };
  const redirectUri = params.redirect_uri ?? (client.redirect_uris.length === 1 ? client.redirect_uris[0] : undefined);
  if (!redirectUri || !client.redirect_uris.includes(redirectUri)) return { show: "The app's return address doesn't match what it registered, so it can't be connected." };
  const state = params.state && params.state.length <= 500 ? params.state : null;
  const back = (error: string, description: string) => {
    const url = new URL(redirectUri);
    url.searchParams.set("error", error);
    url.searchParams.set("error_description", description);
    if (state) url.searchParams.set("state", state);
    url.searchParams.set("iss", siteUrl());
    return { redirect: url.toString() };
  };
  if (params.response_type !== "code") return back("unsupported_response_type", "Only response_type=code is supported.");
  if (!params.code_challenge || !/^[A-Za-z0-9_-]{43,128}$/.test(params.code_challenge) || params.code_challenge_method !== "S256") {
    return back("invalid_request", "PKCE with code_challenge_method=S256 is required.");
  }
  const resource = params.resource ? params.resource.replace(/\/+$/, "") : null;
  if (resource !== null && !isOurResource(resource)) return back("invalid_target", "Unknown resource.");
  const asked = parseScopes(params.scope);
  return { ok: { client, redirectUri, state, codeChallenge: params.code_challenge, scopes: asked.length ? asked : ALL_SCOPES, resource } };
}

/** The client's return address with the code (or an error), for the hand-back page. */
export function returnUrl(request: Pick<AuthorizeRequest, "redirectUri" | "state">, values: Record<string, string>): string {
  const url = new URL(request.redirectUri);
  for (const [key, value] of Object.entries(values)) url.searchParams.set(key, value);
  if (request.state) url.searchParams.set("state", request.state);
  url.searchParams.set("iss", siteUrl());
  return url.toString();
}
