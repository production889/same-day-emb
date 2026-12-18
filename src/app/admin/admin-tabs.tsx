import Link from "next/link";

import { currentUser } from "@/server/auth";
import { QUOTE_STATUSES, type QuoteStatus } from "@/server/db";
import { personKey, taggedConversations } from "@/server/team-notes";

import { STATUS_LABELS } from "./format";

const tabClass = (active: boolean) =>
  `flex h-11 items-center rounded-full border px-4 text-sm font-semibold transition-colors ${
    active ? "border-lime bg-lime text-ink" : "border-line-strong hover:border-lime"
  }`;

/** The back office tab row: one tab per quote status, then the other sections. API spend and Staff are the owner's. */
export async function AdminTabs({ active, counts }: { active: QuoteStatus | "spend" | "invoices" | "texts" | "blanks" | "customers" | "staff" | "inbox"; counts: Record<QuoteStatus, number> }) {
  const user = await currentUser();
  const isOwner = user?.role === "owner";
  const waiting = user ? (await taggedConversations(personKey(user))).length : 0;
  return (
    <nav aria-label="Back office sections" className="mt-8 flex flex-wrap gap-2">
      <Link href="/admin/inbox" aria-current={active === "inbox" ? "page" : undefined} className={tabClass(active === "inbox")}>
        For you · {waiting}
      </Link>
      {QUOTE_STATUSES.map((option) => (
        <Link key={option} href={`/admin?status=${option}`} aria-current={option === active ? "page" : undefined} className={tabClass(option === active)}>
          {STATUS_LABELS[option]} · {counts[option]}
        </Link>
      ))}
      <Link href="/admin/invoices" aria-current={active === "invoices" ? "page" : undefined} className={tabClass(active === "invoices")}>
        Invoices
      </Link>
      <Link href="/admin/customers" aria-current={active === "customers" ? "page" : undefined} className={tabClass(active === "customers")}>
        Customers
      </Link>
      <Link href="/admin/texts" aria-current={active === "texts" ? "page" : undefined} className={tabClass(active === "texts")}>
        Texts
      </Link>
      <Link href="/admin/blanks" aria-current={active === "blanks" ? "page" : undefined} className={tabClass(active === "blanks")}>
        Blanks
      </Link>
      {isOwner ? (
        <>
          <Link href="/admin/spend" aria-current={active === "spend" ? "page" : undefined} className={tabClass(active === "spend")}>
            API spend
          </Link>
          <Link href="/admin/staff" aria-current={active === "staff" ? "page" : undefined} className={tabClass(active === "staff")}>
            Staff
          </Link>
        </>
      ) : null}
    </nav>
  );
}
