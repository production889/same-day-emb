import type { Metadata } from "next";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { DIGITIZER_LABELS, ORDER_LABELS, ORDER_TONES, orderRef, sizeText, type OrderStatus } from "@/domain/digitizing";
import { businessToday } from "@/domain/pricing";
import { isOfficeRole } from "@/domain/staff";
import { requireDigitizing } from "@/server/auth";
import { listMyOrders, listOfficeOrders, type DigitizerOrder, type OfficeOrder } from "@/server/digitizing-db";

import { AdminShell } from "../admin-shell";
import { DecoArtworkListing } from "../deco/artwork-listing";
import { backOfficeView } from "../view";
import { Pill, shortDay } from "../production-ui";
import { DigitizingTabs } from "./tabs";

export const metadata: Metadata = { title: "Digitizing" };
export const dynamic = "force-dynamic";

interface Column {
  title: string;
  /** One line under the title: what the column holds, or what to do. */
  hint: string;
  statuses: OrderStatus[];
  empty: string;
  /** The status every order here has, so the card leaves its label out and shows only the others. */
  usual: OrderStatus;
  dot: string;
}

const OFFICE_COLUMNS: Column[] = [
  { title: "To send", hint: "Waiting to go to a digitizer", statuses: ["new"], empty: "No logos waiting to go out.", usual: "new", dot: "bg-notice" },
  { title: "At digitizer", hint: "Being digitized or changed", statuses: ["sent", "revision"], empty: "Nothing is out.", usual: "sent", dot: "bg-slate" },
  { title: "Review", hint: "Back from the digitizer: check and approve", statuses: ["review"], empty: "Nothing to review.", usual: "review", dot: "bg-notice" },
  { title: "Done", hint: "Approved in the last 30 days", statuses: ["approved"], empty: "Nothing approved in the last 30 days.", usual: "approved", dot: "bg-lime" },
];
const DIGITIZER_COLUMNS: Column[] = [
  { title: "To do", hint: "Send your design when it's ready", statuses: ["sent", "revision"], empty: "Nothing to do right now.", usual: "sent", dot: "bg-notice" },
  { title: "Shop is reviewing", hint: "The shop is checking your design", statuses: ["review"], empty: "Nothing in review.", usual: "review", dot: "bg-slate" },
  { title: "Done", hint: "Approved", statuses: ["approved"], empty: "Nothing approved yet.", usual: "approved", dot: "bg-lime" },
];

