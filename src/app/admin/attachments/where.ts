import type { OwnerType } from "@/server/attachments";

/** The back office page an attachment belongs on. */
export const ownerPage = (ownerType: OwnerType, ownerId: string) =>
  ownerType === "library"
    ? "/admin/digitizing/library"
    : ownerType === "invoice" ? `/admin/invoices/${ownerId}` : ownerType === "quote" ? `/admin/quotes/${ownerId}` : `/admin/customers/${ownerId}`;
