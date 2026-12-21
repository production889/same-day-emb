import type { Metadata } from "next";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { financeTasks, type FinanceTask } from "@/domain/finance-calendar";
import { businessToday } from "@/domain/pricing";
import { marginPercent } from "@/domain/quickbooks-report";
import { requireOwner } from "@/server/auth";
import { listFinanceTasksDone } from "@/server/finance-db";
import { invoicePaymentsSince, listOpenInvoices, type InvoiceRow } from "@/server/invoice-db";
import {
  QuickBooksError,
  getFinanceSnapshot,
  getQuickBooksConnection,
  isQuickBooksConfigured,
  type FinanceSnapshot,
  type QuickBooksConnection,
} from "@/server/quickbooks";

import { AdminShell } from "../admin-shell";
import { calendarDay, money, timestamp } from "../format";
import { disconnectQuickBooksAction, setFinanceTaskAction } from "./actions";
import { CategoryBars, MonthlyChart } from "./charts";

export const metadata: Metadata = { title: "Finance" };

const cardClass = "rounded-2xl border border-line bg-charcoal p-6";

const NOTICES: Record<string, { text: string; tone: "good" | "bad" }> = {
  connected: { text: "QuickBooks is connected. The numbers below come straight from it.", tone: "good" },
  disconnected: { text: "QuickBooks is disconnected. Nothing in QuickBooks was changed.", tone: "good" },
  declined: { text: "QuickBooks wasn't connected: the request was turned down in Intuit's window.", tone: "bad" },
  failed: { text: "QuickBooks couldn't be connected. Press Connect QuickBooks to try again.", tone: "bad" },
  "not-configured": { text: "QuickBooks isn't set up on this site yet (see below).", tone: "bad" },
};

const percent = (value: number | null) => (value === null ? "" : `${value.toFixed(1)}%`);

type Snapshot = { ok: true; data: FinanceSnapshot } | { ok: false; message: string; needsReconnect: boolean };

async function loadSnapshot(start: string, end: string): Promise<Snapshot> {
  try {
    return { ok: true, data: await getFinanceSnapshot(start, end) };
  } catch (error) {
    if (error instanceof QuickBooksError) return { ok: false, message: error.message, needsReconnect: error.needsReconnect };
    throw error;
  }
}

