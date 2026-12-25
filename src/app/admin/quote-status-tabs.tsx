import { currentUser } from "@/server/auth";
import { QUOTE_STATUSES, type QuoteStatus } from "@/server/db";
import { personKey, taggedConversations } from "@/server/team-notes";

import { STATUS_LABELS } from "./format";
import { ListTabs, type ListTab } from "./page-ui";

/**
 * The status filters of the Quotes queue, with counts. "For you" is the conversations the signed-in person
 * is tagged in. These are filters within Quotes; the app's sections are in the sidebar (admin-shell.tsx).
 */
export async function QuoteStatusTabs({ active, counts }: { active: QuoteStatus | "inbox"; counts: Record<QuoteStatus, number> }) {
  const user = await currentUser();
  const waiting = user ? (await taggedConversations(personKey(user))).length : 0;
  const tabs: ListTab[] = [
    { key: "inbox", href: "/admin/inbox", label: "For you", count: waiting },
    ...QUOTE_STATUSES.map((status) => ({ key: status, href: `/admin?status=${status}`, label: STATUS_LABELS[status], count: counts[status] })),
  ];
  return <ListTabs label="Quote status" tabs={tabs} active={active} />;
}
