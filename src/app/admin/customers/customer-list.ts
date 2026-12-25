import { CUSTOMER_VIEWS, type CustomerSearch, type CustomerView } from "@/server/list-search";

/** The Customers list: what its address asks for. The search itself is in server/list-search.ts. */

export const VIEW_LABELS: Record<CustomerView, string> = { all: "All", unpaid: "Unpaid invoice", draft: "Draft open", missing: "Missing details" };

export const LAST_ORDERS = ["any", "30", "365", "old", "none"] as const;
export const LAST_ORDER_LABELS: Record<CustomerSearch["last"], string> = {
  any: "Any time",
  "30": "Last 30 days",
  "365": "Last 12 months",
  old: "Over a year ago",
  none: "No orders yet",
};

export const SORTS = ["action", "name", "recent"] as const;
export const SORT_LABELS: Record<CustomerSearch["sort"], string> = {
  action: "Needs action first",
  name: "Name, A to Z",
  recent: "Latest order first",
};

export type CustomerQuery = Pick<CustomerSearch, "q" | "view" | "last" | "sort">;

export function readCustomerQuery(params: { q?: string; view?: string; last?: string; sort?: string }): CustomerQuery {
  return {
    q: (params.q ?? "").trim().slice(0, 80),
    view: CUSTOMER_VIEWS.find((view) => view === params.view) ?? "all",
    last: LAST_ORDERS.find((last) => last === params.last) ?? "any",
    sort: SORTS.find((sort) => sort === params.sort) ?? "action",
  };
}

/** True when anything other than the default view of a tab is asked for. */
export const isFiltered = (query: CustomerQuery): boolean => query.q !== "" || query.last !== "any" || query.sort !== "action";
