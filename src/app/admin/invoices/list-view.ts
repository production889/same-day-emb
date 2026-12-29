/** The Invoices list's Filters choices, remembered in this browser in these cookies. */
export const LIST_VIEW_COOKIES = {
  reminders: "invoice_list_reminders",
  details: "invoice_list_details",
  status: "invoice_list_status",
  group: "invoice_list_group",
} as const;

export const STATUS_FILTERS = ["all", "paid", "unpaid", "overdue"] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];
export const STATUS_FILTER_LABELS: Record<StatusFilter, string> = { all: "All", paid: "Paid", unpaid: "Unpaid", overdue: "Overdue" };

export const LIST_GROUPS = ["daily", "weekly", "monthly"] as const;
export type ListGroup = (typeof LIST_GROUPS)[number];
export const LIST_GROUP_LABELS: Record<ListGroup, string> = { daily: "Daily", weekly: "Weekly", monthly: "Monthly" };

export interface ListView {
  reminders: boolean;
  details: boolean;
  status: StatusFilter;
  group: ListGroup;
}

export const isStatusFilter = (value: unknown): value is StatusFilter => (STATUS_FILTERS as readonly unknown[]).includes(value);
export const isListGroup = (value: unknown): value is ListGroup => (LIST_GROUPS as readonly unknown[]).includes(value);

/**
 * Text reminder buttons show unless switched off; the details lines show only when switched on. The
 * list shows every status, grouped by month, until something else is picked.
 */
export function listView(read: (name: string) => string | undefined): ListView {
  const status = read(LIST_VIEW_COOKIES.status);
  const group = read(LIST_VIEW_COOKIES.group);
  return {
    reminders: read(LIST_VIEW_COOKIES.reminders) !== "off",
    details: read(LIST_VIEW_COOKIES.details) === "on",
    status: isStatusFilter(status) ? status : "all",
    group: isListGroup(group) ? group : "monthly",
  };
}

/** True when any Filters choice differs from the defaults, for the dot on the Filters button. */
export const isFiltered = (view: ListView): boolean => !view.reminders || view.details || view.status !== "all" || view.group !== "monthly";
