import type { ImportStatus } from "@/server/inventory-import-db";

export const STATUS_LABELS: Record<ImportStatus, string> = { previewed: "Preview, not saved", saved: "Saved", discarded: "Discarded", undone: "Undone" };

export const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
