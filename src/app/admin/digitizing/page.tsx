import type { Metadata } from "next";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { DIGITIZER_LABELS, ORDER_LABELS, ORDER_TONES, orderRef, sizeText, type OrderStatus } from "@/domain/digitizing";
import { businessToday } from "@/domain/pricing";
import { isOfficeRole } from "@/domain/staff";
import { requireDigitizing } from "@/server/auth";
import { listMyOrders, listOfficeOrders, type DigitizerOrder, type OfficeOrder } from "@/server/digitizing-db";

import { AdminShell } from "../admin-shell";
import { Pill, shortDay } from "../production-ui";
import { DigitizingTabs } from "./tabs";

export const metadata: Metadata = { title: "Digitizing" };
export const dynamic = "force-dynamic";

const OFFICE_COLUMNS: Array<{ title: string; statuses: OrderStatus[]; empty: string }> = [
  { title: "To send", statuses: ["new"], empty: "No logos waiting to go out." },
  { title: "At digitizer", statuses: ["sent", "revision"], empty: "Nothing is out." },
  { title: "Review", statuses: ["review"], empty: "Nothing to review." },
  { title: "Done", statuses: ["approved"], empty: "Nothing approved in the last 30 days." },
];
const DIGITIZER_COLUMNS: Array<{ title: string; statuses: OrderStatus[]; empty: string }> = [
  { title: "To do", statuses: ["sent", "revision"], empty: "Nothing to do right now." },
  { title: "Shop is reviewing", statuses: ["review"], empty: "Nothing in review." },
  { title: "Done", statuses: ["approved"], empty: "Nothing approved yet." },
];

/** The digitizing board. The office sees every order; a digitizer sees only the ones sent to them. */
export default async function DigitizingPage() {
  const user = await requireDigitizing();
  const office = isOfficeRole(user.role);
  const orders: Array<DigitizerOrder | OfficeOrder> = office ? await listOfficeOrders() : await listMyOrders();
  const today = businessToday();

  return (
    <AdminShell active="digitizing">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-8 md:px-8 lg:py-10">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Digitizing</h1>
          {office ? (
            <Link href="/admin/digitizing/new" className={buttonVariants({ size: "md" })}>
              New order
            </Link>
          ) : null}
        </header>
        {office ? <DigitizingTabs current="orders" /> : null}
        <div className={`grid items-start gap-5 md:grid-cols-2 ${office ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
          {(office ? OFFICE_COLUMNS : DIGITIZER_COLUMNS).map((column) => {
            const inColumn = orders.filter((order) => column.statuses.includes(order.status));
            return (
              <section key={column.title} aria-label={column.title} className="flex min-w-0 flex-col gap-3">
                <h2 className="flex items-baseline gap-2 font-semibold">
                  {column.title} <span className="text-sm font-medium text-slate tabular-nums">{inColumn.length}</span>
                </h2>
                {inColumn.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-slate">{column.empty}</p>
                ) : (
                  inColumn.map((order) => <OrderCard key={order.id} order={order} office={office} today={today} />)
                )}
              </section>
            );
          })}
        </div>
      </div>
    </AdminShell>
  );
}

function OrderCard({ order, office, today }: { order: DigitizerOrder | OfficeOrder; office: boolean; today: string }) {
  const late = order.due !== null && order.due < today && order.status !== "approved";
  const details = [order.placement, sizeText(order.widthIn, order.heightIn)].filter(Boolean).join(" · ");
  return (
    <Link href={`/admin/digitizing/${order.id}`} className="flex flex-col gap-2 rounded-xl border border-line bg-charcoal p-4 transition-colors hover:border-line-strong">
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0 font-semibold break-words">{order.title}</span>
        <span className="shrink-0 text-sm text-slate tabular-nums">{orderRef(order.number)}</span>
      </span>
      {"customer" in order && order.customer ? <span className="text-sm text-slate">{order.customer}</span> : null}
      {details ? <span className="text-sm text-slate">{details}</span> : null}
      <span className="flex flex-wrap items-center justify-between gap-2">
        <Pill tone={ORDER_TONES[order.status]}>{(office ? ORDER_LABELS : DIGITIZER_LABELS)[order.status]}</Pill>
        <span className={`text-sm ${late ? "font-semibold text-danger" : "text-slate"}`}>
          {order.due ? `Due ${shortDay(order.due)}${late ? " · late" : ""}` : "jobDue" in order && order.jobDue ? `Job needed ${shortDay(order.jobDue)}` : "No due date"}
        </span>
      </span>
      {"digitizerName" in order && order.digitizerName ? <span className="text-sm text-slate">With {order.digitizerName}</span> : null}
    </Link>
  );
}
