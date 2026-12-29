/** The Invoices list's two switches, remembered in this browser in these cookies. */
export const LIST_VIEW_COOKIES = { reminders: "invoice_list_reminders", details: "invoice_list_details" } as const;

/** Text reminder buttons show unless switched off; the details lines show only when switched on. */
export function listView(read: (name: string) => string | undefined): { reminders: boolean; details: boolean } {
  return { reminders: read(LIST_VIEW_COOKIES.reminders) !== "off", details: read(LIST_VIEW_COOKIES.details) === "on" };
}
