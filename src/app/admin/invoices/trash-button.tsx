"use client";

import { Trash2 } from "lucide-react";

/**
 * The trash can on an Invoices list row. The browser asks first, saying what deleting does to this
 * invoice: a draft is gone for good, an unpaid invoice is voided in Stripe, and a paid one keeps its
 * payment on record.
 */
export function TrashButton({
  id,
  label,
  question,
  month,
  q,
  action,
}: {
  id: string;
  label: string;
  question: string;
  month: string;
  q: string;
  action: (formData: FormData) => Promise<void>;
}) {
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!window.confirm(question)) event.preventDefault();
      }}
      className="shrink-0"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="confirm" value="yes" />
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="q" value={q} />
      <button
        type="submit"
        aria-label={`Delete ${label}`}
        title="Delete"
        className="flex size-9 items-center justify-center rounded-full text-slate hover:bg-danger/10 hover:text-danger"
      >
        <Trash2 className="size-4" aria-hidden />
      </button>
    </form>
  );
}