/** Whole days from `today` to `due`: negative when it is past. */
function daysUntil(due: string, today: string): number {
  return Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** How pressing an order is: late, due within two days, or neither. Approved work is never late. */
function urgency(order: DigitizerOrder, today: string): "late" | "soon" | null {
  if (order.due === null || order.status === "approved") return null;
  const days = daysUntil(order.due, today);
  return days < 0 ? "late" : days <= 2 ? "soon" : null;
}

/** The digitizing board. The office sees every order; a digitizer sees only the ones sent to them. */
export default async function DigitizingPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireDigitizing();
  const office = isOfficeRole(user.role);
  const orders: Array<DigitizerOrder | OfficeOrder> = office ? await listOfficeOrders() : await listMyOrders();
  if ((await backOfficeView()) === "deco") {
    return (
      <AdminShell active="digitizing">
        <DecoArtworkListing orders={orders} office={office} tabKey={(await searchParams).tab} />
      </AdminShell>
    );
  }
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
        {office ? <Summary orders={orders} today={today} /> : null}
        <div className={`grid items-start gap-4 md:grid-cols-2 ${office ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
          {(office ? OFFICE_COLUMNS : DIGITIZER_COLUMNS).map((column) => {
            // Late first, then due soon; otherwise in the order the list came (by due date).
            const rank = (order: DigitizerOrder) => ({ late: 0, soon: 1, none: 2 })[urgency(order, today) ?? "none"];
            const inColumn = orders.filter((order) => column.statuses.includes(order.status)).sort((a, b) => rank(a) - rank(b));
            return (
              <section key={column.title} aria-label={column.title} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-raised/30 p-3">
                <header className="px-1 pt-1">
                  <h2 className="flex items-center gap-2 font-semibold">
                    <span aria-hidden className={`size-2.5 rounded-full ${column.dot}`} />
                    {column.title}
                    <span className="ml-auto rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-slate tabular-nums">{inColumn.length}</span>
                  </h2>
                  <p className="mt-0.5 text-xs text-slate">{column.hint}</p>
                </header>
                {inColumn.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-slate">{column.empty}</p>
                ) : (
                  inColumn.map((order) => <OrderCard key={order.id} order={order} office={office} today={today} usual={column.usual} />)
                )}
              </section>
            );
          })}
        </div>
      </div>
    </AdminShell>
  );
}

/** The office's line of counts: what needs someone at the shop, and what is late. */
function Summary({ orders, today }: { orders: Array<DigitizerOrder | OfficeOrder>; today: string }) {
  const count = (statuses: OrderStatus[]) => orders.filter((order) => statuses.includes(order.status)).length;
  const late = orders.filter((order) => urgency(order, today) === "late").length;
  const items = [
    { label: "to send", value: count(["new"]), tone: "text-notice" },
    { label: "to review", value: count(["review"]), tone: "text-notice" },
    { label: "at the digitizer", value: count(["sent", "revision"]), tone: "text-foreground" },
    { label: "late", value: late, tone: late > 0 ? "text-danger" : "text-foreground" },
  ];
  return (
    <ul aria-label="Summary" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {items.map((item) => (
        <li key={item.label} className="rounded-xl border border-line bg-charcoal px-4 py-3">
          <span className={`block text-2xl font-semibold tabular-nums ${item.value > 0 ? item.tone : "text-slate"}`}>{item.value}</span>
          <span className="text-sm text-slate">{item.label}</span>
        </li>
      ))}
    </ul>
  );
}

function OrderCard({ order, office, today, usual }: { order: DigitizerOrder | OfficeOrder; office: boolean; today: string; usual: OrderStatus }) {
  const pressing = urgency(order, today);
  const days = order.due === null ? null : daysUntil(order.due, today);
  const details = [order.placement, sizeText(order.widthIn, order.heightIn)].filter(Boolean);
  const due =
    order.due !== null && days !== null
      ? pressing === "late"
        ? `${-days} ${days === -1 ? "day" : "days"} late`
        : order.status !== "approved" && days === 0
          ? "Due today"
          : order.status !== "approved" && days === 1
            ? "Due tomorrow"
            : `Due ${shortDay(order.due)}`
      : "jobDue" in order && order.jobDue
        ? `Job needed ${shortDay(order.jobDue)}`
        : "No due date";
  const dueClass = pressing === "late" ? "bg-danger/15 text-danger" : pressing === "soon" ? "bg-notice/15 text-notice" : "bg-raised text-slate";
  const edge = pressing === "late" ? "border-l-4 border-l-danger" : pressing === "soon" ? "border-l-4 border-l-notice" : "";
  const digitizer = "digitizerName" in order ? order.digitizerName : null;
  return (
    <Link
      href={`/admin/digitizing/${order.id}`}
      className={`flex flex-col gap-2.5 rounded-xl border border-line bg-charcoal p-4 shadow-sm transition-colors hover:border-line-strong ${edge}`}
    >
      <span className="flex items-center justify-between gap-2">
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${dueClass}`}>{due}</span>
        <span className="text-xs text-slate tabular-nums">{orderRef(order.number)}</span>
      </span>
      <span className="min-w-0">
        <span className="block text-base leading-snug font-semibold break-words">{order.title}</span>
        {"customer" in order && order.customer ? <span className="block text-sm text-slate">{order.customer}</span> : null}
      </span>
      {details.length > 0 ? (
        <span className="flex flex-wrap gap-1.5">
          {details.map((detail) => (
            <span key={detail} className="rounded-md border border-line px-2 py-0.5 text-xs text-foreground">
              {detail}
            </span>
          ))}
        </span>
      ) : null}
      {order.status !== usual || digitizer ? (
        <span className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
          {digitizer ? (
            <span className="flex min-w-0 items-center gap-2 text-sm text-slate">
              <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full bg-raised text-[0.625rem] font-semibold text-foreground">
                {initials(digitizer)}
              </span>
              <span className="truncate">With {digitizer}</span>
            </span>
          ) : (
            <span />
          )}
          {order.status !== usual ? <Pill tone={ORDER_TONES[order.status]}>{(office ? ORDER_LABELS : DIGITIZER_LABELS)[order.status]}</Pill> : null}
        </span>
      ) : null}
    </Link>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