/** When an invoice is due: days after it was sent (or finalized), or null when no terms were set. */
function dueDate(invoice: InvoiceRow): string | null {
  const from = invoice.sent_at ?? invoice.finalized_at;
  if (!from || invoice.due_days === null) return null;
  return new Date(new Date(from).getTime() + invoice.due_days * 86_400_000).toISOString().slice(0, 10);
}
const owedCents = (invoice: InvoiceRow) => Math.max(0, (invoice.total_cents ?? 0) - (invoice.amount_paid_cents ?? 0));

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ quickbooks?: string }> }) {
  await requireOwner();
  const { quickbooks: noticeKey } = await searchParams;
  const notice = noticeKey ? NOTICES[noticeKey] : undefined;

  const today = businessToday();
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const configured = isQuickBooksConfigured();
  const [connection, openInvoices, paidLast30, done] = await Promise.all([
    configured ? getQuickBooksConnection() : Promise.resolve(null),
    listOpenInvoices(),
    invoicePaymentsSince(30),
    listFinanceTasksDone(),
  ]);
  const snapshot = connection ? await loadSnapshot(yearStart, today) : null;
  const tasks = financeTasks(today, done);
  const owedTotal = openInvoices.reduce((sum, invoice) => sum + owedCents(invoice), 0) / 100;
  const overdueInvoices = openInvoices.filter((invoice) => {
    const due = dueDate(invoice);
    return due !== null && due < today;
  });

  return (
    <AdminShell active="finance">
      <div className="mx-auto max-w-6xl px-5 py-12 md:px-8">
        <h1 className="display-type text-title">Finance</h1>
        <p className="mt-2 max-w-2xl text-slate">
          How the business is doing this year, who owes us, and the bookkeeping and tax dates coming up. Profit and bank
          numbers come from QuickBooks; money owed comes from invoices in Same Day OS.
        </p>

        {notice ? (
          <p role="status" className={`mt-6 rounded-xl border px-5 py-4 ${notice.tone === "good" ? "border-lime" : "border-notice text-notice"}`}>
            {notice.text}
          </p>
        ) : null}

        <QuickBooksSection configured={configured} connection={connection} snapshot={snapshot} />

        <section aria-labelledby="owed-heading" className="mt-10">
          <h2 id="owed-heading" className="text-xl font-semibold">Money owed to us</h2>
          <div className="mt-4 grid gap-5 sm:grid-cols-3">
            <Figure label="Unpaid invoices" value={money(owedTotal)} note={`${openInvoices.length} invoice${openInvoices.length === 1 ? "" : "s"}`} />
            <Figure label="Past due" value={String(overdueInvoices.length)} note={overdueInvoices.length ? "Send a reminder from the invoice" : "None past due"} />
            <Figure label="Paid in the last 30 days" value={money(paidLast30.cents / 100)} note={`${paidLast30.count} invoice${paidLast30.count === 1 ? "" : "s"}, through Stripe`} />
          </div>
          {openInvoices.length ? (
            <div className={`${cardClass} mt-5 overflow-x-auto p-0`}>
              <table className="w-full min-w-[560px] text-sm">
                <thead className="text-left text-slate">
                  <tr>
                    <th className="px-5 py-3 font-medium">Invoice</th>
                    <th className="px-5 py-3 font-medium">Customer</th>
                    <th className="px-5 py-3 font-medium">Due</th>
                    <th className="px-5 py-3 text-right font-medium">Owed</th>
                  </tr>
                </thead>
                <tbody>
                  {openInvoices.slice(0, 15).map((invoice) => {
                    const due = dueDate(invoice);
                    const late = due !== null && due < today;
                    return (
                      <tr key={invoice.id} className="border-t border-line">
                        <td className="px-5 py-3">
                          <Link href={`/admin/invoices/${invoice.id}`} className="font-semibold underline-offset-4 hover:underline">
                            #{invoice.number}
                          </Link>
                        </td>
                        <td className="px-5 py-3">{invoice.customer_company || invoice.customer_name || invoice.customer_email || "No name"}</td>
                        <td className={`px-5 py-3 ${late ? "font-semibold text-danger" : ""}`}>{due ? `${calendarDay(due)}${late ? " · late" : ""}` : "No terms"}</td>
                        <td className="px-5 py-3 text-right tabular-nums">{money(owedCents(invoice) / 100)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {openInvoices.length > 15 ? (
                <p className="border-t border-line px-5 py-3 text-sm text-slate">
                  {openInvoices.length - 15} more on the <Link href="/admin/invoices" className="underline">Invoices</Link> tab.
                </p>
              ) : null}
            </div>
          ) : null}
          <p className="mt-3 text-sm text-slate">Only invoices made in Same Day OS. Customers billed another way aren&apos;t counted here.</p>
        </section>

        <section aria-labelledby="todo-heading" className="mt-10">
          <h2 id="todo-heading" className="text-xl font-semibold">To-do and deadlines</h2>
          <p className="mt-1 text-sm text-slate">
            Tick an item when it&apos;s done. Tax dates are for a calendar-year C corporation filing California sales tax
            quarterly; confirm them with the tax preparer. A date on a weekend moves to the next business day.
          </p>
          <ul className="mt-4 space-y-3">
            {tasks.map((task) => (
              <TaskRow key={`${task.key}:${task.period}`} task={task} />
            ))}
          </ul>
        </section>
      </div>
    </AdminShell>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className={cardClass}>
      <h3 className="text-sm font-semibold text-slate">{label}</h3>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
      {note ? <p className="mt-1 text-sm text-slate">{note}</p> : null}
    </div>
  );
}

const TASK_BADGES: Record<FinanceTask["status"], { label: (task: FinanceTask) => string; className: string }> = {
  overdue: { label: (task) => `${-task.daysLeft} day${task.daysLeft === -1 ? "" : "s"} late`, className: "bg-danger/15 text-danger" },
  "due-soon": { label: (task) => (task.daysLeft === 0 ? "Due today" : `Due in ${task.daysLeft} day${task.daysLeft === 1 ? "" : "s"}`), className: "bg-notice/15 text-notice" },
  upcoming: { label: (task) => `In ${task.daysLeft} days`, className: "bg-raised text-slate" },
  done: { label: () => "Done", className: "bg-lime/15 text-lime" },
};

function TaskRow({ task }: { task: FinanceTask }) {
  const badge = TASK_BADGES[task.status];
  const isDone = task.status === "done";
  return (
    <li className={`${cardClass} flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between`}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}>{badge.label(task)}</span>
          <span className="text-sm text-slate">
            {calendarDay(task.due)} · {task.periodLabel}
          </span>
        </div>
        <p className={`mt-2 font-semibold ${isDone ? "text-slate line-through" : ""}`}>{task.title}</p>
        <p className="mt-1 text-sm text-slate">{task.detail}</p>
      </div>
      <form action={setFinanceTaskAction} className="shrink-0">
        <input type="hidden" name="key" value={task.key} />
        <input type="hidden" name="period" value={task.period} />
        <input type="hidden" name="done" value={isDone ? "false" : "true"} />
        <button type="submit" className={buttonVariants({ variant: isDone ? "ghost" : "outline", size: "md" })}>
          {isDone ? "Undo" : "Mark done"}
        </button>
      </form>
    </li>
  );
}

function QuickBooksSection({ configured, connection, snapshot }: { configured: boolean; connection: QuickBooksConnection | null; snapshot: Snapshot | null }) {
  if (!configured) {
    return (
      <section aria-labelledby="qb-heading" className={`${cardClass} mt-8`}>
        <h2 id="qb-heading" className="text-xl font-semibold">QuickBooks isn&apos;t set up yet</h2>
        <p className="mt-2 max-w-2xl text-slate">
          Profit, expenses and bank balances need a QuickBooks app. The owner makes one at developer.intuit.com and adds its
          keys to the site&apos;s settings as QUICKBOOKS_CLIENT_ID and QUICKBOOKS_CLIENT_SECRET. Then a Connect QuickBooks
          button shows here. Money owed and the to-do list below already work.
        </p>
      </section>
    );
  }
  if (!connection) {
    return (
      <section aria-labelledby="qb-heading" className={`${cardClass} mt-8`}>
        <h2 id="qb-heading" className="text-xl font-semibold">Connect QuickBooks</h2>
        <p className="mt-2 max-w-2xl text-slate">
          Sign in to QuickBooks once to show profit, expenses and bank balances here. Same Day OS only reads from QuickBooks;
          it never changes anything there.
        </p>
        <a href="/admin/finance/quickbooks/connect" className={`${buttonVariants({ size: "md" })} mt-5`}>
          Connect QuickBooks
        </a>
      </section>
    );
  }

  const header = (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate">
      <p>
        From QuickBooks{connection.companyName ? `: ${connection.companyName}` : ""}. Connected by {connection.connectedBy ?? "someone"} on {timestamp(connection.connectedAt)}.
      </p>
      <form action={disconnectQuickBooksAction}>
        <button type="submit" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Disconnect
        </button>
      </form>
    </div>
  );

  if (!snapshot || !snapshot.ok) {
    return (
      <section aria-labelledby="qb-heading" className="mt-8 space-y-4">
        <h2 id="qb-heading" className="sr-only">QuickBooks</h2>
        {header}
        <div role="alert" className="rounded-xl border border-notice px-5 py-4 text-notice">
          <p>{snapshot?.message ?? "QuickBooks didn't answer."}</p>
          {snapshot?.needsReconnect ? (
            <a href="/admin/finance/quickbooks/connect" className={`${buttonVariants({ size: "md" })} mt-4`}>
              Connect QuickBooks again
            </a>
          ) : null}
        </div>
      </section>
    );
  }

  const { pnl, accounts } = snapshot.data;
  const t = pnl.totals;
  const costs = t.cogs + t.expenses + t.otherExpenses;
  const cash = accounts.filter((account) => account.kind === "bank").reduce((sum, account) => sum + account.balance, 0);
  // Cards are debts; QuickBooks can report what's owed with either sign, so show its size.
  const cardsOwed = accounts.filter((account) => account.kind === "card").reduce((sum, account) => sum + Math.abs(account.balance), 0);
  const months = pnl.periods.map((period, index) => ({
    label: period.label,
    income: pnl.income[index] ?? 0,
    costs: (pnl.cogs[index] ?? 0) + (pnl.expenses[index] ?? 0) + (pnl.otherExpenses[index] ?? 0),
    net: pnl.netIncome[index] ?? 0,
  }));

  return (
    <section aria-labelledby="qb-heading" className="mt-8 space-y-5">
      {header}
      <h2 id="qb-heading" className="text-xl font-semibold">
        Profit and cash, {calendarDay(pnl.start)} to {calendarDay(pnl.end)}
        {pnl.basis ? <span className="ml-2 text-sm font-normal text-slate">{pnl.basis} basis</span> : null}
      </h2>
      {pnl.noData ? <p className="text-slate">QuickBooks has no income or expenses for this year yet.</p> : null}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <Figure label="Income" value={money(t.income)} />
        <Figure label="Gross profit" value={money(t.grossProfit)} note={`${percent(marginPercent(t.grossProfit, t.income))} of income, after job costs`} />
        <Figure label="Costs and expenses" value={money(costs)} />
        <Figure label="Net profit" value={money(t.netIncome)} note={percent(marginPercent(t.netIncome, t.income)) ? `${percent(marginPercent(t.netIncome, t.income))} of income` : undefined} />
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className={`${cardClass} min-w-0`}>
          <h3 className="mb-4 font-semibold">By month</h3>
          <MonthlyChart months={months} />
        </div>
        <div className={cardClass}>
          <h3 className="font-semibold">Cash today</h3>
          <dl className="mt-4 space-y-2 text-sm">
            {accounts.map((account) => (
              <div key={`${account.kind}:${account.name}`} className="flex justify-between gap-3">
                <dt className="min-w-0 truncate">{account.name}</dt>
                <dd className={`tabular-nums ${account.kind === "card" ? "text-slate" : ""}`}>{money(account.kind === "card" ? Math.abs(account.balance) : account.balance)}</dd>
              </div>
            ))}
          </dl>
          <dl className="mt-5 space-y-1 border-t border-line pt-4">
            <div className="flex justify-between gap-3">
              <dt className="text-slate">In the bank</dt>
              <dd className="font-semibold tabular-nums">{money(cash)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate">Owed on cards</dt>
              <dd className="font-semibold tabular-nums">{money(cardsOwed)}</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-slate">Balances as QuickBooks has them, which can trail the bank by a day.</p>
        </div>
      </div>
      <div className={cardClass}>
        <h3 className="font-semibold">Where the money went</h3>
        <p className="mt-1 text-sm text-slate">The biggest cost categories this year, out of {money(costs)}.</p>
        <div className="mt-5">
          <CategoryBars categories={pnl.costCategories.slice(0, 10)} total={costs} />
        </div>
      </div>
    </section>
  );
}
