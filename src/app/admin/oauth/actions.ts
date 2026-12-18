"use server";

import { redirect } from "next/navigation";

import { audit } from "@/server/assistant/audit";
import { checkAuthorizeRequest, returnUrl } from "@/server/assistant/authorize";
import { issueCode } from "@/server/assistant/oauth";
import { parseScopes } from "@/server/assistant/scopes";
import { requireAdmin } from "@/server/auth";

const PARAMS = ["client_id", "redirect_uri", "response_type", "code_challenge", "code_challenge_method", "scope", "state", "resource"] as const;

const handBack = (clientId: string, to: string) => redirect(`/admin/oauth/complete?client=${encodeURIComponent(clientId)}&to=${encodeURIComponent(to)}`);

/** The owner allows or denies an assistant. Everything is checked again; nothing from the page is trusted. */
export async function decideAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const params = Object.fromEntries(PARAMS.map((name) => [name, formData.get(name)?.toString() || undefined]));
  const checked = await checkAuthorizeRequest(params);
  if ("show" in checked) redirect("/admin/connections?error=request");
  if ("redirect" in checked) redirect("/admin/connections?error=request");
  const request = checked.ok;
  if (formData.get("decision") !== "allow") {
    await audit({ caller: null, surface: "oauth", action: "consent", targetId: request.client.id, outcome: "denied" });
    handBack(request.client.id, returnUrl(request, { error: "access_denied", error_description: "The owner didn't allow the connection." }));
  }
  // The owner may untick permissions; never more than the app asked for.
  const chosen = parseScopes(formData.getAll("scopes").join(" ")).filter((scope) => request.scopes.includes(scope));
  if (chosen.length === 0) redirect(`/admin/oauth/authorize?${new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1]))).toString()}&error=no-scopes`);
  const code = await issueCode({ clientId: request.client.id, redirectUri: request.redirectUri, codeChallenge: request.codeChallenge, scopes: chosen, resource: request.resource });
  await audit({ caller: null, surface: "oauth", action: "consent", targetId: request.client.id, outcome: "allowed" });
  handBack(request.client.id, returnUrl(request, { code }));
}
