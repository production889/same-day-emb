import type { InvoiceSource, InvoiceStatus } from "@/domain/invoice";

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Draft, not sent",
  open: "Finalized, not paid",
  paid: "Paid",
  void: "Void",
};

export const INVOICE_BADGE_CLASSES: Record<InvoiceStatus, string> = {
  draft: "bg-raised text-slate",
  open: "bg-notice/15 text-notice",
  paid: "bg-lime/15 text-lime",
  void: "bg-danger/15 text-danger",
};

export const SOURCE_LABELS: Record<InvoiceSource, string> = {
  manual: "Made in the back office",
  quote: "From an approved quote",
  email: "From an email",
  assistant: "Made by your AI assistant (API)",
};
