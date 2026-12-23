/**
 * Digitizing orders: one logo to be turned into a DST by an outside digitizer. Pure rules; the database side
 * is src/server/digitizing-db.ts.
 *
 *   new -> sent -> review -> approved
 *                  review -> revision -> review
 */

import { isOfficeRole, type Role } from "./staff";

export const ORDER_STATUSES = ["new", "sent", "review", "revision", "approved", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** The office's words for each status. */
export const ORDER_LABELS: Record<OrderStatus, string> = {
  new: "To send",
  sent: "At digitizer",
  review: "Review",
  revision: "Changes asked",
  approved: "Approved",
  cancelled: "Cancelled",
};

/** The same statuses as the digitizer reads them. */
export const DIGITIZER_LABELS: Record<OrderStatus, string> = {
  new: "Not sent",
  sent: "To do",
  review: "Shop is reviewing",
  revision: "Changes asked",
  approved: "Approved",
  cancelled: "Cancelled",
};

export const ORDER_TONES: Record<OrderStatus, "danger" | "good" | "info" | "notice"> = {
  new: "notice",
  sent: "info",
  review: "notice",
  revision: "danger",
  approved: "good",
  cancelled: "info",
};

export type OrderAction = "edit" | "send" | "submit" | "note" | "revise" | "approve" | "cancel" | "reopen" | "reuse";

/** The statuses each action works from. */
export const ALLOWED_FROM: Record<OrderAction, readonly OrderStatus[]> = {
  edit: ["new", "sent", "revision", "review"],
  send: ["new"],
  // Sending another file while the shop is still looking replaces what they review.
  submit: ["sent", "revision", "review"],
  note: ["sent", "revision", "review"],
  revise: ["review", "approved"],
  approve: ["review"],
  cancel: ["new", "sent", "revision", "review"],
  reopen: ["cancelled"],
  reuse: ["new"],
};

const DIGITIZER_ACTIONS: readonly OrderAction[] = ["submit", "note"];

export function mayDo(role: Role, action: OrderAction, status: OrderStatus): boolean {
  if (!ALLOWED_FROM[action].includes(status)) return false;
  return isOfficeRole(role) || (role === "digitizer" && DIGITIZER_ACTIONS.includes(action));
}

/** What a digitizer can open: orders sent to them, and nothing before it was sent or after it was cancelled. */
export function digitizerCanSee(order: { status: OrderStatus; digitizerId: string | null }, staffId: string | null): boolean {
  return staffId !== null && order.digitizerId === staffId && order.status !== "new" && order.status !== "cancelled";
}

export const orderRef = (number: string | number) => `D-${number}`;

/**
 * The name an order made from a job starts with. A company's name is fine for the digitizer to read; a
 * person's name is left out, so the job's reference stands in.
 */
export function autoTitle(company: string | null, jobRef: string): string {
  const name = company?.replace(/\s+/g, " ").trim() ?? "";
  return name === "" ? `Logo for job ${jobRef}` : `${name.slice(0, 80)} logo`;
}

/** "3.5" or "3.5 in" to 3.5. Null for empty, "bad" for anything that isn't a size we could stitch. */
export function parseInches(typed: string): number | null | "bad" {
  const text = typed.trim().replace(/\s*(in|inch|inches|")\.?$/i, "");
  if (text === "") return null;
  if (!/^\d{0,2}(\.\d{1,3})?$/.test(text)) return "bad";
  const value = Number(text);
  return value > 0 && value <= 40 ? value : "bad";
}

export function sizeText(width: number | null, height: number | null): string | null {
  if (width !== null && height !== null) return `${width} × ${height} in`;
  if (width !== null) return `${width} in wide`;
  if (height !== null) return `${height} in tall`;
  return null;
}

/** What still has to be filled in before an order can go to the digitizer. */
export function missingToSend(order: { digitizerId: string | null; widthIn: number | null; heightIn: number | null }, artworkCount: number): string[] {
  return [
    ...(order.digitizerId === null ? ["a digitizer"] : []),
    ...(order.widthIn === null && order.heightIn === null ? ["a width or a height"] : []),
    ...(artworkCount === 0 ? ["the artwork"] : []),
  ];
}

/** "Bakery.dst" to "Bakery v2.dst", so two versions kept on one quote can be told apart. */
export function versionedName(fileName: string, version: number): string {
  if (version <= 1) return fileName;
  const dot = fileName.lastIndexOf(".");
  return dot <= 0 ? `${fileName} v${version}` : `${fileName.slice(0, dot)} v${version}${fileName.slice(dot)}`;
}
