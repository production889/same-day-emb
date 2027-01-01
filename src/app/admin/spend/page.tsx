import type { Metadata } from "next";
import Link from "next/link";

import { RATES_CHECKED_ON } from "@/config/api-rates";
import { requireOwner } from "@/server/auth";
import { QUOTE_STATUSES, getSpendSummary, type ApiUsageKind, type QuoteStatus, type SpendLine } from "@/server/db";

import { STATUS_LABELS, apiCost, timestamp } from "../format";
import { AdminShell } from "../admin-shell";

export const metadata: Metadata = { title: "API spend" };

const KIND_LABELS: Record<ApiUsageKind, string> = {
  chat: "Chat replies",
  mockup: "Logo previews",
  review: "Conversation reviews",
  followup: "Follow-up messages",
  email: "Order emails read",
  invoice: "Text conversations read for invoices",
};

const cardClass = "rounded-xl border border-line bg-charcoal p-5 md:p-6";
const total = (lines: SpendLine[]) => lines.reduce((sum, line) => sum + line.cost, 0);
const unpriced = (lines: SpendLine[]) => lines.reduce((sum, line) => sum + line.unpriced, 0);
const statusLabel = (status: string | null) =>
  status === null ? "Deleted" : (STATUS_LABELS[QUOTE_STATUSES.find((option) => option === status) as QuoteStatus] ?? status);

export default async function SpendPage() {
  await requireOwner();
  const summary = await getSpendSummary();
  const month = summary.periods.find((period) => period.label === "Last 30 days")?.lines ?? [];
  const monthTotal = total(month);
  const everything = summary.periods.find((period) => period.label === "All time")?.lines ?? [];
  const missingPrices = unpriced(everything);

  return (
    <AdminShell active="spend">
    <div className="mx-auto max-w-6xl px-5 py-8 md:px-8 lg:py-10">
      <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">API spend</h1>
      <p className="mt-1 max-w-2xl text-sm text-slate">
        What the AI behind the chat costs: each chat reply, each logo preview, and each conversation review. These are
        estimates worked out from the usage OpenAI reports and the prices checked on {RATES_CHECKED_ON}. Your actual bill
        is on OpenAI&apos;s usage page.
      </p>


      {missingPrices > 0 ? (
        <p role="alert" className="mt-6 rounded-xl border border-notice px-5 py-4 text-notice">
          {missingPrices} call{missingPrices === 1 ? "" : "s"} could not be priced, because OpenAI sent no usage or the
          model has no price on file. They are counted below but add nothing to the totals.
        </p>
      ) : null}

      <section aria-label="Spend by period" className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {summary.periods.map((period) => (
          <div key={period.label} className={cardClass}>
            <h2 className="text-sm font-semibold text-slate">{period.label}</h2>
            <p className="mt-2 text-2xl font-semibold">{apiCost(total(period.lines))}</p>
            <dl className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 text-sm">
              {period.lines.map((line) => (
                <div key={line.kind} className="contents">
                  <dt className="text-slate">
                    {KIND_LABELS[line.kind]} ({line.calls})
                  </dt>
                  <dd className="text-right font-semibold">{apiCost(line.cost)}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </section>

      <section aria-labelledby="per-order-heading" className={`${cardClass} mt-8`}>
        <h2 id="per-order-heading" className="text-lg font-semibold">
          Per order, last 30 days
        </h2>
        <dl className="mt-4 grid gap-5 sm:grid-cols-3">
          <div>
            <dt className="text-sm text-slate">Average per chat request</dt>
            <dd className="mt-1 text-xl font-semibold">
              {summary.requests30 > 0 ? apiCost(summary.requestCost30 / summary.requests30) : "No requests yet"}
            </dd>
            <dd className="mt-1 text-sm text-slate">
              {summary.requests30} request{summary.requests30 === 1 ? "" : "s"}, paid or not
            </dd>
          </div>
          <div>
            <dt className="text-sm text-slate">Average for an order that was paid</dt>
            <dd className="mt-1 text-xl font-semibold">
              {summary.paid30 > 0 ? apiCost(summary.paidCost30 / summary.paid30) : "No paid orders yet"}
            </dd>
            <dd className="mt-1 text-sm text-slate">Only that order&apos;s own chat and previews</dd>
          </div>
          <div>
            <dt className="text-sm text-slate">All spend per paid order</dt>
            <dd className="mt-1 text-xl font-semibold">
              {summary.paid30 > 0 ? apiCost(monthTotal / summary.paid30) : "No paid orders yet"}
            </dd>
            <dd className="mt-1 text-sm text-slate">
              Includes chats that did not turn into an order: {summary.paid30} paid of {summary.requests30}
            </dd>
          </div>
        </dl>
        <p className="mt-5 text-sm text-slate">
          Not included: Stripe&apos;s fee on each payment, email, hosting, and anything before this page was added.
        </p>
      </section>

      <section aria-labelledby="recent-heading" className="mt-8">
        <h2 id="recent-heading" className="text-lg font-semibold">
          Latest requests
        </h2>
        {summary.recent.length === 0 ? (
          <p className="mt-3 text-slate">Nothing recorded yet. Costs appear here from the next chat on the site.</p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead className="bg-raised text-slate">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">Request</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Customer</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Status</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">AI calls</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">Cost</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Last used</th>
                </tr>
              </thead>
              <tbody>
                {summary.recent.map((row) => (
                  <tr key={row.quoteId} className="border-t border-line">
                    <td className="px-4 py-3 font-semibold">
                      {row.status === null ? (
                        "Deleted request"
                      ) : (
                        <Link href={`/admin/quotes/${row.quoteId}`} className="text-lime hover:underline">
                          {row.title ?? "Chat in progress"}
                        </Link>
                      )}
                    </td>
                    <td className="px-4 py-3">{row.customer ?? "Not given"}</td>
                    <td className="px-4 py-3">{statusLabel(row.status)}</td>
                    <td className="px-4 py-3 text-right">{row.calls}</td>
                    <td className="px-4 py-3 text-right font-semibold">{apiCost(row.cost)}</td>
                    <td className="px-4 py-3 text-slate">{timestamp(row.lastUsed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
    </AdminShell>
  );
}
