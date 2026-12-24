import { hideAmounts } from "@/domain/production-view";
import { isShopRole } from "@/domain/staff";
import { currentUser } from "@/server/auth";
import { contextForPhone } from "@/server/sms-db";
import { personKey, taggedConversations } from "@/server/team-notes";

export const runtime = "nodejs";

export interface Alerts {
  /** Who is signed in, so two people sharing a browser don't share what was already announced. */
  person: string;
  unread: number;
  /** When the newest thing for them happened, in milliseconds. A higher number than last time means: play the sound. */
  latest: number;
  newest: { phone: string; name: string; from: string; note: string } | null;
}

/** What's waiting for the signed-in person. Asked for every few seconds by the sound on each back office page. */
export async function GET(): Promise<Response> {
  const user = await currentUser();
  if (user === null) return Response.json({ error: "Sign in first." }, { status: 401 });
  // Digitizers and marketing are never tagged, and see nothing of the shop's conversations.
  if (!isShopRole(user.role)) return Response.json({ person: personKey(user), unread: 0, latest: 0, newest: null } satisfies Alerts, { headers: { "Cache-Control": "no-store" } });
  const tagged = await taggedConversations(personKey(user));
  const first = tagged.find((row) => row.unread);
  const alerts: Alerts = {
    person: personKey(user),
    unread: tagged.filter((row) => row.unread).length,
    latest: Math.max(0, ...tagged.map((row) => row.latest_at.getTime())),
    newest: first
      ? { phone: first.phone, name: (await contextForPhone(first.phone)).name ?? first.phone, from: first.from_name, note: (user.role === "production" ? hideAmounts(first.note) : first.note).slice(0, 160) }
      : null,
  };
  return Response.json(alerts, { headers: { "Cache-Control": "no-store" } });
}
