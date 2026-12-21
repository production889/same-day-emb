import Link from "next/link";

import { currentUser } from "@/server/auth";
import { QUOTE_STATUSES, type QuoteStatus } from "@/server/db";
import { personKey, taggedConversations } from "@/server/team-notes";

import { STATUS_LABELS } from "./format";

/**
 * The status filters of the Quotes queue, with counts. "For you" is the conversations the signed-in person
 * is tagged in. These are filters within Quotes; the app's sections are in the sidebar (admin-shell.tsx).
 */
export async function QuoteStatusTabs({ active, counts }: { active: QuoteStatus | "inbox"; counts: Record<QuoteStatus, number> }) {
  const user = await currentUser();
  const waiting = user ? (await taggedConversations(personKey(user))).length : 0;
  const tabs: Array<{ key: QuoteStatus | "inbox"; href: string; label: string; count: number }> = [
    { key: "inbox", href: "/admin/inbox", label: "For you", count: waiting },
    ...QUOTE_STATUSES.map((status) => ({ key: status, href: `/admin?status=${status}`, label: STATUS_LABELS[status], count: counts[status] })),
  ];
  return (
    <nav aria-label="Quote status" className="-mx-5 mt-6 overflow-x-auto border-b border-line px-5 md:mx-0 md:px-0">
      <ul className="flex min-w-max gap-1">
        {tabs.map((tab) => {
          const current = tab.key === active;
          return (
            <li key={tab.key}>
              <Link
                href={tab.href}
                aria-current={current ? "page" : undefined}
                className={`-mb-px flex min-h-11 items-center gap-2 border-b-2 px-3 text-sm font-medium whitespace-nowrap transition-colors ${
                  current ? "border-foreground text-foreground" : "border-transparent text-slate hover:border-line-strong hover:text-foreground"
                }`}
              >
                <span>{tab.label}</span>
                <span className={`rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums ${current ? "bg-raised text-foreground" : "bg-raised/60 text-slate"}`}>
                  {tab.count}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
