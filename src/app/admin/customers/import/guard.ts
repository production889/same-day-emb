import { isAdmin } from "@/server/auth";

/** Why this request may not use the import, or null when it may: signed in, and sent by this site's own page. */
export async function refusal(request: Request): Promise<Response | null> {
  if (!(await isAdmin())) return Response.json({ error: "Sign in first." }, { status: 401 });
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host || !URL.canParse(origin) || new URL(origin).host !== host) return Response.json({ error: "Forbidden." }, { status: 403 });
  return null;
}
