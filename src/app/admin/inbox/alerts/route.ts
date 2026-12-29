import { hideAmounts } from "@/domain/production-view";
import { isShopRole } from "@/domain/staff";
import { threadTitle } from "@/domain/team-messages";
import { currentUser } from "@/server/auth";
import { contextForPhone } from "@/server/sms-db";
import { messageAlerts } from "@/server/team-messages";
import { personKey, taggedConversations } from "@/server/team-notes";

export const runtime = "nodejs";

export interface Alerts {
  /** Who is signed in, so two people sharing a browser don't share what was already announced. */
  person: string;
  unread: number;
  /** When the newest thing for them happened, in milliseconds. A higher number than last time means: play the sound. */
  latest: number;
  newest: { phone: string; name: string; from: string; note: string } | null;
  /** Team messages: conversations with something new, and the newest one. */
  messages: { unread: number; newest: { thread: string; title: string; from: string; body: string } | null };
}

/** What's waiting for the signed-in person. Asked for every few seconds by the sound on each back office page. */
export async function GET(): Promise<Response> {
  const user = await currentUser();
  if (user === null) return Response.json({ error: "Sign in first." }, { status: 401 });
  // Digitizers and marketing are never tagged, and see nothing of the shop's conversations.
  if (!isShopRole(user.role)) return Response.json({ person: personKey(user), unread: 0, latest: 0, newest: null, messages: { unread: 0, newest: null } } satisfies Alerts, { headers: { "Cache-Control": "no-store" } });
  const production = user.role === "production";
  const [tagged, messages] = await Promise.all([taggedConversations(personKey(user)), messageAlerts(personKey(user))]);
  const first = tagged.find((row) => row.unread);
  const message = messages.newest;
  const alerts: Alerts = {
    person: personKey(user),
    unread: tagged.filter((row) => row.unread).length,
    latest: Math.max(0, messages.latest, ...tagged.map((row) => row.latest_at.getTime())),
    newest: first
      ? { phone: first.phone, name: (await contextForPhone(first.phone)).name ?? first.phone, from: first.from_name, note: (production ? hideAmounts(first.note) : first.note).slice(0, 160) }
      : null,
    messages: {
      unread: messages.unread,
      newest: message ? { thread: message.thread, title: threadTitle(message), from: message.from, body: (production ? hideAmounts(message.body) : message.body).slice(0, 160) } : null,
    },
  };
  return Response.json(alerts, { headers: { "Cache-Control": "no-store" } });
}
