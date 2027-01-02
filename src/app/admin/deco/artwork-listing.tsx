import Link from "next/link";
import { BookImage, Plus } from "lucide-react";

import { DIGITIZER_LABELS, ORDER_LABELS, orderRef, sizeText, type OrderStatus } from "@/domain/digitizing";
import type { DigitizerOrder, OfficeOrder } from "@/server/digitizing-db";

import { shortDay } from "../production-ui";
import { DecoSheet, DecoActions, DecoFooter, DecoStatus, DecoTabs, type DecoTone } from "./listing";

export interface ArtworkTab {
  key: string;
  label: string;
  statuses: readonly OrderStatus[] | null;
}

/** The same groups as the standard board's columns, as tabs; "All" shows every order the person may see. */
export const OFFICE_TABS: readonly ArtworkTab[] = [
  { key: "send", label: "To send", statuses: ["new"] },
  { key: "out", label: "At digitizer", statuses: ["sent", "revision"] },
  { key: "review", label: "Review", statuses: ["review"] },
  { key: "done", label: "Done", statuses: ["approved"] },
  { key: "all", label: "All", statuses: null },
];
export const DIGITIZER_TABS: readonly ArtworkTab[] = [
  { key: "todo", label: "To do", statuses: ["sent", "revision"] },
  { key: "review", label: "Shop is reviewing", statuses: ["review"] },
  { key: "done", label: "Done", statuses: ["approved"] },
  { key: "all", label: "All", statuses: null },
];

const TONES: Record<OrderStatus, DecoTone> = { new: "yellow", sent: "blue", review: "yellow", revision: "red", approved: "green", cancelled: "grey" };

const inTab = (order: DigitizerOrder, tab: ArtworkTab) => tab.statuses === null || tab.statuses.includes(order.status);

/**
 * Digitizing laid out like Business Hub's Artwork Approvals: tabs with counts, one row per logo order, and the
 * office's digitizing actions on the right. The orders, links and who sees what are the standard board's.
 */
export function DecoArtworkListing({ orders, office, tabKey }: { orders: ReadonlyArray<DigitizerOrder | OfficeOrder>; office: boolean; tabKey: string | undefined }) {
  const tabs = office ? OFFICE_TABS : DIGITIZER_TABS;
  const tab: ArtworkTab = tabs.find((entry) => entry.key === tabKey) ?? tabs[0] ?? { key: "all", label: "All", statuses: null };
  const shown = orders.filter((order) => inTab(order, tab));
  const labels = office ? ORDER_LABELS : DIGITIZER_LABELS;
  return (
    <div className="deco-page">
      <div className="min-w-0">
        <h1 className="sr-only">Digitizing</h1>
        <DecoTabs
          label="Digitizing orders"
          current={tab.key}
          tabs={tabs.map((entry) => ({ key: entry.key, label: entry.label, href: `/admin/digitizing?tab=${entry.key}`, count: orders.filter((order) => inTab(order, entry)).length }))}
        />
        <DecoSheet label="Digitizing orders table">
          <table className="deco-table min-w-[52rem]">
            <caption className="sr-only">{tab.label}</caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Name</th>
                <th scope="col">Placement</th>
                <th scope="col">Size</th>
                <th scope="col">Status</th>
                {office ? <th scope="col">Customer</th> : null}
                <th scope="col">Due</th>
                {office ? <th scope="col">Digitizer</th> : null}
                <th scope="col">
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={office ? 9 : 7} className="py-10 text-center">
                    No orders here.
                  </td>
                </tr>
              ) : (
                shown.map((order) => (
                  <tr key={order.id}>
                    <td className="whitespace-nowrap tabular-nums">{orderRef(order.number)}</td>
                    <td>
                      <Link href={`/admin/digitizing/${order.id}`} className="deco-link">
                        {order.title}
                      </Link>
                      {order.garment ? <p className="text-sm text-slate">{order.garment}</p> : null}
                    </td>
                    <td>{order.placement ?? ""}</td>
                    <td className="whitespace-nowrap">{sizeText(order.widthIn, order.heightIn) ?? ""}</td>
                    <td>
                      <DecoStatus tone={TONES[order.status]}>{labels[order.status]}</DecoStatus>
                    </td>
                    {office ? <td>{"customer" in order ? (order.customer ?? "") : ""}</td> : null}
                    <td className="whitespace-nowrap">
                      {order.due ? shortDay(order.due) : "jobDue" in order && order.jobDue ? `Job needed ${shortDay(order.jobDue)}` : "No due date"}
                    </td>
                    {office ? <td>{"digitizerName" in order ? (order.digitizerName ?? "unassigned") : ""}</td> : null}
                    <td className="text-center">
                      <Link href={`/admin/digitizing/${order.id}`} className="deco-link" aria-label={`View ${order.title}`}>
                        View
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          <DecoFooter shown={shown.length} total={orders.length} noun="orders" />
        </DecoSheet>
      </div>
      {office ? (
        <DecoActions title="Digitizing actions">
          <ul>
            <li>
              <Link href="/admin/digitizing/new">
                <Plus aria-hidden="true" className="size-4 text-slate" />
                New order
              </Link>
            </li>
            <li>
              <Link href="/admin/digitizing/library">
                <BookImage aria-hidden="true" className="size-4 text-slate" />
                Design library
              </Link>
            </li>
          </ul>
        </DecoActions>
      ) : null}
    </div>
  );
}
