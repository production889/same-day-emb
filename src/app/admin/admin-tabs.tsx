import Link from "next/link";

import { QUOTE_STATUSES, type QuoteStatus } from "@/server/db";

import { STATUS_LABELS } from "./format";

const tabClass = (active: boolean) =>
  `flex h-11 items-center rounded-full border px-4 text-sm font-semibold transition-colors ${
    active ? "border-lime bg-lime text-ink" : "border-line-strong hover:border-lime"
  }`;

/** The back office tab row: one tab per quote status, then Invoices and API spend. Shared by those pages. */
export function AdminTabs({ active, counts }: { active: QuoteStatus | "spend" | "invoices" | "texts" | "blanks" | "customers" | "assistants"; counts: Record<QuoteStatus, number> }) {
  return (
    <nav aria-label="Back office sections" className="mt-8 flex flex-wrap gap-2">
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
      <Link href="/admin/connections" aria-current={active === "assistants" ? "page" : undefined} className={tabClass(active === "assistants")}>
        Assistants
      </Link>
      <Link href="/admin/spend" aria-current={active === "spend" ? "page" : undefined} className={tabClass(active === "spend")}>
        API spend
      </Link>
    </nav>
  );
}
