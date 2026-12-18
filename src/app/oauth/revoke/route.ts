import { CORS, preflight } from "@/server/assistant/metadata";
import { revokeToken } from "@/server/assistant/oauth";
import { isOverRateLimit } from "@/server/db";
import { clientKey } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** Token revocation (RFC 7009): revokes the connection behind the token. Always answers 200. */
export async function POST(request: Request): Promise<Response> {
  if (await isOverRateLimit("oauth-revoke", clientKey(request.headers), 30, 60)) return new Response(null, { status: 429, headers: CORS });
  const form = new URLSearchParams(await request.text().catch(() => ""));
  const token = form.get("token");
  if (token) await revokeToken(token);
  return new Response(null, { status: 200, headers: { ...CORS, "Cache-Control": "no-store" } });
}
